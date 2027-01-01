import { TEMPLATES } from "@/lib/slides/registry";
import { PLAN, answerFor, outlineAnswer } from "./fixtures";
import { png } from "./sheet-image";

/**
 * Supabase (its tables, its storage) and OpenRouter in memory, in place of
 * `fetch`: the tests run the app's real code and its real clients, count
 * every call a model receives, and see every file and row that is left.
 */

export const SUPABASE = "https://db.test";
process.env.SUPABASE_URL = SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
process.env.OPENROUTER_API_KEY = "test";

type Row = Record<string, unknown>;

/** What the models were asked: the two kinds of text generation, the sheet, the look given to it afterwards, and French to put into English. */
export const calls = { outline: 0, batches: 0, images: 0, checks: 0, translations: 0 };
/** Status answered instead of a result, when a provider is down. */
export const down: { text?: number; batches?: number; images?: number; table?: boolean } = {};
/** What a model says instead of a good answer: the one named here writes in French whatever it is asked, and `leak` is a takeaway it leaves in French. */
export const stubborn: { model?: string; leak?: string } = {};
export const orders: { model: string; prompt: string; aspect_ratio?: string; [option: string]: unknown }[] = [];
export const tables = new Map<string, Row[]>();
/** The tables the database refuses to read or write for now, with the code it gives (PGRST205: it has never seen them). */
export const refusedTables = new Map<string, string>();
export const files = new Map<string, { body: Buffer; type: string; cache: string; at: string }>();
export const buckets = new Map<string, Row>();

export const resetCalls = () => Object.assign(calls, { outline: 0, batches: 0, images: 0, checks: 0, translations: 0 });

const wait = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

// ─── tables ────────────────────────────────────────────────────────────────

/** A column, or a field of a JSON one (`value->>run`). */
const field = (row: Row, path: string): unknown => {
  const [column, key] = path.split("->>");
  return key ? (row[column] as Row | null)?.[key] : row[column];
};

/** The most rows one answer holds, as on Supabase. */
const ROWS_PER_ANSWER = 1000;

/** The rows asked for: in order, from `offset`, no more than the limit, with the fields renamed in `select` (`run:value->>run`). */
function page(rows: Row[], params: URLSearchParams): Row[] {
  const value = (row: Row, column: string) => {
    const cell = field(row, column);
    return typeof cell === "string" && Number.isNaN(Number(cell)) ? cell : Number(cell ?? 0);
  };
  const columns = (params.get("order") ?? "").split(",").filter(Boolean).map((asked) => asked.split("."));
  const sorted = [...rows].sort((a, b) => {
    for (const [column, way] of columns) {
      const [x, y] = [value(a, column), value(b, column)];
      if (x !== y) return (x < y ? -1 : 1) * (way === "desc" ? -1 : 1);
    }
    return 0;
  });
  const from = Number(params.get("offset") ?? 0);
  const renamed = (params.get("select") ?? "").split(",").filter((asked) => asked.includes(":")).map((asked) => asked.split(":"));
  return sorted.slice(from, from + Math.min(ROWS_PER_ANSWER, Number(params.get("limit") ?? ROWS_PER_ANSWER))).map((row) => (renamed.length > 0 ? { ...row, ...Object.fromEntries(renamed.map(([name, path]) => [name, field(row, path)])) } : row));
}

