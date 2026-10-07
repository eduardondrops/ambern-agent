-- Website identities are capabilities for one conversation, never claims on a phone number.
alter table public.playground_patients add column visitor_conversation_id uuid;
alter table public.playground_patients add constraint patient_visitor_conversation foreign key(organization_id,visitor_conversation_id) references public.conversations(organization_id,id) on delete cascade;
alter table public.playground_patients drop constraint playground_patients_organization_id_phone_key;
create unique index patients_administrative_phone on public.playground_patients(organization_id,phone) where visitor_conversation_id is null;
create unique index patients_visitor_conversation on public.playground_patients(organization_id,visitor_conversation_id) where visitor_conversation_id is not null;
create or replace function public.playground_patient(p_org uuid,p_agent uuid,p_phone text,p_name text default null,p_insurance boolean default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare patient public.playground_patients;
begin
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 if p_phone is null or p_phone !~ '^55[1-9][0-9]{9,10}$' then raise exception 'invalid_phone'; end if;
 if p_name is not null then
  if p_insurance is null then raise exception 'invalid_patient'; end if;
  insert into public.playground_patients(organization_id,name,phone,insurance) values(p_org,p_name,p_phone,p_insurance)
  on conflict(organization_id,phone) where visitor_conversation_id is null do nothing;
 end if;
 select * into patient from public.playground_patients where organization_id=p_org and phone=p_phone and visitor_conversation_id is null;
 if not found then return null; end if;
 return jsonb_build_object('id',patient.id,'name',patient.name,'phone',patient.phone,'insurance',patient.insurance);
end $$;
create function public.website_patient(p_org uuid,p_agent uuid,p_contact text,p_phone text,p_name text default null,p_insurance boolean default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cv uuid; patient public.playground_patients;
begin
 if p_contact is null or p_contact !~ '^site-[0-9a-f-]{36}-[0-9a-f-]{36}$' or p_phone is null or p_phone !~ '^55[1-9][0-9]{9,10}$' then raise exception 'invalid_input'; end if;
 select c.id into cv from public.conversations c join public.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id where c.organization_id=p_org and c.agent_id=p_agent and ct.external_id=p_contact and not c.deleting for update of c;
 if cv is null then raise exception 'conversation_not_found'; end if;
 -- Lookup by an unverified phone deliberately returns nothing, even for a known patient.
 if p_name is null then return null; end if;
 if p_insurance is null then raise exception 'invalid_patient'; end if;
 insert into public.playground_patients(organization_id,name,phone,insurance,visitor_conversation_id) values(p_org,btrim(p_name),p_phone,p_insurance,cv) on conflict(organization_id,visitor_conversation_id) where visitor_conversation_id is not null do nothing;
 select * into patient from public.playground_patients where organization_id=p_org and visitor_conversation_id=cv;
 if patient.phone<>p_phone or patient.name<>btrim(p_name) or patient.insurance<>p_insurance then raise exception 'request_conflict'; end if;
 perform public.conversation_patient_bind(p_org,p_agent,p_contact,patient.id);
 return jsonb_build_object('id',patient.id,'name',patient.name,'phone',patient.phone,'insurance',patient.insurance);
end $$;
revoke all on function public.website_patient(uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.website_patient(uuid,uuid,text,text,text,boolean) to service_role;
create or replace function public.inbox_accept(p_org uuid,p_agent uuid,p_contact text,p_id uuid,p_text text,p_attachment jsonb,p_fingerprint text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare ct uuid; c public.conversations; old public.conversation_inbox; begin
 if p_contact is null or p_contact !~ '^((web|site)-[0-9a-f-]{36}-[0-9a-f-]{36}|[0-9]{7,16}@s\.whatsapp\.net)$' or p_id is null or p_text is null or length(p_text)>4000 or (btrim(p_text)='' and p_attachment is null) or p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'invalid_input'; end if;
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||p_contact,0));
 if exists(select 1 from public.erased_conversations where organization_id=p_org and agent_id=p_agent and contact_hash=encode(sha256(convert_to(p_contact,'UTF8')),'hex')) or exists(select 1 from public.erased_requests where organization_id=p_org and agent_id=p_agent and request_hash=encode(sha256(convert_to(p_id::text,'UTF8')),'hex')) then raise exception 'conversation_deleted'; end if;
 insert into public.contacts(organization_id,external_id) values(p_org,p_contact) on conflict(organization_id,external_id) do update set external_id=excluded.external_id returning id into ct;
 insert into public.conversations(organization_id,agent_id,contact_id) values(p_org,p_agent,ct) on conflict(organization_id,agent_id,contact_id) do nothing;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=ct for update;
 if c.deleting then raise exception 'conversation_deleting'; end if;
 select * into old from public.conversation_inbox where id=p_id;
 if found then
  if old.organization_id<>p_org or old.agent_id<>p_agent or old.conversation_id<>c.id or old.fingerprint<>p_fingerprint then raise exception 'request_conflict'; end if;
  return jsonb_build_object('revision',c.inbound_revision,'replay',true,'ai_enabled',c.ai_enabled);
 end if;
 if (select count(*) from public.conversation_inbox where organization_id=p_org and conversation_id=c.id and status in('queued','processing'))>=20 then raise exception 'inbox_full'; end if;
 insert into public.conversation_inbox(id,organization_id,agent_id,conversation_id,text,attachment,upload_complete,fingerprint) values(p_id,p_org,p_agent,c.id,p_text,p_attachment,p_attachment is null,p_fingerprint);
 update public.conversations set inbound_revision=inbound_revision+1 where organization_id=p_org and id=c.id returning * into c;
 return jsonb_build_object('revision',c.inbound_revision,'replay',false,'ai_enabled',c.ai_enabled);
end $$;
create or replace function public.operations_purge_finish_before_inbox(p_org uuid,p_agent uuid,p_conversation uuid,p_appointments text[],p_patients uuid[]) returns void language plpgsql security invoker set search_path='' as $$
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
 if ct like 'web-%' or ct like 'site-%' then insert into public.erased_conversations values(p_org,p_agent,encode(sha256(convert_to(ct,'UTF8')),'hex')) on conflict do nothing; end if;
end $$;
create or replace function public.client_directory(p_org uuid,p_agent uuid,p_channel text default 'whatsapp',p_offset integer default 0,p_query text default '',p_due boolean default false) returns jsonb language sql security invoker set search_path='' as $$
 with base as (
 select c.id contact_id,cv.id conversation_id,c.external_id,case when c.external_id like '%@s.whatsapp.net' then split_part(c.external_id,'@',1) else visitor.phone end phone,
 coalesce(nullif(cv.memory->>'name',''),patient.name,visitor.name,cp.display_name,'Nome não informado') name,
 cp.photo_path is not null has_photo,cv.state,cv.ai_enabled,cv.created_at first_seen,
 coalesce((select max(t) from(select created_at t from public.agent_runs where organization_id=p_org and conversation_id=cv.id union all select created_at t from public.conversation_inbox where organization_id=p_org and conversation_id=cv.id) h),cv.created_at) last_seen,
 coalesce(cp.recall_enabled,false) recall_enabled,coalesce(cp.recall_months,6) recall_months,cp.last_outreach_at,
 attendance.last_completed,attendance.last_completed+make_interval(months=>coalesce(cp.recall_months,6)) recall_due_at,
 exists(select 1 from public.operational_appointments a where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id and a.payload->>'status'='booked' and (a.payload->>'start')::timestamptz>now()) has_future_booking,
 (select coalesce(jsonb_agg(x.item order by x.start desc),'[]') from(select a.payload||jsonb_build_object('completed_at',at.completed_at) item,(a.payload->>'start')::timestamptz start from public.operational_appointments a left join public.appointment_attendance at on at.organization_id=a.organization_id and at.appointment_id=a.id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id order by start desc limit 10) x) appointments
 from public.contacts c join public.conversations cv on cv.organization_id=c.organization_id and cv.contact_id=c.id
 left join public.playground_patients visitor on visitor.organization_id=cv.organization_id and visitor.visitor_conversation_id=cv.id
 left join public.client_profiles cp on cp.organization_id=cv.organization_id and cp.agent_id=cv.agent_id and cp.contact_id=c.id
 left join lateral(select p.name from public.operational_appointments a join public.playground_patients p on p.organization_id=a.organization_id and p.id=a.patient_id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id order by a.updated_at desc limit 1) patient on true
 left join lateral(select max(at.completed_at) last_completed from public.appointment_attendance at join public.operational_appointments a on a.organization_id=at.organization_id and a.id=at.appointment_id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id) attendance on true
 where cv.organization_id=p_org and cv.agent_id=p_agent and not cv.deleting and (exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=cv.id) or exists(select 1 from public.conversation_inbox where organization_id=p_org and conversation_id=cv.id)) and case when p_channel='playground' then c.external_id like 'web-%' when p_channel='website' then c.external_id like 'site-%' else c.external_id ~ '^[0-9]{7,16}@s\.whatsapp\.net$' end
 ), eligible as(select *,recall_enabled and last_completed is not null and recall_due_at<=now() and not has_future_booking and (last_outreach_at is null or last_outreach_at<last_completed) recall_due from base), filtered as(select * from eligible where (not p_due or recall_due) and (left(p_query,80)='' or name ilike '%'||left(p_query,80)||'%' or phone like '%'||left(p_query,80)||'%'))
 select jsonb_build_object('total',(select count(*) from base),'active_month',(select count(*) from base where last_seen>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),'active_week',(select count(*) from base where last_seen>=now()-interval '7 days'),'new_month',(select count(*) from base where first_seen>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),'due',(select count(*) from eligible where recall_due),'filtered',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(x order by x.last_seen desc,x.contact_id) from(select * from filtered order by last_seen desc,contact_id limit 20 offset greatest(0,least(p_offset,100000))) x),'[]'));
$$;
