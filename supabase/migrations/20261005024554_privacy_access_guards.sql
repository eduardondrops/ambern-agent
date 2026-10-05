-- Explicit service-only policies document the intentional lack of client access.
create policy backend_only on public.erased_conversations for all to service_role using(true) with check(true);
create policy backend_only on public.erased_requests for all to service_role using(true) with check(true);
-- A patient may be shared by multiple conversations/agents in the same organization.
create table public.conversation_patients(organization_id uuid not null,conversation_id uuid not null,patient_id uuid not null,primary key(organization_id,conversation_id,patient_id),foreign key(organization_id,conversation_id) references public.conversations(organization_id,id) on delete cascade,foreign key(organization_id,patient_id) references public.playground_patients(organization_id,id));
create index conversation_patients_patient on public.conversation_patients(organization_id,patient_id);
alter table public.conversation_patients enable row level security;
revoke all on public.conversation_patients from public,anon,authenticated;
grant all on public.conversation_patients to service_role;
grant select on public.conversation_patients to authenticated;
create policy tenant_read on public.conversation_patients for select to authenticated using(organization_id in (select organization_id from public.memberships where user_id=(select auth.uid())));
insert into public.conversation_patients select distinct organization_id,conversation_id,patient_id from public.operational_appointments where conversation_id is not null on conflict do nothing;
create function public.conversation_patient_bind(p_org uuid,p_agent uuid,p_contact text,p_patient uuid) returns void language plpgsql security invoker set search_path='' as $$
declare cv uuid; begin
 select c.id into cv from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=p_contact and not c.deleting;
 if cv is null then raise exception 'conversation_not_found'; end if;
 insert into public.conversation_patients values(p_org,cv,p_patient) on conflict do nothing;
end $$;
revoke all on function public.conversation_patient_bind(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.conversation_patient_bind(uuid,uuid,text,uuid) to service_role;
create or replace function public.operations_purge_finish(p_org uuid,p_agent uuid,p_conversation uuid,p_appointments text[],p_patients uuid[]) returns void language plpgsql security invoker set search_path='' as $$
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
 delete from public.playground_patients p where p.organization_id=p_org and p.id=any(p_patients) and not exists(select 1 from public.operational_appointments a where a.organization_id=p_org and a.patient_id=p.id) and not exists(select 1 from public.conversation_patients cp where cp.organization_id=p_org and cp.patient_id=p.id);
 if ct like 'web-%' then insert into public.erased_conversations values(p_org,p_agent,encode(sha256(convert_to(ct,'UTF8')),'hex')) on conflict do nothing; end if;
end $$;
