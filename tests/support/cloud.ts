import { SqlError, quote, type Database } from "./postgres";

/**
 * Supabase in place of `fetch`, for the app's real client and real routes:
 * what PostgREST does for « Support & Avis », and for the other tables a test
 * opens (cloud.tables), is translated into SQL and played on the real database
 * of postgres.ts, with the rights of the service role; the private buckets, the
 * accounts and the activity journal are in memory.
 */

export const SUPABASE = "https://db.test";
process.env.SUPABASE_URL = SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
process.env.MEDART_ADMIN_EMAILS = "admin@example.test";

type Row = Record<string, unknown>;

export const cloud: {
  database: Database | null;
  /** The tables and functions read from that database. The others answer as if empty. */
  tables: RegExp;
  /** Status answered by the storage instead of keeping a file. */
  storageDown: number | null;
  /** Requests the tables received. */
  requests: number;
  users: Row[];
  journal: Row[];
  files: Map<string, { body: Buffer; type: string }>;
} = { database: null, tables: /support/, storageDown: null, requests: 0, users: [], journal: [], files: new Map() };

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(value === undefined ? null : JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });

const name = (value: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new Error(`name ${value}`);
  return value;
};
/** One column of `select=`: « column », or « alias:column->field->>field » inside a JSON column. */
function picked(column: string): string {
  const [, alias, source, path] = /^(?:(\w+):)?(\w+)((?:->>?\w+)*)$/.exec(column) ?? [];
  if (!source) throw new Error(`select ${column}`);
  return `${name(source)}${path.replace(/(->>?)(\w+)/g, (_, arrow: string, field: string) => ` ${arrow} ${quote(field)}`)}${alias ? ` as ${name(alias)}` : ""}`;
}
/** One condition of `or=(…)`: « column.eq.value », or « column->>field.eq.value » inside a JSON column. */
function either(condition: string): string {
  const [, column, field, value] = /^(\w+)(?:->>(\w+))?\.eq\.([A-Za-z0-9]+)$/.exec(condition) ?? [];
  if (!column) throw new Error(`or ${condition}`);
  return `${name(column)}${field ? ` ->> ${quote(field)}` : ""} = ${quote(value)}`;
}
/** A JSON value, as the text PostgreSQL reads for a column or a parameter. */
function literal(value: unknown): string {
  if (Array.isArray(value)) return quote(`{${value.join(",")}}`);
  return value !== null && typeof value === "object" ? quote(JSON.stringify(value)) : quote(value);
}

async function rest(method: string, target: string, params: URLSearchParams, headers: Headers, body: Row | null): Promise<Response> {
  const database = cloud.database!;
  const call = /^rpc\/(\w+)$/.exec(target)?.[1];
  if (call) {
    const invoked = `public.${name(call)}(${Object.entries(body ?? {}).map(([key, value]) => `${name(key)} := ${literal(value)}`).join(", ")})`;
    const [{ several }] = await database.rows<{ several: boolean }>("owner", `select coalesce(bool_or(proretset), false) as several from pg_proc where proname = ${quote(call)}`);
    if (several) return json(await database.rows("service_role", `select * from ${invoked}`));
    return json((await database.rows<{ value: unknown }>("service_role", `select ${invoked} as value`))[0].value);
  }

  const columns = (params.get("select") ?? "*").split(",").map((column) => (column === "*" ? column : picked(column))).join(", ");
  const conditions = Array.from(params).flatMap(([column, condition]) => {
    if (["select", "columns", "order", "limit", "offset"].includes(column)) return [];
    if (column === "or") return [`(${condition.slice(1, -1).split(",").map(either).join(" or ")})`];
    const [, operator, value] = /^(eq|neq|gt|gte|lt|lte|in|is|not\.is)\.([\s\S]*)$/.exec(condition) ?? [];
    if (operator === "in") return [`${name(column)} in (${value.slice(1, -1).split(",").map((one) => quote(one.replace(/^"|"$/g, ""))).join(", ")})`];
    if (operator === "is" && value === "null") return [`${name(column)} is null`];
    if (operator === "not.is" && value === "null") return [`${name(column)} is not null`];
    const sign = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[operator as string];
    if (!sign) throw new Error(`filter ${column}=${condition}`);
    return [`${name(column)} ${sign} ${quote(value)}`];
  });
  const where = conditions.length > 0 ? ` where ${conditions.join(" and ")}` : "";
  const table = `public.${name(target)}`;

  if (method === "HEAD") {
    const [{ n }] = await database.rows<{ n: number }>("service_role", `select count(*)::int as n from ${table}${where}`);
    return new Response(null, { headers: { "content-range": `*/${n}` } });
  }
  let rows: Row[];
  if (method === "GET") {
    const [, column, way] = /^(\w+)\.(asc|desc)$/.exec(params.get("order") ?? "") ?? [];
    rows = await database.rows("service_role", `select ${columns} from ${table}${where}${column ? ` order by ${name(column)} ${way}` : ""} limit ${Number(params.get("limit") ?? 1000)} offset ${Number(params.get("offset") ?? 0)}`);
  } else if (method === "POST") {
    const entries = Object.entries(body ?? {});
    rows = await database.rows("service_role", `insert into ${table} (${entries.map(([key]) => name(key)).join(", ")}) values (${entries.map(([, value]) => literal(value)).join(", ")}) returning ${columns}`);
  } else if (method === "PATCH") {
    const changes = Object.entries(body ?? {}).map(([key, value]) => `${name(key)} = ${literal(value)}`);
    rows = await database.rows("service_role", `update ${table} set ${changes.join(", ")}${where} returning ${columns}`);
  } else if (method === "DELETE" && where) {
    rows = await database.rows("service_role", `delete from ${table}${where} returning ${columns}`);
  } else throw new Error(`${method} ${target}`);

  if (method !== "GET" && !(headers.get("prefer") ?? "").includes("return=representation")) return new Response(null, { status: method === "POST" ? 201 : 204 });
  if (!(headers.get("accept") ?? "").includes("vnd.pgrst.object")) return json(rows);
  if (rows.length !== 1) return json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, 406);
  return json(rows[0], method === "POST" ? 201 : 200);
}

