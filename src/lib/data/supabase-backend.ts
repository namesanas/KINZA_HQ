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
    watchPasswordRecovery();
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

/** Turns Supabase auth errors about passwords into plain sentences. */
function passwordError(error: { code?: string; message: string }): DbError {
  const byCode: Record<string, string> = {
    same_password: "That's your current password. Choose a different one.",
    weak_password: "That password is too weak. Use a longer one with a mix of letters, numbers and symbols.",
    session_not_found: "Your reset link has expired. Request a new one from the sign-in page.",
    reauthentication_needed: "For security, sign out and sign in again, then change your password.",
    over_request_rate_limit: "Too many attempts. Wait a few minutes and try again.",
  };
  if (error.code && byCode[error.code]) return new DbError("password_failed", byCode[error.code]);
  if (/session missing/i.test(error.message)) return new DbError("password_failed", byCode.session_not_found);
  return new DbError("password_failed", error.message);
}

export async function updatePassword(password: string) {
  const { error } = await supabase().auth.updateUser({ password });
  if (error) throw passwordError(error);
}

/** Changes the signed-in user's password after checking the current one. */
export async function changePassword(email: string, current: string, next: string) {
  const sb = supabase();
  const check = await sb.auth.signInWithPassword({ email, password: current });
  if (check.error) {
    throw new DbError("password_failed", /invalid/i.test(check.error.message) ? "Your current password is wrong." : check.error.message);
  }
  const { error } = await sb.auth.updateUser({ password: next });
  if (error) throw passwordError(error);
}

/**
 * Called on /reset-password. Reads any error Supabase put in the link
 * (e.g. an expired link) and waits briefly for the recovery session to be
 * picked up from the URL. Returns an error sentence, or null when ready.
 */
export async function prepareRecovery(): Promise<string | null> {
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const code = params.get("error_code") ?? params.get("error");
  if (code) {
    return code === "otp_expired"
      ? "This reset link has expired or was already used. Request a new one."
      : (params.get("error_description")?.replace(/\+/g, " ") ?? "This reset link isn't valid. Request a new one.");
  }
  const sb = supabase();
  for (let i = 0; i < 20; i++) {
    const { data } = await sb.auth.getSession();
    if (data.session) return null;
    await new Promise((r) => setTimeout(r, 150));
  }
  return "This reset link has expired or was already used. Request a new one.";
}

/** If a recovery link lands anywhere other than /reset-password, send it there. */
export function watchPasswordRecovery() {
  supabase().auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY" && window.location.pathname !== "/reset-password") {
      window.location.replace("/reset-password");
    }
  });
}

/** Signs out every device (session revocation). */
export async function signOutEverywhere() {
  await supabase().auth.signOut({ scope: "global" });
}
