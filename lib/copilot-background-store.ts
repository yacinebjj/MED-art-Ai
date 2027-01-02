import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { dispatchPushToUser } from "@/lib/push/dispatch";
import { sanitizeForPostgres } from "@/lib/course-generation-shared";
import { AWAY_NS, REPLY_NS, outliveClient, type AwayMark, type ReplyDocument, type ReplyOutcome } from "@/lib/copilot-background";

/**
 * The real hooks behind lib/copilot-background.ts: the reply is kept in the
 * student's sync store (user_sync_documents — the table the conversations
 * already sync through, so no new migration), and a student who is away gets
 * a push on every device they subscribed (lib/push/dispatch.ts).
 */

/** A reply is only worth collecting for a short while; older ones are tidied away. */
const KEEP_MS = 2 * 24 * 60 * 60 * 1000;

async function writeReply(userId: string, replyId: string, data: ReplyDocument): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("user_sync_documents")
    .upsert(
      { user_id: userId, namespace: REPLY_NS, doc_key: replyId, data, deleted: false, updated_at: new Date().toISOString() },
      { onConflict: "user_id,namespace,doc_key" }
    );
  if (error) console.error("[copilot-background] Réponse non enregistrée:", { code: error.code, message: error.message });
}

/** What the page last said of this reply; null when it said nothing. */
async function readMark(userId: string, replyId: string): Promise<Partial<AwayMark> | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("user_sync_documents")
    .select("data")
    .eq("user_id", userId)
    .eq("namespace", AWAY_NS)
    .eq("doc_key", replyId)
    .maybeSingle<{ data: Partial<AwayMark> | null }>();
  return error ? null : (data?.data ?? null);
}

async function pruneOldReplies(userId: string): Promise<void> {
  const cutoff = new Date(Date.now() - KEEP_MS).toISOString();
  await getSupabaseAdmin().from("user_sync_documents").delete().eq("user_id", userId).in("namespace", [REPLY_NS, AWAY_NS]).lt("updated_at", cutoff);
}

/** The Workspace's conversations live on the server (course_chat_history), not in the page. */
export interface ServerConversation {
  /** The saved question this reply answers. */
  question: Promise<number | null>;
  /** Saves the reply under it: whole, or as far as the student had it when they stopped it. */
  save: (content: string) => Promise<void>;
  /** The page it can be read on. */
  path: () => Promise<string>;
}

/** `source`, delivered to the student and carried on to its end in the background (see lib/copilot-background.ts). */
export function streamReplyInBackground(
  source: ReadableStream<Uint8Array>,
  {
    userId,
    replyId,
    language,
    conversation,
    withoutCourse,
  }: {
    userId: string;
    /** The page's id for this reply; without one (a page older than this), the reply can only be saved in its conversation. */
    replyId: string | null;
    language: "fr" | "en";
    conversation?: ServerConversation;
    withoutCourse?: boolean;
  }
): ReadableStream<Uint8Array> {
  if (!isSupabaseConfigured()) return source;
  const startedAt = Date.now();
  const mark = async () => (replyId ? readMark(userId, replyId) : null);
  const keep = async (status: "generating" | ReplyOutcome, content: string) => {
    if (!replyId) return;
    const question = await conversation?.question.catch(() => null);
    await writeReply(userId, replyId, { status, content: sanitizeForPostgres(content), startedAt, ...(question ? { question } : {}), ...(withoutCourse ? { withoutCourse } : {}) });
  };
  return outliveClient(source, {
    onStart: async () => {
      await keep("generating", "");
      // About one request in ten tidies this student's old replies.
      if (Math.random() < 0.1) await pruneOldReplies(userId).catch(() => undefined);
    },
    // A conversation the page keeps: it says that it goes away, anything else is a Stop.
    // One the server keeps: only a Stop stops it, a connection that drops never cuts it short.
    goesOn: async () => {
      const said = await mark();
      return conversation ? said?.stopped !== true : said?.away === true;
    },
    onSettle: async (outcome, content, gone) => {
      const said = outcome === "error" ? null : await mark().catch(() => null);
      const stopped = outcome === "stopped" || said?.stopped === true;
      // Stopped, it is what the student had on their screen: the last words were still on their way.
      const text = stopped && typeof said?.seen === "number" ? content.slice(0, Math.max(0, said.seen)) : content;
      if (outcome !== "error") await conversation?.save(text);
      await keep(stopped ? "stopped" : outcome, text);
      if (stopped || outcome !== "done" || !(gone || said?.away === true)) return;
      try {
        await dispatchPushToUser(userId, {
          title: "MedArt Copilot",
          body: language === "en" ? "Your answer is ready." : "Ta réponse est prête.",
          url: conversation ? await conversation.path() : "/dashboard/assistant",
        });
      } catch (error) {
        console.error("[copilot-background] Notification non envoyée:", error instanceof Error ? error.message : error);
      }
    },
    keepAlive: (work) => waitUntil(work),
  });
}

/** Longer than a reply can take (both routes' maxDuration): one still "generating" then was cut off, nobody waits for it. */
const WRITING_FOR_MS = 330_000;

/** The replies being written for this student right now, by the saved question they answer. */
export async function repliesBeingWritten(userId: string): Promise<ReadonlyMap<number, string>> {
  const { data, error } = await getSupabaseAdmin()
    .from("user_sync_documents")
    .select("doc_key, data")
    .eq("user_id", userId)
    .eq("namespace", REPLY_NS)
    .eq("data->>status", "generating")
    .order("updated_at", { ascending: true })
    .limit(20)
    .returns<{ doc_key: string; data: ReplyDocument }[]>();
  const writing = new Map<number, string>();
  if (!error) for (const row of data ?? []) if (row.data.question && Date.now() - row.data.startedAt < WRITING_FOR_MS) writing.set(row.data.question, row.doc_key);
  return writing;
}

/** The reply to a saved question that is still being written, or has just been: a page opened again waits for it. */
export async function replyToQuestion(userId: string, question: number): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("user_sync_documents")
    .select("doc_key, data")
    .eq("user_id", userId)
    .eq("namespace", REPLY_NS)
    .eq("data->>question", String(question))
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ doc_key: string; data: ReplyDocument | null }>();
  if (error || !data) return null;
  return data.data?.status === "generating" || data.data?.status === "done" ? data.doc_key : null;
}