/** PostgreSQL's refusal, as PostgREST words it: a table or a function it has never seen has codes of its own. */
function refusal(error: SqlError, method: string): Response {
  const missing: Record<string, string> = { "42P01": "PGRST205", "42883": "PGRST202" };
  const status = missing[error.code] ? 404 : error.code === "23505" ? 409 : error.code === "42501" ? 403 : 400;
  if (method === "HEAD") return new Response(null, { status });
  return json({ code: missing[error.code] ?? error.code, message: error.message, details: error.details, hint: null }, status);
}

function storage(method: string, path: string, headers: Headers, body: Buffer): Response {
  if (cloud.storageDown) return json({ statusCode: String(cloud.storageDown), error: "refused", message: "refused" }, cloud.storageDown);
  const [, signing] = /^\/object\/sign\/([^/]+)$/.exec(path) ?? [];
  if (signing) {
    const { paths, expiresIn } = JSON.parse(body.toString()) as { paths: string[]; expiresIn: number };
    return json(paths.map((file) => (cloud.files.has(`${signing}/${file}`) ? { path: file, error: null, signedURL: `/object/sign/${signing}/${file}?token=${expiresIn}` } : { path: file, error: "Object not found", signedURL: null })));
  }
  const [, listed] = /^\/object\/list\/([^/]+)$/.exec(path) ?? [];
  if (listed) {
    const { prefix } = JSON.parse(body.toString()) as { prefix: string };
    const inside = Array.from(cloud.files.keys()).filter((file) => file.startsWith(`${listed}/${prefix}/`)).map((file) => file.slice(`${listed}/${prefix}/`.length));
    const files = inside.filter((file) => !file.includes("/")).map((file) => ({ name: file, id: file }));
    return json([...files, ...Array.from(new Set(inside.filter((file) => file.includes("/")).map((file) => file.split("/")[0])), (folder) => ({ name: folder, id: null }))]);
  }
  if (method === "DELETE") {
    const { prefixes } = JSON.parse(body.toString()) as { prefixes: string[] };
    return json(prefixes.filter((file) => cloud.files.delete(`${path.replace(/^\/object\//, "")}/${file}`)).map((file) => ({ name: file })));
  }
  if (method !== "POST") throw new Error(`${method} ${path}`);
  const file = path.replace(/^\/object\//, "");
  cloud.files.set(file, { body, type: headers.get("content-type") ?? "" });
  return json({ Id: file, Key: file });
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input as string, { method: init?.method, headers: init?.headers, body: init?.body, ...(init?.body ? { duplex: "half" } : {}) } as RequestInit);
  const url = new URL(request.url);
  if (url.origin !== SUPABASE) throw new Error(`outside: ${url.origin}`);
  const body = Buffer.from(await request.arrayBuffer());
  if (url.pathname.startsWith("/storage/v1/")) return storage(request.method, decodeURIComponent(url.pathname.slice("/storage/v1".length)), request.headers, body);
  if (url.pathname === "/auth/v1/admin/users") return json({ users: url.searchParams.get("page") === "1" ? cloud.users : [], aud: "authenticated" });
  const target = url.pathname.replace(/^\/rest\/v1\//, "");
  if (target === "activity_events") {
    cloud.journal.push(JSON.parse(body.toString()) as Row);
    return new Response(null, { status: 201 });
  }
  // The other tables of the console's directory: empty.
  if (!cloud.tables.test(target)) return json([]);
  cloud.requests += 1;
  try {
    return await rest(request.method, target, url.searchParams, request.headers, body.length > 0 ? (JSON.parse(body.toString()) as Row) : null);
  } catch (error) {
    if (error instanceof SqlError) return refusal(error, request.method);
    throw error;
  }
};
