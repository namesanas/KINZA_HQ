import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useCall } from "@/lib/queries";
import { todayIST } from "@/lib/format";
import { Card, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/ui";
import type { Dashboard } from "./HomePage";

/** Everything that currently needs someone's action, derived live from records (no stored alerts to go stale). */
export default function NotificationsPage() {
  const today = todayIST();
  const q = useCall<Dashboard>("dashboard", { p_from: today, p_to: today });
  return (
    <>
      <PageHeader title="Needs attention" subtitle="Worked out from current records each time you open this page." />
      <Card padded={false}>
        {q.isLoading ? (
          <LoadingRows />
        ) : q.error ? (
          <ErrorState error={q.error} retry={() => void q.refetch()} />
        ) : q.data?.attention.length ? (
          <ul className="divide-y divide-line">
            {q.data.attention.map((a) => (
              <li key={a.kind + a.label}>
                <Link to={a.href} className="flex items-center gap-3 px-5 py-4 hover:bg-ivory/60">
                  <span className={`size-2.5 shrink-0 rounded-full ${a.kind === "decision" ? "bg-champagne" : "bg-warn"}`} aria-hidden />
                  <span className="flex-1">{a.label}</span>
                  <ChevronRight className="size-4 text-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="All clear" body="Nothing needs attention right now." />
        )}
      </Card>
    </>
  );
}
