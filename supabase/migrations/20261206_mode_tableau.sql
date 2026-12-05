-- Mode Tableau — the live animated whiteboard lesson in both Copilots.
--
-- Additive and idempotent: run it once in the Supabase SQL editor. Until it
-- has run, the app shows Mode Tableau as unavailable and every other quota
-- behaves exactly as before (the new columns are read on their own, never
-- by the shared subscription column lists).
--
--  - free accounts: 1 lesson in their lifetime (free_tableau_used);
--  - paid plans: 2 lessons per rolling 24 h (tableau_daily_used, with the same
--    window as the other daily counters: tableau_daily_reset_at);
--  - at most 5 mic questions per lesson, within 12 h (tableau_lessons).
-- Both counters use the same atomic check-and-increment as every other
-- counter (reserve_usage_counter: UPDATE … WHERE used < cap RETURNING).

alter table subscriptions add column if not exists free_tableau_used integer not null default 0;
alter table subscriptions add column if not exists tableau_daily_used integer not null default 0;
alter table subscriptions add column if not exists tableau_daily_reset_at timestamptz;

-- The complete allow-list of 20261204_observation_free_trial.sql, plus the two Mode Tableau counters.
create or replace function reserve_usage_counter(p_user_id text, p_column text, p_cap integer)
returns integer
language plpgsql
as $$
declare
  v_new integer;
begin
  if p_column not in ('courses_created_used', 'exams_used', 'syntheses_used', 'free_courses_used', 'free_messages_used', 'free_observations_used', 'free_tableau_used', 'tableau_daily_used') then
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
  if p_column not in ('courses_created_used', 'exams_used', 'syntheses_used', 'free_courses_used', 'free_messages_used', 'free_observations_used', 'free_tableau_used', 'tableau_daily_used') then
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

-- One row per lesson started (its id is the lessonId the client sends with a question).
-- Never stores the lesson itself: only bookkeeping.
create table if not exists tableau_lessons (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  surface text not null check (surface in ('dashboard', 'workspace')),
  course_slug text,
  title text,
  model text,
  beats integer not null default 0,
  questions_used integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists tableau_lessons_user_created_idx on tableau_lessons (user_id, created_at desc);
alter table tableau_lessons enable row level security; -- no policies: service_role only
revoke all on tableau_lessons from public, anon, authenticated;

-- One question slot, atomically: the lesson must belong to the student, be
-- less than 12 h old and have used fewer than p_cap questions. Returns the
-- new count, or null when refused.
create or replace function reserve_tableau_question(p_lesson_id uuid, p_user_id text, p_cap integer)
returns integer
language plpgsql
as $$
declare
  v_new integer;
begin
  update tableau_lessons
     set questions_used = questions_used + 1
   where id = p_lesson_id
     and user_id = p_user_id
     and questions_used < p_cap
     and created_at > now() - interval '12 hours'
  returning questions_used into v_new;
  return v_new;
end;
$$;

create or replace function refund_tableau_question(p_lesson_id uuid, p_user_id text)
returns void
language plpgsql
as $$
begin
  update tableau_lessons
     set questions_used = greatest(questions_used - 1, 0)
   where id = p_lesson_id
     and user_id = p_user_id;
end;
$$;

revoke execute on function reserve_tableau_question(uuid, text, integer) from public, anon, authenticated;
revoke execute on function refund_tableau_question(uuid, text) from public, anon, authenticated;
grant execute on function reserve_tableau_question(uuid, text, integer) to service_role;
grant execute on function refund_tableau_question(uuid, text) to service_role;

-- The API reads the new columns and functions right away.
notify pgrst, 'reload schema';
