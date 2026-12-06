-- Cours au Tableau Live (Studio) — each chapter of a student's course,
-- explained on the board, saved per student, course and language so that it
-- replays at no cost (app/api/studio/live/route.ts, service role only).
-- run_id ties the chapters of one version of the course together (a
-- « Régénérer » starts a new run); source_hash ties them to the split of the
-- course text they explain.
create table if not exists studio_live_chapters (
  user_id text not null,
  course_id bigint not null,
  lang text not null check (lang in ('fr', 'en')),
  chapter integer not null check (chapter between 0 and 63),
  run_id uuid not null,
  source_hash text not null,
  lesson jsonb not null,
  model text,
  created_at timestamptz not null default now(),
  primary key (user_id, course_id, lang, chapter)
);
alter table studio_live_chapters enable row level security; -- no policies: service_role only
revoke all on studio_live_chapters from public, anon, authenticated;

-- Deleting a course deletes its saved chapters (skipped quietly if
-- studio_courses.id is not a bigint, or if the constraint already exists).
do $$
begin
  alter table studio_live_chapters
    add constraint studio_live_chapters_course_fk foreign key (course_id) references studio_courses (id) on delete cascade;
exception when others then null;
end $$;

notify pgrst, 'reload schema';
