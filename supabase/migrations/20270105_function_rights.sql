-- ============================================================================
-- The site's own functions answer the server only
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- It changes rights, no data. The site calls every one of these functions with
-- the server key, so nothing changes for students.
--
-- PostgreSQL lets everyone call a new function unless told otherwise. The
-- recent migrations say so for theirs; this does it for the older ones
-- (counters, searches by meaning, statistics).
--
-- Left alone on purpose:
--   * functions of an extension (pgvector…);
--   * trigger functions: nobody can call them, and sign-up relies on one;
--   * any function a row rule, a default value, a check, an index or a view
--     refers to: it runs on behalf of whoever reads or writes the table.
--
-- To undo one:  grant execute on function public.<name>(<types>) to anon, authenticated;
-- ============================================================================

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind = 'f'
       and p.prorettype <> 'trigger'::regtype
       and p.proowner = current_user::regrole
       and not exists (
         select 1 from pg_depend d
          where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
       )
       and not exists (
         select 1 from pg_depend d
          where d.refclassid = 'pg_proc'::regclass and d.refobjid = p.oid
            and d.classid in ('pg_policy'::regclass, 'pg_attrdef'::regclass, 'pg_constraint'::regclass, 'pg_class'::regclass, 'pg_rewrite'::regclass)
       )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- To check afterwards: what a browser may still call (expected: functions of an extension only).
--   select p.oid::regprocedure
--     from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
--      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
