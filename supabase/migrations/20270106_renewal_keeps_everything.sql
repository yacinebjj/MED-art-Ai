-- ============================================================================
-- A renewal never takes anything away (lib/subscription.ts, app/api/activation)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, payments and codes work as before (the app gives the exam
-- regenerations of point 2 back by itself).
--
-- What changes, once it is run:
--  1. Time added to a subscription still running keeps the better of the two
--     plans: an 8-month student (65 courses a month) who adds a 1-month code
--     stays at 65, instead of dropping to 40 for all the months left.
--  2. The 5 « Examen de module » regenerations come back with each payment or
--     code, instead of 5 for the life of the account.
--  3. Wrong codes typed from one internet address: 300 an hour, instead of 30.
--     Mobile operators put many phones behind one address. The limit of each
--     student does not move (8 an hour).
--
-- What does not change: prices, end dates, the month's counters (they come back
-- on their own date, and the billing page says which one), one activation per
-- code and per payment, the proof kept on each code.
--
-- The two functions replaced below are those of 20261208_activation_codes.sql
-- and 20261211_subscription_grants.sql, copied whole. To go back, run again
-- the « create or replace function » of these two files.
-- ============================================================================

-- Already there when 20261004_module_exam_regenerations.sql has run.
alter table public.profiles add column if not exists module_exam_regenerations_used integer not null default 0;

