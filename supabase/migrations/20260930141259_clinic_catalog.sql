-- Organization-owned catalog. No appointment availability is represented here.
create table public.clinic_profiles (
 organization_id uuid primary key references public.organizations(id),
 name text not null check(length(btrim(name)) between 1 and 120),
 demo boolean not null default true,
 timezone text not null default 'America/Sao_Paulo' check(length(timezone) between 1 and 100),
 booking_policy text not null check(length(btrim(booking_policy)) between 1 and 800),
 cancellation_policy text not null check(length(btrim(cancellation_policy)) between 1 and 800),
 created_at timestamptz not null default now()
);
create table public.specialties (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(length(btrim(name)) between 1 and 100), active boolean not null default true,
 unique(organization_id,id), unique(organization_id,name)
);
create table public.providers (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(length(btrim(name)) between 1 and 120), active boolean not null default true,
 unique(organization_id,id), unique(organization_id,name)
);
create table public.services (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 specialty_id uuid not null, name text not null check(length(btrim(name)) between 1 and 120),
 duration_minutes integer not null check(duration_minutes between 5 and 480), active boolean not null default true,
 unique(organization_id,id), unique(organization_id,name),
 foreign key(organization_id,specialty_id) references public.specialties(organization_id,id)
);
create index services_specialty on public.services(organization_id,specialty_id);
create table public.provider_services (
 organization_id uuid not null references public.organizations(id), provider_id uuid not null, service_id uuid not null,
 primary key(organization_id,provider_id,service_id),
 foreign key(organization_id,provider_id) references public.providers(organization_id,id),
 foreign key(organization_id,service_id) references public.services(organization_id,id)
);
create index provider_services_service on public.provider_services(organization_id,service_id);
-- One opening interval per ISO weekday in this first catalog version.
create table public.business_hours (
 organization_id uuid not null references public.organizations(id), weekday integer not null check(weekday between 1 and 7),
 opens_at time not null, closes_at time not null, primary key(organization_id,weekday), check(opens_at<closes_at)
);
do $$ declare t text; begin
 foreach t in array array['clinic_profiles','specialties','providers','services','provider_services','business_hours'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using (organization_id in (select organization_id from public.memberships where user_id=(select auth.uid())))',t);
 end loop;
end $$;

-- All joins include the organization. Inactive entities never enter the snapshot.
create function public.get_clinic_catalog(p_org uuid,p_agent uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 select jsonb_build_object('name',c.name,'demo',c.demo,'timezone',c.timezone,
 'booking_policy',c.booking_policy,'cancellation_policy',c.cancellation_policy,
 'specialties',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) order by s.name) from public.specialties s where s.organization_id=p_org and s.active),'[]'::jsonb),
 'services',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'specialty_id',s.specialty_id,'duration_minutes',s.duration_minutes) order by s.name) from public.services s join public.specialties sp on sp.organization_id=s.organization_id and sp.id=s.specialty_id where s.organization_id=p_org and s.active and sp.active),'[]'::jsonb),
 'providers',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'service_ids',(
 select coalesce(jsonb_agg(ps.service_id order by ps.service_id),'[]'::jsonb) from public.provider_services ps
 join public.services s on s.organization_id=ps.organization_id and s.id=ps.service_id
 join public.specialties sp on sp.organization_id=s.organization_id and sp.id=s.specialty_id
 where ps.organization_id=p_org and ps.provider_id=p.id and s.active and sp.active)) order by p.name)
 from public.providers p where p.organization_id=p_org and p.active),'[]'::jsonb),
 'hours',coalesce((select jsonb_agg(jsonb_build_object('weekday',h.weekday,'opens_at',to_char(h.opens_at,'HH24:MI'),'closes_at',to_char(h.closes_at,'HH24:MI')) order by h.weekday) from public.business_hours h where h.organization_id=p_org),'[]'::jsonb))
 into result from public.clinic_profiles c where c.organization_id=p_org;
 return result;
end $$;

create function public.agent_begin_v3(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; catalog jsonb;
begin
 catalog:=public.get_clinic_catalog(p_org,p_agent);
 result:=public.agent_begin_v2(p_org,p_agent,p_request,p_contact,p_message);
 return result||jsonb_build_object('catalog',catalog);
end $$;
revoke all on function public.get_clinic_catalog(uuid,uuid), public.agent_begin_v3(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.get_clinic_catalog(uuid,uuid), public.agent_begin_v3(uuid,uuid,uuid,text,text) to service_role;

-- Fictitious demo only. Idempotent; do not overwrite an existing clinic profile.
do $$ declare org uuid; derm uuid; general uuid; service_derm uuid; service_general uuid; doctor_derm uuid; doctor_general uuid; begin
 select id into org from public.organizations where slug='clinica-aurora-demo';
 if org is null or exists(select 1 from public.clinic_profiles where organization_id=org) then return; end if;
 insert into public.clinic_profiles(organization_id,name,demo,booking_policy,cancellation_policy) values(org,'Clínica Aurora',true,
 'Demonstração: coletamos nome, especialidade e preferência de dia/período. A agenda não está conectada; nenhum horário é reservado ou confirmado.',
 'Para solicitar remarcação ou cancelamento, peça atendimento humano. Esta demonstração não altera consultas.');
 insert into public.specialties(organization_id,name) values(org,'Dermatologia') returning id into derm;
 insert into public.specialties(organization_id,name) values(org,'Clínica geral') returning id into general;
 insert into public.services(organization_id,specialty_id,name,duration_minutes) values(org,derm,'Consulta de dermatologia',30) returning id into service_derm;
 insert into public.services(organization_id,specialty_id,name,duration_minutes) values(org,general,'Consulta de clínica geral',30) returning id into service_general;
 insert into public.providers(organization_id,name) values(org,'Dra. Marina — fictícia') returning id into doctor_derm;
 insert into public.providers(organization_id,name) values(org,'Dr. Rafael — fictício') returning id into doctor_general;
 insert into public.provider_services values(org,doctor_derm,service_derm),(org,doctor_general,service_general);
 insert into public.business_hours select org,day,'08:00'::time,'18:00'::time from generate_series(1,5) day;
end $$;
