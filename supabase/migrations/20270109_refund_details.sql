-- ============================================================================
-- Where to send a refund: the student's RIP and the name of its holder
-- (lib/refund-details-server.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, refunds work as before: the page does not ask for the RIP,
-- and the team asks the student for it by message.
--
-- What it adds: four empty columns on the refund requests. The table stays
-- closed to browsers (row level security with no access, service role only),
-- and its rows still disappear with the account.
-- ============================================================================

alter table public.billing_refund_requests
  add column if not exists payout_rip text,
  add column if not exists payout_holder text,
  add column if not exists payout_given_at timestamptz,
  -- When the student was written to, once, to ask for these details.
  add column if not exists payout_asked_at timestamptz;

alter table public.billing_refund_requests drop constraint if exists billing_refund_requests_payout_check;
alter table public.billing_refund_requests
  add constraint billing_refund_requests_payout_check check (
    (payout_rip is null and payout_holder is null)
    or (payout_rip ~ '^[0-9]{20}$' and char_length(btrim(payout_holder)) between 3 and 80)
  );

-- Already closed to browsers; written again here because it now keeps an account number.
alter table public.billing_refund_requests enable row level security;
revoke all on table public.billing_refund_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.billing_refund_requests to service_role;

-- « My refunds », read on the student's subscription page.
create index if not exists billing_refund_requests_user_idx on public.billing_refund_requests (user_id, status);

notify pgrst, 'reload schema';
