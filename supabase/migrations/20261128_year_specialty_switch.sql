-- STUDY YEAR / SPECIALTY SWITCHING (2026-11-28). Students may now change
-- their année and spécialité at any time (app/dashboard/(shell)/settings,
-- PATCH /api/profile). The app works without this file; it adds the
-- database's own guarantees. Idempotent: safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Data fix: Médecine's level-6 year is stored as "4ème année" (verified on
--    the live GET /api/curriculum/years?specialtyId=1), so a 6th-year student
--    saw "4ème année" twice and no "6ème année" in the year pickers, and the
--    Copilot was told the wrong year. The app already shows each level's own
--    name (lib/academic-year-name.ts); this corrects the row itself.
-- ---------------------------------------------------------------------------
update public.curriculum_academic_years y
   set name = '6ème année'
  from public.curriculum_specialties s
 where s.id = y.specialty_id
   and s.name = 'Médecine'
   and y.level = 6
   and y.name is distinct from '6ème année';

-- ---------------------------------------------------------------------------
-- 2. Quota firewall: a change of study year or specialty can never carry a
--    change of quota or billing state. Allowances and usage counters live in
--    `subscriptions` (one row per user_id, no client access, never written by
--    a profile update) and in three columns of the same `profiles` row, guarded
--    here: module_exam_regenerations_used (lifetime regenerations), trial_ends_at
--    and created_at (the trial window, lib/trial.ts). The reserve/refund
--    functions update module_exam_regenerations_used on its own, never together
--    with the curriculum pair, so they are not affected.
-- ---------------------------------------------------------------------------

-- FUNCTION  profiles_curriculum_switch_guard() → trigger
--   Purpose     Refuses an UPDATE of `profiles` that changes specialty_id or
--               academic_year_id AND, in the same statement, any quota or
--               trial column (module_exam_regenerations_used, trial_ends_at,
--               created_at). Columns are read through to_jsonb, so a project
--               that has not run an older migration yet compares null with null.
--   Returns     NEW, unchanged, when the update is allowed.
--   Runs as     the caller; language plpgsql; search_path = public.
--   Trigger     profiles_curriculum_switch_guard_trg: before update of
--               specialty_id, academic_year_id on profiles, for each row.
create or replace function public.profiles_curriculum_switch_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  guarded text;
begin
  if new.specialty_id is not distinct from old.specialty_id
     and new.academic_year_id is not distinct from old.academic_year_id then
    return new;
  end if;
  foreach guarded in array array['module_exam_regenerations_used', 'trial_ends_at', 'created_at'] loop
    if (to_jsonb(new) -> guarded) is distinct from (to_jsonb(old) -> guarded) then
      raise exception 'profiles: a change of study year or specialty cannot also change %', guarded
        using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists profiles_curriculum_switch_guard_trg on public.profiles;
create trigger profiles_curriculum_switch_guard_trg
  before update of specialty_id, academic_year_id on public.profiles
  for each row execute function public.profiles_curriculum_switch_guard();

notify pgrst, 'reload schema';
