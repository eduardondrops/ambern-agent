create function public.agent_begin_v5(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; cv uuid; notes jsonb; begin
 result:=public.agent_begin_v4(p_org,p_agent,p_request,p_contact,p_message);
 select conversation_id into cv from public.agent_runs where organization_id=p_org and id=(result->>'run_id')::uuid;
 select coalesce(jsonb_agg(x.content order by x.created_at),'[]') into notes from (
 select content,created_at from public.operator_messages where organization_id=p_org and conversation_id=cv and kind='note' order by created_at desc limit 3) x;
 return result||jsonb_build_object('operator_notes',notes);
end $$;
create or replace function public.operations_message(p_org uuid,p_agent uuid,p_contact text,p_request uuid,p_content text) returns uuid language plpgsql security invoker set search_path='' as $$
declare cv public.conversations; old public.operator_messages; begin
 if length(p_content)>2000 or p_contact !~ '^web-[0-9a-f-]{36}-[0-9a-f-]{36}$' then raise exception 'invalid_input'; end if;
 select c.* into cv from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=p_contact for update of c;
 if cv.id is null then raise exception 'conversation_not_found'; end if;
 select * into old from public.operator_messages where id=p_request;
 if found then
 if old.organization_id<>p_org or old.conversation_id<>cv.id or old.content<>p_content or old.kind<>'reminder' then raise exception 'request_conflict'; end if;
 return p_request; end if;
 if not cv.ai_enabled then raise exception 'reminder_human_active'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=cv.id and status='pending') then raise exception 'conversation_busy'; end if;
 insert into public.operator_messages(id,organization_id,conversation_id,kind,content,actor) values(p_request,p_org,cv.id,'reminder',p_content,'scheduler');
 return p_request;
end $$;
revoke all on function public.agent_begin_v5(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.agent_begin_v5(uuid,uuid,uuid,text,text) to service_role;
