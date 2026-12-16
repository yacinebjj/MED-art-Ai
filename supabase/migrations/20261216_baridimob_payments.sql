-- Paiement par BaridiMob — l'étudiant vire le montant exact depuis
-- l'application BaridiMob (Algérie Poste) vers le RIP de MedArt AI, puis
-- téléverse la capture de son reçu depuis sa page Abonnement
-- (app/api/billing/baridimob). L'administration vérifie le reçu et active la
-- formule en un clic (/admin → BaridiMob, app/api/admin/baridimob) ;
-- l'étudiant reçoit aussitôt un e-mail de confirmation (Resend).
--
-- Sécurité : RLS activé sans aucune politique et aucun droit pour anon /
-- authenticated — seul le serveur (service_role) lit et écrit. Les reçus
-- vivent dans un bucket Storage privé (baridimob-receipts) : aucun accès
-- public, l'administration les voit par des liens signés de 10 minutes.
-- L'activation passe par subscription_apply_grant (clé « baridimob:<id> ») :
-- un même reçu n'active jamais deux fois.
--
-- Rejouable sans effet de bord.

-- ── Table ───────────────────────────────────────────────────────────────────

create table if not exists public.baridimob_payments (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  email text,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  -- Formule choisie par l'étudiant (l'administration peut en activer une autre).
  plan text not null check (plan in ('individual_monthly', 'individual_quad', 'individual_annual')),
  amount_da integer not null check (amount_da between 1 and 1000000),
  -- Le reçu (bucket privé baridimob-receipts) et son empreinte.
  receipt_path text not null,
  receipt_mime text not null check (receipt_mime in ('image/png', 'image/jpeg', 'image/webp')),
  receipt_bytes integer not null check (receipt_bytes > 0),
  receipt_width integer,
  receipt_height integer,
  receipt_sha256 text not null check (receipt_sha256 ~ '^[0-9a-f]{64}$'),
  -- Référence du virement recopiée par l'étudiant (majuscules et chiffres) : un même
  -- virement ne peut pas servir deux fois, même recompressé ou recapturé.
  reference text check (reference is null or reference ~ '^[A-Z0-9]{4,40}$'),
  -- Contrôle automatique (lib/baridimob-forensics.ts) : aide à la décision, jamais un verdict.
  fraud_level text not null default 'clean' check (fraud_level in ('clean', 'warning', 'suspicious')),
  fraud_flags jsonb not null default '[]'::jsonb,
  receipt_read jsonb,
  -- pending → processing (activation en cours) → activated ; pending → rejected ;
  -- pending → replaced (l'étudiant a envoyé un autre reçu à la place).
  status text not null default 'pending' check (status in ('pending', 'processing', 'activated', 'rejected', 'replaced')),
  activated_plan text check (activated_plan is null or activated_plan in ('individual_monthly', 'individual_quad', 'individual_annual')),
  period_end timestamptz,
  reject_reason text,
  reviewed_by text,
  reviewed_at timestamptz,
  claimed_at timestamptz,
  email_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'activated' or (activated_plan is not null and reviewed_at is not null))
);

-- Un seul reçu ouvert (en attente ou en cours d'activation) par étudiant.
create unique index if not exists baridimob_payments_one_open_idx on public.baridimob_payments (user_id) where status in ('pending', 'processing');
create index if not exists baridimob_payments_queue_idx on public.baridimob_payments (status, created_at desc);
create index if not exists baridimob_payments_user_idx on public.baridimob_payments (user_id, created_at desc);
create index if not exists baridimob_payments_sha_idx on public.baridimob_payments (receipt_sha256);
create index if not exists baridimob_payments_reference_idx on public.baridimob_payments (reference) where reference is not null;
create index if not exists baridimob_payments_read_reference_idx on public.baridimob_payments ((receipt_read ->> 'reference')) where receipt_read ->> 'reference' is not null;

alter table public.baridimob_payments enable row level security; -- aucune politique : service_role seul
revoke all on public.baridimob_payments from public, anon, authenticated;
grant all on public.baridimob_payments to service_role;

-- ── Envoi d'un reçu (une transaction) ───────────────────────────────────────
-- Refuse si un reçu est en cours d'activation ; remplace le reçu en attente
-- quand l'étudiant le demande (p_replace), sinon le signale.

create or replace function public.baridimob_submit(
  p_id uuid,
  p_user_id text,
  p_email text,
  p_first_name text,
  p_last_name text,
  p_plan text,
  p_amount integer,
  p_path text,
  p_mime text,
  p_bytes integer,
  p_width integer,
  p_height integer,
  p_sha256 text,
  p_reference text,
  p_level text,
  p_flags jsonb,
  p_replace boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_open baridimob_payments%rowtype;
  v_replaced uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('baridimob:' || p_user_id, 0));

  select * into v_open
    from baridimob_payments
   where user_id = p_user_id and status in ('pending', 'processing')
   order by created_at desc
   limit 1
   for update;

  if found then
    if v_open.status = 'processing' then
      return jsonb_build_object('ok', false, 'reason', 'processing', 'id', v_open.id);
    end if;
    if not coalesce(p_replace, false) then
      return jsonb_build_object('ok', false, 'reason', 'pending', 'id', v_open.id);
    end if;
    update baridimob_payments set status = 'replaced', updated_at = now() where id = v_open.id;
    v_replaced := v_open.id;
  end if;

  insert into baridimob_payments (
    id, user_id, email, first_name, last_name, plan, amount_da,
    receipt_path, receipt_mime, receipt_bytes, receipt_width, receipt_height,
    receipt_sha256, reference, fraud_level, fraud_flags
  ) values (
    p_id, p_user_id, nullif(btrim(coalesce(p_email, '')), ''), btrim(p_first_name), btrim(p_last_name), p_plan, p_amount,
    p_path, p_mime, p_bytes, p_width, p_height,
    p_sha256, nullif(p_reference, ''), p_level, coalesce(p_flags, '[]'::jsonb)
  );

  return jsonb_build_object('ok', true, 'id', p_id, 'replaced', v_replaced);
end;
$$;

revoke all on function public.baridimob_submit(uuid, text, text, text, text, text, integer, text, text, integer, integer, integer, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.baridimob_submit(uuid, text, text, text, text, text, integer, text, text, integer, integer, integer, text, text, text, jsonb, boolean) to service_role;

-- ── Bucket privé des reçus (aussi créé au premier envoi par l'API) ──────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('baridimob-receipts', 'baridimob-receipts', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
