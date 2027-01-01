-- ============================================================================
-- « AI military chat » (/admin): a post for the pages themselves, SLD-SCREEN
-- (lib/military/units.ts, app/api/trouble/route.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- It can be run before the new version is online: the current one is not affected.
-- Until it is run, the site works as usual and the other posts go on reporting;
-- only the pages that break on a student's device are not written down yet.
--
-- What it does: one more line in the list of posts, and its activity (how many
-- devices were seen in the last 24 hours, counted in the list of devices that
-- already exists). Nothing is deleted or changed otherwise.
-- ============================================================================

begin;

insert into public.ai_military_posts (unit_code, position, unit_role, corps, post, activity_label) values
  ('SLD-SCREEN', 8, 'soldier', 'SCREEN CORPS', 'Pages and server answers, as students'' browsers receive them', 'Devices seen, last 24 h')
on conflict (unit_code) do update set
  position = excluded.position,
  unit_role = excluded.unit_role,
  corps = excluded.corps,
  post = excluded.post,
  activity_label = excluded.activity_label;

-- The same function as in 20261224_ai_military_chat.sql, with one more post.
create or replace function public.ai_military_activity(p_unit_code text)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since constant timestamptz := now() - interval '24 hours';
  v_count bigint := 0;
  v_more bigint;
begin
  case p_unit_code
    when 'OFC-QUARTERMASTER' then
      select coalesce(sum(u.real_generation_count), 0) into v_count
      from public.platform_daily_generation_usage u where u.usage_date = (now() at time zone 'UTC')::date;
    when 'OFC-PAYMASTER' then
      select count(*) into v_count from public.payments p where p.status = 'paid' and p.updated_at >= v_since;
      if to_regclass('public.baridimob_payments') is not null then
        select count(*) into v_more from public.baridimob_payments b where b.status = 'activated' and b.reviewed_at >= v_since;
        v_count := v_count + v_more;
      end if;
    when 'SLD-SUPPLY' then
      select count(*) into v_count from public.ai_generation_ledger l where l.status = 'ready' and l.created_at >= v_since;
    when 'SLD-COPILOT' then
      select count(*) into v_count from public.activity_events e
      where e.kind in ('copilot_dashboard', 'copilot_workspace') and e.created_at >= v_since;
    when 'SLD-STUDIO' then
      select count(*) into v_count from public.activity_events e
      where e.kind in ('studio_resume', 'studio_qcm', 'studio_cas_clinique', 'explication', 'mindmap', 'exam') and e.created_at >= v_since;
    when 'SLD-TABLEAU' then
      select count(*) into v_count from public.tableau_lessons t where t.created_at >= v_since;
    when 'SLD-INTAKE' then
      select count(*) into v_count from public.studio_courses c where c.created_at >= v_since;
      if to_regclass('public.vocal_jobs') is not null then
        select count(*) into v_more from public.vocal_jobs v where v.created_at >= v_since;
        v_count := v_count + v_more;
      end if;
    when 'SLD-SCREEN' then
      select count(*) into v_count from public.user_devices d where d.last_seen_at >= v_since;
    else
      return null;
  end case;
  return v_count;
exception when others then
  return null;
end;
$$;

revoke all on function public.ai_military_activity(text) from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
