import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getBackend, type AuthUser, type Backend } from "./data/backend";

export type Capability =
  | "operations"
  | "expense.submit"
  | "proposals"
  | "finance.post"
  | "purchasing.manage"
  | "catalog.manage"
  | "sales.manage"
  | "content.manage"
  | "settings.manage";

export interface Membership {
  id: string;
  business_id: string;
  user_id: string;
  founder_id: string | null;
  capabilities: Capability[];
  active: boolean;
  full_name: string | null;
  designation: string | null;
  display_name: string | null;
  email: string | null;
}

type Status = "loading" | "signed_out" | "no_membership" | "ready" | "error";

interface SessionValue {
  status: Status;
  error?: string;
  backend: Backend | null;
  user: AuthUser | null;
  membership: Membership | null;
  businessId: string;
  businessName: string;
  displayName: string;
  can: (cap: Capability) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();

  const load = useCallback(
    async (b: Backend, u: AuthUser | null) => {
      setUser(u);
      if (!u) {
        setMembership(null);
        setStatus("signed_out");
        return;
      }
      try {
        let rows = await b.select<Membership>("v_members", { filters: [["user_id", "eq", u.id], ["active", "eq", true]] });
        if (!rows.length) {
          // first sign-in: claim the invitation sent to this email
          try {
            await b.rpc("accept_invitation");
            rows = await b.select<Membership>("v_members", { filters: [["user_id", "eq", u.id], ["active", "eq", true]] });
          } catch {
            /* no invitation */
          }
        }
        if (!rows.length) {
          setMembership(null);
          setStatus("no_membership");
          return;
        }
        const m = rows[0];
        const [biz] = await b.select<{ name: string }>("businesses", { filters: [["id", "eq", m.business_id]] });
        setMembership(m);
        setBusinessName(biz?.name ?? "");
        setStatus("ready");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      }
    },
    [],
  );

  useEffect(() => {
    let unsub = () => {};
    let alive = true;
    getBackend()
      .then(async (b) => {
        if (!alive) return;
        setBackend(b);
        await load(b, await b.currentUser());
        unsub = b.onAuthChange((u) => {
          qc.clear();
          void load(b, u);
        });
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      });
    return () => {
      alive = false;
      unsub();
    };
  }, [load, qc]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      error,
      backend,
      user,
      membership,
      businessId: membership?.business_id ?? "",
      businessName,
      displayName: membership?.full_name ?? membership?.display_name ?? user?.email ?? "",
      can: (cap) => Boolean(membership?.capabilities?.includes(cap)),
      refresh: async () => {
        if (backend) await load(backend, await backend.currentUser());
      },
      signOut: async () => {
        qc.clear();
        await backend?.signOut();
        // clear any cached sensitive data
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.filter((k) => !k.startsWith("workbox-precache")).map((k) => caches.delete(k)));
        }
      },
    }),
    [status, error, backend, user, membership, businessName, load, qc],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
