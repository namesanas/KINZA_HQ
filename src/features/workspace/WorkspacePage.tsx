import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronRight, CheckSquare, FileText, History, Palette, Settings, Vote } from "lucide-react";
import { useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date } from "@/lib/format";
import { Card, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/ui";
import { isOverdue, type Task } from "@/features/tasks/model";
import { TYPE_LABEL, VOTE_LABEL, type Proposal } from "@/features/proposals/model";

export default function WorkspacePage() {
  const { membership } = useSession();
  const tasks = useList<Task>("v_tasks", { filters: [["status", "in", ["open", "in_progress", "blocked", "review"]]] });
  const proposals = useList<Proposal>("v_proposals", { filters: [["status", "eq", "open"]], order: [{ column: "deadline" }] });

  const byPerson = useMemo(() => {
    const m = new Map<string, { id: string; name: string; open: number; overdue: number; blocked: number }>();
    for (const t of tasks.data ?? []) {
      const key = t.owner_founder_id ?? "none";
      const row = m.get(key) ?? { id: key, name: t.owner_name ?? "Unassigned", open: 0, overdue: 0, blocked: 0 };
      row.open++;
      if (isOverdue(t)) row.overdue++;
      if (t.status === "blocked") row.blocked++;
      m.set(key, row);
    }
    return [...m.values()].sort((a, b) => (a.id === membership?.founder_id ? -1 : b.id === membership?.founder_id ? 1 : b.open - a.open));
  }, [tasks.data, membership?.founder_id]);

  const voting = (proposals.data ?? []).filter((p) => p.effective_status === "open");

  return (
    <>
      <PageHeader title="Workspace" subtitle="Tasks, founder decisions and the record of who did what." />
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Open tasks by person" actions={<Link to="/app/tasks?view=all" className="text-[13px] text-muted hover:text-ink">All tasks</Link>} padded={false}>
            {tasks.isLoading ? (
              <LoadingRows rows={4} />
            ) : tasks.error ? (
              <ErrorState error={tasks.error} retry={() => void tasks.refetch()} />
            ) : byPerson.length ? (
              <ul className="divide-y divide-line">
                {byPerson.map((p) => (
                  <li key={p.id}>
                    <Link
                      to={p.id === membership?.founder_id ? "/app/tasks" : p.id === "none" ? "/app/tasks?view=all" : `/app/tasks?view=all&owner=${p.id}`}
                      className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60"
                    >
                      <span className="flex-1">
                        <span className="font-medium">{p.name}</span>
                        {p.id === membership?.founder_id && <span className="text-muted"> (you)</span>}
                        <span className="block text-[13px] text-muted">
                          {p.open} open
                          {p.overdue ? <span className="font-medium text-bad"> · {p.overdue} overdue</span> : null}
                          {p.blocked ? <span> · {p.blocked} blocked</span> : null}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-subtle" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No open tasks" body="Everything is done, or nothing has been added yet." />
            )}
          </Card>

          <Card title="Awaiting votes" actions={<Link to="/app/proposals" className="text-[13px] text-muted hover:text-ink">All proposals</Link>} padded={false}>
            {proposals.isLoading ? (
              <LoadingRows rows={3} />
            ) : proposals.error ? (
              <ErrorState error={proposals.error} retry={() => void proposals.refetch()} />
            ) : voting.length ? (
              <ul className="divide-y divide-line">
                {voting.map((p) => {
                  const eligible = Boolean(membership?.founder_id && p.eligible_founders?.includes(membership.founder_id));
                  return (
                    <li key={p.id}>
                      <Link to={`/app/proposals/${p.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60">
                        <span className="flex-1">
                          <span className="font-medium">
                            {p.ref} · {p.title}
                          </span>
                          <span className="block text-[13px] text-muted">
                            {TYPE_LABEL[p.type]?.replace(/ \(.*\)$/, "")} · {p.approvals} of {p.required_approvals} approvals
                            {p.deadline ? ` · closes ${date(p.deadline)}` : ""}
                          </span>
                          <span className={`block text-[13px] ${!p.my_vote && eligible ? "font-medium text-ink" : "text-muted"}`}>
                            {p.my_vote ? `You ${VOTE_LABEL[p.my_vote].toLowerCase()}` : eligible ? "Needs your vote" : "You're not a voter on this one"}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-subtle" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState title="Nothing awaiting votes" body="Open proposals appear here until they pass, fail or expire." />
            )}
          </Card>
        </div>

        <nav aria-label="Workspace sections" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { to: "/app/tasks", label: "Tasks", hint: "My tasks, all tasks, board", icon: CheckSquare },
            { to: "/app/proposals", label: "Proposals", hint: "Open, drafts and decisions", icon: Vote },
            { to: "/app/designs", label: "Designs", hint: "Pipeline from idea to launch", icon: Palette },
            { to: "/app/meetings", label: "Meetings", hint: "Notes and decisions", icon: CalendarDays },
            { to: "/app/documents", label: "Documents", hint: "Agreements, invoices, artwork", icon: FileText },
            { to: "/app/settings/business", label: "Settings", hint: "Business, team, profile", icon: Settings },
            { to: "/app/activity", label: "Activity", hint: "Full audit log", icon: History },
          ].map((l) => (
            <Link key={l.to} to={l.to} className="flex items-start gap-3 rounded-[var(--radius-card)] border border-line bg-paper p-4 hover:border-line-strong">
              <l.icon className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
              <span>
                <span className="block font-medium">{l.label}</span>
                <span className="block text-[13px] text-muted">{l.hint}</span>
              </span>
            </Link>
          ))}
        </nav>

        <p className="text-[13px] text-muted">
          Coming later (Phase 3), not built yet: content studio and marketing campaigns.
        </p>
      </div>
    </>
  );
}
