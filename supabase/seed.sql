do $$ declare org uuid; begin
insert into public.organizations(slug,name) values('clinica-aurora-demo','Clínica Aurora — Demonstração') on conflict(slug) do nothing;
select id into org from public.organizations where slug='clinica-aurora-demo';
if not exists(select 1 from public.agents where organization_id=org) then
insert into public.agents(organization_id,name,facts) values(org,'Ana','{"demo":true,"name":"Clínica Aurora","specialties":["Dermatologia","Clínica geral"],"hours":"Segunda a sexta, 08h às 18h","appointment_status":"Agenda não conectada","prices":"Consultar atendente"}'::jsonb);
end if; end $$;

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
