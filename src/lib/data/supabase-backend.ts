import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuthUser, Backend, SelectOptions } from "./backend";
import { DbError } from "./local-db";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new DbError("not_configured", "Supabase URL and anon key are not set. See README → Setup.");
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  }
  return client;
}

function toError(err: { message?: string; details?: string | null; code?: string } | null): DbError {
  const msg = err?.message ?? "unknown_error";
  const code = /^[a-z_]+$/.test(msg) ? msg : err?.code === "42501" ? "forbidden" : "database_error";
  return new DbError(code, err?.details || (code === "database_error" ? msg : undefined));
}

export function createSupabaseBackend(): Backend {
  const sb = supabase();
  const asUser = (u: { id: string; email?: string } | null | undefined): AuthUser | null => (u ? { id: u.id, email: u.email ?? "" } : null);

  return {
    mode: "supabase",
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new DbError("offline", "You're offline. This needs a connection; nothing was saved.");
      const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
      const { data, error } = await sb.rpc(fn, clean);
      if (error) throw toError(error);
      return data as T;
    },
    async select<T>(view: string, opts: SelectOptions = {}) {
      let q = sb.from(view).select(opts.columns ?? "*");
      for (const [col, op, val] of opts.filters ?? []) {
        if (op === "in") q = q.in(col, val as unknown[]);
        else if (op === "is") q = q.is(col, val as null | boolean);
        else q = (q as any)[op](col, val);
      }
      for (const o of opts.order ?? []) q = q.order(o.column, { ascending: o.ascending !== false, nullsFirst: false });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) throw toError(error);
      return (data ?? []) as T[];
    },
    async currentUser() {
      const { data } = await sb.auth.getSession();
      return asUser(data.session?.user);
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, session) => cb(asUser(session?.user)));
      return () => data.subscription.unsubscribe();
    },
    async signOut() {
      await sb.auth.signOut();
    },
  };
}

export async function signInWithPassword(email: string, password: string) {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) throw new DbError("sign_in_failed", error.message);
}

export async function sendMagicLink(email: string) {
  const { error } = await supabase().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/app` },
  });
  if (error) throw new DbError("sign_in_failed", error.message);
}

export async function sendPasswordReset(email: string) {
  const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
  if (error) throw new DbError("reset_failed", error.message);
}

export async function updatePassword(password: string) {
  const { error } = await supabase().auth.updateUser({ password });
  if (error) throw new DbError("reset_failed", error.message);
}

/** Signs out every device (session revocation). */
export async function signOutEverywhere() {
  await supabase().auth.signOut({ scope: "global" });
}
