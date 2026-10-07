begin;
do $$ declare oa uuid:=gen_random_uuid();ob uuid:=gen_random_uuid();aa uuid:=gen_random_uuid();ab uuid:=gen_random_uuid();u uuid:=gen_random_uuid();begin
 insert into public.organizations(id,slug,name) values(oa,'qa-widget-'||oa,'QA widget'),(ob,'qa-widget-'||ob,'QA isolation');
 insert into public.agents(id,organization_id,name) values(aa,oa,'QA'),(ab,ob,'QA');
 insert into auth.users(id,email,role,aud) values(u,u||'@qa.invalid','authenticated','authenticated');insert into public.memberships values(oa,u,'operator');
 perform set_config('qa.org_a',oa::text,true);perform set_config('qa.org_b',ob::text,true);perform set_config('qa.agent_a',aa::text,true);perform set_config('qa.agent_b',ab::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);perform set_config('request.jwt.claim.sub',u::text,true);
end $$;
set local role service_role;
do $$ declare oa uuid:=current_setting('qa.org_a')::uuid;ob uuid:=current_setting('qa.org_b')::uuid;aa uuid:=current_setting('qa.agent_a')::uuid;ab uuid:=current_setting('qa.agent_b')::uuid;
 c1 text:='site-'||gen_random_uuid()||'-'||gen_random_uuid();c2 text:='site-'||gen_random_uuid()||'-'||gen_random_uuid();p1 jsonb;p2 jsonb;admin jsonb;cv uuid;preview jsonb;directory jsonb;begin
 admin:=public.playground_patient(oa,aa,'5511999990001','Existing admin patient',false);
 perform public.inbox_accept(oa,aa,c1,gen_random_uuid(),'Site A',null,repeat('a',64));perform public.inbox_accept(oa,aa,c2,gen_random_uuid(),'Site B',null,repeat('b',64));
 if public.website_patient(oa,aa,c1,'5511999990001') is not null then raise exception 'unverified phone lookup leaked';end if;
 p1:=public.website_patient(oa,aa,c1,'5511999990001','Visitor one',false);p2:=public.website_patient(oa,aa,c2,'5511999990001','Visitor two',true);
 if p1->>'id'=p2->>'id' or p1->>'id'=admin->>'id' then raise exception 'phone joined unrelated identities';end if;
 if public.website_patient(oa,aa,c1,'5511999990001','Visitor one',false)<>p1 then raise exception 'patient replay';end if;
 if public.playground_patient(oa,aa,'5511999990001')<>admin then raise exception 'admin lookup changed';end if;
 begin perform public.website_patient(oa,ab,c1,'5511999990001','Visitor one',false);raise exception 'wrong agent';exception when others then if sqlerrm<>'conversation_not_found' then raise;end if;end;
 begin perform public.website_patient(ob,ab,c1,'5511999990001','Visitor one',false);raise exception 'wrong tenant';exception when others then if sqlerrm<>'conversation_not_found' then raise;end if;end;
 begin perform public.website_patient(oa,aa,c1,'5511999990002','Changed identity',false);raise exception 'identity change';exception when others then if sqlerrm<>'request_conflict' then raise;end if;end;
 select cv1.id into cv from public.conversations cv1 join public.contacts ct on ct.organization_id=cv1.organization_id and ct.id=cv1.contact_id where cv1.organization_id=oa and ct.external_id=c1;
 directory:=public.client_directory(oa,aa,'website');if (directory->>'total')::integer<>2 or directory->'rows'->0->>'phone' is null then raise exception 'website directory missing';end if;
 preview:=public.operations_purge_preview(oa,aa,cv);perform public.operations_purge_prepare(oa,aa,cv,preview->>'stamp');perform public.operations_purge_finish(oa,aa,cv,'{}',array[(p1->>'id')::uuid]);
 if exists(select 1 from public.playground_patients where id=(p1->>'id')::uuid) then raise exception 'visitor retained after purge';end if;
 if not exists(select 1 from public.playground_patients where id=(p2->>'id')::uuid) or not exists(select 1 from public.playground_patients where id=(admin->>'id')::uuid) then raise exception 'purge removed unrelated patient';end if;
 begin perform public.inbox_accept(oa,aa,c1,gen_random_uuid(),'replay',null,repeat('c',64));raise exception 'deleted site conversation recreated';exception when others then if sqlerrm<>'conversation_deleted' then raise;end if;end;
 perform public.inbox_accept(ob,ab,'site-'||gen_random_uuid()||'-'||gen_random_uuid(),gen_random_uuid(),'Tenant B',null,repeat('d',64));
end $$;
set local role authenticated;
do $$ begin
 if (select count(*) from public.playground_patients where organization_id=current_setting('qa.org_b')::uuid)<>0 then raise exception 'RLS other tenant';end if;
 if (select count(*) from public.playground_patients where organization_id=current_setting('qa.org_a')::uuid)<>2 then raise exception 'RLS own patients missing';end if;
 begin insert into public.playground_patients(organization_id,name,phone,insurance) values(current_setting('qa.org_a')::uuid,'forged','5511999990003',false);raise exception 'member write';exception when insufficient_privilege then null;end;
 if has_function_privilege('authenticated','public.website_patient(uuid,uuid,text,text,text,boolean)','EXECUTE') then raise exception 'member RPC access';end if;
end $$;
set local role anon;
do $$ begin
 begin perform count(*) from public.playground_patients;raise exception 'anon patient read';exception when insufficient_privilege then null;end;
 begin perform public.website_patient(current_setting('qa.org_a')::uuid,current_setting('qa.agent_a')::uuid,'site-'||gen_random_uuid()||'-'||gen_random_uuid(),'5511999990001');raise exception 'anon RPC';exception when insufficient_privilege then null;end;
end $$;
rollback;
