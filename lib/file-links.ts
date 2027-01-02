import { unstable_cache } from "next/cache";
import { mayOpen, storedFile, type StoredFile } from "@/lib/stored-file";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The links that open the students' files (lib/stored-file.ts), on the server.
 *
 * In seconds: how long a link opens its file, and how long the same link is
 * given again, so that the browser finds the copy it already has instead of
 * downloading the file once more.
 */
const HOUR = 3600;
const PRIVATE = { opens: 12 * HOUR, sameLink: 6 * HOUR };
/** Shown again and again on the same phone: the profile photo, a course's sheet and audio lesson. */
const SEEN_OFTEN = { opens: 7 * 24 * HOUR, sameLink: 6 * 24 * HOUR };
const lifeOf = ({ bucket }: StoredFile) => (["avatars", "studio-podcasts", "studio-infographics"].includes(bucket) ? SEEN_OFTEN : PRIVATE);

export interface FileLink {
  url: string;
  /** In seconds, from now. */
  opensFor: number;
}

export class MissingFileError extends Error {}

/** A link for a service that reads the file right away (the reading of a scanned PDF), or one of the links below. */
export async function signFile(bucket: string, path: string, seconds: number): Promise<string> {
  const { data, error } = await getSupabaseAdmin().storage.from(bucket).createSignedUrl(path, seconds);
  if (data?.signedUrl) return data.signedUrl;
  const reason = error?.message ?? "no link";
  throw /not.?found/i.test(reason) ? new MissingFileError(reason) : new Error(reason);
}

const sameLinkOfPeriod = unstable_cache(
  // The period is there for the key: another period, another link.
  (bucket: string, path: string, seconds: number, _period: number) => signFile(bucket, path, seconds),
  ["file-link"],
  { revalidate: SEEN_OFTEN.sameLink }
);

/** The link of a file the student may open (mayOpen is the caller's to check). `fresh`: never the link of the period, which just failed. */
export async function fileLink(file: StoredFile, fresh = false): Promise<FileLink> {
  const { opens, sameLink } = lifeOf(file);
  if (fresh) return { url: await signFile(file.bucket, file.path, opens), opensFor: opens };
  const now = Date.now() / 1000;
  const period = Math.floor(now / sameLink);
  return { url: await sameLinkOfPeriod(file.bucket, file.path, opens, period), opensFor: Math.floor(period * sameLink + opens - now) };
}

/** An address of the database as the page can show it: a link when it names one of this student's files, itself when it is not ours (a Google photo), else null. */
export async function shownAddress(address: string | null, userId: string): Promise<string | null> {
  const file = storedFile(address);
  if (!file) return address;
  if (!mayOpen(file, userId)) return null;
  try {
    return (await fileLink(file)).url;
  } catch (error) {
    console.error(`[file-links] ${file.bucket}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

/** The recordings of one lesson, in their order; one that is not this student's, or no longer there, is left out. */
export async function shownRecordings(addresses: unknown, userId: string): Promise<string[]> {
  const files = (Array.isArray(addresses) ? addresses : []).map(storedFile).filter((file): file is StoredFile => file !== null && file.bucket === "lecture-recordings" && mayOpen(file, userId));
  if (files.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .storage.from("lecture-recordings")
    .createSignedUrls(files.map(({ path }) => path), PRIVATE.opens);
  if (error) console.error("[file-links] lecture-recordings:", error.message);
  return (data ?? []).flatMap(({ signedUrl }) => (signedUrl ? [signedUrl] : []));
}
