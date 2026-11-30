-- Install in the existing Workspace project. No Workspace profiles or grants are changed.
create table public.payment_members (
 id uuid primary key default gen_random_uuid(), email text not null unique check(email=lower(email)), name text not null default '',
 active boolean not null default true, workspace_id text unique, entra_object_id text unique,
 payment_method text not null default 'bank' check(payment_method in ('bank','upwork')),
 company_share numeric(9,4) not null default 0 check(company_share between 0 and 100),
 approved_supplier jsonb, created_at timestamptz not null default now()
);
create table public.payment_groups (
 id uuid primary key default gen_random_uuid(), name text not null, project text not null default '', description text not null default '',
 basis text not null, fields jsonb not null default '[]', reports jsonb not null default '[]'
);
create table public.payment_allocations (
 id uuid primary key default gen_random_uuid(), member_id uuid not null references public.payment_members(id),
 group_id uuid not null references public.payment_groups(id), share numeric(9,4) not null check(share between 0 and 100),
 contract_url text not null default '' check(contract_url='' or contract_url ~ '^https://'), values jsonb not null default '{}',
 unique(member_id,group_id)
);
create table public.payment_revisions (
 id uuid primary key default gen_random_uuid(), member_id uuid not null references public.payment_members(id), data jsonb not null,
 status text not null default 'pending' check(status in ('pending','approved','rejected')), reason text not null default '',
 created_at timestamptz not null default now(), reviewed_at timestamptz, reviewed_by uuid references public.payment_members(id)
);
create unique index payment_one_pending on public.payment_revisions(member_id) where status='pending';
create table public.payment_sessions (token_hash text primary key,member_id uuid not null references public.payment_members(id),expires_at timestamptz not null default now()+interval '8 hours');
create index payment_sessions_member on public.payment_sessions(member_id);
create table public.payment_codes (email text primary key, code_hash text not null, attempts integer not null default 0, expires_at timestamptz not null, requested_at timestamptz not null default now());
create table public.payment_rate_limits (key text primary key, count integer not null default 1, started_at timestamptz not null default now());
create table public.payment_audit (id uuid primary key default gen_random_uuid(),actor_id uuid references public.payment_members(id),event text not null,target text not null,created_at timestamptz not null default now());

alter table public.payment_members enable row level security;
alter table public.payment_groups enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.payment_revisions enable row level security;
alter table public.payment_sessions enable row level security;
alter table public.payment_codes enable row level security;
alter table public.payment_rate_limits enable row level security;
alter table public.payment_audit enable row level security;
revoke all on public.payment_members, public.payment_groups, public.payment_allocations, public.payment_revisions, public.payment_sessions, public.payment_codes, public.payment_rate_limits, public.payment_audit from public,anon,authenticated;
grant select,insert,update,delete on public.payment_members, public.payment_groups, public.payment_allocations, public.payment_revisions, public.payment_sessions, public.payment_codes, public.payment_rate_limits, public.payment_audit to service_role;

-- Serialized rate limiting works across Edge Function instances.
create function public.payment_rate(p_key text,p_limit integer) returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.payment_rate_limits(key) values(p_key) on conflict(key) do update set
 count=case when payment_rate_limits.started_at<now()-interval '1 hour' then 1 else payment_rate_limits.count+1 end,
 started_at=case when payment_rate_limits.started_at<now()-interval '1 hour' then now() else payment_rate_limits.started_at end returning count into n;
 return n<=p_limit;
end $$;

create function public.payment_request_code(p_email text,p_hash text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.payment_members where email=p_email and active) then return false; end if;
 insert into public.payment_codes(email,code_hash,expires_at) values(p_email,p_hash,now()+interval '10 minutes')
 on conflict(email) do update set code_hash=p_hash,attempts=0,expires_at=now()+interval '10 minutes',requested_at=now()
 where payment_codes.requested_at<now()-interval '60 seconds';
 return found;
end $$;

-- Wrong attempts are committed, successful codes are consumed atomically (no replay).
create function public.payment_verify_code(p_email text,p_hash text,p_token_hash text) returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.payment_codes; m public.payment_members;
begin
 select * into c from public.payment_codes where email=p_email for update;
 if not found or c.expires_at<now() or c.attempts>=5 then return false; end if;
 update public.payment_codes set attempts=attempts+1 where email=p_email;
 if c.code_hash<>p_hash then return false; end if;
 select * into m from public.payment_members where email=p_email and active for update;
 if not found then return false; end if;
 delete from public.payment_codes where email=p_email;
 insert into public.payment_sessions(token_hash,member_id) values(p_token_hash,m.id);
 return true;
end $$;

-- Workspace's existing mail worker handles these invitation/review notifications.
create function public.payment_mail(p_key text,p_recipient text,p_title text,p_message text) returns void language plpgsql security invoker set search_path='' as $$
begin
 insert into public.workspace_email_queue(dedupe_key,member_id,recipient,content)
 values('payment:'||p_key,'payment-center',p_recipient,jsonb_build_object('kind','announcement','title',p_title,'message',p_message||E'\n\nhttps://payments.flatreality.eu'))
 on conflict(dedupe_key) do nothing;
end $$;