-- FUNCTION  subscription_better_plan(p_current text, p_bought text) → text
--   Purpose     The plan a student keeps when they add time to a running one:
--               the one with the longer duration, which alone sets the courses
--               a month (COURSES_PER_MONTH, lib/pricing.ts). Equal: the new one.
--   Called by   the two functions below.
create or replace function public.subscription_better_plan(p_current text, p_bought text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(array_position(array['monthly', 'quad', 'annual'], split_part(p_current, '_', 2)), 0)
       > coalesce(array_position(array['monthly', 'quad', 'annual'], split_part(p_bought, '_', 2)), 0)
    then p_current else p_bought end
$$;

-- FUNCTION  subscription_renew_regenerations(p_user_id text) → void
--   Purpose     Gives the student their « Examen de module » regenerations back.
--               Never stops a payment: whatever fails here is only logged.
--   Called by   the two functions below.
create or replace function public.subscription_renew_regenerations(p_user_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update profiles set module_exam_regenerations_used = 0
   where id = p_user_id::uuid and module_exam_regenerations_used > 0;
exception when others then
  raise warning 'subscription_renew_regenerations: %', sqlerrm;
end;
$$;

-- ── A code bought in cash (20261208_activation_codes.sql) ──────────────────

create or replace function public.activation_redeem_code(
  p_code text,
  p_user_id text,
  p_email text default null,
  p_name text default null,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_user_limit constant integer := 8;
  c_ip_limit constant integer := 300;
  c_window constant interval := interval '1 hour';
  v_now timestamptz := now();
  v_ip text := nullif(left(btrim(coalesce(p_ip, '')), 64), '');
  v_email text := nullif(left(btrim(coalesce(p_email, '')), 320), '');
  v_clean text;
  v_code_text text;
  v_code activation_codes%rowtype;
  v_batch_revoked timestamptz;
  v_sub subscriptions%rowtype;
  v_user_fails integer;
  v_fails integer;
  v_oldest timestamptz;
  v_active boolean;
  v_plan text;
  v_pack integer;
  v_new_end timestamptz;
begin
  if coalesce(btrim(p_user_id), '') = '' then
    raise exception 'activation_redeem_code: p_user_id is required';
  end if;

  -- Une activation à la fois par étudiant.
  perform pg_advisory_xact_lock(hashtextextended('activation-code:' || p_user_id, 0));

  -- Anti force brute : mauvais codes de la dernière heure (un blocage ne se prolonge pas lui-même).
  select count(*), min(created_at) into v_user_fails, v_oldest
  from (
    select created_at from activation_code_attempts
    where user_id = p_user_id and outcome in ('invalid', 'used', 'revoked') and created_at > v_now - c_window
    order by created_at desc
    limit c_user_limit
  ) recent;
  if v_user_fails >= c_user_limit then
    insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, left(p_code, 40), 'locked');
    return jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after_seconds', greatest(60, ceil(extract(epoch from (v_oldest + c_window - v_now)))::integer));
  end if;
  if v_ip is not null then
    select count(*), min(created_at) into v_fails, v_oldest
    from (
      select created_at from activation_code_attempts
      where ip = v_ip and outcome in ('invalid', 'used', 'revoked') and created_at > v_now - c_window
      order by created_at desc
      limit c_ip_limit
    ) recent;
    if v_fails >= c_ip_limit then
      insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, left(p_code, 40), 'locked');
      return jsonb_build_object('ok', false, 'reason', 'locked', 'scope', 'network', 'retry_after_seconds', greatest(60, ceil(extract(epoch from (v_oldest + c_window - v_now)))::integer));
    end if;
  end if;

  -- Normalisation : majuscules, séparateurs et espaces retirés, préfixe MED facultatif.
  v_clean := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(v_clean) = 15 and left(v_clean, 3) = 'MED' then
    v_clean := substr(v_clean, 4);
  end if;
  if v_clean !~ '^[2-9A-HJKMNP-Z]{12}$' then
    return jsonb_build_object('ok', false, 'reason', 'format');
  end if;
  v_code_text := 'MED-' || substr(v_clean, 1, 4) || '-' || substr(v_clean, 5, 4) || '-' || substr(v_clean, 9, 4);

  select * into v_code from activation_codes where code = v_code_text for update;
  if not found then
    insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, v_code_text, 'invalid');
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'attempts_left', greatest(0, c_user_limit - v_user_fails - 1));
  end if;

  if v_code.status = 'redeemed' then
    if v_code.redeemed_by = p_user_id then
      return jsonb_build_object('ok', false, 'reason', 'already_yours', 'code', v_code.code, 'plan', v_code.plan, 'period_end', v_code.new_period_end);
    end if;
    insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, v_code_text, 'used');
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;

  select revoked_at into v_batch_revoked from activation_code_batches where id = v_code.batch_id;
  if v_code.status = 'revoked' or v_batch_revoked is not null then
    insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, v_code_text, 'revoked');
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;

  -- Pack de groupe (5 ou 10 tickets vendus ensemble, 20270107_group_codes.sql) :
  -- un seul ticket du même pack par compte. Le ticket reste bon pour un ami.
  v_pack := case split_part(v_code.plan, '_', 1) when 'group' then 5 when 'promo' then 10 else 0 end;
  if v_pack > 0 and exists (
    select 1 from activation_codes c
     where c.batch_id = v_code.batch_id and c.plan = v_code.plan and c.redeemed_by = p_user_id
       and (c.seq - 1) / v_pack = (v_code.seq - 1) / v_pack
  ) then
    return jsonb_build_object('ok', false, 'reason', 'pack', 'plan', v_code.plan);
  end if;

  -- L'abonnement de l'étudiant, verrouillé. S'il n'existe pas encore, une ligne
  -- « pending » est posée puis verrouillée : elle est complétée dans cette même
  -- transaction (personne ne la voit jamais ainsi).
  select * into v_sub from subscriptions where user_id = p_user_id for update;
  if not found then
    insert into subscriptions (user_id, email, plan, status, period_start, period_end, chargily_checkout_id, updated_at)
    values (p_user_id, v_email, v_code.plan, 'pending', v_now, v_now, 'activation-code:' || v_code.id, v_now)
    on conflict (user_id) do nothing;
    select * into v_sub from subscriptions where user_id = p_user_id for update;
  end if;

  -- Règle de lib/subscription.ts : un plan payant encore en cours est PROLONGÉ ;
  -- sinon une nouvelle période commence maintenant, compteurs remis à zéro.
  v_active := v_sub.plan <> 'freemium' and v_sub.status = 'active' and v_sub.period_end is not null and v_sub.period_end > v_now;
  v_new_end := (case when v_active then v_sub.period_end else v_now end) + make_interval(months => v_code.duration_months);
  v_plan := case when v_active then subscription_better_plan(v_sub.plan, v_code.plan) else v_code.plan end;

  update subscriptions set
    email = coalesce(v_email, email),
    plan = v_plan,
    status = 'active',
    period_start = case when v_active then coalesce(period_start, v_now) else v_now end,
    period_end = v_new_end,
    chargily_checkout_id = 'activation-code:' || v_code.id,
    updated_at = v_now,
    generations_used = case when v_active then generations_used else 0 end,
    generations_period_start = case when v_active then generations_period_start else v_now end,
    highlight_messages_used = case when v_active then highlight_messages_used else 0 end,
    chat_messages_used = case when v_active then chat_messages_used else 0 end,
    flashcards_used = case when v_active then flashcards_used else 0 end,
    remediation_used = case when v_active then remediation_used else 0 end,
    courses_created_used = case when v_active then courses_created_used else 0 end,
    exams_used = case when v_active then exams_used else 0 end,
    syntheses_used = case when v_active then syntheses_used else 0 end,
    audio_used = case when v_active then audio_used else 0 end
  where user_id = p_user_id;

  perform subscription_renew_regenerations(p_user_id);

  update activation_codes set
    status = 'redeemed',
    redeemed_at = v_now,
    redeemed_by = p_user_id,
    redeemed_email = v_email,
    redeemed_name = nullif(left(btrim(coalesce(p_name, '')), 120), ''),
    redeemed_ip = v_ip,
    redeemed_user_agent = nullif(left(coalesce(p_user_agent, ''), 400), ''),
    previous_period_end = case when v_active then v_sub.period_end end,
    new_period_end = v_new_end
  where id = v_code.id;

  insert into activation_code_attempts (user_id, ip, code_tried, outcome) values (p_user_id, v_ip, v_code_text, 'success');

  return jsonb_build_object('ok', true, 'code', v_code_text, 'plan', v_code.plan, 'duration_months', v_code.duration_months, 'period_end', v_new_end, 'extended', v_active, 'plan_in_force', v_plan);
