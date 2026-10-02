-- Internal simulator data only; no lookup of real WhatsApp patients is enabled.
create table public.playground_patients (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 name text not null check(length(btrim(name)) between 2 and 80),
 phone text not null check(phone ~ '^55[1-9][0-9]{9,10}$'),
 insurance boolean not null,
 created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,phone)
);
alter table public.conversations add column control_version integer not null default 0;
create table public.playground_actions (
 id uuid primary key, organization_id uuid not null references public.organizations(id),
 conversation_id uuid not null, action text not null check(action in ('pause','resume','note')),
 content text not null default '' check(length(content)<=2000), created_at timestamptz not null default now(),
 foreign key(organization_id,conversation_id) references public.conversations(organization_id,id)
);
create index playground_actions_conversation on public.playground_actions(organization_id,conversation_id,created_at);
do $$ declare t text; begin
 foreach t in array array['playground_patients','playground_actions'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using (organization_id in (select organization_id from public.memberships where user_id=(select auth.uid())))',t);
 end loop;
end $$;
create function public.playground_patient(p_org uuid,p_agent uuid,p_phone text,p_name text default null,p_insurance boolean default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare patient public.playground_patients;
begin
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 if p_phone is null or p_phone !~ '^55[1-9][0-9]{9,10}$' then raise exception 'invalid_phone'; end if;
 if p_name is not null then
  if p_insurance is null then raise exception 'invalid_patient'; end if;
  insert into public.playground_patients(organization_id,name,phone,insurance) values(p_org,p_name,p_phone,p_insurance)
  on conflict(organization_id,phone) do nothing;
 end if;
 select * into patient from public.playground_patients where organization_id=p_org and phone=p_phone;
 if not found then return null; end if;
 return jsonb_build_object('id',patient.id,'name',patient.name,'phone',patient.phone,'insurance',patient.insurance);
end $$;
create function public.agent_begin_v4(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; version integer;
begin
 result:=public.agent_begin_v3(p_org,p_agent,p_request,p_contact,p_message);
 select c.control_version into version from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
 where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=p_contact;
 return result||jsonb_build_object('control_version',version);
end $$;
create function public.playground_control(p_org uuid,p_agent uuid,p_contact text,p_request uuid,p_action text,p_content text default '')
returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=c.id and status='pending') then raise exception 'conversation_busy'; end if;
 if p_action='note' and (c.ai_enabled or length(btrim(p_content))=0) then raise exception 'pause_required'; end if;
 if p_action<>'note' then
  update public.conversations set ai_enabled=p_action='resume',state=case when p_action='resume' then 'active' else 'handoff' end,control_version=control_version+1
  where organization_id=p_org and id=c.id returning * into c;
 end if;
 insert into public.playground_actions(id,organization_id,conversation_id,action,content) values(p_request,p_org,c.id,p_action,p_content);
 return jsonb_build_object('state',c.state);
end $$;
revoke all on function public.playground_patient(uuid,uuid,text,text,boolean),public.agent_begin_v4(uuid,uuid,uuid,text,text),public.playground_control(uuid,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.playground_patient(uuid,uuid,text,text,boolean),public.agent_begin_v4(uuid,uuid,uuid,text,text),public.playground_control(uuid,uuid,text,uuid,text,text) to service_role;
