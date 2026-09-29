begin;
create temp table fixtures(org_a uuid,org_b uuid,user_a uuid,user_b uuid,agent_a uuid,agent_b uuid);
insert into fixtures select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on fixtures to authenticated;
insert into auth.users(id) select user_a from fixtures union all select user_b from fixtures;
insert into public.organizations(id,slug,name) select org_a,org_a::text,'test A' from fixtures union all select org_b,org_b::text,'test B' from fixtures;
insert into public.memberships select org_a,user_a,'admin' from fixtures union all select org_b,user_b,'admin' from fixtures;
insert into public.agents(id,organization_id,name) select agent_a,org_a,'Ana' from fixtures union all select agent_b,org_b,'Bia' from fixtures;
select set_config('request.jwt.claim.sub',(select user_a::text from fixtures),true);
set local role authenticated;
do $$ begin
 if (select count(*) from public.organizations)<>1 then raise exception 'RLS organizations failed'; end if;
 if exists(select 1 from public.agents where organization_id=(select org_b from fixtures)) then raise exception 'RLS agents failed'; end if;
 begin insert into public.organizations(slug,name) values('unauthorized','bad'); raise exception 'write unexpectedly allowed'; exception when insufficient_privilege then null; end;
 begin perform public.agent_begin((select org_b from fixtures),(select agent_b from fixtures),gen_random_uuid(),'test','hello'); raise exception 'RPC unexpectedly allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare f record; r jsonb; req uuid:=gen_random_uuid(); run uuid; begin
 select * into f from fixtures;
 r:=public.agent_begin(f.org_a,f.agent_a,req,'test','hello');run:=(r->>'run_id')::uuid;
 begin perform public.agent_begin(f.org_a,f.agent_a,gen_random_uuid(),'test','second');raise exception 'concurrency unexpectedly allowed';exception when raise_exception then if sqlerrm<>'conversation_busy' then raise;end if;end;
 perform public.agent_finish(f.org_a,run,'hello back','active','test','{}');
 r:=public.agent_begin(f.org_a,f.agent_a,req,'test','hello');
 if r->>'status'<>'completed' or r->>'reply'<>'hello back' then raise exception 'Replay failed';end if;
 if (select count(*) from public.messages where run_id=run)<>2 then raise exception 'Duplicate messages';end if;
 begin perform public.agent_begin(f.org_a,f.agent_a,req,'test','different');raise exception 'conflict unexpectedly allowed';exception when raise_exception then if sqlerrm<>'request_conflict' then raise;end if;end;
 begin insert into public.conversations(organization_id,agent_id,contact_id) select f.org_b,f.agent_a,id from public.contacts where organization_id=f.org_a limit 1;raise exception 'Cross tenant FK allowed';exception when foreign_key_violation then null;end;
end $$;
set local role anon;
do $$ begin
 begin perform count(*) from public.organizations; raise exception 'Anonymous access allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
