do $$ declare org uuid; begin
insert into public.organizations(slug,name) values('clinica-aurora-demo','Clínica Aurora — Demonstração') on conflict(slug) do nothing;
select id into org from public.organizations where slug='clinica-aurora-demo';
if not exists(select 1 from public.agents where organization_id=org) then
insert into public.agents(organization_id,name,facts) values(org,'Ana','{"demo":true,"name":"Clínica Aurora","specialties":["Dermatologia","Clínica geral"],"hours":"Segunda a sexta, 08h às 18h","appointment_status":"Agenda não conectada","prices":"Consultar atendente"}'::jsonb);
end if; end $$;
