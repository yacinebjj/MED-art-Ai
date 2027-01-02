# The database

One Supabase project holds what the app stores. This folder is enough to
rebuild it, empty, somewhere else: a test site, or a new project.

| | |
|---|---|
| `schema.sql` | The base, built from top to bottom. Its header lists its tables and functions |
| `migrations/` | Each change since, played in the order of the names |
| `maintenance/` | The two scripts of the end of the testing period. The one that erased is closed |

`npm test -- support/rebuild` plays all of it on an empty PostgreSQL, then
checks that every table, column and function the app names is there.

## Rebuild it on a new project

1. **Project.** A new Supabase project, in the region of the app's server
   functions.
2. **Structure.** In the SQL editor: `schema.sql`, then each file of
   `migrations/`, in the order of their names. Every one of them can be run
   again.
3. **Sign-in.** Under Authentication, by hand, because these settings live in
   Supabase and not in this project: the address of the site, and
   `<address>/auth/callback**` among the addresses allowed after a sign-in; the
   e-mail sign-in, plus Google and Apple with their own keys; the sender and the
   texts of the e-mails.
4. **Keys.** The new project's address and its two keys, in the variables
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`.env.local.example`), then a new build: the
   two public ones are written into the pages.
5. **Files.** Nothing to do: the app creates its storage buckets itself, at
   their first use.
6. **Check.** `GET /api/health` answers `"ok": true`. Then an account, a course,
   and one tool of the Studio.

## What is not in this folder

The students' work. It comes back from a backup of the project, and the stored
files (courses, photos, receipts) are not part of a database backup: see
Database → Backups in Supabase for what the plan keeps, and restore one into a
test project before the day it is needed.

## Add a change

1. A new file, `migrations/YYYYMMDD_what_it_does.sql`. Its first lines say what
   it changes, whether it can be run before the new version is online, and what
   the app does until it is run.
2. It can be run twice, and the app works before it as well as after: files are
   run by hand, and never at the second a version goes online.
3. Every new table: `enable row level security`, and no right for `anon` or
   `authenticated` unless the browser reads it itself.
4. Its test in `tests/support/`, on a real PostgreSQL (`tests/support/postgres.ts`).
