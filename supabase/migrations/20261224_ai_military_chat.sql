-- AI military chat (/admin?tab=military) — 2026-12-24.
-- À exécuter à la main dans l'éditeur SQL de Supabase (en une seule fois).
-- Idempotent : peut être relancé sans effet de bord ; aucune donnée existante
-- (étudiants, cours, paiements, quotas) n'est modifiée, seulement comptée.
-- Tant que ce script n'est pas appliqué, l'application fonctionne normalement :
-- le signalement se met en pause de lui-même et l'onglet affiche honnêtement
-- « registry not deployed ».
--
-- Ce qu'il crée :
--   1. ai_military_posts       : l'effectif (HQ, 2 officiers, 5 soldats) ;
--   2. ai_military_dispatches  : le registre des dépêches (incidents, saluts, ordres) ;
--   3. les fonctions du serveur (signaler, battement du QG, tableau de situation) ;
--   4. le salut quotidien de 08:00 Africa/Algiers (07:00 UTC), planifié par pg_cron.
--
-- Accès : RLS active, aucune policy, aucun droit pour anon et authenticated.
-- Seul le serveur (service_role) lit et écrit, après avoir vérifié l'admin
-- (lib/admin/guard.ts) ; aucun navigateur ne peut toucher ces tables.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. L'effectif
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists public.ai_military_posts (
  unit_code text primary key check (unit_code ~ '^[A-Z0-9-]{2,40}$'),
  position smallint not null default 0,
  unit_role text not null check (unit_role in ('soldier', 'officer', 'command')),
  corps text not null check (char_length(corps) between 2 and 60),
  post text not null check (char_length(post) between 2 and 160),
  activity_label text check (activity_label is null or char_length(activity_label) <= 80),
  -- Ligne du QG uniquement : ce qu'un serveur de production a confirmé en dernier.
  commit_sha text check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,40}$'),
  daily_ceiling integer check (daily_ceiling is null or daily_ceiling > 0),
  confirmed_at timestamptz,
  deployed_at timestamptz not null default now()
);

alter table public.ai_military_posts enable row level security;
revoke all on table public.ai_military_posts from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_military_posts to service_role;

insert into public.ai_military_posts (unit_code, position, unit_role, corps, post, activity_label) values
  ('HQ-01',             0, 'command', 'HIGH COMMAND',  'Headquarters: daily 08:00 salute and orders of the President', null),
  ('OFC-QUARTERMASTER', 1, 'officer', 'TREASURY CORPS', 'Daily AI ceilings and student quotas',                        'Generations counted today (UTC)'),
  ('OFC-PAYMASTER',     2, 'officer', 'TREASURY CORPS', 'Payments, from checkout to access granted (Chargily, BaridiMob)', 'Payments settled, last 24 h'),
  ('SLD-SUPPLY',        3, 'soldier', 'SIGNAL CORPS',   'AI supply line: provider keys and credit',                     'AI outputs received and stored, last 24 h'),
  ('SLD-COPILOT',       4, 'soldier', 'COPILOT CORPS',  'Dashboard and Workspace Copilot answers',                      'Copilot questions, last 24 h'),
  ('SLD-STUDIO',        5, 'soldier', 'STUDIO CORPS',   'Studio generation and exams, down to the final save',          'Studio launches, last 24 h'),
  ('SLD-TABLEAU',       6, 'soldier', 'TABLEAU CORPS',  'Mode Tableau Live lessons',                                    'Board lessons, last 24 h'),
  ('SLD-INTAKE',        7, 'soldier', 'INTAKE CORPS',   'Courses, scans and voice recordings sent by students',         'Courses and recordings received, last 24 h')
