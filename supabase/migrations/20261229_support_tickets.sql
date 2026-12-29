-- Support & Avis — un étudiant donne son avis ou signale un problème depuis
-- n'importe quelle page de l'application (components/support, app/api/support) ;
-- l'équipe lit, classe et répond depuis /admin → Support & Avis
-- (components/admin/SupportTab.tsx, app/api/admin/support).
--
-- Sécurité :
--  - un étudiant connecté ne crée que ses propres messages (user_id = auth.uid())
--    et ne lit que les siens ; il ne modifie ni n'efface rien ;
--  - la note interne (admin_note) lui est interdite par Postgres, colonne par
--    colonne : la lire est refusé même sur sa propre ligne. Ce que l'équipe veut
--    lui dire s'écrit à part, dans admin_reply ;
--  - l'administration n'est pas un rôle de la base : ses droits viennent de
--    lib/admin/access.ts, vérifiés par /api/admin/support, seul à lire et à
--    traiter tous les messages (service_role) ;
--  - l'anti-spam est tenu ici, par étudiant : 5 messages par heure, 15 par jour,
--    pour toutes les instances du serveur à la fois et même pour des envois
--    simultanés ; le même envoi rejoué (double clic, réseau coupé) n'en crée qu'un ;
--  - les captures d'écran vivent dans un bucket privé (support-screenshots), vues
--    par l'administration seule, par des liens signés de 10 minutes.
--
-- Rejouable sans effet de bord. Retour en arrière : voir la fin du fichier.

begin;

-- ── Table ───────────────────────────────────────────────────────────────────

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- « feedback » : un avis (note de 1 à 5) ; « issue » : un problème (catégorie).
  type text not null check (type in ('feedback', 'issue')),
  rating smallint check (rating between 1 and 5),
  category text check (category in ('bug', 'generation', 'audio', 'account', 'billing', 'other')),
  message text not null,
  -- Contexte technique relevé à l'envoi (SupportContext, lib/support.ts) : page, appareil, écran…
  metadata jsonb not null default '{}'::jsonb,
  screenshot_path text,
  -- new (Nouveau) → in_progress (En cours) → resolved (Résolu).
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  -- Note interne de l'équipe : jamais montrée à l'étudiant.
  admin_note text check (char_length(admin_note) <= 4000),
  -- Réponse de l'équipe : montrée à l'étudiant dans « Mes messages ».
  admin_reply text check (char_length(admin_reply) <= 2000),
  replied_at timestamptz,
  resolved_at timestamptz,
  -- Tiré par le navigateur pour un envoi : le même, rejoué, ne crée pas de doublon.
  client_key uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_tickets_once unique (user_id, client_key),
  constraint support_tickets_shape check (
    (type = 'feedback' and rating is not null and category is null)
    or (type = 'issue' and category is not null and rating is null)
  ),
  constraint support_tickets_message check (char_length(btrim(message, E' \t\r\n')) >= 10 and char_length(message) <= 2000),
  constraint support_tickets_metadata check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 8000),
  -- Une capture reste dans le dossier de son auteur.
  constraint support_tickets_screenshot check (screenshot_path is null or screenshot_path like user_id::text || '/%')
);

create index if not exists support_tickets_user_idx on public.support_tickets (user_id, created_at desc);
create index if not exists support_tickets_queue_idx on public.support_tickets (status, created_at desc);
create index if not exists support_tickets_recent_idx on public.support_tickets (created_at desc, id desc);

-- ── Droits ──────────────────────────────────────────────────────────────────

alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from public, anon, authenticated;
grant all on public.support_tickets to service_role;

-- Lire : ses propres messages, sans admin_note (ni updated_at, qui bouge avec elle).
grant select (id, user_id, type, rating, category, message, status, admin_reply, replied_at, resolved_at, created_at)
  on public.support_tickets to authenticated;
drop policy if exists "support_tickets_select_own" on public.support_tickets;
create policy "support_tickets_select_own" on public.support_tickets
  for select to authenticated using ((select auth.uid()) = user_id);

-- Créer : en son nom seulement, et rien de ce qui revient à l'équipe (statut, note, réponse, capture, dates).
grant insert (user_id, type, rating, category, message, metadata, client_key)
  on public.support_tickets to authenticated;
