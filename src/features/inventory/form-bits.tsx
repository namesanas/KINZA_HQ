/** Small pieces shared by the operations forms (inventory, purchasing, production). */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info, Lock } from "lucide-react";
import { errorMessage } from "@/lib/errors";
import { cx } from "@/components/ui/ui";

/** Inline form error. Approval errors get a direct link to start a proposal. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const code = (error as { code?: string })?.code;
  const approval = code === "approval_required" || code === "approval_exceeded";
  return (
    <div role="alert" className="rounded-lg border border-bad/30 bg-bad-bg px-3 py-2.5 text-sm text-bad">
      <p>{errorMessage(error)}</p>
      {approval && (
        <p className="mt-1">
          Founders approve spending through a proposal.{" "}
          <Link to="/app/proposals?action=new" className="font-medium underline">
            Start a purchase proposal
          </Link>{" "}
          and link it here once it passes.
        </p>
      )}
    </div>
  );
}

/** Calm explanatory note inside a form or card. */
export function Note({ children, tone = "info", className }: { children: ReactNode; tone?: "info" | "warn"; className?: string }) {
  return (
    <div
      className={cx(
        "flex gap-2 rounded-lg px-3 py-2.5 text-[13px]",
        tone === "warn" ? "bg-warn-bg text-warn" : "bg-ivory text-muted",
        className,
      )}
    >
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Shown instead of an action the founder isn't allowed to take. */
export function PermissionNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-muted">
      <Lock className="size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
