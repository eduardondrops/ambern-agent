begin;
do $$
declare oa uuid:=gen_random_uuid(); ob uuid:=gen_random_uuid(); aa uuid:=gen_random_uuid(); ab uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
begin
 insert into public.organizations(id,slug,name) values(oa,'qa-handoff-'||oa,'QA handoff'),(ob,'qa-handoff-'||ob,'QA other');
 insert into public.agents(id,organization_id,name) values(aa,oa,'QA'),(ab,ob,'QA');
 insert into auth.users(id,email,role,aud) values(u,u||'@qa.invalid','authenticated','authenticated');
 insert into public.memberships values(oa,u,'operator');
 perform set_config('qa.org_a',oa::text,true);perform set_config('qa.org_b',ob::text,true);
 perform set_config('qa.agent_a',aa::text,true);perform set_config('qa.agent_b',ab::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',u::text,true);
end $$;
set local role service_role;
do $$
declare oa uuid:=current_setting('qa.org_a')::uuid; ob uuid:=current_setting('qa.org_b')::uuid;
 aa uuid:=current_setting('qa.agent_a')::uuid; ab uuid:=current_setting('qa.agent_b')::uuid;
 first_id uuid:=gen_random_uuid(); c uuid; p jsonb; r jsonb; v integer; other jsonb;
begin
 p:=public.whatsapp_handoff(oa,aa,'5551999999999@s.whatsapp.net',first_id);c:=(p->>'id')::uuid;
 if (p->>'ai_enabled')::boolean or (p->>'control_version')::integer<>1 then raise exception 'initial pause failed'; end if;
 if exists(select 1 from public.agent_runs where organization_id=oa) then raise exception 'phantom run'; end if;
 p:=public.whatsapp_handoff(oa,aa,'5551999999999@s.whatsapp.net',first_id);
 if not (p->>'replay')::boolean or (p->>'control_version')::integer<>1 then raise exception 'duplicate pause'; end if;
 perform public.operations_control(oa,aa,c,gen_random_uuid(),'resume','','qa');
 r:=public.agent_begin_v3(oa,aa,gen_random_uuid(),'5551999999999@s.whatsapp.net','Olá');
 if not (r->>'ai_enabled')::boolean or (r->>'control_version')::integer<>2 then raise exception 'begin snapshot'; end if;
 p:=public.whatsapp_handoff(oa,aa,'5551999999999@s.whatsapp.net',gen_random_uuid());
 if (p->>'ai_enabled')::boolean or (p->>'control_version')::integer<>3 then raise exception 'pending run prevented pause'; end if;
 begin
  perform public.agent_finish_v2(oa,(r->>'run_id')::uuid,'stale reply','active','fake','{}','{"name":"Incorrect"}');
  raise exception 'stale completion accepted';
 exception when others then if sqlerrm<>'conversation_interrupted' then raise; end if; end;
 if exists(select 1 from public.messages where run_id=(r->>'run_id')::uuid and role='assistant') then raise exception 'stale assistant stored'; end if;
 if exists(select 1 from public.conversations where id=c and (ai_enabled or memory ? 'name')) then raise exception 'pause or memory overwritten'; end if;
 begin
  perform public.operations_control(oa,aa,c,gen_random_uuid(),'resume','','qa');
  raise exception 'resume released active run';
 exception when others then if sqlerrm<>'conversation_busy' then raise; end if; end;
 perform public.agent_fail(oa,(r->>'run_id')::uuid,'conversation_interrupted');
 perform public.operations_control(oa,aa,c,gen_random_uuid(),'resume','','qa');
 r:=public.agent_begin_v5(oa,aa,gen_random_uuid(),'5551999999999@s.whatsapp.net','Olá novamente');
 if (r->>'control_version')::integer<>4 then raise exception 'resume snapshot'; end if;
 perform public.agent_finish_v2(oa,(r->>'run_id')::uuid,'Olá!','active','fake','{}','{}');
 p:=public.whatsapp_handoff(oa,aa,'5551999999999@s.whatsapp.net',first_id);
 if not (p->>'replay')::boolean or not (p->>'ai_enabled')::boolean or (p->>'control_version')::integer<>4 then raise exception 'old pause reactivated'; end if;

 r:=public.agent_begin_v3(oa,aa,gen_random_uuid(),'5551888888888@s.whatsapp.net','Outro paciente');
 perform public.agent_finish_v2(oa,(r->>'run_id')::uuid,'Olá!','active','fake','{}','{}');
 other:=public.whatsapp_handoff(ob,ab,'5551999999999@s.whatsapp.net',gen_random_uuid());
 if other->>'id'=c::text then raise exception 'tenant collision'; end if;
 begin
  perform public.whatsapp_handoff(oa,ab,'5551777777777@s.whatsapp.net',gen_random_uuid());raise exception 'cross tenant agent';
 exception when others then if sqlerrm<>'agent_not_found' then raise; end if; end;
 begin
  perform public.whatsapp_handoff(oa,aa,'123@g.us',gen_random_uuid());raise exception 'group accepted';
 exception when others then if sqlerrm<>'invalid_input' then raise; end if; end;

 -- A policy handoff and quiet inbound while paused remain valid.
 r:=public.agent_begin_v3(oa,aa,gen_random_uuid(),'5551666666666@s.whatsapp.net','Atendente');
 perform public.agent_finish_v2(oa,(r->>'run_id')::uuid,'Vou chamar a equipe.','handoff','policy','{}','{}');
 r:=public.agent_begin_v3(oa,aa,gen_random_uuid(),'5551666666666@s.whatsapp.net','Olá');
 perform public.agent_finish_v2(oa,(r->>'run_id')::uuid,'','handoff','policy','{}','{}');
end $$;
set local role authenticated;
do $$
begin
 if not exists(select 1 from public.conversations where organization_id=current_setting('qa.org_a')::uuid) then raise exception 'own tenant hidden'; end if;
 if exists(select 1 from public.conversations where organization_id=current_setting('qa.org_b')::uuid) then raise exception 'other tenant visible'; end if;
 begin
  perform public.whatsapp_handoff(current_setting('qa.org_a')::uuid,current_setting('qa.agent_a')::uuid,'5551555555555@s.whatsapp.net',gen_random_uuid());
  raise exception 'authenticated could pause';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$
begin
 begin
  perform public.whatsapp_handoff(current_setting('qa.org_a')::uuid,current_setting('qa.agent_a')::uuid,'5551555555555@s.whatsapp.net',gen_random_uuid());
  raise exception 'anonymous could pause';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'WhatsApp handoff: pending run, stale finish, replay, explicit resume, policy, tenant RLS and RPC role checks passed; all fixtures rolled back.' as result;
rollback;
