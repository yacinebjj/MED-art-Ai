-- Vocal du prof → explication exhaustive en darija (app/api/vocal/*, lib/vocal/*).
-- One row per recording. Only the service role (API routes) touches it: RLS on,
-- no policy, every grant revoked from anon/authenticated.
-- Quota: 1 successful vocal per student per rolling 24 h. A failed job is
-- refunded (counts_quota=false, charged_at=null); claimed_at still caps raw
-- attempts at 5 / 24 h so a broken file can't be replayed forever.

create table if not exists public.vocal_jobs (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'uploading' check (status in ('uploading', 'processing', 'done', 'failed')),
  stage text,
  kind text not null default 'td',
  topic text,
  file_name text,
  file_size bigint not null default 0,
  mime_type text,
  parts integer not null default 0,
  audio_sha256 text,
  counts_quota boolean not null default false,
  claimed_at timestamptz,
  charged_at timestamptz,
  source_seconds integer,
  processed_seconds integer,
  model text,
  title text,
  result_md text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists vocal_jobs_user_created_idx on public.vocal_jobs (user_id, created_at desc);
create index if not exists vocal_jobs_audio_sha_idx on public.vocal_jobs (audio_sha256) where status = 'done';

alter table public.vocal_jobs enable row level security;
revoke all on public.vocal_jobs from public, anon, authenticated;
grant all on public.vocal_jobs to service_role;

-- Why this student can't start a vocal now (jsonb), or null when they can.
create or replace function public.vocal_quota_block(p_user_id uuid, p_except uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next timestamptz;
  v_attempts integer;
begin
  if exists (
    select 1 from public.vocal_jobs
    where user_id = p_user_id and id is distinct from p_except
      and status = 'processing' and updated_at > now() - interval '6 minutes'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  select max(charged_at) + interval '24 hours' into v_next
  from public.vocal_jobs
  where user_id = p_user_id and id is distinct from p_except
    and status = 'done' and counts_quota and charged_at > now() - interval '24 hours';
  if v_next is not null then
    return jsonb_build_object('ok', false, 'reason', 'quota', 'next_at', v_next);
  end if;

  select count(*), min(claimed_at) + interval '24 hours' into v_attempts, v_next
  from public.vocal_jobs
  where user_id = p_user_id and id is distinct from p_except
    and claimed_at > now() - interval '24 hours';
  if v_attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'attempts', 'next_at', v_next);
  end if;

  return null;
end;
$$;

-- Reserve an upload slot (before the browser sends a single byte).
create or replace function public.vocal_reserve_job(
  p_user_id uuid,
  p_job_id uuid,
  p_kind text,
  p_topic text,
  p_file_name text,
  p_file_size bigint,
  p_mime_type text,
  p_parts integer,
  p_unlimited boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_block jsonb;
  v_gone jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('vocal_jobs:' || p_user_id::text, 0));
  if not p_unlimited then
    v_block := public.vocal_quota_block(p_user_id, null);
    if v_block is not null then
      return v_block;
    end if;
  end if;

  with gone as (
    delete from public.vocal_jobs
    where user_id = p_user_id and status = 'uploading'
    returning id, parts
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'parts', parts)), '[]'::jsonb) into v_gone from gone;

  insert into public.vocal_jobs (id, user_id, status, stage, kind, topic, file_name, file_size, mime_type, parts)
  values (p_job_id, p_user_id, 'uploading', 'upload', p_kind, p_topic, p_file_name, p_file_size, p_mime_type, p_parts);

  return jsonb_build_object('ok', true, 'abandoned', v_gone);
end;
$$;

-- Atomic start (double clicks, two tabs): uploading → processing, charged now.
create or replace function public.vocal_claim_job(p_user_id uuid, p_job_id uuid, p_unlimited boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_block jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('vocal_jobs:' || p_user_id::text, 0));
  if not p_unlimited then
    v_block := public.vocal_quota_block(p_user_id, p_job_id);
    if v_block is not null then
      return v_block;
    end if;
  end if;

  update public.vocal_jobs
  set status = 'processing', stage = 'queued', claimed_at = now(), charged_at = now(),
      counts_quota = true, error = null, updated_at = now()
  where id = p_job_id and user_id = p_user_id and status = 'uploading';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'state');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.vocal_quota_block(uuid, uuid) from public, anon, authenticated;
revoke all on function public.vocal_reserve_job(uuid, uuid, text, text, text, bigint, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.vocal_claim_job(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.vocal_quota_block(uuid, uuid) to service_role;
grant execute on function public.vocal_reserve_job(uuid, uuid, text, text, text, bigint, text, integer, boolean) to service_role;
grant execute on function public.vocal_claim_job(uuid, uuid, boolean) to service_role;

-- Private bucket for the 5 MB slices (also created on first use by the API).
insert into storage.buckets (id, name, public, file_size_limit)
values ('vocal-sessions', 'vocal-sessions', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

notify pgrst, 'reload schema';
