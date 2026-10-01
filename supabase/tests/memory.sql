begin;
create temp table fixtures(org_a uuid,org_b uuid,user_a uuid,user_b uuid,agent_a uuid,agent_b uuid);
insert into fixtures select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on fixtures to authenticated,service_role;
insert into auth.users(id) select user_a from fixtures union all select user_b from fixtures;
insert into public.organizations(id,slug,name) select org_a,org_a::text,'test A' from fixtures union all select org_b,org_b::text,'test B' from fixtures;
insert into public.memberships select org_a,user_a,'admin' from fixtures union all select org_b,user_b,'admin' from fixtures;
insert into public.agents(id,organization_id,name) select agent_a,org_a,'Ana' from fixtures union all select agent_b,org_b,'Bia' from fixtures;

set local role service_role;
do $$ declare f record; r jsonb; first_run uuid; req uuid:=gen_random_uuid(); begin
 select * into f from fixtures;
 r:=public.agent_begin_v2(f.org_a,f.agent_a,req,'memory-test','Sou Ana'); first_run:=(r->>'run_id')::uuid;
 if r->'memory'<>'{}'::jsonb then raise exception 'initial memory not empty'; end if;
 begin perform public.agent_finish_v2(f.org_b,first_run,'bad','active','test','{}','{"name":"Other"}');raise exception 'wrong tenant allowed';exception when raise_exception then if sqlerrm<>'run_not_found' then raise;end if;end;
 begin perform public.agent_finish_v2(f.org_a,first_run,'bad','active','test','{}','{"injected":true}');raise exception 'invalid memory allowed';exception when raise_exception then if sqlerrm<>'invalid_memory' then raise;end if;end;
 if (select status from public.agent_runs where id=first_run)<>'pending' then raise exception 'failed finish mutated run';end if;
 perform public.agent_finish_v2(f.org_a,first_run,'reply','active','test','{}','{"name":"Ana","collecting":true}');
 perform public.agent_finish_v2(f.org_a,first_run,'duplicate','active','test','{}','{"name":"Wrong"}');
 if (select count(*) from public.messages where run_id=first_run)<>2 then raise exception 'duplicate messages';end if;
 r:=public.agent_begin_v2(f.org_a,f.agent_a,req,'memory-test','Sou Ana');
 if r->'memory'->>'name'<>'Ana' or r->>'status'<>'completed' then raise exception 'replay changed memory';end if;
 r:=public.agent_begin_v2(f.org_a,f.agent_a,gen_random_uuid(),'memory-test','prefiro sexta');
 if r->'memory'->>'name'<>'Ana' then raise exception 'memory not carried forward';end if;
 perform public.agent_finish_v2(f.org_a,(r->>'run_id')::uuid,'reply','active','test','{}','{"name":"Ana","preference":"sexta","collecting":true}');
 r:=public.agent_begin_v2(f.org_a,f.agent_a,gen_random_uuid(),'other-contact','Olá');
 if r->'memory'<>'{}'::jsonb then raise exception 'cross contact leak';end if;
 r:=public.agent_begin_v2(f.org_b,f.agent_b,gen_random_uuid(),'memory-test','Olá');
 if r->'memory'<>'{}'::jsonb then raise exception 'cross tenant leak';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select user_a::text from fixtures),true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.conversations where organization_id=(select org_b from fixtures)) then raise exception 'memory RLS leak';end if;
 if not exists(select 1 from public.conversations where memory->>'name'='Ana') then raise exception 'own memory not readable';end if;
 begin update public.conversations set memory='{}';raise exception 'client mutation allowed';exception when insufficient_privilege then null;end;
 begin perform public.agent_begin_v2((select org_a from fixtures),(select agent_a from fixtures),gen_random_uuid(),'forged','hello');raise exception 'client RPC allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform memory from public.conversations;raise exception 'anonymous memory read allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
