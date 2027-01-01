-- ============================================================================
-- « Erreur médicale »: a category of its own in « Support & Avis »
-- (lib/support.ts, lib/support-server.ts)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- It can be run before the new version is online: the current one is not affected.
-- Until it is run, students can already report a medical error, and the team is
-- told of it. The report is only counted and filtered with « Génération IA /
-- Cours », because the table does not accept the new word yet.
--
-- What it does: one more word in the list of categories, then the reports
-- already received under the other name take their own. No message is lost or
-- changed otherwise.
-- ============================================================================

begin;

alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets
  add constraint support_tickets_category_check
  check (category in ('medical', 'bug', 'generation', 'audio', 'account', 'billing', 'other'));

update public.support_tickets
   set category = 'medical', metadata = metadata - 'medical'
 where category = 'generation' and metadata -> 'medical' = 'true'::jsonb;

commit;

notify pgrst, 'reload schema';

-- Shown by the SQL editor. Expected: true, 0.
select
  (select pg_get_constraintdef(oid) like '%medical%' from pg_constraint where conname = 'support_tickets_category_check') as category_known,
  (select count(*) from public.support_tickets where category = 'generation' and metadata -> 'medical' = 'true'::jsonb) as left_under_the_other_name;

-- To undo (before going back to a version that does not know the word):
--   update public.support_tickets set category = 'generation', metadata = metadata || '{"medical": true}' where category = 'medical';
--   alter table public.support_tickets drop constraint support_tickets_category_check;
--   alter table public.support_tickets add constraint support_tickets_category_check
--     check (category in ('bug', 'generation', 'audio', 'account', 'billing', 'other'));
--   notify pgrst, 'reload schema';
