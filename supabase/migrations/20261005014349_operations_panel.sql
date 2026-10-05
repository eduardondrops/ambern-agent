create table public.operational_appointments(
 organization_id uuid not null references public.organizations(id), id text not null,
 agent_id uuid not null, patient_id uuid not null, conversation_id uuid,
 payload jsonb not null, updated_at timestamptz not null default now(),
 primary key(organization_id,id),
 foreign key(organization_id,agent_id) references public.agents(organization_id,id),
 foreign key(organization_id,patient_id) references public.playground_patients(organization_id,id),
 foreign key(organization_id,conversation_id) references public.conversations(organization_id,id)
);
create table public.operational_events(
 organization_id uuid not null references public.organizations(id), id uuid not null,
 appointment_id text not null, kind text not null check(kind in ('create','move','reason','cancel')),
 created_at timestamptz not null default now(), primary key(organization_id,id),
 foreign key(organization_id,appointment_id) references public.operational_appointments(organization_id,id)
);
create table public.operator_messages(
 id uuid primary key, organization_id uuid not null references public.organizations(id),conversation_id uuid not null,
 kind text not null check(kind in ('pause','resume','note','reminder')),content text not null check(length(content)<=2000),
 actor text not null, delivery text not null default 'simulated' check(delivery in ('simulated','sent','uncertain')),
 created_at timestamptz not null default now(), foreign key(organization_id,conversation_id) references public.conversations(organization_id,id)
);
create index operator_messages_history on public.operator_messages(organization_id,conversation_id,created_at desc);
create index operational_appointments_agent on public.operational_appointments(organization_id,agent_id,updated_at desc);
do $$ declare t text; begin
 foreach t in array array['operational_appointments','operational_events','operator_messages'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using (organization_id in (select organization_id from public.memberships where user_id=(select auth.uid())))',t);
 end loop;
end $$;
create function public.operational_record(p_org uuid,p_agent uuid,p_event jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare a jsonb:=p_event->'appointment'; v_conv uuid; begin
 if p_event->>'kind' not in ('create','move','reason','cancel') or length(a->>'id')>200 or not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'invalid_input'; end if;
 select c.id into v_conv from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=a->>'contact';
 insert into public.operational_appointments(organization_id,id,agent_id,patient_id,conversation_id,payload,updated_at)
 values(p_org,a->>'id',p_agent,(a->>'patient_id')::uuid,v_conv,a,to_timestamp((a->>'updated')::double precision/1000))
 on conflict(organization_id,id) do update set payload=excluded.payload,updated_at=excluded.updated_at,conversation_id=excluded.conversation_id
 where public.operational_appointments.agent_id=p_agent and public.operational_appointments.updated_at<=excluded.updated_at;
 insert into public.operational_events(organization_id,id,appointment_id,kind,created_at) values(p_org,(p_event->>'id')::uuid,a->>'id',p_event->>'kind',to_timestamp((p_event->>'at')::double precision/1000)) on conflict do nothing;
end $$;
create function public.operations_conversations(p_org uuid,p_agent uuid,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(x order by updated_at desc),'[]') from (
 select c.id,c.state,c.ai_enabled,c.memory,c.control_version,ct.external_id,
 coalesce(r.created_at,c.created_at) updated_at,r.input,r.reply,r.status,r.error_code,
 (select count(*) from public.agent_runs f where f.organization_id=p_org and f.conversation_id=c.id and f.status='failed') failures
 from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
 left join lateral(select * from public.agent_runs ar where ar.organization_id=p_org and ar.conversation_id=c.id order by created_at desc,id desc limit 1) r on true
 where c.organization_id=p_org and c.agent_id=p_agent order by updated_at desc,c.id limit 100 offset greatest(0,least(p_offset,10000))) x;
$$;
create function public.operations_control(p_org uuid,p_agent uuid,p_conversation uuid,p_request uuid,p_action text,p_content text,p_actor text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.conversations; old public.operator_messages; begin
 if p_action not in ('pause','resume','note') or p_content is null or length(p_content)>2000 or p_actor is null or length(p_actor)>200 then raise exception 'invalid_input'; end if;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation for update;
 if not found then raise exception 'conversation_not_found'; end if;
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
create function public.operations_message(p_org uuid,p_agent uuid,p_contact text,p_request uuid,p_content text) returns uuid language plpgsql security invoker set search_path='' as $$
declare cv uuid; old public.operator_messages; begin
 if length(p_content)>2000 or p_contact !~ '^web-[0-9a-f-]{36}-[0-9a-f-]{36}$' then raise exception 'invalid_input'; end if;
 select c.id into cv from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=p_contact;
 if cv is null then raise exception 'conversation_not_found'; end if;
 select * into old from public.operator_messages where id=p_request;
 if found and (old.organization_id<>p_org or old.conversation_id<>cv or old.content<>p_content or old.kind<>'reminder') then raise exception 'request_conflict'; end if;
 insert into public.operator_messages(id,organization_id,conversation_id,kind,content,actor) values(p_request,p_org,cv,'reminder',p_content,'scheduler') on conflict do nothing;
 return p_request;
end $$;
revoke all on function public.operational_record(uuid,uuid,jsonb),public.operations_conversations(uuid,uuid,integer),public.operations_control(uuid,uuid,uuid,uuid,text,text,text),public.operations_message(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.operational_record(uuid,uuid,jsonb),public.operations_conversations(uuid,uuid,integer),public.operations_control(uuid,uuid,uuid,uuid,text,text,text),public.operations_message(uuid,uuid,text,uuid,text) to service_role;
