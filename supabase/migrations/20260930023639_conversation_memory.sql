-- Additive migration: previous Worker versions can continue using the v1 RPCs.
alter table public.conversations add column memory jsonb not null default '{}'::jsonb check (jsonb_typeof(memory)='object');
alter table public.conversations add column memory_updated_at timestamptz;

create function public.agent_begin_v2(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; snapshot jsonb;
begin
 result:=public.agent_begin(p_org,p_agent,p_request,p_contact,p_message);
 select c.memory into snapshot from public.agent_runs r join public.conversations c
 on c.organization_id=r.organization_id and c.id=r.conversation_id
 where r.organization_id=p_org and r.id=(result->>'run_id')::uuid;
 return result||jsonb_build_object('memory',coalesce(snapshot,'{}'::jsonb));
end $$;

create function public.agent_finish_v2(p_org uuid,p_run uuid,p_reply text,p_state text,p_model text,p_usage jsonb,p_memory jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare current_run public.agent_runs; field text; max_length integer;
begin
 if p_memory is null or jsonb_typeof(p_memory)<>'object' or
 (p_memory-array['name','specialty','preference','collecting'])<>'{}'::jsonb then raise exception 'invalid_memory'; end if;
 foreach field in array array['name','specialty','preference'] loop
  max_length:=case field when 'name' then 80 when 'specialty' then 100 else 120 end;
  if p_memory ? field and (jsonb_typeof(p_memory->field)<>'string' or length(p_memory->>field) not between 1 and max_length) then raise exception 'invalid_memory'; end if;
 end loop;
 if p_memory ? 'collecting' and jsonb_typeof(p_memory->'collecting')<>'boolean' then raise exception 'invalid_memory'; end if;
 select * into current_run from public.agent_runs where organization_id=p_org and id=p_run for update;
 if not found then raise exception 'run_not_found'; end if;
 if current_run.status='completed' then return; end if;
 if current_run.status<>'pending' then raise exception 'run_not_pending'; end if;
 -- Completion, assistant message and memory commit together or all roll back.
 perform public.agent_finish(p_org,p_run,p_reply,p_state,p_model,p_usage);
 update public.conversations set memory=p_memory,memory_updated_at=now()
 where organization_id=p_org and id=current_run.conversation_id and memory is distinct from p_memory;
end $$;

revoke all on function public.agent_begin_v2(uuid,uuid,uuid,text,text), public.agent_finish_v2(uuid,uuid,text,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.agent_begin_v2(uuid,uuid,uuid,text,text), public.agent_finish_v2(uuid,uuid,text,text,text,jsonb,jsonb) to service_role;
