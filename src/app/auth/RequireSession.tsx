import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/ui";
import { Wordmark } from "../AppShell";

export function RequireSession({ children }: { children: ReactNode }) {
  const s = useSession();
  const loc = useLocation();

  if (s.status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-muted" aria-busy="true">
        <Wordmark className="text-lg text-obsidian" />
        <p className="text-sm">{s.backend?.mode === "sandbox" ? "Preparing the sandbox database…" : "Loading…"}</p>
      </div>
    );
  }
  if (s.status === "signed_out") return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (s.status === "no_membership" || s.status === "error") {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-sm rounded-2xl border border-line bg-paper p-6 text-center">
          <Wordmark className="text-obsidian" />
          <h1 className="mt-4 text-lg font-semibold">{s.status === "error" ? "Couldn't connect" : "No access yet"}</h1>
          <p className="mt-2 text-sm text-muted">
            {s.status === "error"
              ? s.error
              : `${s.user?.email ?? "This account"} isn't a member of KINZA HQ. HQ is invitation-only: ask a founder to invite this email.`}
          </p>
          <Button className="mt-5" onClick={() => void s.signOut()}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
