/**
 * Sandbox: the real migrations running in the browser (PGlite + IndexedDB).
 * Sample data is clearly fake and only ever exists on this device.
 */
import type { PGlite } from "@electric-sql/pglite";
import type { AuthUser, Backend, SelectOptions } from "./backend";
import { createLocalDb, rpc, select, type Claims } from "./local-db";
import setup from "../../../supabase/seed/founders.json";
import { seedSandbox } from "./sandbox-seed";

const migrationFiles = import.meta.glob("../../../supabase/migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const MIGRATIONS = Object.keys(migrationFiles)
  .sort()
  .map((k) => ({ name: k.split("/").pop()!, sql: migrationFiles[k] }));

// v2: fresh start for sandboxes created before migration tracking existed.
const STORE = "idb://kinza-hq-sandbox-v2";
const USER_KEY = "kinza-hq-sandbox-user";

export const SANDBOX_USERS: (AuthUser & { name: string; role: string })[] = setup.founders.map((f, i) => ({
  id: `00000000-0000-4000-8000-00000000000${i + 1}`,
  email: f.email,
  name: f.full_name,
  role: f.designation,
}));

let dbPromise: Promise<PGlite> | null = null;
const listeners = new Set<(u: AuthUser | null) => void>();

async function db(): Promise<PGlite> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const d = await createLocalDb(MIGRATIONS, STORE);
      const has = await d.query<{ n: number }>("select count(*)::int as n from public.businesses");
      if (has.rows[0].n === 0) {
        const res = await d.query<{ id: string }>("select app.setup_business($1::jsonb) as id", [JSON.stringify(setup)]);
        const business = res.rows[0].id;
        for (const u of SANDBOX_USERS) await rpc(d, { sub: u.id, email: u.email }, "accept_invitation");
        await seedSandbox(d, business, SANDBOX_USERS);
      }
      return d;
    })();
  }
  return dbPromise;
}

function claims(): Claims | null {
  const id = localStorage.getItem(USER_KEY);
  const u = SANDBOX_USERS.find((x) => x.id === id);
  return u ? { sub: u.id, email: u.email, role: "authenticated" } : null;
}

export function sandboxSignIn(userId: string) {
  localStorage.setItem(USER_KEY, userId);
  const u = SANDBOX_USERS.find((x) => x.id === userId) ?? null;
  listeners.forEach((cb) => cb(u));
}

export async function resetSandbox() {
  localStorage.removeItem(USER_KEY);
  const d = await db();
  await d.close();
  indexedDB.deleteDatabase("/pglite/kinza-hq-sandbox-v2");
  indexedDB.deleteDatabase("kinza-hq-sandbox-files");
  window.location.assign("/");
}

export function createSandboxBackend(): Backend {
  return {
    mode: "sandbox",
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      return rpc<T>(await db(), claims(), fn, args);
    },
    async select<T>(view: string, opts?: SelectOptions) {
      return select<T>(await db(), claims(), view, opts);
    },
    async currentUser() {
      await db();
      const c = claims();
      return c ? { id: c.sub, email: c.email ?? "" } : null;
    },
    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async signOut() {
      localStorage.removeItem(USER_KEY);
      listeners.forEach((cb) => cb(null));
    },
  };
}
