-- ============================================================================
-- Activation codes at the group prices, sold by whole packs (lib/activation-codes.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor, AFTER
-- 20270106_renewal_keeps_everything.sql. Safe to run again.
-- Until it is run, a batch of codes with a pack is refused with a clear
-- message; the individual codes work as before.
--
-- What changes, once it is run: a partner can also sell packs of 5 or 10
-- tickets at the group price (650 / 1 300 / 2 500 DA and 500 / 1 000 / 1 700 DA
-- a person), paid in cash in one go. Each friend activates one ticket on their
-- own account, at once: there is no group to fill and no refund to send.
-- One account can use one ticket of a pack (rule inside activation_redeem_code,
-- 20270106).
--
-- To go back (only while no pack has been created): the same « add constraint »
-- with the three individual plans.
-- ============================================================================

do $$
begin
  if to_regprocedure('public.subscription_better_plan(text, text)') is null then
    raise exception 'Run 20270106_renewal_keeps_everything.sql first: it holds the rule « one ticket of a pack per account ».';
  end if;
end;
$$;

alter table public.activation_codes drop constraint if exists activation_codes_plan_check;
alter table public.activation_codes add constraint activation_codes_plan_check check (
  plan in (
    'individual_monthly', 'individual_quad', 'individual_annual',
    'group_monthly', 'group_quad', 'group_annual',
    'promo_monthly', 'promo_quad', 'promo_annual'
  )
);

notify pgrst, 'reload schema';