function table(name: string, method: string, params: URLSearchParams, headers: Headers, body: Row | Row[] | null): Response {
  if (down.table && name === "ai_generation_ledger") return json({ code: "PGRST205", message: "Could not find the table in the schema cache" }, 404);
  const all = tables.get(name) ?? [];
  tables.set(name, all);
  const matches = (row: Row) =>
    Array.from(params).every(([column, condition]) => {
      if (["select", "on_conflict", "columns", "limit", "offset", "order"].includes(column)) return true;
      const [, operator, value] = /^(\w+)\.([\s\S]*)$/.exec(condition) ?? [];
      const cell = field(row, column);
      if (condition === "not.is.null") return cell != null;
      if (operator === "eq") return String(cell) === value;
      if (operator === "lt") return cell != null && String(cell) < value;
      if (operator === "lte") return cell != null && String(cell) <= value;
      if (operator === "gt") return cell != null && String(cell) > value;
      if (operator === "like" && value.endsWith("%")) return String(cell).startsWith(value.slice(0, -1));
      if (operator === "in") return value.slice(1, -1).replaceAll('"', "").split(",").includes(String(cell));
      throw new Error(`filter ${column}=${condition}`);
    });
  const prefer = headers.get("prefer") ?? "";
  const one = (headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const answer = (rows: Row[]) => (prefer.includes("return=representation") ? json(one ? rows[0] : rows) : new Response(null, { status: method === "POST" ? 201 : 204 }));
  if (method === "GET") return json(page(all.filter(matches), params));
  if (method === "PATCH") return answer(all.filter(matches).map((row) => Object.assign(row, body)));
  if (method === "DELETE") {
    const gone = all.filter(matches);
    tables.set(name, all.filter((row) => !gone.includes(row)));
    return answer(gone);
  }
  const written: Row[] = [];
  const unique = params.get("on_conflict")?.split(",") ?? ["key"];
  for (const row of [body ?? []].flat()) {
    const same = all.find((other) => unique.every((column) => row[column] !== undefined && other[column] === row[column]));
    if (same && !prefer.includes("resolution=")) return json({ code: "23505", message: "duplicate key value violates unique constraint" }, 409);
    if (same && prefer.includes("ignore-duplicates")) continue;
    if (same) Object.assign(same, row);
    else all.push({ hits: 0, created_at: new Date().toISOString(), ...row });
    written.push(row);
  }
  return answer(written);
}

// ─── storage ───────────────────────────────────────────────────────────────

const refused = (statusCode: string, message: string) => json({ statusCode, error: message, message }, 400);
const missing = () => refused("404", "Object not found");

async function storage(method: string, path: string, headers: Headers, body: Buffer): Promise<Response> {
  const asked = () => JSON.parse(body.toString()) as Row;
  let found: RegExpExecArray | null;
  if (path === "/bucket" && method === "GET") return json(Array.from(buckets.values()));
  if ((found = /^\/bucket\/([^/]+)$/.exec(path)) && method === "PUT") {
    Object.assign(buckets.get(found[1]) ?? {}, asked());
    return json({ message: "Successfully updated" });
  }
  // A place for a file the browser will send itself.
  if ((found = /^\/object\/upload\/sign\/(.+)$/.exec(path)) && method === "POST") return json({ url: `/object/upload/sign/${found[1]}?token=token-for-${found[1].split("/").at(-1)}` });
  if (path === "/bucket") {
    const bucket = asked();
    if (buckets.has(String(bucket.id))) return refused("409", "The resource already exists");
    buckets.set(String(bucket.id), bucket);
    return json({ name: bucket.name });
  }
  if ((found = /^\/bucket\/([^/]+)$/.exec(path))) return buckets.has(found[1]) ? json(buckets.get(found[1])) : refused("404", "Bucket not found");
  if ((found = /^\/object\/list\/([^/]+)$/.exec(path))) {
    const { prefix, limit = 100, offset = 0 } = asked() as { prefix: string; limit?: number; offset?: number };
    const base = `${found[1]}/${prefix ? `${prefix.replace(/\/$/, "")}/` : ""}`;
    const entries = new Map<string, Row>();
    for (const [name, file] of files) {
      if (!name.startsWith(base)) continue;
      const [entry, ...below] = name.slice(base.length).split("/");
      entries.set(entry, below.length > 0 ? { name: entry, id: null } : { name: entry, id: name, created_at: file.at });
    }
    return json(Array.from(entries.values()).sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1)).slice(offset, offset + limit));
  }
  if ((found = /^\/object\/sign\/([^/]+)$/.exec(path))) {
    const [bucket, { paths, expiresIn }] = [found[1], asked() as { paths: string[]; expiresIn: number }];
    return json(paths.map((name) => (files.has(`${bucket}/${name}`) ? { path: name, error: null, signedURL: `/object/sign/${bucket}/${name}?token=${expiresIn}` } : { path: name, error: "Object not found", signedURL: null })));
  }
  if ((found = /^\/object\/([^/]+)$/.exec(path)) && method === "DELETE") {
    const [bucket, { prefixes }] = [found[1], asked() as { prefixes: string[] }];
    return json(prefixes.filter((name) => files.delete(`${bucket}/${name}`)).map((name) => ({ name })));
  }
  const name = path.replace(/^\/object\/(?:sign\/)?/, "");
  if (method === "GET") {
    const file = files.get(name);
    return file ? new Response(new Uint8Array(file.body), { headers: { "content-type": file.type, "cache-control": file.cache } }) : missing();
  }
  if (!buckets.has(name.split("/")[0])) return refused("404", "Bucket not found");
  if (files.has(name)) return refused("409", "The resource already exists");
  // As the real one: it looks, receives the file, then writes. Two uploads of the same instant both succeed.
  await wait(4);
  files.set(name, { body, type: headers.get("content-type") ?? "", cache: headers.get("cache-control") ?? "", at: new Date().toISOString() });
  return json({ Id: name, Key: name });
}

