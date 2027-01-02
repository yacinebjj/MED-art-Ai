import { presentAccount } from "@/lib/account-memory";

/**
 * What a student has just done and the server must learn: an answer to a
 * question (lib/quiz-answers.ts), a card they rated (lib/study/card-ratings.ts),
 * a passage they highlighted (lib/reading/highlight-changes.ts).
 *
 * Each item is written down on this device BEFORE it is sent, and crossed out
 * only once the server has it: a connection that drops at that very moment no
 * longer takes the item with it. What is left leaves by itself, oldest first:
 * with the next item, when the connection comes back, or the next time the
 * site is opened (providers/OutboxSync.tsx).
 *
 * One list per account. An item is dated by its age when it leaves, so the
 * clock of the phone does not have to be right.
 */

export type Waiting<T> = T & {
  id: string;
  /** When it was done, by this device's clock. */
  at: number;
};

/** What became of one sending. */
export type Delivery =
  /** The server has it. */
  | "taken"
  /** The server will never want it. */
  | "refused"
  /** No connection, or the session has ended: nothing else would get through either. */
  | "stopped"
  /** The server is struggling: later. */
  | "busy";

export type Outcome = "taken" | "refused" | "waiting";

export interface Outbox<T> {
  /** Writes one item down and returns its id; null when there is nowhere to keep it (nobody signed in, no memory in this browser). */
  add: (item: T) => string | null;
  /** Sends what is waiting for the signed-in account. Nothing waiting: nothing is sent. */
  send: () => Promise<void>;
  /** Crosses out what there is no longer any point in saying. */
  forget: (pointless: (item: Waiting<T>) => boolean) => void;
  /** What became of one item, once `send` has returned. */
  outcome: (id: string) => Outcome;
  waiting: () => Waiting<T>[];
}

/** Older than this, an item says nothing useful any more. */
const KEPT_AT_MOST_MS = 30 * 86_400_000;
const MAX_WAITING = 1000;
/** After this many failures of the server in a row, the rest waits for another time. */
const BUSY_IN_A_ROW = 3;

/** What the answer of a route says about what it was sent. */
export function deliveryOf(status: number): Delivery {
  if (status >= 200 && status < 300) return "taken";
  // 401: the session has ended. 409: another account is signed in, in another tab.
  if (status === 401 || status === 409) return "stopped";
  if (status === 408 || status === 429 || status >= 500) return "busy";
  return "refused";
}

/** How long ago it was done, for the server to date it by its own clock. */
export const ageOf = (item: { at: number }): number => Math.max(0, Date.now() - item.at);

/**
 * @param name - The name of the list in this browser.
 * @param batch - How many items leave together.
 * @param deliver - Sends them, for this account; never throws.
 */
export function createOutbox<T extends object>(name: string, batch: number, deliver: (account: string, items: Waiting<T>[]) => Promise<Delivery>): Outbox<T> {
  const keyOf = (account: string) => `medart:outbox:${name}:${account}`;
  /** What the server has answered about, since the page was opened: never sent twice, even if it cannot be crossed out. */
  const settled = new Map<string, "taken" | "refused">();
  let running: Promise<void> | null = null;
  let again = false;

  function read(account: string): Waiting<T>[] {
    try {
      const list: unknown = JSON.parse(localStorage.getItem(keyOf(account)) ?? "[]");
      if (!Array.isArray(list)) return [];
      const oldest = Date.now() - KEPT_AT_MOST_MS;
      return (list as Waiting<T>[]).filter((item) => typeof item?.id === "string" && item.at > oldest && !settled.has(item.id));
    } catch {
      return [];
    }
  }

  function write(account: string, list: Waiting<T>[]): boolean {
    try {
      if (list.length > 0) localStorage.setItem(keyOf(account), JSON.stringify(list.slice(-MAX_WAITING)));
      else localStorage.removeItem(keyOf(account));
      return true;
    } catch {
      return false;
    }
  }

  async function sendAll(): Promise<void> {
    const later = new Set<string>();
    for (let failures = 0; failures < BUSY_IN_A_ROW; ) {
      // Read at each turn: items are added meanwhile, and the account may have left.
      const account = presentAccount();
      const items = account ? read(account).filter((item) => !later.has(item.id)).slice(0, batch) : [];
      if (!account || items.length === 0) return;
      const delivery = await deliver(account, items);
      if (delivery === "stopped") return;
      if (delivery === "busy") {
        failures += 1;
        items.forEach((item) => later.add(item.id));
        continue;
      }
      failures = 0;
      items.forEach((item) => settled.set(item.id, delivery));
      write(account, read(account));
    }
  }

  return {
    add(item) {
      const account = presentAccount();
      if (!account) return null;
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      return write(account, [...read(account), { ...item, id, at: Date.now() }]) ? id : null;
    },
    send() {
      if (running) {
        // The sending under way may be about to stop on an older item: what was added since gets its own turn.
        again = true;
        return running;
      }
      running = (async () => {
        try {
          do {
            again = false;
            await sendAll();
          } while (again);
        } finally {
          running = null;
        }
      })();
      return running;
    },
    forget(pointless) {
      const account = presentAccount();
      const list = account ? read(account) : [];
      const kept = list.filter((item) => !pointless(item));
      if (account && kept.length < list.length) write(account, kept);
    },
    outcome: (id) => settled.get(id) ?? "waiting",
    waiting() {
      const account = presentAccount();
      return account ? read(account) : [];
    },
  };
}
