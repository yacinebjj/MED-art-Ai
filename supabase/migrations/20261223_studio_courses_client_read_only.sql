-- studio_courses : lecture seule pour le navigateur.
--
-- La politique « Users manage their own studio courses » (for all) laisse au
-- navigateur un droit d'écriture dont le site ne se sert pas. Cette migration
-- le retire : anon et authenticated n'écrivent plus dans cette table, chacun
-- garde la lecture de ses propres cours. Rien ne change pour le site : aucun
-- code du navigateur ne lit ni n'écrit cette table, toutes les écritures
-- passent par le serveur (service_role), qui applique les limites des formules.
--
-- Aucune donnée n'est touchée. Rejouable sans effet de bord. À exécuter avant
-- ou après le déploiement du code : l'ordre est sans importance.
--
-- ── À VÉRIFIER SUR LA BASE LIVE AVANT D'EXÉCUTER (requêtes en lecture seule) ─
--
-- 1. Les politiques actuelles. Attendu : une seule ligne, « Users manage their
--    own studio courses », cmd = ALL. Une autre politique qui permet d'écrire
--    est neutralisée par le « revoke » ci-dessous, mais autant la supprimer.
--      select policyname, cmd, roles, qual, with_check
--        from pg_policies
--       where schemaname = 'public' and tablename = 'studio_courses';
--
-- 2. Les autres portes : vues ou fonctions qui touchent cette table avec les
--    droits de leur propriétaire. Attendu : aucune ligne. Sinon, vérifier que
--    anon et authenticated ne peuvent pas s'en servir pour écrire.
--      select 'vue' as porte, view_name::text as nom
--        from information_schema.view_table_usage
--       where table_schema = 'public' and table_name = 'studio_courses'
--      union all
--      select 'fonction', proname::text
--        from pg_proc
--       where prosecdef and prosrc ilike '%studio_courses%';
--
-- 3. Les outils externes : si un script ou une automatisation écrit dans
--    studio_courses avec la clé anon (ou la session d'un compte), le passer
--    d'abord sur la clé service_role.
--
-- 4. Le registre des générations, où le serveur note chaque unité réservée.
--    null = exécuter d'abord 20261008_ai_generation_ledger.sql.
--      select to_regclass('public.ai_generation_ledger');
--
-- 5. Les tables où le serveur compte et vérifie les droits. Attendu, sur chaque
--    ligne : rls_actif = true et politiques_ouvertes = 0. Sinon, à fermer aussi.
--      select c.relname, c.relrowsecurity as rls_actif,
--             (select count(*) from pg_policies p
--               where p.schemaname = 'public' and p.tablename = c.relname and p.cmd <> 'SELECT'
--                 and coalesce(p.with_check, p.qual) is distinct from 'false') as politiques_ouvertes
--        from pg_class c
--       where c.oid in (to_regclass('public.subscriptions'), to_regclass('public.ai_generation_ledger'),
--                       to_regclass('public.studio_content_cache'), to_regclass('public.baridimob_payments'));

begin;

-- Sans effet s'il est déjà actif.
alter table public.studio_courses enable row level security;

revoke insert, update, delete, truncate on table public.studio_courses from public, anon, authenticated;
grant select, insert, update, delete on table public.studio_courses to service_role;

drop policy if exists "Users manage their own studio courses" on public.studio_courses;
drop policy if exists "Users read their own studio courses" on public.studio_courses;
-- ::text des deux côtés : valable que user_id soit uuid ou text sur la base live.
create policy "Users read their own studio courses" on public.studio_courses
  for select
  to authenticated
  using (auth.uid()::text = user_id::text);

commit;

notify pgrst, 'reload schema';

-- ── Contrôle final ──────────────────────────────────────────────────────────
-- Attendu : rls_actif = true, ecriture_navigateur = false,
--           politiques_ecriture = 0, ecriture_serveur = true, registre_ia = true.
select
  (select relrowsecurity from pg_class where oid = 'public.studio_courses'::regclass) as rls_actif,
  has_any_column_privilege('anon', 'public.studio_courses', 'INSERT, UPDATE')
    or has_table_privilege('anon', 'public.studio_courses', 'DELETE, TRUNCATE')
    or has_any_column_privilege('authenticated', 'public.studio_courses', 'INSERT, UPDATE')
    or has_table_privilege('authenticated', 'public.studio_courses', 'DELETE, TRUNCATE') as ecriture_navigateur,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'studio_courses' and cmd <> 'SELECT') as politiques_ecriture,
  has_table_privilege('service_role', 'public.studio_courses', 'INSERT')
    and has_table_privilege('service_role', 'public.studio_courses', 'UPDATE')
    and has_table_privilege('service_role', 'public.studio_courses', 'DELETE') as ecriture_serveur,
  to_regclass('public.ai_generation_ledger') is not null as registre_ia;

-- ── Retour en arrière ───────────────────────────────────────────────────────
-- Redonne au navigateur son droit d'écriture : uniquement si un outil
-- indispensable cesse de fonctionner.
--   grant insert, update, delete on table public.studio_courses to authenticated;
--   drop policy if exists "Users read their own studio courses" on public.studio_courses;
--   create policy "Users manage their own studio courses" on public.studio_courses
--     for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
