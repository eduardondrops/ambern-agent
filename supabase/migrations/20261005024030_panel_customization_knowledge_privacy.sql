-- Files remain tenant-scoped text. No public bucket or client service credentials.
create table public.clinic_knowledge_documents(
 organization_id uuid not null references public.organizations(id),agent_id uuid not null,id uuid not null,name text not null check(length(name) between 1 and 150),content text not null check(length(content) between 10 and 200000),created_at timestamptz not null default now(),
 primary key(organization_id,agent_id,id),foreign key(organization_id,agent_id) references public.agents(organization_id,id)
);
create table public.clinic_knowledge_chunks(
 organization_id uuid not null,agent_id uuid not null,document_id uuid not null,position integer not null,content text not null check(length(content) between 1 and 1000),
 fts tsvector generated always as (to_tsvector('portuguese'::regconfig,content)) stored,
 primary key(organization_id,agent_id,document_id,position),foreign key(organization_id,agent_id,document_id) references public.clinic_knowledge_documents(organization_id,agent_id,id) on delete cascade
);
create index clinic_knowledge_fts on public.clinic_knowledge_chunks using gin(fts);
-- Digests prevent stale web tabs and replay of erased request IDs; new WhatsApp messages remain allowed.
create table public.erased_conversations(organization_id uuid not null references public.organizations(id),agent_id uuid not null,contact_hash text not null check(contact_hash ~ '^[a-f0-9]{64}$'),primary key(organization_id,agent_id,contact_hash),foreign key(organization_id,agent_id) references public.agents(organization_id,id));
create table public.erased_requests(organization_id uuid not null references public.organizations(id),agent_id uuid not null,request_hash text not null,primary key(organization_id,agent_id,request_hash),foreign key(organization_id,agent_id) references public.agents(organization_id,id));
alter table public.conversations add column deleting boolean not null default false;
do $$ declare t text; begin
 foreach t in array array['clinic_knowledge_documents','clinic_knowledge_chunks','erased_conversations','erased_requests'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 if t not in ('erased_conversations','erased_requests') then
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using (organization_id in (select organization_id from public.memberships where user_id=(select auth.uid())))',t);
 end if;
 end loop;
end $$;
create function public.clinic_knowledge_save(p_org uuid,p_agent uuid,p_document jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||'knowledge',0));
 if (select count(*) from public.clinic_knowledge_documents where organization_id=p_org and agent_id=p_agent)>=30 and not exists(select 1 from public.clinic_knowledge_documents where organization_id=p_org and agent_id=p_agent and id=(p_document->>'id')::uuid) then raise exception 'knowledge_capacity'; end if;
 insert into public.clinic_knowledge_documents(organization_id,agent_id,id,name,content) values(p_org,p_agent,(p_document->>'id')::uuid,p_document->>'name',p_document->>'text') on conflict(organization_id,agent_id,id) do update set name=excluded.name,content=excluded.content,created_at=now();
 delete from public.clinic_knowledge_chunks where organization_id=p_org and agent_id=p_agent and document_id=(p_document->>'id')::uuid;
 insert into public.clinic_knowledge_chunks(organization_id,agent_id,document_id,position,content) select p_org,p_agent,(p_document->>'id')::uuid,n::integer,v#>>'{}' from jsonb_array_elements(p_document->'chunks') with ordinality as chunk(v,n);
end $$;
create function public.clinic_knowledge_remove(p_org uuid,p_agent uuid,p_id uuid) returns void language sql security invoker set search_path='' as $$ delete from public.clinic_knowledge_documents where organization_id=p_org and agent_id=p_agent and id=p_id; $$;
create function public.clinic_knowledge_search(p_org uuid,p_agent uuid,p_query text) returns jsonb language sql security invoker set search_path='' as $$
 with q as (select to_tsquery('portuguese'::regconfig,string_agg(quote_literal(v)||':*',' | ')) query from unnest(tsvector_to_array(to_tsvector('portuguese'::regconfig,left(p_query,500)))) v), matches as (
 select d.name,left(c.content,800) content,ts_rank_cd(c.fts,q.query) rank from public.clinic_knowledge_chunks c join public.clinic_knowledge_documents d on d.organization_id=c.organization_id and d.agent_id=c.agent_id and d.id=c.document_id cross join q where c.organization_id=p_org and c.agent_id=p_agent and c.fts@@q.query order by rank desc,c.document_id,c.position limit 3)
 select coalesce(jsonb_agg(jsonb_build_object('name',name,'content',content) order by rank desc),'[]') from matches;
