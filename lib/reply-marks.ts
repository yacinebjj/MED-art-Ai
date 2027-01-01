/**
 * When a reply's request left, when its first word came, when its connection
 * was lost: what its waiting line and « Comment c'est préparé » say
 * (components/assistant/calm/ReplyStatus.tsx), in both Copilots. Written by
 * whoever receives the reply (lib/copilot-reply-runner.ts, hooks/useCourseChat.ts),
 * in this tab's memory only.
 */
export interface ReplyMarks {
  startedAt: number;
  firstWordAt?: number;
  /** The connection dropped: the reply is being collected from the server. */
  recoveringAt?: number;
  /** The course it was asked about could not be read. Known before its first word. */
  withoutCourse?: boolean;
}

const KEPT = 24;
const marks = new Map<string, ReplyMarks>();

/** The marks of a reply that starts now; the same object is updated as the reply arrives. */
export function startReplyMarks(id: string): ReplyMarks {
  const mark: ReplyMarks = { startedAt: Date.now() };
  marks.set(id, mark);
  const oldest = marks.size > KEPT ? marks.keys().next().value : undefined;
  if (oldest !== undefined) marks.delete(oldest);
  return mark;
}

export function getReplyMarks(id: string): ReplyMarks | null {
  return marks.get(id) ?? null;
}

/** From the tap on Send to the first word, once there is one. */
export function firstWordDelay(id: string): number | undefined {
  const mark = marks.get(id);
  return mark?.firstWordAt === undefined ? undefined : mark.firstWordAt - mark.startedAt;
}

/** What a reply was really prepared with (« Comment c'est préparé », components/assistant/calm/ReplyStatus.tsx), kept with it. */
export interface ReplyPrep {
  /** Earlier messages sent along with the question. */
  history: number;
  /** Photos and the document or audio joined to it. */
  photos?: number;
  file?: string;
  /** The course it was looked for in: its title, or « 3 cours » (the Workspace's Copilot). */
  course?: string;
  /** That course could not be read: the reply was written without it. */
  withoutCourse?: boolean;
  /** From the tap on Send to the first word. */
  firstWordMs?: number;
}
