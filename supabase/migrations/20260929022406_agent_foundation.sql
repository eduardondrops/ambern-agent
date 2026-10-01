create table public.organizations(id uuid primary key default gen_random_uuid(), slug text unique not null, name text not null, created_at timestamptz not null default now());
create table public.memberships(organization_id uuid not null references public.organizations(id), user_id uuid not null references auth.users(id), role text not null check(role in ('admin','operator')), primary key(organization_id,user_id));
create index memberships_user on public.memberships(user_id);
create table public.agents(id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), name text not null, facts jsonb not null default '{}', unique(organization_id,id));
create table public.contacts(id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), external_id text not null, created_at timestamptz not null default now(), unique(organization_id,external_id), unique(organization_id,id));
create table public.conversations(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),agent_id uuid not null,contact_id uuid not null,ai_enabled boolean not null default true,state text not null default 'active' check(state in ('active','handoff')),created_at timestamptz not null default now(), unique(organization_id,id),unique(organization_id,agent_id,contact_id),foreign key(organization_id,agent_id) references public.agents(organization_id,id),foreign key(organization_id,contact_id) references public.contacts(organization_id,id));
create index conversations_contact on public.conversations(organization_id,contact_id);
create table public.agent_runs(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),conversation_id uuid not null,request_id uuid not null,input text not null,status text not null default 'pending' check(status in ('pending','completed','failed')),reply text,model text,usage jsonb not null default '{}',error_code text,created_at timestamptz not null default now(),finished_at timestamptz,unique(organization_id,request_id),unique(organization_id,id),foreign key(organization_id,conversation_id) references public.conversations(organization_id,id));
create unique index one_pending_run on public.agent_runs(organization_id,conversation_id) where status='pending';
create table public.messages(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),conversation_id uuid not null,run_id uuid not null,role text not null check(role in ('user','assistant')),content text not null,created_at timestamptz not null default now(),unique(run_id,role),foreign key(organization_id,conversation_id) references public.conversations(organization_id,id),foreign key(organization_id,run_id) references public.agent_runs(organization_id,id));
create index messages_history on public.messages(organization_id,conversation_id,created_at desc);
create index messages_run on public.messages(organization_id,run_id);
alter table public.memberships enable row level security;
revoke all on public.memberships from anon,authenticated;
grant select on public.memberships to authenticated;
grant all on public.memberships to service_role;
create policy own_memberships on public.memberships for select to authenticated using(user_id=(select auth.uid()));
do $$ declare t text; begin
 foreach t in array array['organizations','agents','contacts','conversations','messages','agent_runs'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('create policy tenant_read on public.%I for select to authenticated using (%I in (select organization_id from public.memberships where user_id=(select auth.uid())))',t,case when t='organizations' then 'id' else 'organization_id' end);
 end loop;
end $$;
create function public.agent_begin(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_contact uuid; v_conv public.conversations; v_run public.agent_runs; v_facts jsonb; v_history jsonb;
begin
 if length(p_message) not between 1 and 4000 or length(p_contact) not between 1 and 100 then raise exception 'invalid_input'; end if;
 select facts into v_facts from public.agents where organization_id=p_org and id=p_agent;
 if not found then raise exception 'agent_not_found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||p_contact,0));
 insert into public.contacts(organization_id,external_id) values(p_org,p_contact) on conflict(organization_id,external_id) do update set external_id=excluded.external_id returning id into v_contact;
 insert into public.conversations(organization_id,agent_id,contact_id) values(p_org,p_agent,v_contact) on conflict(organization_id,agent_id,contact_id) do nothing;
 select * into v_conv from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=v_contact for update;
 select * into v_run from public.agent_runs where organization_id=p_org and request_id=p_request;
 if found then
   if v_run.input<>p_message or v_run.conversation_id<>v_conv.id then raise exception 'request_conflict'; end if;
   if v_run.status='pending' then raise exception 'conversation_busy'; end if;
   return jsonb_build_object('run_id',v_run.id,'status',v_run.status,'reply',v_run.reply);
 end if;
 update public.agent_runs set status='failed',error_code='lease_expired',finished_at=now() where organization_id=p_org and conversation_id=v_conv.id and status='pending' and created_at<now()-interval '2 minutes';
 if exists(select 1 from public.agent_runs where organization_id=p_org and conversation_id=v_conv.id and status='pending') then raise exception 'conversation_busy'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('role',h.role,'content',h.content) order by h.created_at,h.role desc),'[]') into v_history from (select m.role,m.content,m.created_at from public.messages m join public.agent_runs r on r.id=m.run_id where m.organization_id=p_org and m.conversation_id=v_conv.id and r.status='completed' order by m.created_at desc,m.role asc limit 12) h;
 insert into public.agent_runs(organization_id,conversation_id,request_id,input) values(p_org,v_conv.id,p_request,p_message) returning * into v_run;
 insert into public.messages(organization_id,conversation_id,run_id,role,content) values(p_org,v_conv.id,v_run.id,'user',p_message);
 return jsonb_build_object('status','pending','run_id',v_run.id,'ai_enabled',v_conv.ai_enabled,'facts',v_facts,'history',v_history);
end $$;
create function public.agent_finish(p_org uuid,p_run uuid,p_reply text,p_state text,p_model text,p_usage jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare v_run public.agent_runs; begin
 if p_state not in ('active','handoff') or length(p_reply)>6000 then raise exception 'invalid_result'; end if;
 select * into v_run from public.agent_runs where organization_id=p_org and id=p_run for update;
 if not found then raise exception 'run_not_found'; end if;
 if v_run.status='completed' then return; end if;
 if v_run.status<>'pending' then raise exception 'run_not_pending'; end if;
 if p_reply<>'' then insert into public.messages(organization_id,conversation_id,run_id,role,content) values(p_org,v_run.conversation_id,p_run,'assistant',p_reply); end if;
 update public.agent_runs set status='completed',reply=p_reply,model=p_model,usage=p_usage,finished_at=now() where id=p_run;
 update public.conversations set state=p_state,ai_enabled=(p_state<>'handoff') where organization_id=p_org and id=v_run.conversation_id;
end $$;
create function public.agent_fail(p_org uuid,p_run uuid,p_code text) returns void language sql security invoker set search_path='' as $$
 update public.agent_runs set status='failed',error_code=p_code,finished_at=now() where organization_id=p_org and id=p_run and status='pending';
$$;
revoke all on function public.agent_begin(uuid,uuid,uuid,text,text), public.agent_finish(uuid,uuid,text,text,text,jsonb),public.agent_fail(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.agent_begin(uuid,uuid,uuid,text,text),public.agent_finish(uuid,uuid,text,text,text,jsonb),public.agent_fail(uuid,uuid,text) to service_role;