$$;
create function public.operations_purge_preview(p_org uuid,p_agent uuid,p_conversation uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.conversations; ct text; result jsonb; begin
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation;
 if not found then raise exception 'conversation_not_found'; end if;
 select external_id into ct from public.contacts where organization_id=p_org and id=c.contact_id;
 select jsonb_build_object('contact',ct,'runs',count(*),'requests',coalesce(jsonb_agg(request_id order by request_id),'[]'),'last',max(created_at),'controls',(select count(*) from public.operator_messages where organization_id=p_org and conversation_id=c.id)+(select count(*) from public.playground_actions where organization_id=p_org and conversation_id=c.id),'version',c.control_version) into result from public.agent_runs where organization_id=p_org and conversation_id=c.id;
 return result||jsonb_build_object('stamp',md5(result::text),'deleting',c.deleting);
end $$;
create function public.operations_purge_prepare(p_org uuid,p_agent uuid,p_conversation uuid,p_stamp text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.conversations; result jsonb; lock_contact text; begin
 select ct.external_id into lock_contact from public.contacts ct join public.conversations cv on cv.organization_id=ct.organization_id and cv.contact_id=ct.id where cv.organization_id=p_org and cv.agent_id=p_agent and cv.id=p_conversation;
 if lock_contact is not null then perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||lock_contact,0)); end if;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation for update;
 if not found then raise exception 'conversation_not_found'; end if;
 -- Pending writes/remote calls must settle before erasure; no blind cancellation of a run.
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=c.id and status='pending') then raise exception 'conversation_busy'; end if;
 result:=public.operations_purge_preview(p_org,p_agent,p_conversation);
 if result->>'stamp'<>p_stamp then raise exception 'deletion_preview_changed'; end if;
 update public.conversations set deleting=true,ai_enabled=false where organization_id=p_org and id=c.id;
 return result;
end $$;
create function public.operations_purge_finish(p_org uuid,p_agent uuid,p_conversation uuid,p_appointments text[],p_patients uuid[]) returns void language plpgsql security invoker set search_path='' as $$
declare c public.conversations; ct text; lock_contact text; begin
 select ct.external_id into lock_contact from public.contacts ct join public.conversations cv on cv.organization_id=ct.organization_id and cv.contact_id=ct.id where cv.organization_id=p_org and cv.agent_id=p_agent and cv.id=p_conversation;
 if lock_contact is not null then perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||lock_contact,0)); end if;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation for update;
 if not found then return; end if;
 if not c.deleting then raise exception 'deletion_not_prepared'; end if;
 select external_id into ct from public.contacts where organization_id=p_org and id=c.contact_id;
 -- Delete only appointment records owned by this conversation/contact.
 if exists(select 1 from public.operational_appointments where organization_id=p_org and id=any(p_appointments) and (agent_id<>p_agent or payload->>'contact'<>ct)) then raise exception 'deletion_scope_conflict'; end if;
 delete from public.operational_events where organization_id=p_org and appointment_id in(select id from public.operational_appointments where organization_id=p_org and agent_id=p_agent and (id=any(p_appointments) or conversation_id=c.id));
 delete from public.operational_appointments where organization_id=p_org and agent_id=p_agent and (id=any(p_appointments) or conversation_id=c.id);
 delete from public.messages where organization_id=p_org and conversation_id=c.id;
 insert into public.erased_requests select p_org,p_agent,encode(sha256(convert_to(request_id::text,'UTF8')),'hex') from public.agent_runs where organization_id=p_org and conversation_id=c.id on conflict do nothing;
 delete from public.agent_runs where organization_id=p_org and conversation_id=c.id;
 delete from public.playground_actions where organization_id=p_org and conversation_id=c.id;
 delete from public.operator_messages where organization_id=p_org and conversation_id=c.id;
 delete from public.conversations where organization_id=p_org and id=c.id;
 delete from public.contacts where organization_id=p_org and id=c.contact_id and not exists(select 1 from public.conversations where organization_id=p_org and contact_id=c.contact_id);
 delete from public.playground_patients p where p.organization_id=p_org and p.id=any(p_patients) and not exists(select 1 from public.operational_appointments a where a.organization_id=p_org and a.patient_id=p.id);
 if ct like 'web-%' then insert into public.erased_conversations values(p_org,p_agent,encode(sha256(convert_to(ct,'UTF8')),'hex')) on conflict do nothing; end if;
