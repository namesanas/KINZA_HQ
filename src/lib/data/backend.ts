/**
 * One small data interface with two implementations:
 *   • supabase — the real app (Postgres + Auth + RLS in the cloud)
 *   • sandbox  — the same migrations running in the browser (PGlite) with
 *                sample data, for practice and development only
 *
 * Reads go through `select(view, …)`; every write goes through `rpc(command, …)`.
 */
import type { Filter, SelectOptions } from "./local-db";
import { DbError } from "./local-db";

export type { Filter, SelectOptions };
export { DbError };

export type Mode = "supabase" | "sandbox";

export interface AuthUser {
  id: string;
  email: string;
}

export interface Backend {
  mode: Mode;
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  select<T = Record<string, unknown>>(view: string, opts?: SelectOptions): Promise<T[]>;
  currentUser(): Promise<AuthUser | null>;
  onAuthChange(cb: (user: AuthUser | null) => void): () => void;
  signOut(): Promise<void>;
}

export const DATA_MODE: Mode = (import.meta.env.VITE_DATA_MODE as Mode) === "sandbox" ? "sandbox" : "supabase";

let backendPromise: Promise<Backend> | null = null;

export function getBackend(): Promise<Backend> {
  if (!backendPromise) {
    backendPromise =
      DATA_MODE === "sandbox"
        ? import("./sandbox-backend").then((m) => m.createSandboxBackend())
        : import("./supabase-backend").then((m) => m.createSupabaseBackend());
  }
  return backendPromise;
}

export function supabaseConfigured() {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}