end;
$$;

-- ── A card payment, a receipt or a group seat (20261211_subscription_grants.sql) ──

create or replace function public.subscription_apply_grant(
  p_user_id text,
  p_grant_key text,
  p_plan text,
  p_months integer,
  p_email text default null,
  p_period_end timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_email text := nullif(left(btrim(coalesce(p_email, '')), 320), '');
  v_sub subscriptions%rowtype;
  v_active boolean;
  v_plan text;
  v_new_end timestamptz;
  v_inserted integer;
begin
  if coalesce(btrim(p_user_id), '') = '' or coalesce(btrim(p_grant_key), '') = '' or coalesce(btrim(p_plan), '') = '' then
    raise exception 'subscription_apply_grant: p_user_id, p_grant_key and p_plan are required';
  end if;
  if p_period_end is null and (p_months is null or p_months < 1 or p_months > 60) then
    raise exception 'subscription_apply_grant: p_months must be 1 to 60 without p_period_end, got %', p_months;
  end if;

  -- L'abonnement, verrouillé (comme dans activation_redeem_code) : une activation à la
  -- fois par étudiant. S'il n'existe pas encore, une ligne « pending » est posée puis
  -- verrouillée : elle est complétée dans cette même transaction (personne ne la voit ainsi).
  select * into v_sub from subscriptions where user_id = p_user_id for update;
  if not found then
    insert into subscriptions (user_id, email, plan, status, period_start, period_end, updated_at)
    values (p_user_id, v_email, p_plan, 'pending', v_now, v_now, v_now)
    on conflict (user_id) do nothing;
    select * into v_sub from subscriptions where user_id = p_user_id for update;
  end if;

  -- Appliqué avant l'existence de ce registre : c'est le dernier paiement inscrit sur la
  -- ligne (l'ancien garde-fou). Il entre au registre, rien d'autre ne bouge.
  if v_sub.chargily_checkout_id = p_grant_key then
    insert into subscription_grants (user_id, grant_key, plan, previous_period_end, new_period_end)
    values (p_user_id, p_grant_key, p_plan, null, v_sub.period_end)
    on conflict do nothing;
    return jsonb_build_object('ok', true, 'applied', false, 'period_end', v_sub.period_end);
  end if;

  v_active := v_sub.plan <> 'freemium' and v_sub.status = 'active' and v_sub.period_end is not null and v_sub.period_end > v_now;
  v_new_end := coalesce(p_period_end, (case when v_active then v_sub.period_end else v_now end) + make_interval(months => p_months));

  v_plan := case when v_active then subscription_better_plan(v_sub.plan, p_plan) else p_plan end;

  insert into subscription_grants (user_id, grant_key, plan, previous_period_end, new_period_end)
  values (p_user_id, p_grant_key, p_plan, case when v_active then v_sub.period_end end, v_new_end)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    -- Déjà appliqué (une livraison précédente, une reprise après panne) : rien ne bouge.
    return jsonb_build_object('ok', true, 'applied', false, 'period_end', v_sub.period_end);
  end if;

  update subscriptions set
    email = coalesce(v_email, email),
    plan = v_plan,
    status = 'active',
    period_start = case when v_active then coalesce(period_start, v_now) else v_now end,
    period_end = v_new_end,
    chargily_checkout_id = p_grant_key,
    updated_at = v_now,
    generations_used = case when v_active then generations_used else 0 end,
    generations_period_start = case when v_active then generations_period_start else v_now end,
    highlight_messages_used = case when v_active then highlight_messages_used else 0 end,
    chat_messages_used = case when v_active then chat_messages_used else 0 end,
    flashcards_used = case when v_active then flashcards_used else 0 end,
    remediation_used = case when v_active then remediation_used else 0 end,
    courses_created_used = case when v_active then courses_created_used else 0 end,
    exams_used = case when v_active then exams_used else 0 end,
    syntheses_used = case when v_active then syntheses_used else 0 end,
    audio_used = case when v_active then audio_used else 0 end
  where user_id = p_user_id;

  perform subscription_renew_regenerations(p_user_id);

  return jsonb_build_object('ok', true, 'applied', true, 'period_end', v_new_end, 'extended', v_active, 'plan', v_plan);
end;
$$;

revoke all on function public.subscription_better_plan(text, text) from public, anon, authenticated;
revoke all on function public.subscription_renew_regenerations(text) from public, anon, authenticated;
revoke all on function public.activation_redeem_code(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.subscription_apply_grant(text, text, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.subscription_better_plan(text, text) to service_role;
grant execute on function public.subscription_renew_regenerations(text) to service_role;
grant execute on function public.activation_redeem_code(text, text, text, text, text, text) to service_role;
grant execute on function public.subscription_apply_grant(text, text, text, integer, text, timestamptz) to service_role;

notify pgrst, 'reload schema';