end $$;
create or replace function public.agent_begin(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 insert into public.agent_runs(organization_id,conversation_id,request_id,input) values(p_org,v_conv.id,p_request,p_message) returning * into v_run;
 insert into public.messages(organization_id,conversation_id,run_id,role,content) values(p_org,v_conv.id,v_run.id,'user',p_message);
 return jsonb_build_object('status','pending','run_id',v_run.id,'ai_enabled',v_conv.ai_enabled,'facts',v_facts,'history',v_history);
end $$;
create or replace function public.operations_control(p_org uuid,p_agent uuid,p_conversation uuid,p_request uuid,p_action text,p_content text,p_actor text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.conversations; old public.operator_messages; begin
 if p_action not in ('pause','resume','note') or p_content is null or length(p_content)>2000 or p_actor is null or length(p_actor)>200 then raise exception 'invalid_input'; end if;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation for update;
 if not found then raise exception 'conversation_not_found'; end if;
 if c.deleting then raise exception 'conversation_deleting'; end if;
 select * into old from public.operator_messages where id=p_request;
 if found then
 if old.organization_id<>p_org or old.conversation_id<>c.id or old.kind<>p_action or old.content<>p_content or old.actor<>p_actor then raise exception 'request_conflict'; end if;
 return jsonb_build_object('state',c.state,'replay',true); end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=c.id and status='pending') then raise exception 'conversation_busy'; end if;
 if p_action='note' and (c.ai_enabled or length(btrim(p_content))=0) then raise exception 'pause_required'; end if;
 if p_action<>'note' then update public.conversations set ai_enabled=p_action='resume',state=case when p_action='resume' then 'active' else 'handoff' end,control_version=control_version+1 where organization_id=p_org and id=c.id returning * into c; end if;
 insert into public.operator_messages(id,organization_id,conversation_id,kind,content,actor) values(p_request,p_org,c.id,p_action,p_content,p_actor);
 return jsonb_build_object('state',c.state);
end $$;
revoke all on function public.clinic_knowledge_save(uuid,uuid,jsonb),public.clinic_knowledge_remove(uuid,uuid,uuid),public.clinic_knowledge_search(uuid,uuid,text),public.operations_purge_preview(uuid,uuid,uuid),public.operations_purge_prepare(uuid,uuid,uuid,text),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) from public,anon,authenticated;
grant execute on function public.clinic_knowledge_save(uuid,uuid,jsonb),public.clinic_knowledge_remove(uuid,uuid,uuid),public.clinic_knowledge_search(uuid,uuid,text),public.operations_purge_preview(uuid,uuid,uuid),public.operations_purge_prepare(uuid,uuid,uuid,text),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) to service_role;
create or replace function public.operations_conversations(p_org uuid,p_agent uuid,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(x order by updated_at desc),'[]') from (
 select c.id,c.state,c.ai_enabled,c.deleting,c.memory,c.control_version,ct.external_id,
 coalesce(r.created_at,c.created_at) updated_at,r.input,r.reply,r.status,r.error_code,
 (select count(*) from public.agent_runs f where f.organization_id=p_org and f.conversation_id=c.id and f.status='failed') failures
 from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
 left join lateral(select * from public.agent_runs ar where ar.organization_id=p_org and ar.conversation_id=c.id order by created_at desc,id desc limit 1) r on true
 where c.organization_id=p_org and c.agent_id=p_agent order by updated_at desc,c.id limit 100 offset greatest(0,least(p_offset,10000))) x;
$$;
