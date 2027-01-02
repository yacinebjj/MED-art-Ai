-- ============================================================================
-- Request limits counted once for the whole site (lib/rate-limit-shared.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, the site works exactly as before: each server copy keeps
-- its own count in memory.
--
-- What it adds: one small table and one function, both closed to browsers.
-- The key is a fingerprint (sha256) of « route:student » or « route:address »:
-- no name, e-mail or address is written here. Rows disappear by themselves.
-- ============================================================================

-- Unlogged: these counts live a few minutes and may be lost in a crash.
create unlogged table if not exists public.rate_limit_counters (
  key text primary key check (char_length(key) = 64),
  used integer not null default 0,
  reset_at timestamptz not null
);

create index if not exists rate_limit_counters_reset_idx on public.rate_limit_counters (reset_at);

alter table public.rate_limit_counters enable row level security;
revoke all on table public.rate_limit_counters from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limit_counters to service_role;

-- FUNCTION  rate_limit_hit(p_key text, p_window_ms integer) → (requests_used, reset_in_ms)
--   Purpose     Counts one request under p_key and says how many were made in
--               the current window, and when the window ends. The caller
--               compares with its own limit.
--   Runs as     its owner (SECURITY DEFINER), for the server only.
--   Called by   lib/rate-limit-shared.ts
create or replace function public.rate_limit_hit(p_key text, p_window_ms integer)
returns table (requests_used integer, reset_in_ms integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_end timestamptz := v_now + make_interval(secs => p_window_ms / 1000.0);
begin
  if p_key is null or char_length(p_key) <> 64 or p_window_ms is null or p_window_ms < 1000 or p_window_ms > 86400000 then
    raise exception 'rate_limit_hit: bad arguments' using errcode = '22023';
  end if;

  -- Now and then, one request clears a few finished windows.
  if random() < 0.02 then
    delete from rate_limit_counters old
     where old.key in (
       select done.key from rate_limit_counters done
        where done.reset_at < v_now - interval '1 hour'
        limit 200
        for update skip locked
     );
  end if;

  return query
  insert into rate_limit_counters as c (key, used, reset_at)
  values (p_key, 1, v_end)
  on conflict (key) do update
     set used = case when c.reset_at <= v_now then 1 else c.used + 1 end,
         reset_at = case when c.reset_at <= v_now then v_end else c.reset_at end
  returning c.used, least(p_window_ms, greatest(0, ceil(extract(epoch from (c.reset_at - v_now)) * 1000)))::integer;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer) to service_role;

notify pgrst, 'reload schema';