-- Caller is the service-only Edge Function. p_admin is computed from verified Entra identity there.
create function public.payment_command(p_actor uuid,p_admin boolean,p_action text,p_data jsonb,p_admin_email text)
returns void language plpgsql security invoker set search_path='' as $$
declare m public.payment_members; r public.payment_revisions; g public.payment_groups; total numeric; target uuid; gid uuid; sh numeric;
begin
 select * into m from public.payment_members where id=p_actor and active for update;
 if not found then raise exception 'Payment Center account is inactive'; end if;
 if p_action='submit_supplier' then
  insert into public.payment_revisions(member_id,data) values(p_actor,p_data->'data') returning * into r;
  perform public.payment_mail(r.id::text,p_admin_email,'Payment Center: supplier update needs review',m.email||' submitted a supplier profile update. Open Payment Center to review it.');
 elsif not p_admin then raise exception 'Entra administrator access required';
 elsif p_action='invite' then
  insert into public.payment_members(email) values(lower(p_data->>'email')) returning * into m;
  perform public.payment_mail(m.id::text,m.email,'You are invited to Flat Reality Payment Center','You have been invited as a contributor. Open Payment Center and enter this email address to receive a sign-in code. Documents will be shared separately.');
 elsif p_action='import_member' then
  insert into public.payment_members(email,name,workspace_id,entra_object_id,payment_method)
  values(p_data->>'email',p_data->>'name',p_data->>'workspace_id',nullif(p_data->>'entra_object_id',''),p_data->>'payment_method') returning * into m;
  perform public.payment_mail(m.id::text,m.email,'Your Flat Reality Payment Center is ready','Your Workspace profile has been connected to Payment Center. Sign in with your invited email or linked Entra identity.');
 elsif p_action='refresh_member' then
  update public.payment_members set name=p_data->>'name',entra_object_id=nullif(p_data->>'entra_object_id',''),payment_method=p_data->>'payment_method' where id=(p_data->>'id')::uuid;
 elsif p_action='set_active' then
  target=(p_data->>'id')::uuid;
  if target=p_actor then raise exception 'The current administrator cannot deactivate their own account'; end if;
  update public.payment_members set active=(p_data->>'active')::boolean where id=target;
  if not (p_data->>'active')::boolean then
   delete from public.payment_sessions where member_id=target;
   delete from public.payment_codes where email=(select email from public.payment_members where id=target);
  end if;
 elsif p_action='company_share' then
  -- Lock a common row to serialize the company pool across different member updates.
  perform pg_advisory_xact_lock(7812041);
  target=(p_data->>'id')::uuid; sh=(p_data->>'share')::numeric;
  select coalesce(sum(company_share),0) into total from public.payment_members where id<>target;
  if sh<0 or total+sh>100 then raise exception 'Total Flat Reality revenue shares cannot exceed 100%%'; end if;
  update public.payment_members set company_share=sh where id=target;
 elsif p_action='save_group' then
  if coalesce(p_data#>>'{group,id}','')='' then
   insert into public.payment_groups(name,project,description,basis,fields,reports) values(p_data#>>'{group,name}',p_data#>>'{group,project}',p_data#>>'{group,description}',p_data#>>'{group,basis}',p_data#>'{group,fields}',p_data#>'{group,reports}');
  else
   update public.payment_groups set name=p_data#>>'{group,name}',project=p_data#>>'{group,project}',description=p_data#>>'{group,description}',basis=p_data#>>'{group,basis}',fields=p_data#>'{group,fields}',reports=p_data#>'{group,reports}' where id=(p_data#>>'{group,id}')::uuid;
  end if;
 elsif p_action='save_allocation' then
  target=(p_data->>'memberId')::uuid;gid=(p_data->>'groupId')::uuid;sh=(p_data->>'share')::numeric;
  select * into g from public.payment_groups where id=gid for update;
  if not found then raise exception 'Group not found'; end if;
  select coalesce(sum(share),0) into total from public.payment_allocations where group_id=gid and member_id<>target;
  if sh<0 or total+sh>100 then raise exception 'Total group shares cannot exceed 100%%'; end if;
  insert into public.payment_allocations(member_id,group_id,share,contract_url,values) values(target,gid,sh,coalesce(p_data->>'contractUrl',''),p_data->'values')
  on conflict(member_id,group_id) do update set share=excluded.share,contract_url=excluded.contract_url,values=excluded.values;
 elsif p_action='review_supplier' then
  select * into r from public.payment_revisions where id=(p_data->>'id')::uuid for update;
  if not found or r.status<>'pending' then raise exception 'This update has already been reviewed'; end if;
  if p_data->>'decision' not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
  if p_data->>'decision'='rejected' and length(trim(coalesce(p_data->>'reason','')))=0 then raise exception 'A rejection reason is required'; end if;
  update public.payment_revisions set status=p_data->>'decision',reason=coalesce(p_data->>'reason',''),reviewed_at=now(),reviewed_by=p_actor where id=r.id;
  if p_data->>'decision'='approved' then update public.payment_members set approved_supplier=r.data where id=r.member_id; end if;
  select * into m from public.payment_members where id=r.member_id;
  perform public.payment_mail(r.id::text||':decision',m.email,'Your supplier update was '||(p_data->>'decision'),coalesce(nullif(p_data->>'reason',''),'Open Payment Center to view your supplier profile.'));
 else raise exception 'Unknown payment command';
 end if;
 insert into public.payment_audit(actor_id,event,target) values(p_actor,p_action,coalesce(p_data->>'id',p_data->>'memberId',p_data->>'workspace_id',p_actor::text));
end $$;

revoke all on function public.payment_rate(text,integer),public.payment_request_code(text,text),public.payment_verify_code(text,text,text),public.payment_mail(text,text,text,text),public.payment_command(uuid,boolean,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.payment_rate(text,integer),public.payment_request_code(text,text),public.payment_verify_code(text,text,text),public.payment_mail(text,text,text,text),public.payment_command(uuid,boolean,text,jsonb,text) to service_role;
