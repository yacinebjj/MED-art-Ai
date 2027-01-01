/**
 * A file of our storage, named by the address the database keeps
 * (« …/storage/v1/object/public/<bucket>/<path> »).
 *
 * That address says WHICH file; it is not meant to open it. Whoever shows a
 * file asks for a link first (lib/file-links.ts on the server, /api/files from
 * the page): signed, given to the right student only, and dead after a while.
 * Works the same whether the buckets are still public or already private
 * (supabase/migrations/20270103_private_files.sql).
 *
 * Pure: for the server and the page alike.
 */
export interface StoredFile {
  bucket: string;
  path: string;
}

/** One folder per student: <their id>/… */
const PERSONAL = ["course-sources", "study-plan-sources", "avatars", "lecture-recordings"];
/** Made from a course and named after its text: the same file for every student who has that course. */
const SHARED = ["studio-podcasts", "studio-infographics"];

/** Every file is stored under a name made of these characters: anything else did not come from the app. */
const isPath = (path: string) => path.split("/").every((part) => /^[\w.-]+$/.test(part) && part !== "." && part !== "..");

/** A path sent by the page: a file of this student's own folder, and no way out of that folder. */
export function isOwnPath(path: string, userId: string): boolean {
  return userId !== "" && path.startsWith(`${userId}/`) && isPath(path);
}

export function storedFile(address: unknown): StoredFile | null {
  if (typeof address !== "string") return null;
  const [, bucket, path] = /\/storage\/v1\/object\/(?:public|sign)\/([^/?#]+)\/([^?#]+)/.exec(address.trim()) ?? [];
  return bucket && (PERSONAL.includes(bucket) || SHARED.includes(bucket)) && isPath(path) ? { bucket, path } : null;
}

/** A personal file opens for its owner only; a course's sheet or audio lesson, for anyone signed in. */
export function mayOpen({ bucket, path }: StoredFile, userId: string): boolean {
  return SHARED.includes(bucket) || isOwnPath(path, userId);
}