drop policy if exists "support_tickets_insert_own" on public.support_tickets;
create policy "support_tickets_insert_own" on public.support_tickets
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- Modifier, effacer : aucune règle, aucun droit.

-- ── Anti-spam ───────────────────────────────────────────────────────────────

create or replace function public.support_tickets_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_per_hour constant integer := 5;
  v_per_day constant integer := 15;
  v_hour_free timestamptz;
  v_day_free timestamptz;
  v_free timestamptz;
begin
  -- Au nom d'un autre : la règle d'insertion refuse juste après. Rien à compter, rien à révéler.
  if auth.uid() is not null and auth.uid() <> new.user_id then
    return new;
  end if;

  -- Un envoi à la fois par étudiant : deux envois simultanés se comptent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('support:' || new.user_id::text, 0));

  -- Le même envoi rejoué : écarté par la contrainte unique, il ne compte pas.
  if exists (select 1 from support_tickets t where t.user_id = new.user_id and t.client_key = new.client_key) then
    return new;
  end if;

  -- Quand une place se libère : à la sortie du 5e message de l'heure, du 15e du jour.
  select t.created_at + interval '1 hour' into v_hour_free
    from support_tickets t
   where t.user_id = new.user_id and t.created_at > now() - interval '1 hour'
   order by t.created_at desc offset v_per_hour - 1 limit 1;
  select t.created_at + interval '24 hours' into v_day_free
    from support_tickets t
   where t.user_id = new.user_id and t.created_at > now() - interval '24 hours'
   order by t.created_at desc offset v_per_day - 1 limit 1;

  v_free := greatest(v_hour_free, v_day_free);
  if v_free is not null then
    raise exception using
      errcode = 'P0001',
      message = 'support_rate_limited',
      detail = greatest(1, ceil(extract(epoch from v_free - now())))::integer::text;
  end if;
  return new;
end;
$$;

revoke all on function public.support_tickets_guard() from public, anon, authenticated;

drop trigger if exists support_tickets_guard on public.support_tickets;
create trigger support_tickets_guard before insert on public.support_tickets
  for each row execute function public.support_tickets_guard();

-- ── Dates tenues par la base ────────────────────────────────────────────────

create or replace function public.support_tickets_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    new.resolved_at := case when new.status = 'resolved' then now() end;
  end if;
  if new.admin_reply is distinct from old.admin_reply then
    new.replied_at := case when new.admin_reply is not null then now() end;
  end if;
  return new;
end;
$$;

revoke all on function public.support_tickets_touch() from public, anon, authenticated;

drop trigger if exists support_tickets_touch on public.support_tickets;
create trigger support_tickets_touch before update on public.support_tickets
  for each row execute function public.support_tickets_touch();

-- ── Lecture par l'administration (service_role) ─────────────────────────────
-- « security invoker » : même appelées avec le compte d'un étudiant, ces
-- fonctions ne montreraient rien de plus que ses propres droits.

-- Minuscules, sans accents : « generation » retrouve « Génération ».
create or replace function public.support_plain(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = public
as $$
  select regexp_replace(normalize(lower(coalesce(p_text, '')), nfd), E'[\u0300-\u036f]', '', 'g');
$$;

-- Les messages, du plus récent au plus ancien. p_query cherche dans le texte, dans
-- le numéro (« A3F9C2 ») et parmi p_user_ids (les étudiants dont le nom ou l'e-mail
-- correspond) ; p_before / p_before_id : la suite de la liste.
create or replace function public.support_admin_list(
  p_type text default null,
  p_status text default null,
  p_category text default null,
  p_rating integer default null,
  p_query text default null,
  p_user_ids uuid[] default null,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 40
)
returns setof public.support_tickets
language sql
stable
security invoker
set search_path = public
as $$
  select t.*
    from support_tickets t
   where (p_type is null or t.type = p_type)
     and (p_status is null or t.status = p_status)
     and (p_category is null or t.category = p_category)
     and (p_rating is null or t.rating = p_rating)
     and (
       p_query is null
       or t.user_id = any (coalesce(p_user_ids, '{}'::uuid[]))
       or strpos(support_plain(t.message), support_plain(p_query)) > 0
       or (p_query ~* '^#?[0-9a-f]{6,8}$' and t.id::text like lower(ltrim(p_query, '#')) || '%')
     )
     and (
       p_before is null
       or t.created_at < p_before
       or (t.created_at = p_before and t.id < coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid))
     )
   order by t.created_at desc, t.id desc
   limit least(greatest(coalesce(p_limit, 40), 1), 100);
