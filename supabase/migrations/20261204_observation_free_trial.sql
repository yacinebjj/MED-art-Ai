-- Observation médicale — one free generation per free account (lifetime).
--
-- Additive and idempotent: run it once in the Supabase SQL editor. Safe to
-- run before or after the matching deploy: the app that predates it never
-- reads the new column, and the two functions keep their exact behaviour for
-- every counter they already knew (only their allow-list grows by one).
--
-- The trial is counted by the same atomic check-and-increment as the other
-- free-trial counters (reserve_usage_counter: UPDATE … WHERE used < cap
-- RETURNING), so concurrent requests can never get two free generations.

alter table subscriptions add column if not exists free_observations_used integer not null default 0;

create or replace function reserve_usage_counter(p_user_id text, p_column text, p_cap integer)
returns integer
language plpgsql
as $$
declare
  v_new integer;
begin
  if p_column not in ('courses_created_used', 'exams_used', 'syntheses_used', 'free_courses_used', 'free_messages_used', 'free_observations_used') then
    raise exception 'reserve_usage_counter: unknown counter %', p_column;
  end if;
  execute format(
    'update subscriptions set %1$I = %1$I + 1, updated_at = now() where user_id = $1 and %1$I < $2 returning %1$I',
    p_column
  ) into v_new using p_user_id, p_cap;
  return v_new;
end;
$$;

create or replace function refund_usage_counter(p_user_id text, p_column text)
returns void
language plpgsql
as $$
begin
  if p_column not in ('courses_created_used', 'exams_used', 'syntheses_used', 'free_courses_used', 'free_messages_used', 'free_observations_used') then
    raise exception 'refund_usage_counter: unknown counter %', p_column;
  end if;
  execute format('update subscriptions set %1$I = greatest(%1$I - 1, 0), updated_at = now() where user_id = $1', p_column)
    using p_user_id;
end;
$$;

-- Same privileges as 20261007_monetization.sql: callable by the server (service role) only.
revoke execute on function reserve_usage_counter(text, text, integer) from public, anon, authenticated;
revoke execute on function refund_usage_counter(text, text) from public, anon, authenticated;
grant execute on function reserve_usage_counter(text, text, integer) to service_role;
grant execute on function refund_usage_counter(text, text) to service_role;

-- The API reads the new column right away.
notify pgrst, 'reload schema';
