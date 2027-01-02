import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/**
 * A real PostgreSQL for « Support & Avis »: the migration itself is played, on
 * top of the few objects of Supabase it relies on (roles, auth.uid(), open
 * default rights), and every statement runs with the rights of whoever sends
 * it. Where PostgreSQL is not installed, the tests that need it are skipped.
 *
 * One small cluster per test file, kept in the temporary folder and reused;
 * each run has its own database, dropped at the end.
 */

/** The category « Erreur médicale », added later. */
export const MEDICAL_REPORTS = "20270110_medical_reports.sql";

export const migration = (file = "20261229_support_tickets.sql") => readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");

/** What Supabase gives every project before the first migration. */
const SUPABASE_BASE = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
    create role authenticated nologin noinherit;
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'sub', '')::uuid
$$;
create schema storage;
create table storage.buckets (id text primary key, name text not null unique, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
grant usage on schema public, auth, storage to anon, authenticated, service_role;
-- As on Supabase, whatever a migration creates in public is open to these roles until it closes it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

function binaries(): string | null {
  const folders = (process.env.PATH ?? "").split(delimiter);
  const debian = "/usr/lib/postgresql";
  if (existsSync(debian)) for (const version of readdirSync(debian).sort().reverse()) folders.push(join(debian, version, "bin"));
  return folders.find((folder) => folder && existsSync(join(folder, "initdb"))) ?? null;
}

const BIN = binaries();
/** For node:test: `{ skip: noPostgres }`. */
export const noPostgres = BIN ? false : "PostgreSQL is not installed here";

/** PostgreSQL refuses to run as root: there, its own account runs it. */
const asPostgres = process.getuid?.() === 0 ? ["runuser", "-u", "postgres", "--"] : [];
function pg(tool: string, ...args: string[]): void {
  const [command, ...rest] = [...asPostgres, join(BIN!, tool), ...args];
  execFileSync(command, rest, { stdio: ["ignore", "ignore", "pipe"], cwd: tmpdir() });
}

export class SqlError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: string | null
  ) {
    super(message);
  }
}

/** Who sends a statement: a signed-in student (their id), nobody, or the server. */
export type Sender = { student: string } | "anon" | "service_role" | "owner";

export interface Database {
  /** Runs SQL as someone. */
  run(sender: Sender, sql: string): Promise<string>;
  /** The rows of one query (or of one INSERT / UPDATE / DELETE … RETURNING), as someone. */
  rows<T = Record<string, unknown>>(sender: Sender, sql: string): Promise<T[]>;
  /** Drops the database, then stops the cluster unless another one is still in use there (`{ database: true }`). */
  stop(only?: { database: boolean }): Promise<void>;
}

/** A value inside a statement. */
export const quote = (value: unknown): string => (value == null ? "null" : `'${String(value).replaceAll("'", "''")}'`);

export async function startPostgres(name: string, { migrated = true } = {}): Promise<Database> {
  const folder = join(tmpdir(), `medart-support-pg-${name}`);
  if (!existsSync(join(folder, "PG_VERSION")) && !existsSync(folder)) pg("initdb", "-D", folder, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-sync", "--locale", "C.UTF-8");
  try {
    pg("pg_ctl", "-D", folder, "status");
  } catch {
    pg("pg_ctl", "-D", folder, "-w", "-o", `-c listen_addresses= -c unix_socket_directories=${folder} -c fsync=off`, "-l", join(folder, "log"), "start");
  }

  const psql = (database: string, sql: string) =>
    new Promise<string>((resolve, reject) => {
      const child = spawn(join(BIN!, "psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", folder, "-U", "postgres", "-d", database]);
      let out = "";
      let problem = "";
      // Decoded as one text: a letter can arrive in two pieces.
      child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (problem += chunk));
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) return resolve(out.trim());
        const [, state, message] = /(?:ERROR|FATAL):\s+(\w{5}): (.*)/.exec(problem) ?? [];
        reject(state ? new SqlError(state, message, /^DETAIL:\s+(.*)$/m.exec(problem)?.[1] ?? null) : new Error(problem || `psql ${code}`));
      });
      child.stdin.end(sql);
    });

  const database = `t_${process.pid}_${Date.now()}`;
  await psql("postgres", `create database ${database}`);
  await psql(database, SUPABASE_BASE);
  if (migrated) await psql(database, migration());

  const run = (sender: Sender, sql: string) => {
    if (sender === "owner") return psql(database, sql);
    const claims = typeof sender === "object" ? { sub: sender.student, role: "authenticated" } : { role: sender };
    return psql(database, `set request.jwt.claims = ${quote(JSON.stringify(claims))};\nset role ${claims.role};\n${sql}`);
  };
  return {
    run,
    async rows<T>(sender: Sender, sql: string) {
      const query = sql.trim().replace(/;$/, "");
      const reading = /^(select|with)\b/i.test(query);
      return JSON.parse(await run(sender, reading ? `select coalesce(json_agg(t), '[]') from (${query}) t;` : `with t as (${query}) select coalesce(json_agg(t), '[]') from t;`)) as T[];
    },
    async stop(only) {
      await psql("postgres", `drop database ${database} with (force)`);
      if (!only?.database) pg("pg_ctl", "-D", folder, "-w", "-m", "fast", "stop");
    },
  };
}
