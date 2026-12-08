-- Codes d'activation — paiement en espèces chez un partenaire (librairie
-- devant la faculté…). L'étudiant paie le commerçant, reçoit un code unique
-- et le saisit dans MedArt AI (Abonnement) : son plan Individuel s'active à
-- l'instant (app/api/activation/redeem). Les lots sont générés, imprimés et
-- suivis par l'administration (app/dashboard/(shell)/admin/codes,
-- app/api/admin/activation-codes).
--
-- Sécurité : RLS activé sans aucune politique et aucun droit pour anon /
-- authenticated — seul le serveur (service_role) y accède, et tout ce qui
-- change un code passe par les fonctions SECURITY DEFINER ci-dessous,
-- exécutables par le seul service_role. Aucun code réel n'est versionné :
-- ils sont tirés au hasard par le serveur (crypto) et n'existent qu'en base.
--
-- Rejouable sans effet de bord.

-- ── Tables ──────────────────────────────────────────────────────────────────

create table if not exists activation_code_batches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  partner text not null check (char_length(btrim(partner)) between 1 and 120),
  created_by text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text,
  revoke_reason text
);

-- Format MED-XXXX-XXXX-XXXX : 31 caractères sans sosies (ni 0/O, ni 1/I/L),
-- le dernier est une clé de contrôle (lib/activation-codes.ts).
create table if not exists activation_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references activation_code_batches (id) on delete restrict,
  code text not null unique check (code ~ '^MED-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$'),
  plan text not null check (plan in ('individual_monthly', 'individual_quad', 'individual_annual')),
  duration_months integer not null check (duration_months between 1 and 24),
  seq integer not null check (seq between 1 and 1000),
  status text not null default 'available' check (status in ('available', 'redeemed', 'revoked')),
  created_at timestamptz not null default now(),
  -- Preuves d'activation.
  redeemed_at timestamptz,
  redeemed_by text,
  redeemed_email text,
  redeemed_name text,
  redeemed_ip text,
  redeemed_user_agent text,
  previous_period_end timestamptz,
  new_period_end timestamptz,
  -- Révocation.
  revoked_at timestamptz,
  revoked_by text,
  revoke_reason text,
  unique (batch_id, plan, seq),
  check (status <> 'redeemed' or (redeemed_at is not null and redeemed_by is not null))
);
create index if not exists activation_codes_batch_idx on activation_codes (batch_id, plan, seq);
create index if not exists activation_codes_status_idx on activation_codes (status);
create index if not exists activation_codes_redeemed_by_idx on activation_codes (redeemed_by) where redeemed_by is not null;

-- Chaque tentative (réussie ou non) : anti force brute et historique.
create table if not exists activation_code_attempts (
  id bigint generated always as identity primary key,
  user_id text not null,
  ip text,
  code_tried text,
  outcome text not null check (outcome in ('success', 'invalid', 'used', 'revoked', 'locked')),
  created_at timestamptz not null default now()
);
create index if not exists activation_code_attempts_user_idx on activation_code_attempts (user_id, created_at desc);
create index if not exists activation_code_attempts_ip_idx on activation_code_attempts (ip, created_at desc);

alter table activation_code_batches enable row level security; -- aucune politique : service_role seul
alter table activation_codes enable row level security;
alter table activation_code_attempts enable row level security;
revoke all on activation_code_batches, activation_codes, activation_code_attempts from public, anon, authenticated;
revoke all on sequence activation_code_attempts_id_seq from public, anon, authenticated;

-- Les compteurs qu'une activation remet à zéro (comme activateSubscription
-- dans lib/subscription.ts) : ajoutés seulement s'ils manquent — sans effet,
-- et sans aucun verrou, sur une base à jour.
do $$
declare
  v_col text;
begin
  foreach v_col in array array['generations_used', 'highlight_messages_used', 'chat_messages_used', 'flashcards_used', 'remediation_used', 'courses_created_used', 'exams_used', 'syntheses_used', 'audio_used'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'subscriptions' and column_name = v_col) then
      execute format('alter table public.subscriptions add column %I integer not null default 0', v_col);
    end if;
  end loop;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'generations_period_start') then
    alter table public.subscriptions add column generations_period_start timestamptz;
  end if;
end $$;

