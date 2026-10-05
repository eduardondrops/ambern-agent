begin;
create temp table agency_test(org_a uuid,org_b uuid,agent_a uuid,agent_b uuid,user_a uuid,slug_a text,slug_b text);
insert into agency_test select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'ambern-'||gen_random_uuid(),'ambern-'||gen_random_uuid();
grant select on agency_test to service_role,authenticated,anon;
set local role service_role;
do $$ declare f record; begin
 select * into f from agency_test;
 perform public.ambern_provision_agency(f.org_a,f.agent_a,'Agency QA A',f.slug_a);
 perform public.ambern_provision_agency(f.org_a,f.agent_a,'Agency QA A',f.slug_a);
 perform public.ambern_provision_agency(f.org_b,f.agent_b,'Agency QA B',f.slug_b);
 if (select count(*) from public.agents where id=f.agent_a)<>1 then raise exception 'duplicate agency'; end if;
 begin perform public.ambern_provision_agency(f.org_a,f.agent_a,'Renamed maliciously',f.slug_a);raise exception 'overwritten tenant';exception when raise_exception then if sqlerrm<>'request_conflict' then raise;end if;end;
 begin perform public.ambern_provision_agency(f.org_b,f.agent_a,'Agency QA B',f.slug_b);raise exception 'agent crossed tenants';exception when raise_exception then if sqlerrm<>'request_conflict' then raise;end if;end;
end $$;
reset role;
insert into auth.users(id) select user_a from agency_test;
insert into public.memberships select org_a,user_a,'admin' from agency_test;
select set_config('request.jwt.claim.sub',(select user_a::text from agency_test),true);
set local role authenticated;
do $$ begin
 if (select count(*) from public.organizations)<>1 then raise exception 'RLS directory isolation failed'; end if;
 if exists(select 1 from public.agents where organization_id=(select org_b from agency_test)) then raise exception 'RLS agent isolation failed'; end if;
 begin perform public.ambern_provision_agency(gen_random_uuid(),gen_random_uuid(),'Denied','ambern-'||gen_random_uuid());raise exception 'operator provision allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.ambern_provision_agency(gen_random_uuid(),gen_random_uuid(),'Denied','ambern-'||gen_random_uuid());raise exception 'anonymous provision allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
