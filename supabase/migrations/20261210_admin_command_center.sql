-- Centre de commandement administrateur (/admin) — 2026-12-10.
-- Idempotent : peut être exécuté plusieurs fois sans effet de bord.
-- Tant que ce script n'est pas appliqué, l'application fonctionne normalement :
-- la journalisation se met en pause d'elle-même et /admin affiche un bandeau
-- « migration à appliquer » à la place du journal d'activité et des annonces.

-- 1. Journal d'activité des étudiants (écrit en tâche de fond par les routes IA,
--    jamais bloquant). Lu uniquement par /admin, via le service_role.
create table if not exists public.activity_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) between 1 and 64),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_events_created_at_idx on public.activity_events (created_at desc);
create index if not exists activity_events_user_created_idx on public.activity_events (user_id, created_at desc);
create index if not exists activity_events_kind_created_idx on public.activity_events (kind, created_at desc);

alter table public.activity_events enable row level security;
-- Aucune policy : ni anon ni authenticated n'y ont accès, seul le serveur (service_role).
revoke all on table public.activity_events from anon, authenticated;

-- 2. Bannière d'annonce globale, pilotée depuis /admin.
create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 400),
  tone text not null default 'info' check (tone in ('info', 'success', 'warning', 'urgent')),
  link_url text check (link_url is null or char_length(link_url) <= 500),
  link_label text check (link_label is null or char_length(link_label) <= 60),
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_announcements_active_idx on public.platform_announcements (active, starts_at desc);

alter table public.platform_announcements enable row level security;
revoke all on table public.platform_announcements from anon, authenticated;

-- 3. Agrégats du journal pour /admin (service_role uniquement).
create or replace function public.admin_activity_rollup(p_since timestamptz)
returns table (user_id uuid, events bigint, last_at timestamptz)
language sql
stable
set search_path = public
as $$
  select e.user_id, count(*)::bigint, max(e.created_at)
  from public.activity_events e
  where e.created_at >= p_since
    and e.kind not like 'admin\_%'
  group by e.user_id;
$$;

create or replace function public.admin_activity_kinds(p_since timestamptz)
returns table (kind text, events bigint)
language sql
stable
set search_path = public
as $$
  select e.kind, count(*)::bigint
  from public.activity_events e
  where e.created_at >= p_since
    and e.kind not like 'admin\_%'
  group by e.kind
  order by 2 desc;
$$;

revoke all on function public.admin_activity_rollup(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_activity_kinds(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_activity_rollup(timestamptz) to service_role;
grant execute on function public.admin_activity_kinds(timestamptz) to service_role;

-- Recharge le cache de schéma de l'API pour que les nouvelles tables soient visibles tout de suite.
notify pgrst, 'reload schema';