on conflict (unit_code) do update set
  position = excluded.position,
  unit_role = excluded.unit_role,
  corps = excluded.corps,
  post = excluded.post,
  activity_label = excluded.activity_label;

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Le registre des dépêches
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists public.ai_military_dispatches (
  id bigint generated always as identity primary key,
  -- Un même problème = une seule ligne, dont le compteur monte (anti-spam).
  fingerprint text not null unique check (char_length(fingerprint) between 8 and 120),
  message_type text not null check (message_type in ('incident', 'daily_salute', 'commander_note')),
  unit_role text not null check (unit_role in ('soldier', 'officer', 'command')),
  unit_code text not null check (unit_code ~ '^[A-Z0-9-]{2,40}$'),
  corps text not null check (char_length(corps) between 2 and 60),
  severity text not null check (severity in ('critical', 'warning', 'info')),
  status text not null default 'new' check (status in ('new', 'acknowledged', 'resolved')),
  route text check (route is null or char_length(route) <= 160),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{2,60}$'),
  title text not null check (char_length(title) between 1 and 200),
  body_en text not null check (char_length(body_en) between 1 and 6000),
  -- Faits courts uniquement (outil, étape, statut). Jamais d'adresse : le « @ » est refusé.
  sanitized_context jsonb not null default '{}'::jsonb
    check (jsonb_typeof(sanitized_context) = 'object' and char_length(sanitized_context::text) <= 2000 and position('@' in sanitized_context::text) = 0),
  occurrence_count integer not null default 1 check (occurrence_count >= 1),
  -- Étudiants distincts touchés : seulement leur nombre. Les empreintes à sens
  -- unique qui servent à les compter ne quittent jamais la base.
  affected_users_count integer check (affected_users_count is null or affected_users_count >= 0),
  affected_keys text[] not null default '{}',
  -- Fois où le problème est revenu après avoir été résolu.
  recurrence_count integer not null default 0 check (recurrence_count >= 0),
  commit_sha text check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,40}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  resolved_at timestamptz
);

create index if not exists ai_military_dispatches_last_seen_idx on public.ai_military_dispatches (last_seen_at desc);
create index if not exists ai_military_dispatches_open_idx on public.ai_military_dispatches (unit_code, severity)
  where message_type = 'incident' and status <> 'resolved';

alter table public.ai_military_dispatches enable row level security;
revoke all on table public.ai_military_dispatches from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_military_dispatches to service_role;

-- Le texte d'un incident est toujours recomposé à partir des colonnes : il ne
-- peut jamais contredire le compteur, la sévérité ou le statut affichés.
create or replace function public.ai_military_compose()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_facts text;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.acknowledged_at := case new.status when 'acknowledged' then now() when 'new' then null else new.acknowledged_at end;
    new.resolved_at := case new.status when 'resolved' then now() else null end;
  end if;

  if new.message_type <> 'incident' then
    return new;
  end if;

  new.affected_users_count := nullif(cardinality(new.affected_keys), 0);

  -- Règle fixe : 25 occurrences ou 10 étudiants différents = critique.
  if new.severity = 'warning' and (new.occurrence_count >= 25 or coalesce(new.affected_users_count, 0) >= 10) then
    new.severity := 'critical';
    new.sanitized_context := new.sanitized_context || jsonb_build_object('escalated', 'threshold reached');
  end if;

  select string_agg(e.key || '=' || e.value, ', ' order by e.key) into v_facts
  from jsonb_each_text(new.sanitized_context) as e;

  new.body_en := concat_ws(E'\n',
    '[MILITARY SALUTE — STANDING AT ATTENTION]',
    'Mr. President Drouche Yacine, Sir.',
    format('Unit %s (%s / %s) reporting a verified %s anomaly at %s.',
      new.unit_code, upper(new.unit_role), new.corps, upper(new.severity), coalesce(new.route, 'an unlisted position')),
    format('Finding: %s.', new.title),
    format('Coordinates: %s | Commit: %s | Occurrences: %s | Status: %s.',
      concat_ws(', ',
        coalesce(new.error_code, 'NO CODE'),
        v_facts,
        case when new.affected_users_count is not null then format('students affected=%s', new.affected_users_count) end,
        case when new.recurrence_count > 0 then format('returned after resolution=%s', new.recurrence_count) end),
      coalesce(left(new.commit_sha, 7), 'not exposed'),
      new.occurrence_count,
      case new.status
        when 'new' then 'AWAITING YOUR ORDERS'
        when 'acknowledged' then 'ACKNOWLEDGED BY YOUR COMMAND'
        else 'RESOLVED BY YOUR ORDER'
      end),
    case when new.status = 'new'
      then 'No autonomous action taken. Respectfully awaiting command, Sir.'
      else 'No autonomous action taken. Standing by, Sir.'
    end);
  return new;
