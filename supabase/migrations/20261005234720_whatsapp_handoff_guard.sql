-- Durable human takeover must supersede every in-flight agent run.
CREATE OR REPLACE FUNCTION public.agent_begin(p_org uuid, p_agent uuid, p_request uuid, p_contact text, p_message text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_contact uuid; v_conv public.conversations; v_run public.agent_runs; v_facts jsonb; v_history jsonb;
begin
 if length(p_message) not between 1 and 4000 or length(p_contact) not between 1 and 100 then raise exception 'invalid_input'; end if;
 select facts into v_facts from public.agents where organization_id=p_org and id=p_agent;
 if not found then raise exception 'agent_not_found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||p_contact,0));
 if exists(select 1 from public.erased_conversations where organization_id=p_org and agent_id=p_agent and contact_hash=encode(sha256(convert_to(p_contact,'UTF8')),'hex')) then raise exception 'conversation_deleted'; end if;
 if exists(select 1 from public.erased_requests where organization_id=p_org and agent_id=p_agent and request_hash=encode(sha256(convert_to(p_request::text,'UTF8')),'hex')) then raise exception 'conversation_deleted'; end if;

 insert into public.contacts(organization_id,external_id) values(p_org,p_contact) on conflict(organization_id,external_id) do update set external_id=excluded.external_id returning id into v_contact;
 insert into public.conversations(organization_id,agent_id,contact_id) values(p_org,p_agent,v_contact) on conflict(organization_id,agent_id,contact_id) do nothing;
 select * into v_conv from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=v_contact for update;
 if v_conv.deleting then raise exception 'conversation_deleting'; end if;
 select * into v_run from public.agent_runs where organization_id=p_org and request_id=p_request;
 if found then
   if v_run.input<>p_message or v_run.conversation_id<>v_conv.id then raise exception 'request_conflict'; end if;
   if v_run.status='pending' then raise exception 'conversation_busy'; end if;
   return jsonb_build_object('run_id',v_run.id,'status',v_run.status,'reply',v_run.reply);
 end if;
 update public.agent_runs set status='failed',error_code='lease_expired',finished_at=now() where organization_id=p_org and conversation_id=v_conv.id and status='pending' and created_at<now()-interval '2 minutes';
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=v_conv.id and status='pending') then raise exception 'conversation_busy'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('role',h.role,'content',h.content) order by h.created_at,h.role desc),'[]') into v_history from (select m.role,m.content,m.created_at from public.messages m join public.agent_runs r on r.id=m.run_id where m.organization_id=p_org and m.conversation_id=v_conv.id and r.status='completed' order by m.created_at desc,m.role asc limit 12) h;
 insert into public.agent_runs(organization_id,conversation_id,request_id,input,usage) values(p_org,v_conv.id,p_request,p_message,jsonb_build_object('_ambern_control',jsonb_build_object('version',v_conv.control_version,'enabled',v_conv.ai_enabled))) returning * into v_run;
 insert into public.messages(organization_id,conversation_id,run_id,role,content) values(p_org,v_conv.id,v_run.id,'user',p_message);
 return jsonb_build_object('status','pending','run_id',v_run.id,'ai_enabled',v_conv.ai_enabled,'control_version',v_conv.control_version,'facts',v_facts,'history',v_history);