$$;

-- Les chiffres en tête de l'onglet : files d'attente, satisfaction et délai sur 30 jours.
create or replace function public.support_overview()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with recent as (
    select rating, metadata from support_tickets where type = 'feedback' and created_at > now() - interval '30 days'
  )
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'feedback', jsonb_build_object(
          'new', count(*) filter (where type = 'feedback' and status = 'new'),
          'in_progress', count(*) filter (where type = 'feedback' and status = 'in_progress'),
          'resolved', count(*) filter (where type = 'feedback' and status = 'resolved')),
        'issue', jsonb_build_object(
          'new', count(*) filter (where type = 'issue' and status = 'new'),
          'in_progress', count(*) filter (where type = 'issue' and status = 'in_progress'),
          'resolved', count(*) filter (where type = 'issue' and status = 'resolved')))
      from support_tickets
    ),
    'open_categories', (
      select coalesce(jsonb_object_agg(c.category, c.n), '{}'::jsonb)
      from (select category, count(*) as n from support_tickets where type = 'issue' and status <> 'resolved' group by category) c
    ),
    'stars', (
      select jsonb_build_array(
        count(*) filter (where rating = 1), count(*) filter (where rating = 2), count(*) filter (where rating = 3),
        count(*) filter (where rating = 4), count(*) filter (where rating = 5))
      from recent
    ),
    'topics', (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.topic, 'n', p.n) order by p.n desc, p.topic), '[]'::jsonb)
      from (
        select x.topic, count(*) as n
        from recent r
        cross join lateral jsonb_array_elements_text(
          case when jsonb_typeof(r.metadata -> 'topics') = 'array' then r.metadata -> 'topics' else '[]'::jsonb end) as x (topic)
        group by x.topic
        order by count(*) desc, x.topic
        limit 6
      ) p
    ),
    'resolve_minutes', (
      select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at)) / 60)::numeric)
      from support_tickets
      where type = 'issue' and status = 'resolved' and resolved_at > now() - interval '30 days'
    )
  );
$$;

revoke all on function public.support_plain(text) from public, anon, authenticated;
revoke all on function public.support_admin_list(text, text, text, integer, text, uuid[], timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.support_overview() from public, anon, authenticated;
grant execute on function public.support_plain(text) to service_role;
grant execute on function public.support_admin_list(text, text, text, integer, text, uuid[], timestamptz, uuid, integer) to service_role;
grant execute on function public.support_overview() to service_role;

-- ── Bucket privé des captures (déjà réencodées par le serveur : WebP seulement) ──

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-screenshots', 'support-screenshots', false, 3145728, array['image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

commit;

notify pgrst, 'reload schema';

-- Résultat affiché par l'éditeur SQL. Attendu : true, true, false, false, true.
select
  (select relrowsecurity from pg_class where oid = 'public.support_tickets'::regclass) as rls_active,
  (select count(*) = 2 from pg_policies where schemaname = 'public' and tablename = 'support_tickets') as regles_en_place,
  has_column_privilege('authenticated', 'public.support_tickets', 'admin_note', 'select') as etudiant_lit_note_interne,
  has_any_column_privilege('authenticated', 'public.support_tickets', 'update') as etudiant_modifie,
  exists (select 1 from storage.buckets where id = 'support-screenshots' and not public) as captures_privees;

-- Retour en arrière (efface tous les messages ; vider d'abord le bucket « support-screenshots » depuis Storage) :
--   drop function if exists public.support_admin_list(text, text, text, integer, text, uuid[], timestamptz, uuid, integer);
--   drop function if exists public.support_overview();
--   drop table if exists public.support_tickets;
--   drop function if exists public.support_plain(text);
--   drop function if exists public.support_tickets_guard();
--   drop function if exists public.support_tickets_touch();
--   notify pgrst, 'reload schema';
