-- Uses the existing Workspace SMTP account without activating unrelated HR automations.
create table public.payment_settings (
 id boolean primary key default true check(id),
 otp_secret text not null default (gen_random_uuid()::text||gen_random_uuid()::text)
);
insert into public.payment_settings(id) values(true);
alter table public.payment_settings enable row level security;
revoke all on public.payment_settings from public,anon,authenticated;
grant select on public.payment_settings to service_role;

create table public.payment_mail_queue (
 id uuid primary key default gen_random_uuid(),dedupe_key text unique not null,recipient text not null,content jsonb not null,
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','uncertain')),
 attempts integer not null default 0,available_at timestamptz not null default now(),claimed_at timestamptz,sent_at timestamptz,last_error text,created_at timestamptz not null default now()
);
alter table public.payment_mail_queue enable row level security;
revoke all on public.payment_mail_queue from public,anon,authenticated;
grant select,insert,update,delete on public.payment_mail_queue to service_role;
create index payment_mail_pending on public.payment_mail_queue(available_at) where status='pending';

create or replace function public.payment_mail(p_key text,p_recipient text,p_title text,p_message text) returns void language plpgsql security invoker set search_path='' as $$
begin
 insert into public.payment_mail_queue(dedupe_key,recipient,content)
 values('payment:'||p_key,p_recipient,jsonb_build_object('title',p_title,'message',p_message)) on conflict(dedupe_key) do nothing;
end $$;

create function public.payment_mail_claim() returns setof public.payment_mail_queue language plpgsql security invoker set search_path='' as $$
begin
 update public.payment_mail_queue set status='uncertain',last_error='Worker interrupted; verify delivery before retrying.' where status='sending' and claimed_at<now()-interval '5 minutes';
 return query update public.payment_mail_queue set status='sending',claimed_at=now(),attempts=attempts+1 where id in
 (select id from public.payment_mail_queue where status='pending' and available_at<=now() and attempts<5 order by created_at for update skip locked limit 10) returning *;
end $$;
revoke all on function public.payment_mail_claim() from public,anon,authenticated;
grant execute on function public.payment_mail_claim() to service_role;

create index payment_allocations_group on public.payment_allocations(group_id);
create index payment_revisions_member on public.payment_revisions(member_id);
create index payment_revisions_reviewer on public.payment_revisions(reviewed_by);
create index payment_audit_actor on public.payment_audit(actor_id);
alter table public.payment_groups add column icon_path text not null default '';
do $$ begin
 if to_regclass('storage.buckets') is not null then
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('payment-group-icons','payment-group-icons',false,2097152,array['image/png','image/jpeg','image/webp']) on conflict(id) do nothing;
 end if;
end $$;
