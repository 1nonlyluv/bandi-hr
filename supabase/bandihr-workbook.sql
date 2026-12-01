begin;

create table if not exists public.bandihr_schedule_months (
  month_key text primary key,
  uploaded_at timestamptz not null,
  revision uuid not null,
  payload jsonb not null
);

alter table public.bandihr_schedule_months
  drop constraint if exists bandihr_schedule_months_month_key_check,
  add constraint bandihr_schedule_months_month_key_check
    check (month_key ~ '^20[2-9][0-9]-(0[1-9]|1[0-2])$' and month_key >= '2026-12');

create table if not exists public.bandihr_admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);

create table if not exists public.bandihr_login_limits (
  address_hash text primary key,
  window_start timestamptz not null,
  attempts integer not null
);

alter table public.bandihr_schedule_months enable row level security;
alter table public.bandihr_admin_sessions enable row level security;
alter table public.bandihr_login_limits enable row level security;

revoke all on public.bandihr_schedule_months, public.bandihr_admin_sessions,
  public.bandihr_login_limits from public, anon, authenticated;
grant select, insert, update, delete on public.bandihr_schedule_months, public.bandihr_admin_sessions,
  public.bandihr_login_limits to service_role;

create or replace function public.bandihr_record_login_attempt(address text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  total integer;
  cutoff timestamptz := now() - interval '5 minutes';
begin
  delete from public.bandihr_admin_sessions where expires_at <= now();
  delete from public.bandihr_login_limits where window_start < cutoff;
  insert into public.bandihr_login_limits as limits (address_hash, window_start, attempts)
    values (address, now(), 1)
    on conflict (address_hash) do update
      set attempts = least(limits.attempts + 1, 11)
    returning attempts into total;
  return total <= 10;
end;
$$;

create or replace function public.bandihr_publish_months(
  received_at timestamptz, upload_revision uuid, month_payloads jsonb
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  kst_day date := (received_at at time zone 'Asia/Seoul')::date;
  current_key text := to_char(kst_day, 'YYYY-MM');
  next_month date := (date_trunc('month', kst_day::timestamp) + interval '1 month')::date;
  next_key text := to_char(next_month, 'YYYY-MM');
begin
  if kst_day < date '2026-12-01' or not (month_payloads ? current_key)
    or exists (
      select 1 from jsonb_object_keys(month_payloads) as months(key)
      where key <> current_key and (key <> next_key or kst_day < next_month - 7)
    )
  then
    raise exception 'Invalid publication month';
  end if;

  perform pg_advisory_xact_lock(740143882);
  if exists (
    select 1 from public.bandihr_schedule_months
    where month_payloads ? month_key and uploaded_at >= received_at
  ) then
    return false;
  end if;

  insert into public.bandihr_schedule_months (month_key, uploaded_at, revision, payload)
    select key, received_at, upload_revision, value from jsonb_each(month_payloads)
    on conflict (month_key) do update set uploaded_at = excluded.uploaded_at,
      revision = excluded.revision, payload = excluded.payload;
  return true;
end;
$$;

revoke all on function public.bandihr_record_login_attempt(text),
  public.bandihr_publish_months(timestamptz, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bandihr_record_login_attempt(text),
  public.bandihr_publish_months(timestamptz, uuid, jsonb) to service_role;

commit;
