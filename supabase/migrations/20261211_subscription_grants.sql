-- Activation d'un abonnement payé : atomique, et une seule fois par paiement.
--
-- Avant, lib/subscription.ts activateSubscription lisait l'abonnement puis
-- réécrivait toute la ligne (upsert). Trois défauts, tous possibles lors d'une
-- coupure réseau ou d'un double paiement :
--  1. une lecture en échec passait pour « aucun abonnement » : un
--     renouvellement repartait d'aujourd'hui et l'étudiant perdait le temps
--     qu'il lui restait ;
--  2. deux paiements confirmés au même moment (le webhook de l'un, la
--     vérification de l'autre) lisaient la même date de fin : l'un effaçait
--     la prolongation de l'autre (payé deux fois, prolongé une fois) ;
--  3. le seul garde-fou « déjà appliqué » était le DERNIER paiement inscrit
--     sur la ligne : un ancien paiement retraité après un plus récent était
--     appliqué une seconde fois.
--
-- Ici, un registre (subscription_grants) d'une ligne par paiement appliqué et
-- une fonction qui, dans UNE transaction, verrouille l'abonnement, inscrit le
-- paiement au registre (une seule fois : clé primaire), puis prolonge. La
-- règle est exactement celle de activateSubscription (et de
-- activation_redeem_code) : un plan payant encore en cours est PROLONGÉ ;
-- sinon une nouvelle période commence maintenant, compteurs remis à zéro.
--
-- Tant que cette migration n'est pas exécutée, l'application garde son ancien
-- chemin, rendu sûr côté serveur (lecture stricte, écriture conditionnelle) :
-- rien ne casse avant, rien ne change pour les étudiants après, sauf la
-- garantie « une fois par paiement ».

create table if not exists subscription_grants (
  user_id text not null,
  -- Identifiant du paiement Chargily, ou seat:<groupe> / pool:<groupe> pour une place de groupe.
  grant_key text not null,
  plan text not null,
  previous_period_end timestamptz,
  new_period_end timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, grant_key)
);

alter table subscription_grants enable row level security; -- aucune politique : service_role seul
revoke all on subscription_grants from public, anon, authenticated;
grant select on subscription_grants to service_role;

create or replace function subscription_apply_grant(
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
    plan = p_plan,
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

  return jsonb_build_object('ok', true, 'applied', true, 'period_end', v_new_end, 'extended', v_active);
end;
$$;

revoke all on function subscription_apply_grant(text, text, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function subscription_apply_grant(text, text, text, integer, text, timestamptz) to service_role;

notify pgrst, 'reload schema';
