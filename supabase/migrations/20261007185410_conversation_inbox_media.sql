-- Originals belong to one clinic/conversation. Patient documents never enter clinic RAG.
alter table public.conversations add column inbound_revision bigint not null default 0;
alter table public.conversations add column inbox_commit_revision bigint;
create table public.conversation_inbox (
 id uuid primary key, organization_id uuid not null references public.organizations(id),
 agent_id uuid not null, conversation_id uuid not null, text text not null default '' check(length(text)<=4000),
 attachment jsonb, upload_complete boolean not null default true, fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 status text not null default 'queued' check(status in ('queued','processing','done','failed')),
 batch_id uuid, batch_revision bigint, run_id uuid, transcript text check(length(transcript)<=3500), classification text check(classification in ('receipt','medical','administrative','unknown')),
 error_code text, created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),
 foreign key(organization_id,agent_id) references public.agents(organization_id,id),
 foreign key(organization_id,conversation_id) references public.conversations(organization_id,id) on delete cascade,
 foreign key(organization_id,run_id) references public.agent_runs(organization_id,id) on delete set null (run_id)
);
create index conversation_inbox_queue on public.conversation_inbox(organization_id,agent_id,conversation_id,created_at,id);
alter table public.conversation_inbox enable row level security;
revoke all on public.conversation_inbox from public,anon,authenticated;
grant select on public.conversation_inbox to authenticated;
grant all on public.conversation_inbox to service_role;
create policy tenant_read on public.conversation_inbox for select to authenticated using(organization_id in(select organization_id from public.memberships where user_id=(select auth.uid())));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('patient-attachments','patient-attachments',false,6291456,array['audio/ogg','audio/mpeg','audio/wav','audio/mp4','audio/webm','image/jpeg','image/png','image/webp','application/pdf','text/plain']) on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- No public Storage policy. Downloads go through the signed administrative session.
create function public.inbox_accept(p_org uuid,p_agent uuid,p_contact text,p_id uuid,p_text text,p_attachment jsonb,p_fingerprint text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare ct uuid; c public.conversations; old public.conversation_inbox; begin
 if p_contact is null or p_contact !~ '^(web-[0-9a-f-]{36}-[0-9a-f-]{36}|[0-9]{7,16}@s\.whatsapp\.net)$' or p_id is null or p_text is null or length(p_text)>4000 or (btrim(p_text)='' and p_attachment is null) or p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'invalid_input'; end if;
 if not exists(select 1 from public.agents where organization_id=p_org and id=p_agent) then raise exception 'agent_not_found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_agent::text||p_contact,0));
 if exists(select 1 from public.erased_conversations where organization_id=p_org and agent_id=p_agent and contact_hash=encode(sha256(convert_to(p_contact,'UTF8')),'hex')) or exists(select 1 from public.erased_requests where organization_id=p_org and agent_id=p_agent and request_hash=encode(sha256(convert_to(p_id::text,'UTF8')),'hex')) then raise exception 'conversation_deleted'; end if;
 insert into public.contacts(organization_id,external_id) values(p_org,p_contact) on conflict(organization_id,external_id) do update set external_id=excluded.external_id returning id into ct;
 insert into public.conversations(organization_id,agent_id,contact_id) values(p_org,p_agent,ct) on conflict(organization_id,agent_id,contact_id) do nothing;
 select * into c from public.conversations where organization_id=p_org and agent_id=p_agent and contact_id=ct for update;
 if c.deleting then raise exception 'conversation_deleting'; end if;
 select * into old from public.conversation_inbox where id=p_id;
 if found then
  if old.organization_id<>p_org or old.agent_id<>p_agent or old.conversation_id<>c.id or old.fingerprint<>p_fingerprint then raise exception 'request_conflict'; end if;
  return jsonb_build_object('revision',c.inbound_revision,'replay',true,'ai_enabled',c.ai_enabled);
 end if;
 if (select count(*) from public.conversation_inbox where organization_id=p_org and conversation_id=c.id and status in('queued','processing'))>=20 then raise exception 'inbox_full'; end if;
 insert into public.conversation_inbox(id,organization_id,agent_id,conversation_id,text,attachment,upload_complete,fingerprint) values(p_id,p_org,p_agent,c.id,p_text,p_attachment,p_attachment is null,p_fingerprint);
 update public.conversations set inbound_revision=inbound_revision+1 where organization_id=p_org and id=c.id returning * into c;
 return jsonb_build_object('revision',c.inbound_revision,'replay',false,'ai_enabled',c.ai_enabled);
end $$;
create function public.inbox_take(p_org uuid,p_agent uuid,p_contact text,p_batch uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.conversations; rows jsonb; begin
 select cv.* into c from public.conversations cv join public.contacts ct on ct.organization_id=cv.organization_id and ct.id=cv.contact_id where cv.organization_id=p_org and cv.agent_id=p_agent and ct.external_id=p_contact for update of cv;
 if not found then raise exception 'conversation_not_found'; end if;
 if c.deleting then raise exception 'conversation_deleting'; end if;
 if not exists(select 1 from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=c.id and batch_id=p_batch) then
 update public.conversation_inbox set status='processing',batch_id=p_batch,batch_revision=c.inbound_revision where organization_id=p_org and agent_id=p_agent and conversation_id=c.id and status='queued';
 end if;
 select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]') into rows from public.conversation_inbox i where organization_id=p_org and agent_id=p_agent and conversation_id=c.id and batch_id=p_batch;
 return jsonb_build_object('revision',coalesce((rows->0->>'batch_revision')::bigint,c.inbound_revision),'ai_enabled',c.ai_enabled,'rows',rows);
end $$;
create function public.inbox_assert(p_org uuid,p_agent uuid,p_contact text,p_revision bigint,p_commit boolean default false) returns void language plpgsql security invoker set search_path='' as $$
declare c public.conversations; begin
 select cv.* into c from public.conversations cv join public.contacts ct on ct.organization_id=cv.organization_id and ct.id=cv.contact_id where cv.organization_id=p_org and cv.agent_id=p_agent and ct.external_id=p_contact for update of cv;
 if not found or c.deleting or not c.ai_enabled then raise exception 'conversation_interrupted'; end if;
 if c.inbound_revision<>p_revision and (p_commit or c.inbox_commit_revision is distinct from p_revision) then raise exception 'inbox_superseded'; end if;
 if p_commit then update public.conversations set inbox_commit_revision=p_revision where organization_id=p_org and id=c.id; end if;
end $$;
create function public.inbox_begin(p_org uuid,p_agent uuid,p_request uuid,p_contact text,p_message text,p_revision bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; begin
 if not exists(select 1 from public.agent_runs where organization_id=p_org and request_id=p_request and status='completed') then perform public.inbox_assert(p_org,p_agent,p_contact,p_revision,false); end if;
 result:=public.agent_begin_v5(p_org,p_agent,p_request,p_contact,p_message);
 return result;
end $$;
create function public.inbox_finish(p_org uuid,p_run uuid,p_reply text,p_state text,p_model text,p_usage jsonb,p_memory jsonb,p_revision bigint) returns void language plpgsql security invoker set search_path='' as $$
declare c public.conversations; begin
 select cv.* into c from public.conversations cv join public.agent_runs r on r.organization_id=cv.organization_id and r.conversation_id=cv.id where r.organization_id=p_org and r.id=p_run for update of cv;
 if not found then raise exception 'conversation_not_found'; end if;
 if c.inbound_revision<>p_revision and c.inbox_commit_revision is distinct from p_revision then raise exception 'inbox_superseded'; end if;
 perform public.agent_finish_v2(p_org,p_run,p_reply,p_state,p_model,p_usage,p_memory);
 update public.conversations set inbox_commit_revision=null where organization_id=p_org and id=c.id;
end $$;
alter function public.operations_purge_preview(uuid,uuid,uuid) rename to operations_purge_preview_before_inbox;
create function public.operations_purge_preview(p_org uuid,p_agent uuid,p_conversation uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; originals jsonb; begin
 result:=public.operations_purge_preview_before_inbox(p_org,p_agent,p_conversation);
 select jsonb_build_object('originals',count(*),'attachments',count(*) filter(where attachment is not null),'ids',coalesce(jsonb_agg(id order by id),'[]')) into originals from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=p_conversation;
 result:=result||originals;
 return result||jsonb_build_object('stamp',md5(result::text));
end $$;
alter function public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) rename to operations_purge_finish_before_inbox;
create function public.operations_purge_finish(p_org uuid,p_agent uuid,p_conversation uuid,p_appointments text[],p_patients uuid[]) returns void language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.conversations where organization_id=p_org and agent_id=p_agent and id=p_conversation and deleting) then
  if exists(select 1 from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=p_conversation and attachment->>'path' is not null) then raise exception 'deletion_incomplete'; end if;
  insert into public.erased_requests select p_org,p_agent,encode(sha256(convert_to(id::text,'UTF8')),'hex') from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=p_conversation on conflict do nothing;
  delete from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=p_conversation;
 end if;
 perform public.operations_purge_finish_before_inbox(p_org,p_agent,p_conversation,p_appointments,p_patients);
end $$;
revoke all on function public.inbox_accept(uuid,uuid,text,uuid,text,jsonb,text),public.inbox_take(uuid,uuid,text,uuid),public.inbox_assert(uuid,uuid,text,bigint,boolean),public.inbox_begin(uuid,uuid,uuid,text,text,bigint),public.inbox_finish(uuid,uuid,text,text,text,jsonb,jsonb,bigint),public.operations_purge_preview(uuid,uuid,uuid),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) from public,anon,authenticated;
grant execute on function public.inbox_accept(uuid,uuid,text,uuid,text,jsonb,text),public.inbox_take(uuid,uuid,text,uuid),public.inbox_assert(uuid,uuid,text,bigint,boolean),public.inbox_begin(uuid,uuid,uuid,text,text,bigint),public.inbox_finish(uuid,uuid,text,text,text,jsonb,jsonb,bigint),public.operations_purge_preview(uuid,uuid,uuid),public.operations_purge_finish(uuid,uuid,uuid,text[],uuid[]) to service_role;

alter function public.operations_purge_prepare(uuid,uuid,uuid,text) rename to operations_purge_prepare_before_inbox;
create function public.operations_purge_prepare(p_org uuid,p_agent uuid,p_conversation uuid,p_stamp text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.conversation_inbox where organization_id=p_org and agent_id=p_agent and conversation_id=p_conversation and not upload_complete and created_at>now()-interval '5 minutes') then raise exception 'conversation_busy'; end if;
 return public.operations_purge_prepare_before_inbox(p_org,p_agent,p_conversation,p_stamp);
end $$;
revoke all on function public.operations_purge_prepare(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.operations_purge_prepare(uuid,uuid,uuid,text) to service_role;
