/**
 * Copilot replies that keep generating after the student leaves (server side),
 * for both Copilots.
 *
 * The browser's connection does not survive an iPhone app switch, a closed tab
 * or a reload. The model's stream is therefore read to its end HERE, whatever
 * happens to that connection, and the reply is kept in the student's sync
 * store (user_sync_documents, namespace "copilot-replies", one document per
 * reply id) so the page can collect it when the student comes back
 * (lib/copilot-reply-runner.ts). A push notification tells a student who is
 * away that the answer is ready.
 *
 * A cancelled connection is either the student leaving (carry on) or the
 * student tapping Stop / switching conversation (stop the model, so no tokens
 * are spent for nothing). The page says which (AwayMark, namespace
 * "copilot-away"); the decision waits a moment for that mark to land.
 */

export const REPLY_NS = "copilot-replies";
export const AWAY_NS = "copilot-away";

/** On a reply written without the course it was asked about: it could not be read (app/api/courses/chat/route.ts). */
export const WITHOUT_COURSE_HEADER = "X-Without-Course";

/** What the page says of a reply that is still being written. */
export interface AwayMark {
  /** The page is in the background, or was left. */
  away: boolean;
  /** The student tapped Stop, with this many characters of the reply on their screen. */
  stopped?: boolean;
  seen?: number;
}

/** How long a cancelled connection waits for the page's mark before deciding what it was. */
export const CANCEL_GRACE_MS = 1500;

const REPLY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isReplyId(value: unknown): value is string {
  return typeof value === "string" && REPLY_ID_PATTERN.test(value);
}

export type ReplyOutcome = "done" | "error" | "stopped";

export interface ReplyDocument {
  status: "generating" | ReplyOutcome;
  content: string;
  startedAt: number;
  /** The Workspace: the saved question it answers (course_chat_history), so a page opened again waits for it. */
  question?: number;
  /** As WITHOUT_COURSE_HEADER, for a reply collected after its connection broke. */
  withoutCourse?: boolean;
}

export interface BackgroundHooks {
  /** The reply has started — record it as generating. */
  onStart(): Promise<void>;
  /** The connection was cancelled: whether the reply goes on without it (the student left) or stops there. */
  goesOn(): Promise<boolean>;
  /** The reply is over. `gone`: nobody was receiving it any more. */
  onSettle(outcome: ReplyOutcome, content: string, gone: boolean): Promise<void>;
  /** Keeps the serverless function alive until `work` settles (Vercel's waitUntil). */
  keepAlive(work: Promise<unknown>): void;
}

/**
 * The stream the student receives, fed from `source` — which is read to its
 * end on the server even if the student's connection goes away.
 */
export function outliveClient(source: ReadableStream<Uint8Array>, hooks: BackgroundHooks): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  // Assigned by start() below, which TypeScript's flow analysis can't see — hence the cast.
  let controller = null as ReadableStreamDefaultController<Uint8Array> | null;
  let clientGone = false;
  let stopped = false;
  let text = "";

  const output = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      if (clientGone) return;
      clientGone = true;
      setTimeout(() => {
        void hooks
          .goesOn()
          .catch(() => false)
          .then((goesOn) => {
            if (goesOn) return;
            stopped = true;
            void reader.cancel().catch(() => undefined);
          });
      }, CANCEL_GRACE_MS);
    },
  });

  const started = hooks.onStart().catch(() => undefined);
  const work = (async () => {
    let ok = true;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        text += decoder.decode(value, { stream: true });
        if (!clientGone) {
          try {
            controller?.enqueue(value);
          } catch {
            clientGone = true;
          }
        }
      }
      text += decoder.decode();
      if (!clientGone) {
        try {
          controller?.close();
        } catch {
          // Already closed by a cancel racing this line.
        }
      }
    } catch (error) {
      ok = false;
      if (!clientGone) {
        try {
          controller?.error(error);
        } catch {
          // The student's side is already gone.
        }
      }
    }
    await started;
    await hooks.onSettle(stopped ? "stopped" : ok && text.trim() ? "done" : "error", text, clientGone);
  })().catch((error) => {
    console.error("[copilot-background] Suivi de la réponse interrompu:", error instanceof Error ? error.message : error);
  });
  hooks.keepAlive(work);
  return output;
}
