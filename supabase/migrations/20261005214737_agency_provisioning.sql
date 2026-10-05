-- The directory generates IDs on the server. Provision both tenant records atomically.
create function public.ambern_provision_agency(p_org uuid,p_agent uuid,p_name text,p_slug text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_org is null or p_agent is null or p_name is null or length(btrim(p_name)) not between 1 and 120
    or p_slug is null or p_slug !~ '^ambern-[a-f0-9-]{36}$' then raise exception 'invalid_input'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 insert into public.organizations(id,slug,name) values(p_org,p_slug,btrim(p_name)) on conflict(id) do nothing;
 if not exists(select 1 from public.organizations where id=p_org and slug=p_slug and name=btrim(p_name)) then raise exception 'request_conflict'; end if;
 insert into public.agents(id,organization_id,name,facts) values(p_agent,p_org,btrim(p_name),'{}') on conflict(id) do nothing;
 if not exists(select 1 from public.agents where id=p_agent and organization_id=p_org and name=btrim(p_name)) then raise exception 'request_conflict'; end if;
end $$;
revoke all on function public.ambern_provision_agency(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.ambern_provision_agency(uuid,uuid,text,text) to service_role;
