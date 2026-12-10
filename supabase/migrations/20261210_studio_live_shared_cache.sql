-- Cours au Tableau Live — shared chapter cache. A complete chapter is stamped
-- with the fingerprint of everything its prompt is made of (split version,
-- prompt version, language, place in the course, end of the previous chapter,
-- normalized chapter text: lib/ai/tableau/course.ts chapterFingerprint), so a
-- student who imports the same course gets each chapter copied instead of
-- written again. Service role only, like the table itself. Until this runs,
-- the app keeps working exactly as before (the column is simply not used).
alter table studio_live_chapters add column if not exists chapter_hash text;

create index if not exists studio_live_chapters_shared_idx
  on studio_live_chapters (chapter_hash, created_at desc)
  where chapter_hash is not null;

notify pgrst, 'reload schema';
