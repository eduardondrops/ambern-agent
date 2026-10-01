begin;
create temp table catalog_fixtures(org_a uuid,org_b uuid,user_a uuid,agent_a uuid,agent_b uuid,spec_a uuid,spec_b uuid,svc_a uuid,svc_b uuid,provider_a uuid,provider_b uuid);
insert into catalog_fixtures select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on catalog_fixtures to authenticated,service_role;
insert into auth.users(id) select user_a from catalog_fixtures;
insert into public.organizations(id,slug,name) select org_a,org_a::text,'Catalog A' from catalog_fixtures union all select org_b,org_b::text,'Catalog B' from catalog_fixtures;
insert into public.memberships select org_a,user_a,'admin' from catalog_fixtures;
insert into public.agents(id,organization_id,name) select agent_a,org_a,'A' from catalog_fixtures union all select agent_b,org_b,'B' from catalog_fixtures;
insert into public.clinic_profiles(organization_id,name,booking_policy,cancellation_policy) select org_a,'Clinic A','policy A','cancel A' from catalog_fixtures union all select org_b,'Clinic B','policy B','cancel B' from catalog_fixtures;
insert into public.specialties(id,organization_id,name) select spec_a,org_a,'Specialty A' from catalog_fixtures union all select spec_b,org_b,'Specialty B' from catalog_fixtures;
insert into public.services(id,organization_id,specialty_id,name,duration_minutes) select svc_a,org_a,spec_a,'Service A',30 from catalog_fixtures union all select svc_b,org_b,spec_b,'Service B',45 from catalog_fixtures;
insert into public.providers(id,organization_id,name) select provider_a,org_a,'Provider A' from catalog_fixtures union all select provider_b,org_b,'Provider B' from catalog_fixtures;
insert into public.provider_services select org_a,provider_a,svc_a from catalog_fixtures union all select org_b,provider_b,svc_b from catalog_fixtures;
insert into public.business_hours select org_a,1,'08:00'::time,'18:00'::time from catalog_fixtures union all select org_b,1,'09:00'::time,'17:00'::time from catalog_fixtures;
set local role service_role;
do $$ declare f record; c jsonb; r jsonb; begin
 select * into f from catalog_fixtures;
 c:=public.get_clinic_catalog(f.org_a,f.agent_a);
 if c->>'name'<>'Clinic A' or jsonb_array_length(c->'services')<>1 or c->'providers'->0->'service_ids'->>0<>f.svc_a::text or c::text like '%Specialty B%' then raise exception 'catalog scope failed';end if;
 begin perform public.get_clinic_catalog(f.org_b,f.agent_a);raise exception 'wrong agent accepted';exception when raise_exception then if sqlerrm<>'agent_not_found' then raise;end if;end;
 begin insert into public.services(organization_id,specialty_id,name,duration_minutes) values(f.org_a,f.spec_b,'foreign',30);raise exception 'cross tenant specialty accepted';exception when foreign_key_violation then null;end;
 begin insert into public.provider_services values(f.org_a,f.provider_a,f.svc_b);raise exception 'cross tenant service accepted';exception when foreign_key_violation then null;end;
 begin insert into public.provider_services values(f.org_a,f.provider_b,f.svc_a);raise exception 'cross tenant provider accepted';exception when foreign_key_violation then null;end;
 begin insert into public.services(organization_id,specialty_id,name,duration_minutes) values(f.org_a,f.spec_a,'invalid',0);raise exception 'invalid duration accepted';exception when check_violation then null;end;
 begin insert into public.business_hours values(f.org_a,2,'18:00','08:00');raise exception 'reversed hours accepted';exception when check_violation then null;end;
 r:=public.agent_begin_v3(f.org_a,f.agent_a,gen_random_uuid(),'catalog-test','Quais médicos?');
 if r->'catalog'->>'name'<>'Clinic A' or r->'memory'<>'{}'::jsonb then raise exception 'begin snapshot failed';end if;
 perform public.agent_finish_v2(f.org_a,(r->>'run_id')::uuid,'reply','active','test','{}','{}');
 update public.specialties set active=false where organization_id=f.org_a;
 c:=public.get_clinic_catalog(f.org_a,f.agent_a);
 if c->'specialties'<>'[]'::jsonb or c->'services'<>'[]'::jsonb or c->'providers'->0->'service_ids'<>'[]'::jsonb then raise exception 'inactive specialty leaked';end if;
 update public.providers set active=false where organization_id=f.org_a;
 if public.get_clinic_catalog(f.org_a,f.agent_a)->'providers'<>'[]'::jsonb then raise exception 'inactive provider leaked';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select user_a::text from catalog_fixtures),true);
set local role authenticated;
do $$ declare t text; count_a integer; count_b integer; begin
 foreach t in array array['clinic_profiles','specialties','providers','services','provider_services','business_hours'] loop
 execute format('select count(*) from public.%I where organization_id=(select org_a from catalog_fixtures)',t) into count_a;
 execute format('select count(*) from public.%I where organization_id=(select org_b from catalog_fixtures)',t) into count_b;
 if count_a<>1 or count_b<>0 then raise exception 'RLS read failed: %',t;end if;
 begin execute format('delete from public.%I',t);raise exception 'delete granted: %',t;exception when insufficient_privilege then null;end;
 begin execute format('update public.%I set organization_id=organization_id',t);raise exception 'update granted: %',t;exception when insufficient_privilege then null;end;
 begin execute format('insert into public.%I select * from public.%I limit 1',t,t);raise exception 'insert granted: %',t;exception when insufficient_privilege then null;end;
 end loop;
 begin perform public.get_clinic_catalog((select org_b from catalog_fixtures),(select agent_b from catalog_fixtures));raise exception 'client catalog RPC granted';exception when insufficient_privilege then null;end;
 begin perform public.agent_begin_v3((select org_a from catalog_fixtures),(select agent_a from catalog_fixtures),gen_random_uuid(),'forged','hello');raise exception 'client begin RPC granted';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role anon;
do $$ declare t text; begin
 foreach t in array array['clinic_profiles','specialties','providers','services','provider_services','business_hours'] loop
 begin execute format('select * from public.%I',t);raise exception 'anonymous read granted: %',t;exception when insufficient_privilege then null;end;
 end loop;
 begin perform public.get_clinic_catalog(gen_random_uuid(),gen_random_uuid());raise exception 'anonymous RPC granted';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