-- ── Création d'un lot (atomique : le lot et tous ses codes, ou rien) ────────

create or replace function activation_create_batch(p_name text, p_partner text, p_admin text, p_codes jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid;
  v_count integer;
begin
  if p_codes is null or jsonb_typeof(p_codes) <> 'array' then
    raise exception 'activation_create_batch: p_codes must be a JSON array';
  end if;
  v_count := jsonb_array_length(p_codes);
  if v_count < 1 or v_count > 1000 then
    raise exception 'activation_create_batch: 1 to 1000 codes per batch, got %', v_count;
  end if;
  insert into activation_code_batches (name, partner, created_by)
  values (btrim(p_name), btrim(p_partner), coalesce(nullif(btrim(p_admin), ''), 'admin'))
  returning id into v_batch;
  insert into activation_codes (batch_id, code, plan, duration_months, seq)
  select v_batch, c.code, c.plan, c.duration_months, c.seq
  from jsonb_to_recordset(p_codes) as c (code text, plan text, duration_months integer, seq integer);
  return v_batch;
end;
$$;

-- ── Activation d'un code (une seule transaction) ───────────────────────────
-- Verrou par étudiant, anti force brute (8 mauvais codes / heure / étudiant,
-- 30 / heure / adresse IP), code verrouillé FOR UPDATE (deux activations
-- simultanées du même code : une seule passe), abonnement verrouillé et
-- prolongé selon la règle de lib/subscription.ts (activateSubscription), et
-- preuve complète enregistrée sur le code.

create or replace function activation_redeem_code(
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
  c_ip_limit constant integer := 30;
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
      return jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after_seconds', greatest(60, ceil(extract(epoch from (v_oldest + c_window - v_now)))::integer));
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

  update subscriptions set
    email = coalesce(v_email, email),
    plan = v_code.plan,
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

  return jsonb_build_object('ok', true, 'code', v_code_text, 'plan', v_code.plan, 'duration_months', v_code.duration_months, 'period_end', v_new_end, 'extended', v_active);
end;
$$;

-- ── Révocation instantanée (un code encore disponible, ou tout un lot) ─────

create or replace function activation_revoke_code(p_code_id uuid, p_admin text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_status text;
begin
  update activation_codes
     set status = 'revoked', revoked_at = now(), revoked_by = p_admin, revoke_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), '')
   where id = p_code_id and status = 'available'
  returning code into v_code;
  if v_code is not null then
    return jsonb_build_object('ok', true, 'code', v_code);
  end if;
  select status into v_status from activation_codes where id = p_code_id;
  return jsonb_build_object('ok', false, 'reason', coalesce(v_status, 'not_found'));
end;
$$;

create or replace function activation_revoke_batch(p_batch_id uuid, p_admin text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update activation_code_batches
     set revoked_at = coalesce(revoked_at, now()),
         revoked_by = coalesce(revoked_by, p_admin),
         revoke_reason = coalesce(revoke_reason, nullif(left(btrim(coalesce(p_reason, '')), 300), ''))
   where id = p_batch_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  update activation_codes
     set status = 'revoked', revoked_at = now(), revoked_by = p_admin, revoke_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), '')
   where batch_id = p_batch_id and status = 'available';
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'revoked', v_count);
end;
$$;

-- ── Compteurs du tableau de bord (agrégés en base) ─────────────────────────

create or replace function activation_code_counts()
returns table (batch_id uuid, plan text, status text, total bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.batch_id, c.plan, c.status, count(*) from activation_codes c group by c.batch_id, c.plan, c.status
$$;

revoke all on function activation_create_batch(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function activation_redeem_code(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function activation_revoke_code(uuid, text, text) from public, anon, authenticated;
revoke all on function activation_revoke_batch(uuid, text, text) from public, anon, authenticated;
revoke all on function activation_code_counts() from public, anon, authenticated;
grant execute on function activation_create_batch(text, text, text, jsonb) to service_role;
grant execute on function activation_redeem_code(text, text, text, text, text, text) to service_role;
grant execute on function activation_revoke_code(uuid, text, text) to service_role;
grant execute on function activation_revoke_batch(uuid, text, text) to service_role;
grant execute on function activation_code_counts() to service_role;
grant select on activation_code_batches, activation_codes, activation_code_attempts to service_role;

notify pgrst, 'reload schema';
