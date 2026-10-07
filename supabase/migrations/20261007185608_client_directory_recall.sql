create table public.client_profiles(
 organization_id uuid not null references public.organizations(id),agent_id uuid not null,contact_id uuid not null,
 display_name text check(length(display_name)<=100),photo_path text,photo_checked_at timestamptz,
 recall_enabled boolean not null default false,recall_months integer not null default 6 check(recall_months between 1 and 24),last_outreach_at timestamptz,
 primary key(organization_id,agent_id,contact_id),
 foreign key(organization_id,agent_id) references public.agents(organization_id,id),
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id) on delete cascade
);
create table public.appointment_attendance(
 organization_id uuid not null references public.organizations(id),agent_id uuid not null,appointment_id text not null,
 completed_at timestamptz not null,actor text not null check(length(actor)<=200),request_id uuid not null,
 primary key(organization_id,appointment_id),
 foreign key(organization_id,agent_id) references public.agents(organization_id,id),
 foreign key(organization_id,appointment_id) references public.operational_appointments(organization_id,id) on delete cascade
);
do $$ declare t text; begin foreach t in array array['client_profiles','appointment_attendance'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using(organization_id in(select organization_id from public.memberships where user_id=(select auth.uid())))',t);
 end loop; end $$;
create function public.contact_profile(p_org uuid,p_agent uuid,p_contact text,p_name text) returns void language plpgsql security invoker set search_path='' as $$
declare ct uuid; begin
 if p_name is null or length(p_name)>100 then return; end if;
 select c.id into ct from public.contacts c join public.conversations cv on cv.organization_id=c.organization_id and cv.contact_id=c.id where cv.organization_id=p_org and cv.agent_id=p_agent and c.external_id=p_contact and not cv.deleting;
 if ct is null then return; end if;
 insert into public.client_profiles(organization_id,agent_id,contact_id,display_name) values(p_org,p_agent,ct,nullif(btrim(p_name),'')) on conflict(organization_id,agent_id,contact_id) do update set display_name=coalesce(excluded.display_name,client_profiles.display_name);
end $$;
create function public.client_directory(p_org uuid,p_agent uuid,p_channel text default 'whatsapp',p_offset integer default 0,p_query text default '',p_due boolean default false) returns jsonb language sql security invoker set search_path='' as $$
 with base as (
 select c.id contact_id,cv.id conversation_id,c.external_id,case when c.external_id like '%@s.whatsapp.net' then split_part(c.external_id,'@',1) else null end phone,
 coalesce(nullif(cv.memory->>'name',''),patient.name,cp.display_name,'Nome não informado') name,
 cp.photo_path is not null has_photo,cv.state,cv.ai_enabled,cv.created_at first_seen,
 coalesce((select max(t) from(select created_at t from public.agent_runs where organization_id=p_org and conversation_id=cv.id union all select created_at t from public.conversation_inbox where organization_id=p_org and conversation_id=cv.id) h),cv.created_at) last_seen,
 coalesce(cp.recall_enabled,false) recall_enabled,coalesce(cp.recall_months,6) recall_months,cp.last_outreach_at,
 attendance.last_completed,attendance.last_completed+make_interval(months=>coalesce(cp.recall_months,6)) recall_due_at,
 exists(select 1 from public.operational_appointments a where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id and a.payload->>'status'='booked' and (a.payload->>'start')::timestamptz>now()) has_future_booking,
 (select coalesce(jsonb_agg(x.item order by x.start desc),'[]') from(select a.payload||jsonb_build_object('completed_at',at.completed_at) item,(a.payload->>'start')::timestamptz start from public.operational_appointments a left join public.appointment_attendance at on at.organization_id=a.organization_id and at.appointment_id=a.id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id order by start desc limit 10) x) appointments
 from public.contacts c join public.conversations cv on cv.organization_id=c.organization_id and cv.contact_id=c.id
 left join public.client_profiles cp on cp.organization_id=cv.organization_id and cp.agent_id=cv.agent_id and cp.contact_id=c.id
 left join lateral(select p.name from public.operational_appointments a join public.playground_patients p on p.organization_id=a.organization_id and p.id=a.patient_id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id order by a.updated_at desc limit 1) patient on true
 left join lateral(select max(at.completed_at) last_completed from public.appointment_attendance at join public.operational_appointments a on a.organization_id=at.organization_id and a.id=at.appointment_id where a.organization_id=p_org and a.agent_id=p_agent and a.conversation_id=cv.id) attendance on true
 where cv.organization_id=p_org and cv.agent_id=p_agent and not cv.deleting and (exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=cv.id) or exists(select 1 from public.conversation_inbox where organization_id=p_org and conversation_id=cv.id)) and case when p_channel='playground' then c.external_id like 'web-%' else c.external_id ~ '^[0-9]{7,16}@s\.whatsapp\.net$' end
 ), eligible as(select *,recall_enabled and last_completed is not null and recall_due_at<=now() and not has_future_booking and (last_outreach_at is null or last_outreach_at<last_completed) recall_due from base), filtered as(select * from eligible where (not p_due or recall_due) and (left(p_query,80)='' or name ilike '%'||left(p_query,80)||'%' or phone like '%'||left(p_query,80)||'%'))
 select jsonb_build_object('total',(select count(*) from base),'active_month',(select count(*) from base where last_seen>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),'active_week',(select count(*) from base where last_seen>=now()-interval '7 days'),'new_month',(select count(*) from base where first_seen>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),'due',(select count(*) from eligible where recall_due),'filtered',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(x order by x.last_seen desc,x.contact_id) from(select * from filtered order by last_seen desc,contact_id limit 20 offset greatest(0,least(p_offset,100000))) x),'[]'));
