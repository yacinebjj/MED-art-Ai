-- ============================================================================
-- Search in a student's own courses, done by the database (app/api/search)
--
-- TO REVIEW AND RUN BY HAND in the Supabase SQL editor. Safe to run again.
-- Until it is run, the search works as before: the server reads the courses a
-- few at a time and looks inside them itself.
--
-- What it adds: one function, closed to browsers. It reads, and writes nothing.
-- ============================================================================

-- FUNCTION  search_studio_courses(p_user_id uuid, p_query text, p_limit integer) → table
--   Purpose     The sections of this student's courses that contain p_query, or
--               whose course title does, with the words around it. The latest
--               courses first.
--   Runs as     its caller: the server (service_role) only.
--   Called by   app/api/search/route.ts
create or replace function public.search_studio_courses(p_user_id uuid, p_query text, p_limit integer default 20)
returns table (course_id bigint, course_title text, module_id bigint, section text, excerpt text)
language sql
stable
set search_path = public
as $$
  with asked as (
    select lower(btrim(p_query)) as words
  ),
  sections as (
    select
      c.id, c.title, c.curriculum_module_id, c.updated_at, part.place, part.name, part.body,
      strpos(lower(c.title), asked.words) > 0 as in_title,
      strpos(lower(part.body), asked.words) as found_at,
      char_length(asked.words) as asked_length
    from asked
    join public.studio_courses c on c.user_id = p_user_id
    cross join lateral (
      values
        (1, 'explication', c.explication),
        (2, 'resume', c.resume::text),
        (3, 'cas_clinique', c.cas_clinique::text),
        (4, 'qcms', c.qcms::text),
        (5, 'exemples_analogies', c.exemples_analogies)
    ) as part (place, name, body)
    where asked.words <> '' and coalesce(part.body, '') <> ''
  )
  select
    s.id,
    s.title,
    s.curriculum_module_id,
    s.name,
    case
      when s.found_at > 0 then
        (case when s.found_at > 121 then '…' else '' end)
        || btrim(regexp_replace(substr(s.body, greatest(1, s.found_at - 120), least(s.found_at - 1, 120) + s.asked_length + 120), '\s+', ' ', 'g'))
        || (case when char_length(s.body) > s.found_at + s.asked_length + 119 then '…' else '' end)
      else left(btrim(regexp_replace(left(s.body, 1000), '\s+', ' ', 'g')), 240)
    end
  from sections s
  where s.in_title or s.found_at > 0
  order by s.updated_at desc nulls last, s.id desc, s.place
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_studio_courses(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.search_studio_courses(uuid, text, integer) to service_role;
