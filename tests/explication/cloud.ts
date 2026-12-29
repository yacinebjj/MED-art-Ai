import { SUPABASE, calls, resetCalls, tables } from "../slides/fake-cloud";

/**
 * The cloud of the Slides tests (Supabase and OpenRouter in memory), with the
 * model an Explication calls: the one that writes.
 */

export interface Request {
  system: string;
  user: string;
}

process.env.DEEPSEEK_API_KEY = "test";
process.env.SUPABASE_URL = SUPABASE;

export { calls, tables };

/** Every request the writing model received. */
export const texts: Request[] = [];

type Request_ = globalThis.Request;
type Answer = string | ((request: Request) => string);

/** The app's own routes, for the browser code under test: by path. */
export const routes: Record<string, (request: Request_) => Promise<Response>> = {};
/** Studio generations counted for each student, and not given back. */
export const units = new Map<string, number>();

/** What the model says, in turn (the opening story, a part of the lesson): the last one is repeated. */
export const answers: {
  text: Answer[];
  /** Status answered instead of a text. */
  textDown: number | null;
} = { text: [], textDown: null };

export function resetCloud(): void {
  texts.length = 0;
  resetCalls();
  Object.assign(answers, { text: [], textDown: null });
}
resetCloud();

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** An OpenAI-style stream, the text cut in two so that a frame is never a whole answer. */
function streamed(content: string): Response {
  const half = Math.ceil(content.length / 2);
  const frames = [content.slice(0, half), content.slice(half)].map((part) => ({ choices: [{ delta: { content: part }, finish_reason: null }] }));
  const lines = [...frames, { choices: [{ delta: {}, finish_reason: "stop" }], usage: { total_tokens: 1 } }].map((frame) => `data: ${JSON.stringify(frame)}\n\n`);
  return new Response(`${lines.join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}

function write(body: { messages: { role: string; content: string }[] }): Response {
  const request = { system: body.messages[0].content, user: body.messages.at(-1)!.content };
  texts.push(request);
  if (answers.textDown) return json({ error: { message: "refused" } }, answers.textDown);
  const answer = answers.text.length > 1 ? answers.text.shift() : answers.text[0];
  return streamed((typeof answer === "function" ? answer(request) : answer) ?? "");
}

/** The counters of the plans, as the database functions answer them (null: nothing left). */
function count(name: string, body: { p_user_id?: string }): Response | null {
  const add = (change: number) => {
    const user = String(body.p_user_id);
    units.set(user, (units.get(user) ?? 0) + change);
    return json(units.get(user));
  };
  if (name === "reserve_generations_used") return add(1);
  if (name === "refund_generations_used") return add(-1);
  return name === "reserve_platform_generation" ? json(1) : null;
}

const cloud = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (address.startsWith("/")) {
    const request = new Request(`https://app.test${address}`, init);
    return routes[new URL(request.url).pathname](request);
  }
  const url = new URL(address);
  if (url.hostname === "api.deepseek.com") return write(JSON.parse(String(init?.body)));
  if (url.origin === SUPABASE) return (url.pathname.startsWith("/rest/v1/rpc/") && count(url.pathname.split("/").at(-1)!, JSON.parse(String(init?.body ?? "{}")))) || cloud(input, init);
  if (url.pathname.endsWith("/embeddings")) return json({ error: { message: "refused" } }, 400);
  return cloud(input, init);
};