$$;
create function public.client_recall(p_org uuid,p_agent uuid,p_contact uuid,p_enabled boolean,p_months integer,p_contacted boolean default false) returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_months is null or p_months not between 1 and 24 or p_enabled is null or p_contacted is null then raise exception 'invalid_input'; end if;
 if not exists(select 1 from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=p_contact and not deleting) then raise exception 'conversation_not_found'; end if;
 insert into public.client_profiles(organization_id,agent_id,contact_id,recall_enabled,recall_months,last_outreach_at) values(p_org,p_agent,p_contact,p_enabled,p_months,case when p_contacted then now() else null end) on conflict(organization_id,agent_id,contact_id) do update set recall_enabled=excluded.recall_enabled,recall_months=excluded.recall_months,last_outreach_at=case when p_contacted then now() else client_profiles.last_outreach_at end;
end $$;
create function public.appointment_complete(p_org uuid,p_agent uuid,p_id text,p_request uuid,p_actor text) returns void language plpgsql security invoker set search_path='' as $$
declare a public.operational_appointments; begin
 select * into a from public.operational_appointments where organization_id=p_org and agent_id=p_agent and id=p_id for update;
 if not found or a.payload->>'status'<>'booked' or (a.payload->>'end')::timestamptz>now() then raise exception 'appointment_not_available'; end if;
 insert into public.appointment_attendance(organization_id,agent_id,appointment_id,completed_at,actor,request_id) values(p_org,p_agent,p_id,(a.payload->>'end')::timestamptz,p_actor,p_request) on conflict(organization_id,appointment_id) do nothing;
end $$;
-- Refuse deletion until private profile images have been removed through Storage API.
alter function public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) rename to operations_purge_finish_with_inbox;
create function public.operations_purge_finish(p_org uuid,p_agent uuid,p_conversation uuid,p_appointments text[],p_patients uuid[]) returns void language plpgsql security invoker set search_path='' as $$
declare ct uuid; begin
 select contact_id into ct from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation and deleting;
 if ct is not null then
  if exists(select 1 from public.client_profiles where organization_id=p_org and agent_id=p_agent and contact_id=ct and photo_path is not null) then raise exception 'deletion_incomplete'; end if;
  delete from public.client_profiles where organization_id=p_org and agent_id=p_agent and contact_id=ct;
 end if;
 perform public.operations_purge_finish_with_inbox(p_org,p_agent,p_conversation,p_appointments,p_patients);
end $$;
revoke all on function public.contact_profile(uuid,uuid,text,text),public.client_directory(uuid,uuid,text,integer,text,boolean),public.client_recall(uuid,uuid,uuid,boolean,integer,boolean),public.appointment_complete(uuid,uuid,text,uuid,text),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) from public,anon,authenticated;
grant execute on function public.contact_profile(uuid,uuid,text,text),public.client_directory(uuid,uuid,text,integer,text,boolean),public.client_recall(uuid,uuid,uuid,boolean,integer,boolean),public.appointment_complete(uuid,uuid,text,uuid,text),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) to service_role;

create function public.client_photo_save(p_org uuid,p_agent uuid,p_contact text,p_path text) returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.conversations; begin
 select cv.* into c from public.conversations cv join public.contacts ct on ct.organization_id=cv.organization_id and ct.id=cv.contact_id where cv.organization_id=p_org and cv.agent_id=p_agent and ct.external_id=p_contact for update of cv;
 if not found or c.deleting then return false; end if;
 if p_path not like p_org::text||'/'||p_agent::text||'/profiles/%' then raise exception 'invalid_input'; end if;
 update public.client_profiles set photo_path=p_path where organization_id=p_org and agent_id=p_agent and contact_id=c.contact_id;return found;
end $$;
revoke all on function public.client_photo_save(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.client_photo_save(uuid,uuid,text,text) to service_role;
