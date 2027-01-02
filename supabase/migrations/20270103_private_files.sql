-- TO REVIEW AND RUN BY HAND, in the SQL editor of Supabase.
--
-- What it does: the files of the students stop opening through a permanent
-- public address. The site gives a signed link instead, to the right student
-- only, and that link stops working after a while.
--
-- WHEN: only once the version of the site that signs its links is online, and
-- a day later rather than the same hour. A page opened before that version
-- still uses the old addresses: it would have to be reloaded.
--
-- Nothing is deleted and no file is moved. Safe to run again. Until it is run,
-- the site already uses signed links, but an old address still opens its file.
--
-- To go back: the same update with « public = true ».

update storage.buckets
   set public = false
 where id in (
         'course-sources',      -- the courses students upload
         'study-plan-sources',  -- the programmes joined to a study plan
         'avatars',             -- profile photos
         'lecture-recordings',  -- recorded lessons
         'studio-podcasts',     -- audio lessons
         'studio-infographics'  -- synthesis sheets
       )
   and public;

-- Check: « open_to_all » must be 0.
select count(*) filter (where public) as open_to_all, count(*) as buckets
  from storage.buckets
 where id in ('course-sources', 'study-plan-sources', 'avatars', 'lecture-recordings', 'studio-podcasts', 'studio-infographics');
