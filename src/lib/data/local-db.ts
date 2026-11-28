/**
 * Local Postgres (PGlite, WebAssembly) running the exact Supabase migrations.
 * Used by the automated tests and by `npm run dev:local` (no Supabase needed).
 *
 * Supabase provides `auth.uid()` / `auth.jwt()` and the `anon` /
 * `authenticated` roles; this shim reproduces them so RLS and the command
 * functions behave the same way locally.
 */
import { PGlite, types } from "@electric-sql/pglite";

export const AUTH_SHIM = /* sql */ `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt()->>'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
`;

export type Claims = { sub: string; email?: string; role?: string };

export class DbError extends Error {
  code: string;
  detail?: string;
  constructor(code: string, detail?: string) {
    super(detail || code);
    this.code = code;
    this.detail = detail;
  }
}

export function toDbError(e: unknown): DbError {
  const err = e as { message?: string; detail?: string; code?: string };
  // Our functions raise `raise exception '<code>' using detail = '…'`
  const msg = err?.message ?? String(e);
  const code = /^[a-z_]+$/.test(msg) ? msg : err?.code === "42501" ? "forbidden" : "database_error";
  return new DbError(code, err?.detail || (code === "database_error" || code === "forbidden" ? msg : undefined));
}

export type Migration = { name: string; sql: string };

/** Opens (or creates) the local database and applies any migrations it hasn't run yet, in name order. */
export async function createLocalDb(migrations: Migration[], dataDir?: string): Promise<PGlite> {
  // Return dates/timestamps as ISO strings, exactly like Supabase's REST API does.
  const iso = (v: string) => v.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const parsers = { [types.DATE]: (v: string) => v, [types.TIMESTAMPTZ]: iso, [types.TIMESTAMP]: iso };
  const db = new PGlite(dataDir, { parsers });
  await db.waitReady;
  await db.exec("create schema if not exists local_meta; create table if not exists local_meta.applied (name text primary key, applied_at timestamptz default now())");
  const applied = new Set((await db.query<{ name: string }>("select name from local_meta.applied")).rows.map((r) => r.name));
  if (!applied.size) await db.exec(AUTH_SHIM);
  for (const m of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (applied.has(m.name)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into local_meta.applied (name) values ($1)", [m.name]);
    });
  }
  return db;
}

/** Runs one statement as an authenticated user, inside its own transaction. */
export async function asUser<T>(db: PGlite, claims: Claims | null, sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    return await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims ?? {})]);
      await tx.exec(claims ? "set local role authenticated" : "set local role anon");
      const res = await tx.query<T>(sql, params);
      return res.rows;
    });
  } catch (e) {
    throw toDbError(e);
  }
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

function encode(v: unknown) {
  if (v === undefined) return null;
  if (v !== null && typeof v === "object" && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

/** Calls a command function with named arguments: rpc('confirm_order', {p_business, p_order, …}). */
export async function rpc<T = unknown>(db: PGlite, claims: Claims | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!IDENT.test(fn)) throw new DbError("invalid_input", "Bad function name");
  const keys = Object.keys(args).filter((k) => args[k] !== undefined);
  keys.forEach((k) => {
    if (!IDENT.test(k)) throw new DbError("invalid_input", "Bad argument name");
  });
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as result`;
  const rows = await asUser<{ result: T }>(db, claims, sql, keys.map((k) => encode(args[k])));
  return rows[0]?.result as T;
}

export type Filter = [column: string, op: "eq" | "neq" | "in" | "gte" | "lte" | "gt" | "lt" | "ilike" | "is", value: unknown];
export type SelectOptions = {
  columns?: string;
  filters?: Filter[];
  order?: { column: string; ascending?: boolean }[];
  limit?: number;
};

/** Reads a view/table with simple filters (mirrors the supabase-js calls the app makes). */
export async function select<T = Record<string, unknown>>(db: PGlite, claims: Claims | null, view: string, opts: SelectOptions = {}): Promise<T[]> {
  if (!IDENT.test(view)) throw new DbError("invalid_input", "Bad view name");
  const cols = (opts.columns ?? "*").split(",").map((c) => c.trim());
  cols.forEach((c) => {
    if (c !== "*" && !IDENT.test(c)) throw new DbError("invalid_input", "Bad column");
  });
  const params: unknown[] = [];
  const where = (opts.filters ?? []).map(([col, op, val]) => {
    if (!IDENT.test(col)) throw new DbError("invalid_input", "Bad column");
    if (op === "is") return `${col} is ${val === null ? "null" : val ? "true" : "false"}`;
    if (op === "in") {
      const arr = val as unknown[];
      if (!arr.length) return "false";
      return `${col} in (${arr.map((v) => (params.push(encode(v)), `$${params.length}`)).join(", ")})`;
    }
    params.push(encode(val));
    const sqlOp = { eq: "=", neq: "<>", gte: ">=", lte: "<=", gt: ">", lt: "<", ilike: "ilike" }[op];
    return `${col} ${sqlOp} $${params.length}`;
  });
  const order = (opts.order ?? []).map((o) => {
    if (!IDENT.test(o.column)) throw new DbError("invalid_input", "Bad column");
    return `${o.column} ${o.ascending === false ? "desc" : "asc"} nulls last`;
  });
  const sql =
    `select ${cols.join(", ")} from public.${view}` +
    (where.length ? ` where ${where.join(" and ")}` : "") +
    (order.length ? ` order by ${order.join(", ")}` : "") +
    (opts.limit ? ` limit ${Math.max(1, Math.floor(opts.limit))}` : "");
  return asUser<T>(db, claims, sql, params);
}