end;
$$;

revoke all on function public.ai_military_compose() from public, anon, authenticated;

drop trigger if exists ai_military_compose on public.ai_military_dispatches;
create trigger ai_military_compose
  before insert or update on public.ai_military_dispatches
  for each row execute function public.ai_military_compose();

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Fonctions du serveur
-- ─────────────────────────────────────────────────────────────────────────

-- Signaler : une ligne par empreinte, compteur atomique. Un incident résolu qui
-- revient repart à zéro (« new ») et le dit (recurrence_count).
create or replace function public.ai_military_report(
  p_fingerprint text,
  p_unit_code text,
  p_severity text,
  p_route text,
  p_error_code text,
  p_title text,
  p_context jsonb default '{}'::jsonb,
  p_commit_sha text default null,
  p_occurrences integer default 1,
  p_affected_keys text[] default '{}'
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_post public.ai_military_posts%rowtype;
  v_id bigint;
begin
  select * into v_post from public.ai_military_posts p where p.unit_code = p_unit_code;
  if not found then
    raise exception 'unknown unit %', p_unit_code;
  end if;

  insert into public.ai_military_dispatches as d
    (fingerprint, message_type, unit_role, unit_code, corps, severity, route, error_code, title, body_en, sanitized_context, occurrence_count, affected_keys, commit_sha)
  values
    (p_fingerprint, 'incident', v_post.unit_role, v_post.unit_code, v_post.corps, p_severity, p_route, p_error_code, p_title, '-', coalesce(p_context, '{}'::jsonb),
     greatest(coalesce(p_occurrences, 1), 1), coalesce(p_affected_keys, '{}'), p_commit_sha)
  on conflict (fingerprint) do update set
    severity = case when d.status <> 'resolved' and d.severity = 'critical' then 'critical' else excluded.severity end,
    route = excluded.route,
    error_code = excluded.error_code,
    title = excluded.title,
    sanitized_context = excluded.sanitized_context
      || case when d.status <> 'resolved' and d.sanitized_context ? 'escalated' then jsonb_build_object('escalated', d.sanitized_context -> 'escalated') else '{}'::jsonb end,
    commit_sha = coalesce(excluded.commit_sha, d.commit_sha),
    occurrence_count = excluded.occurrence_count + case when d.status = 'resolved' then 0 else d.occurrence_count end,
    affected_keys = case when d.status = 'resolved' then excluded.affected_keys else (
      select coalesce(array_agg(k.key), '{}') from (select distinct u.key from unnest(d.affected_keys || excluded.affected_keys) as u(key) limit 2000) as k
    ) end,
    recurrence_count = d.recurrence_count + case when d.status = 'resolved' then 1 else 0 end,
    first_seen_at = case when d.status = 'resolved' then now() else d.first_seen_at end,
    last_seen_at = now(),
    status = case when d.status = 'resolved' then 'new' else d.status end
  returning d.id into v_id;
  return v_id;
end;
$$;

-- Battement du QG : la version en ligne et le plafond, tels qu'un serveur de
-- production les annonce (la base ne peut pas les connaître autrement).
create or replace function public.ai_military_heartbeat(p_commit_sha text, p_ceiling integer)
returns void
language sql
set search_path = ''
as $$
  update public.ai_military_posts
  set commit_sha = coalesce(p_commit_sha, commit_sha),
      daily_ceiling = coalesce(p_ceiling, daily_ceiling),
      confirmed_at = now()
  where unit_code = 'HQ-01';
$$;

-- Activité réelle d'un poste, comptée dans les tables existantes (lecture seule).
-- Source absente ou illisible = null : le poste est alors dit UNVERIFIED, jamais nominal.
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
    else
      return null;
  end case;
  return v_count;
exception when others then
  return null;
end;
$$;

-- Le salut est-il vraiment planifié ? Lu dans pg_cron lui-même.
create or replace function public.ai_military_schedule()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_job jsonb;
begin
  if to_regclass('cron.job') is null then
    return jsonb_build_object('active', false, 'reason', 'pg_cron is not enabled');
  end if;
  select jsonb_build_object('active', j.active, 'schedule', j.schedule, 'last_run_at', r.start_time, 'last_run_status', r.status)
  into v_job
  from cron.job j
  left join lateral (
    select d.start_time, d.status from cron.job_run_details d where d.jobid = j.jobid order by d.runid desc limit 1
  ) r on true
  where j.jobname = 'ai-military-chat-0800-dz'
  limit 1;
  return coalesce(v_job, jsonb_build_object('active', false, 'reason', 'the 08:00 job is not scheduled'));
exception when others then
  return jsonb_build_object('active', false, 'reason', 'the schedule could not be read');
end;
$$;

-- Tableau de situation : une seule lecture pour l'onglet et pour le salut.
create or replace function public.ai_military_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now constant timestamptz := clock_timestamp();
  v_day constant date := (v_now at time zone 'Africa/Algiers')::date;
  v_eight constant timestamptz := (v_day + time '08:00') at time zone 'Africa/Algiers';
  v_utc_day constant date := (v_now at time zone 'UTC')::date;
  v_hq public.ai_military_posts%rowtype;
  v_posts jsonb;
  v_counts jsonb;
  v_usage jsonb;
  v_salute jsonb;
  v_schedule jsonb;
begin
  select * into v_hq from public.ai_military_posts p where p.unit_code = 'HQ-01';

  select jsonb_agg(jsonb_build_object(
      'unit_code', p.unit_code, 'unit_role', p.unit_role, 'corps', p.corps, 'post', p.post,
      'activity', a.activity, 'activity_label', p.activity_label,
      'open_critical', o.critical, 'open_warning', o.warning,
      'state', case
        when o.critical > 0 then 'ALERT'
        when o.warning > 0 then 'CAUTION'
        when a.activity is null then 'UNVERIFIED'
        when a.activity = 0 then 'QUIET'
        else 'NOMINAL'
      end) order by p.position)
  into v_posts
  from public.ai_military_posts p
  cross join lateral (
    select count(*) filter (where d.severity = 'critical') as critical, count(*) filter (where d.severity = 'warning') as warning
    from public.ai_military_dispatches d
    where d.unit_code = p.unit_code and d.message_type = 'incident' and d.status <> 'resolved'
  ) o
  cross join lateral (select public.ai_military_activity(p.unit_code) as activity) a
  where p.unit_role <> 'command';

  select jsonb_build_object(
      'open_critical', count(*) filter (where d.status <> 'resolved' and d.severity = 'critical'),
      'open_warning', count(*) filter (where d.status <> 'resolved' and d.severity = 'warning'),
      'new_24h', count(*) filter (where d.first_seen_at >= v_now - interval '24 hours'),
      'resolved_24h', count(*) filter (where d.status = 'resolved' and d.resolved_at >= v_now - interval '24 hours'))
  into v_counts
  from public.ai_military_dispatches d where d.message_type = 'incident';

  begin
    select jsonb_build_object(
        'date', v_utc_day,
        'today', coalesce(sum(u.real_generation_count) filter (where u.usage_date = v_utc_day), 0),
        'yesterday', coalesce(sum(u.real_generation_count) filter (where u.usage_date = v_utc_day - 1), 0))
    into v_usage
    from public.platform_daily_generation_usage u where u.usage_date in (v_utc_day, v_utc_day - 1);
  exception when others then
    v_usage := null;
  end;

  select jsonb_build_object('id', d.id, 'at', d.first_seen_at) into v_salute
  from public.ai_military_dispatches d where d.fingerprint = 'daily_salute:' || v_day::text;

  v_schedule := public.ai_military_schedule();

  return jsonb_build_object(
    'generated_at', v_now,
    'counts', v_counts,
    'usage', v_usage,
    'production', jsonb_build_object('commit_sha', v_hq.commit_sha, 'daily_ceiling', v_hq.daily_ceiling, 'confirmed_at', v_hq.confirmed_at),
    'posts', coalesce(v_posts, '[]'::jsonb),
    'salute', jsonb_build_object(
      'schedule', v_schedule,
      'today', v_salute,
      'next_at', case when v_now < v_eight then v_eight else v_eight + interval '1 day' end,
      -- Dit franchement : planifié, 08:10 passées, rien n'a été publié aujourd'hui.
      'missed_today', coalesce((v_schedule ->> 'active')::boolean, false) and v_salute is null
        and v_now > v_eight + interval '10 minutes' and v_hq.deployed_at < v_eight));
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Le salut quotidien de 08:00 Africa/Algiers
-- ─────────────────────────────────────────────────────────────────────────

-- Une seule dépêche par date d'Algérie (empreinte unique) ; refuse de publier en
-- dehors de 08:00–08:59, donc jamais de salut antidaté. Purge au passage.
create or replace function public.ai_military_daily_salute()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now constant timestamptz := clock_timestamp();
  v_local constant timestamp := v_now at time zone 'Africa/Algiers';
  v_day constant date := v_local::date;
  v_report jsonb;
  v_counts jsonb;
  v_usage jsonb;
  v_production jsonb;
  v_ceiling text;
  v_posts text;
  v_nominal boolean;
  v_rows integer;
begin
  if v_local::time < time '08:00' or v_local::time >= time '09:00' then
    return 'refused: outside 08:00-08:59 Africa/Algiers';
  end if;
  if exists (select 1 from public.ai_military_dispatches d where d.fingerprint = 'daily_salute:' || v_day::text) then
    return 'already delivered';
  end if;

  v_report := public.ai_military_overview();
  v_counts := v_report -> 'counts';
  v_usage := v_report -> 'usage';
  v_production := v_report -> 'production';
  v_ceiling := coalesce(v_production ->> 'daily_ceiling', 'a ceiling not yet reported by the server');

  select string_agg(format('- %s: %s. %s', p ->> 'unit_code', p ->> 'state',
      case when jsonb_typeof(p -> 'activity') = 'number'
        then format('%s: %s.', p ->> 'activity_label', p ->> 'activity')
        else 'Activity could not be verified.'
      end) || format(' Open alerts: %s.', (p ->> 'open_critical')::int + (p ->> 'open_warning')::int), E'\n' order by o),
    bool_and(p ->> 'state' in ('NOMINAL', 'QUIET'))
  into v_posts, v_nominal
  from jsonb_array_elements(v_report -> 'posts') with ordinality as t(p, o);

  insert into public.ai_military_dispatches
    (fingerprint, message_type, unit_role, unit_code, corps, severity, title, body_en, sanitized_context, commit_sha)
  values (
    'daily_salute:' || v_day::text, 'daily_salute', 'command', 'HQ-01', 'HIGH COMMAND', 'info',
    'Morning salute of ' || to_char(v_day, 'FMDD FMMonth YYYY'),
    concat_ws(E'\n',
      '[MILITARY SALUTE — ALL CORPS STANDING AT ATTENTION]',
      'Mr. President Drouche Yacine, Sir.',
      format('The forces salute you this morning. Report of %s, delivered at %s Africa/Algiers.', to_char(v_day, 'FMDD FMMonth YYYY'), to_char(v_local, 'HH24:MI:SS')),
      format('Open alerts: %s critical, %s warning. Last 24 hours: %s new, %s resolved.',
        v_counts ->> 'open_critical', v_counts ->> 'open_warning', v_counts ->> 'new_24h', v_counts ->> 'resolved_24h'),
      case when jsonb_typeof(v_usage) = 'object'
        then format('AI consumption: %s of %s today (UTC day), %s yesterday.', v_usage ->> 'today', v_ceiling, v_usage ->> 'yesterday')
        else 'AI consumption: could not be verified.'
      end,
      case when v_production ->> 'commit_sha' is not null
        then format('Production commit: %s, confirmed by a production server on %s Africa/Algiers.', left(v_production ->> 'commit_sha', 7),
          to_char((v_production ->> 'confirmed_at')::timestamptz at time zone 'Africa/Algiers', 'FMDD FMMonth HH24:MI'))
        else 'Production commit: not yet reported by the server.'
      end,
      'Posts:',
      v_posts,
      case when v_nominal
        then 'All monitored posts report nominal operational status. Standing by for orders.'
        else 'Not all posts are nominal. No autonomous action taken. Respectfully awaiting command, Sir.'
      end),
    jsonb_strip_nulls(jsonb_build_object(
      'open_critical', v_counts -> 'open_critical', 'open_warning', v_counts -> 'open_warning',
      'generations_today', v_usage -> 'today', 'daily_ceiling', v_production -> 'daily_ceiling')),
    v_production ->> 'commit_sha')
  on conflict (fingerprint) do nothing;
  get diagnostics v_rows = row_count;

  -- Rétention : incidents résolus 30 jours, saluts 90 jours, ordres exécutés 180 jours. Un incident ouvert n'est jamais effacé.
  delete from public.ai_military_dispatches d
  where (d.message_type = 'incident' and d.status = 'resolved' and d.resolved_at < v_now - interval '30 days')
     or (d.message_type = 'daily_salute' and d.first_seen_at < v_now - interval '90 days')
     or (d.message_type = 'commander_note' and d.status = 'resolved' and d.resolved_at < v_now - interval '180 days');

  return case when v_rows = 1 then 'delivered' else 'already delivered' end;
end;
$$;

revoke all on function public.ai_military_report(text, text, text, text, text, text, jsonb, text, integer, text[]) from public, anon, authenticated;
revoke all on function public.ai_military_heartbeat(text, integer) from public, anon, authenticated;
revoke all on function public.ai_military_activity(text) from public, anon, authenticated;
revoke all on function public.ai_military_schedule() from public, anon, authenticated;
revoke all on function public.ai_military_overview() from public, anon, authenticated;
revoke all on function public.ai_military_daily_salute() from public, anon, authenticated;
grant execute on function public.ai_military_report(text, text, text, text, text, text, jsonb, text, integer, text[]) to service_role;
grant execute on function public.ai_military_heartbeat(text, integer) to service_role;
grant execute on function public.ai_military_overview() to service_role;

-- pg_cron compte en GMT : 07:00 UTC = 08:00 en Algérie toute l'année (pas d'heure
-- d'été). 07:15 et 07:30 ne servent que si la base redémarrait à 07:00 : le salut
-- du jour existe déjà, elles ne publient alors rien.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron non activé (%). Supabase > Integrations > Cron > Enable, puis relance ce script.', sqlerrm;
  end;
  if to_regclass('cron.job') is not null then
    perform cron.schedule('ai-military-chat-0800-dz', '0,15,30 7 * * *', 'select public.ai_military_daily_salute();');
  end if;
exception when others then
  raise notice 'Salut de 08:00 non planifié : %', sqlerrm;
end;
$$;

notify pgrst, 'reload schema';

-- Résultat affiché par l'éditeur SQL : « salute_scheduled » doit valoir true.
select
  (select count(*) from public.ai_military_posts where unit_role <> 'command') as units_deployed,
  coalesce((s.schedule ->> 'active')::boolean, false) as salute_scheduled,
  coalesce(s.schedule ->> 'reason', 'every day at 08:00 Africa/Algiers') as detail
from (select public.ai_military_schedule() as schedule) s;
