-- ============================================================================
-- « Your subscription ends in 7, 3, 1 days » (lib/subscription-reminders.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, the bell shows the reminder in the app, and no notification
-- and no e-mail is sent: nothing would say which ones have already gone out.
--
-- What it adds: one small table (who was reminded, for which end date, at
-- which step) and one function, both closed to browsers. Nothing is changed in
-- the subscriptions themselves.
-- ============================================================================

create table if not exists public.subscription_reminders (
  -- Same key as the subscription, and gone with it.
  user_id text not null references public.subscriptions (user_id) on delete cascade,
  -- A renewal moves the end date: the new one gets its own three reminders.
  period_end timestamptz not null,
  days_before smallint not null check (days_before in (7, 3, 1)),
  -- The e-mail service refused for a moment (down, daily limit reached): the
  -- e-mail is tried again at the next passage, without a second notification.
  mail_again boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, period_end, days_before)
);

alter table public.subscription_reminders enable row level security;
drop policy if exists "Deny all client access" on public.subscription_reminders;
create policy "Deny all client access" on public.subscription_reminders for all using (false);
revoke all on table public.subscription_reminders from public, anon, authenticated;
grant select, insert, update, delete on table public.subscription_reminders to service_role;

create index if not exists subscriptions_period_end_idx on public.subscriptions (period_end) where status = 'active';

-- FUNCTION  subscription_reminders_take(p_limit integer, p_again boolean)
--           → (user_id, plan, period_end, days_before, first_time)
--   Purpose     Hands out the reminders whose day has come and that were never
--               sent, the closest end first, and notes them as sent in the same
--               statement: two servers asking at once never get the same one.
--               A student reached late gets the closest step only, once.
--               With p_again, also those whose e-mail is to be tried again
--               (first_time = false), unless their day has passed.
--   Runs as     its owner (SECURITY DEFINER), for the server only.
--   Called by   lib/subscription-reminders.ts
create or replace function public.subscription_reminders_take(p_limit integer, p_again boolean default false)
returns table (user_id text, plan text, period_end timestamptz, days_before smallint, first_time boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 200));
begin
  return query
  with due as (
    select s.user_id, s.plan, s.period_end,
           (case when s.period_end <= now() + interval '1 day' then 1
                 when s.period_end <= now() + interval '3 days' then 3
                 else 7 end)::smallint as days_before
      from subscriptions s
     where s.status = 'active'
       and s.plan <> 'freemium'
       and s.period_end > now()
       and s.period_end <= now() + interval '7 days'
  ), fresh as (
    select d.user_id, d.period_end, d.days_before
      from due d
     where not exists (
       select 1 from subscription_reminders r
        where r.user_id = d.user_id and r.period_end = d.period_end and r.days_before <= d.days_before
     )
     order by d.period_end, d.user_id
     limit v_limit
  ), noted as (
    insert into subscription_reminders as r (user_id, period_end, days_before)
    select f.user_id, f.period_end, f.days_before from fresh f
    on conflict do nothing
    returning r.user_id, r.period_end, r.days_before
  ), again as (
    update subscription_reminders r
       set mail_again = false
     where coalesce(p_again, false)
       and (r.user_id, r.period_end, r.days_before) in (
         select w.user_id, w.period_end, w.days_before
           from subscription_reminders w
           join due d on d.user_id = w.user_id and d.period_end = w.period_end and d.days_before = w.days_before
          where w.mail_again
          limit v_limit
          for update of w skip locked
       )
    returning r.user_id, r.period_end, r.days_before
  )
  select d.user_id, d.plan, d.period_end, d.days_before, true
    from noted n
    join due d on d.user_id = n.user_id and d.period_end = n.period_end and d.days_before = n.days_before
  union all
  select d.user_id, d.plan, d.period_end, d.days_before, false
    from again a
    join due d on d.user_id = a.user_id and d.period_end = a.period_end and d.days_before = a.days_before;
end;
$$;

revoke all on function public.subscription_reminders_take(integer, boolean) from public, anon, authenticated;
grant execute on function public.subscription_reminders_take(integer, boolean) to service_role;

notify pgrst, 'reload schema';