// ─── models ────────────────────────────────────────────────────────────────

const said = (value: unknown, model: unknown) => json({ id: "x", model, choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });

async function model(path: string, order: Row): Promise<Response> {
  await wait(10);
  if (path.endsWith("/images")) {
    calls.images += 1;
    orders.push(order as (typeof orders)[number]);
    if (down.images) return json({ error: { message: "refused" } }, down.images);
    return json({ data: [{ b64_json: (await png()).toString("base64"), media_type: "image/png" }], usage: { cost: 0.01 } });
  }
  const { content } = (order.messages as { content: string | { type: string; text?: string }[] }[]).at(-1)!;
  if (typeof content !== "string" && content.some(({ type }) => type === "image_url")) {
    calls.checks += 1;
    return said({ cells: PLAN.slice(0, 12).map((_, i) => ({ cell: i + 1, subject: i + 1, writing: false })) }, order.model);
  }
  const prompt = typeof content === "string" ? content : content.map(({ text }) => text ?? "").join("");
  const role = String((order.messages as { content: unknown }[])[0].content);
  if (role.startsWith("You are a professional medical translator.")) {
    calls.translations += 1;
    return said({ items: (JSON.parse(prompt) as { items: string[] }).items.map(() => "Low-dose ramipril protects the kidney") }, order.model);
  }
  const language = role.includes("human-readable value in ENGLISH") && order.model !== stubborn.model && stubborn.model !== "all" ? "en" : "fr";
  const isOutline = prompt.startsWith("STEP 1");
  calls[isOutline ? "outline" : "batches"] += 1;
  const status = isOutline ? down.text : (down.text ?? down.batches);
  if (status) return json({ error: { message: "refused" } }, status);
  if (isOutline) return said(outlineAnswer(language), order.model);
  const numbers = Array.from(prompt.matchAll(/^SLIDE (\d+), template (\w+)$/gm), ([, n, template]) => (template in TEMPLATES ? Number(n) : 0));
  return said({ slides: numbers.map((n) => ({ ...answerFor(PLAN[n - 1], n, language), ...(stubborn.leak && { takeaway: stubborn.leak }) })) }, order.model);
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input as string, { method: init?.method, headers: init?.headers, body: init?.body, ...(init?.body ? { duplex: "half" } : {}) } as RequestInit);
  const url = new URL(request.url);
  const body = Buffer.from(await request.arrayBuffer());
  const parsed = () => (body.length > 0 ? JSON.parse(body.toString()) : null);
  await wait();
  if (url.origin !== SUPABASE) return model(url.pathname, parsed());
  if (url.pathname.startsWith("/storage/v1/")) return storage(request.method, decodeURIComponent(url.pathname.slice("/storage/v1".length)), request.headers, body);
  if (url.pathname === "/rest/v1/rpc/ai_ledger_record_hit") {
    for (const row of tables.get("ai_generation_ledger") ?? []) if (row.key === parsed().p_key) row.hits = Number(row.hits) + 1;
    return json(null);
  }
  const code = refusedTables.get(url.pathname.slice("/rest/v1/".length));
  if (code) return json({ code, message: "refused" }, code === "PGRST205" ? 404 : 500);
  return table(url.pathname.slice("/rest/v1/".length), request.method, url.searchParams, request.headers, parsed());
};