end $function$
;
CREATE OR REPLACE FUNCTION public.agent_finish(p_org uuid, p_run uuid, p_reply text, p_state text, p_model text, p_usage jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_run public.agent_runs; c public.conversations; snapshot jsonb; begin
 if p_state not in ('active','handoff') or length(p_reply)>6000 then raise exception 'invalid_result'; end if;
 select * into v_run from public.agent_runs where organization_id=p_org and id=p_run;
 if not found then raise exception 'run_not_found'; end if;
 if v_run.status='completed' then return; end if;
 select * into c from public.conversations where organization_id=p_org and id=v_run.conversation_id for update;
 select * into v_run from public.agent_runs where organization_id=p_org and id=p_run for update;
 if v_run.status='completed' then return; end if;
 if v_run.status<>'pending' then raise exception 'run_not_pending'; end if;
 snapshot:=v_run.usage->'_ambern_control';
 if c.deleting or snapshot is null or snapshot->'version' is distinct from to_jsonb(c.control_version)
 or (snapshot->'enabled' is distinct from 'true'::jsonb and (p_reply<>'' or p_state<>'handoff'))
 or (not c.ai_enabled and snapshot->'enabled'='true'::jsonb) then raise exception 'conversation_interrupted'; end if;
 if p_reply<>'' then insert into public.messages(organization_id,conversation_id,run_id,role,content) values(p_org,v_run.conversation_id,p_run,'assistant',p_reply); end if;
 update public.agent_runs set status='completed',reply=p_reply,model=p_model,usage=p_usage,finished_at=now() where id=p_run;
 update public.conversations set state=p_state,ai_enabled=(p_state<>'handoff') where organization_id=p_org and id=v_run.conversation_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.operations_control(p_org uuid, p_agent uuid, p_conversation uuid, p_request uuid, p_action text, p_content text, p_actor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.conversations; old public.operator_messages; begin
 if p_action not in ('pause','resume','note') or p_content is null or length(p_content)>2000 or p_actor is null or length(p_actor)>200 then raise exception 'invalid_input'; end if;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation for update;
 if not found then raise exception 'conversation_not_found'; end if;
 if c.deleting then raise exception 'conversation_deleting'; end if;
 select * into old from public.operator_messages where id=p_request;
 if found then
 if old.organization_id<>p_org or old.conversation_id<>c.id or old.kind<>p_action or old.content<>p_content or old.actor<>p_actor then raise exception 'request_conflict'; end if;
 return jsonb_build_object('state',c.state,'replay',true); end if;
 if p_action<>'pause' and exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=c.id and status='pending') then raise exception 'conversation_busy'; end if;
 if p_action='note' and (c.ai_enabled or length(btrim(p_content))=0) then raise exception 'pause_required'; end if;
 if p_action<>'note' then update public.conversations set ai_enabled=p_action='resume',state=case when p_action='resume' then 'active' else 'handoff' end,control_version=control_version+1 where organization_id=p_org and id=c.id returning * into c; end if;
 insert into public.operator_messages(id,organization_id,conversation_id,kind,content,actor) values(p_request,p_org,c.id,p_action,p_content,p_actor);
 return jsonb_build_object('state',c.state);
end $function$
;
CREATE OR REPLACE FUNCTION public.playground_control(p_org uuid, p_agent uuid, p_contact text, p_request uuid, p_action text, p_content text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.conversations; old public.playground_actions;
begin
 if p_contact is null or p_contact !~ '^web-[0-9a-f-]{36}-[0-9a-f-]{36}$' or p_action is null or p_action not in ('pause','resume','note') or p_content is null or length(p_content)>2000 then raise exception 'invalid_input'; end if;
 select cv.* into c from public.conversations cv join public.contacts ct on ct.organization_id=cv.organization_id and ct.id=cv.contact_id
 where cv.organization_id=p_org and cv.agent_id=p_agent and ct.external_id=p_contact for update of cv;
 if not found then raise exception 'conversation_not_found'; end if;
 select * into old from public.playground_actions where id=p_request;
 if found then
  if old.organization_id<>p_org or old.conversation_id<>c.id or old.action<>p_action or old.content<>p_content then raise exception 'request_conflict'; end if;
  return jsonb_build_object('state',c.state,'replay',true);
 end if;
 if p_action<>'pause' and exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=c.id and status='pending') then raise exception 'conversation_busy'; end if;
 if p_action='note' and (c.ai_enabled or length(btrim(p_content))=0) then raise exception 'pause_required'; end if;
 if p_action<>'note' then
  update public.conversations set ai_enabled=p_action='resume',state=case when p_action='resume' then 'active' else 'handoff' end,control_version=control_version+1
  where organization_id=p_org and id=c.id returning * into c;
 end if;
 insert into public.playground_actions(id,organization_id,conversation_id,action,content) values(p_request,p_org,c.id,p_action,p_content);
 return jsonb_build_object('state',c.state);
end $function$
;
create function public.whatsapp_handoff(p_org uuid,p_agent uuid,p_contact text,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare contact uuid; c public.conversations; action jsonb;
begin
 if p_org is null or p_agent is null or p_request is null or p_contact is null or p_contact !~ '^\d{7,16}@s\.whatsapp\.net$' then raise exception 'invalid_input'; end if;
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||p_contact,0));
 if exists(select 1 from public.erased_conversations where organization_id=p_org and agent_id=p_agent and contact_hash=encode(sha256(convert_to(p_contact,'UTF8')),'hex'))
 or exists(select 1 from public.erased_requests where organization_id=p_org and agent_id=p_agent and request_hash=encode(sha256(convert_to(p_request::text,'UTF8')),'hex')) then raise exception 'conversation_deleted'; end if;
 insert into public.contacts(organization_id,external_id) values(p_org,p_contact) on conflict(organization_id,external_id) do update set external_id=excluded.external_id returning id into contact;
 insert into public.conversations(organization_id,agent_id,contact_id) values(p_org,p_agent,contact) on conflict(organization_id,agent_id,contact_id) do nothing;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=contact for update;
 action:=public.operations_control(p_org,p_agent,c.id,p_request,'pause','Atendimento assumido pelo WhatsApp do consultório.','whatsapp-clinic');
 select * into c from public.conversations where organization_id=p_org and id=c.id;
 return jsonb_build_object('id',c.id,'ai_enabled',c.ai_enabled,'control_version',c.control_version,'deleting',c.deleting,'replay',coalesce((action->>'replay')::boolean,false));
end $$;
revoke all on function public.whatsapp_handoff(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.whatsapp_handoff(uuid,uuid,text,uuid) to service_role;

create or replace function public.operations_conversations(p_org uuid,p_agent uuid,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(x order by updated_at desc),'[]') from (
 select c.id,c.state,c.ai_enabled,c.deleting,c.memory,c.control_version,ct.external_id,
 (select actor from public.operator_messages where organization_id=p_org and conversation_id=c.id and kind in ('pause','resume') order by created_at desc,id desc limit 1) last_control_actor,
 coalesce(r.created_at,c.created_at) updated_at,r.input,r.reply,r.status,r.error_code,
 (select count(*) from public.agent_runs f where f.organization_id=p_org and f.conversation_id=c.id and f.status='failed' and f.error_code is distinct from 'conversation_interrupted') failures
 from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
 left join lateral(select * from public.agent_runs ar where ar.organization_id=p_org and ar.conversation_id=c.id order by created_at desc,id desc limit 1) r on true
 where c.organization_id=p_org and c.agent_id=p_agent order by updated_at desc,c.id limit 100 offset greatest(0,least(p_offset,10000))) x;
$$;
