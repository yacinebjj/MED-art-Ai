-- ============================================================================
-- A deleted account leaves no personal details behind its activation codes
-- (lib/account-deletion.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, accounts are deleted as before, and the codes they used keep
-- the name, e-mail, address and browser noted at the activation.
--
-- What it adds: one function, closed to browsers. The code itself stays used,
-- with its date and its plan: that is what the partner who sold it needs.
-- ============================================================================

-- FUNCTION  activation_forget_account(p_user_id text) → integer
--   Purpose     Erases who used the codes of a deleted account, and its
--               attempts. Those of the last hour lose their account only: the
--               protection against guessed codes still counts them.
--   Returns     How many codes were concerned.
--   Called by   lib/account-deletion.ts, once the account is gone.
create or replace function public.activation_forget_account(p_user_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_codes integer;
begin
  if coalesce(btrim(p_user_id), '') = '' then
    raise exception 'activation_forget_account: p_user_id is required';
  end if;

  update activation_codes
     set redeemed_email = null, redeemed_name = null, redeemed_ip = null, redeemed_user_agent = null
   where redeemed_by = p_user_id;
  get diagnostics v_codes = row_count;

  update activation_code_attempts set user_id = 'deleted' where user_id = p_user_id;
  delete from activation_code_attempts where user_id = 'deleted' and created_at < now() - interval '1 hour';
  return v_codes;
end;
$$;

revoke all on function public.activation_forget_account(text) from public, anon, authenticated;
grant execute on function public.activation_forget_account(text) to service_role;

notify pgrst, 'reload schema';
