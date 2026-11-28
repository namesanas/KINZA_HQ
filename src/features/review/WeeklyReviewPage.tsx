import { type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronLeft, ChevronRight, Printer, XCircle } from "lucide-react";
import { useCall } from "@/lib/queries";
import { date, money, todayIST } from "@/lib/format";
import { Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge, cx } from "@/components/ui/ui";

interface WeeklyReview {
  from: string;
  to: string;
  profit_loss: { net_sales_paise: number; cogs_paise: number; gross_profit_paise: number; operating_expenses_paise: number; net_profit_paise: number };
  cash_balance_paise: number;
  cash_in_paise: number;
  cash_out_paise: number;
  orders: { created: number; dispatched: number; delivered: number; cancelled: number; avg_dispatch_hours: number | string | null };
  sales_by_channel: { channel: string; units: number; revenue_paise: number }[];
  top_products: { sku: string; title: string; units: number }[];
  returns: { opened: number; units: number };
  production: { runs_completed: number; good: number; rejected: number };
  low_stock: { id: string; sku: string; available: number }[];
  expenses_by_category: { category: string; amount_paise: number }[];
  tasks: { completed: number; overdue: number; by_owner: { owner: string; open: number; done: number }[] };
  proposals_decided: { id: string; ref: string; title: string; status: string }[];
  designs_moved: { ref: string | null; to: string | null }[];
  reconciliation: { checked_at: string; all_ok: boolean; checks: { key: string; label: string; ok: boolean; detail: string }[] };
}

// ── Week helpers (Monday-based, Asia/Kolkata calendar dates) ───────────────
const toUTC = (iso: string) => new Date(iso + "T00:00:00Z");
const fromUTC = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
};
const mondayOf = (iso: string) => addDays(iso, -((toUTC(iso).getUTCDay() + 6) % 7));
const validDate = (s: string | null) => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUTC(s).getTime()) && fromUTC(toUTC(s)) === s);

const num = (v: unknown) => Number(v ?? 0);
const int = (v: unknown) => num(v).toLocaleString("en-IN");

export default function WeeklyReviewPage() {
  const [params, setParams] = useSearchParams();
  const thisWeek = mondayOf(todayIST());
  const raw = params.get("week");
  const week = validDate(raw) ? mondayOf(raw!) : thisWeek;
  const weekEnd = addDays(week, 6);
  const isCurrent = week === thisWeek;
  const isFuture = week > thisWeek;
  const go = (w: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (w === thisWeek) next.delete("week");
        else next.set("week", w);
        return next;
      },
      { replace: true },
    );

  const q = useCall<WeeklyReview>("report_weekly_review", { p_week_start: week });
  const r = q.data;

  const reports = `/app/finance/reports?range=custom&from=${week}&to=${weekEnd}`;
  const txns = `/app/finance/transactions?from=${week}&to=${weekEnd}`;

  return (
    <div className="weekly-review">
      {/* Hide the app chrome when printing (the shell is shared, so this lives here). */}
      <style>{`@media print {
        aside[aria-label="Main navigation"], nav[aria-label="Main navigation"], body header.sticky, [role="status"][aria-live] { display: none !important; }
        .md\\:pl-64 { padding-left: 0 !important; }
        main#main { padding: 0 !important; max-width: none !important; }
        body { background: #fff !important; }
        .weekly-review section { break-inside: avoid; }
      }`}</style>

      <PageHeader
        title="Weekly review"
        subtitle={`${date(week)} – ${date(weekEnd)} · Generated from posted records`}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="flex items-center rounded-lg border border-line-strong bg-paper" role="group" aria-label="Choose week">
              <Button variant="ghost" className="px-3" aria-label="Previous week" onClick={() => go(addDays(week, -7))}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <span className="min-w-24 px-1 text-center text-sm tabular" aria-live="polite">
                {isCurrent ? "This week" : week === addDays(thisWeek, -7) ? "Last week" : `Wk of ${date(week).replace(/ \d{4}$/, "")}`}
              </span>
              <Button variant="ghost" className="px-3" aria-label="Next week" disabled={week >= thisWeek} onClick={() => go(addDays(week, 7))}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>
            {!isCurrent && (
              <Button variant="ghost" onClick={() => go(thisWeek)}>
                This week
              </Button>
            )}
            <Button icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()} disabled={!r}>
              Print / save PDF
            </Button>
          </div>
        }
      />

      {isCurrent && <p className="-mt-3 mb-4 text-[13px] text-muted">This week is still running: figures cover {date(week)} to today and will grow.</p>}
      {isFuture && <p className="-mt-3 mb-4 text-[13px] text-muted">This week hasn't started yet.</p>}

      {q.isLoading ? (
        <LoadingRows rows={8} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : r ? (
        <div className="space-y-6">
          {/* Headline */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-3">
            <Figure label="Net sales" value={money(r.profit_loss.net_sales_paise)} to={reports} />
            <Figure label="Gross profit" value={money(r.profit_loss.gross_profit_paise)} hint={`After cost of goods ${money(r.profit_loss.cogs_paise)}`} to={reports} />
            <Figure label="Net profit" value={money(r.profit_loss.net_profit_paise)} hint={`After expenses ${money(r.profit_loss.operating_expenses_paise)}`} to={reports} tone={num(r.profit_loss.net_profit_paise) < 0 ? "bad" : undefined} />
            <Figure label="Cash in" value={money(r.cash_in_paise)} hint="Into cash, bank and UPI (not transfers)" to={txns} />
            <Figure label="Cash out" value={money(r.cash_out_paise)} hint="Out of cash, bank and UPI (not transfers)" to={txns} />
            <Figure label="Cash balance" value={money(r.cash_balance_paise)} hint="All money accounts, as of now" to="/app/finance" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2 print:grid-cols-2">
            <Card title="Orders">
              <Rows
                items={[
                  ["Created", <L to="/app/orders?view=all">{int(r.orders.created)}</L>],
                  ["Dispatched", <L to="/app/orders?view=all">{int(r.orders.dispatched)}</L>],
                  ["Delivered", <L to="/app/orders?view=done">{int(r.orders.delivered)}</L>],
                  ["Cancelled", <L to="/app/orders?view=cancelled">{int(r.orders.cancelled)}</L>],
                  ["Average confirm → dispatch", r.orders.avg_dispatch_hours === null ? "No dispatches" : `${num(r.orders.avg_dispatch_hours).toLocaleString("en-IN")} hours`],
                ]}
              />
            </Card>

            <Card title="Sales by channel" padded={false}>
              {r.sales_by_channel.length ? (
                <Table head={["Channel", "Units", "Revenue"]} rows={r.sales_by_channel.map((c) => [c.channel, int(c.units), <L to={reports}>{money(c.revenue_paise)}</L>])} />
              ) : (
                <EmptyState title="Nothing dispatched this week" />
              )}
            </Card>

            <Card title="Top products" padded={false}>
              {r.top_products.length ? (
                <Table head={["Product", "Units dispatched"]} rows={r.top_products.map((p) => [<span><span className="font-medium">{p.title}</span><span className="block text-[12px] text-muted tabular">{p.sku}</span></span>, <L to="/app/products">{int(p.units)}</L>])} />
              ) : (
                <EmptyState title="No units dispatched this week" />
              )}
            </Card>

            <Card title="Returns and production">
              <Rows
                items={[
                  ["Returns opened", <L to="/app/returns?view=requested">{int(r.returns.opened)}</L>],
                  ["Units in those returns", int(r.returns.units)],
                  ["Print runs completed", <L to="/app/production?tab=completed">{int(r.production.runs_completed)}</L>],
                  ["Good / rejected", `${int(r.production.good)} good · ${int(r.production.rejected)} rejected`],
                  ["Yield", num(r.production.good) + num(r.production.rejected) > 0 ? `${((num(r.production.good) / (num(r.production.good) + num(r.production.rejected))) * 100).toFixed(1)}% good` : "No completed runs"],
                ]}
              />
            </Card>

            <Card title="Expenses by category" padded={false} actions={<Link to={reports} className="text-[13px] text-muted hover:text-ink print:hidden">Profit & loss</Link>}>
              {r.expenses_by_category.length ? (
                <Table head={["Category", "Amount"]} rows={r.expenses_by_category.map((e) => [e.category, <L to={reports}>{money(e.amount_paise)}</L>])} />
              ) : (
                <EmptyState title="No expenses posted this week" />
              )}
            </Card>

            <Card title="Low stock (now)" padded={false} actions={<Link to="/app/inventory?view=low" className="text-[13px] text-muted hover:text-ink print:hidden">All low stock</Link>}>
              {r.low_stock.length ? (
                <ul className="divide-y divide-line">
                  {r.low_stock.map((s) => (
                    <li key={s.id}>
                      <Link to={`/app/inventory/${s.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60">
                        <span className="flex-1 tabular">{s.sku}</span>
                        <span className={cx("tabular", num(s.available) <= 0 ? "font-medium text-bad" : "text-muted")}>{int(s.available)} available</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No finished items are low" />
              )}
            </Card>

            <Card title="Tasks">
              <Rows
                items={[
                  ["Completed this week", <L to="/app/tasks?view=all&done=1">{int(r.tasks.completed)}</L>],
                  ["Overdue now", <L to="/app/tasks?view=all">{int(r.tasks.overdue)}</L>],
                ]}
              />
              {r.tasks.by_owner.length > 0 && (
                <div className="mt-4">
                  <Table head={["Founder", "Open", "Done this week"]} rows={r.tasks.by_owner.map((o) => [o.owner, <L to="/app/tasks?view=all">{int(o.open)}</L>, int(o.done)])} />
                </div>
              )}
            </Card>

            <Card title="Decisions and designs" padded={false}>
              <div className="px-5 pt-4 text-[13px] font-medium text-muted">Proposals decided</div>
              {r.proposals_decided.length ? (
                <ul className="divide-y divide-line">
                  {r.proposals_decided.map((p) => (
                    <li key={p.id}>
                      <Link to={`/app/proposals/${p.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60">
                        <span className="min-w-0 flex-1">
                          <span className="tabular">{p.ref}</span> · {p.title}
                        </span>
                        <StatusBadge status={p.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-3 text-sm text-muted">None this week.</p>
              )}
              <div className="border-t border-line px-5 pt-4 text-[13px] font-medium text-muted">Designs that moved stage</div>
              {r.designs_moved.length ? (
                <ul className="divide-y divide-line">
                  {groupMoves(r.designs_moved).map((d) => (
                    <li key={d.ref}>
                      <Link to="/app/designs" className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60">
                        <span className="flex-1 tabular">{d.ref}</span>
                        <span className="text-right text-muted">
                          now {d.to ? d.to.replace(/_/g, " ") : "—"}
                          {d.moves > 1 ? ` · ${d.moves} moves` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-3 pb-4 text-sm text-muted">None this week.</p>
              )}
            </Card>
          </div>

          <Card
            title="Reconciliation"
            actions={
              <span className={cx("inline-flex items-center gap-1 text-[13px] font-medium", r.reconciliation.all_ok ? "text-good" : "text-bad")}>
                {r.reconciliation.all_ok ? <CheckCircle2 className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
                {r.reconciliation.all_ok ? "All checks pass" : `${r.reconciliation.checks.filter((c) => !c.ok).length} check(s) fail`}
              </span>
            }
            padded={false}
          >
            <ul className="divide-y divide-line">
              {r.reconciliation.checks.map((c) => (
                <li key={c.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2.5 text-sm">
                  <span className={cx("w-12 shrink-0 font-medium", c.ok ? "text-good" : "text-bad")}>{c.ok ? "Pass" : "Fail"}</span>
                  <span className="min-w-0 flex-1">{c.label}</span>
                  <span className="w-full pl-15 text-[12px] text-muted tabular sm:w-auto sm:pl-0">{c.detail}</span>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-5 py-3 text-[12px] text-subtle">
              Checked against all records as of now, not just this week. Details on the <Link to="/app/finance" className="underline">finance overview</Link>.
            </p>
          </Card>

          <p className="text-[12px] text-subtle">
            Generated from posted records for {date(week)} – {date(weekEnd)} (Monday to Sunday, India time). Cash balance, low stock, overdue tasks and reconciliation show the position now. Internal figures, before tax, not reviewed by an accountant.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** One row per design: the stage it ended the week in (moves are logged in order) and how many moves. */
function groupMoves(moves: WeeklyReview["designs_moved"]) {
  const m = new Map<string, { ref: string; to: string | null; moves: number }>();
  for (const d of moves) {
    const ref = d.ref ?? "Design";
    const row = m.get(ref) ?? { ref, to: null, moves: 0 };
    row.to = d.to;
    row.moves++;
    m.set(ref, row);
  }
  return [...m.values()];
}

function Figure({ label, value, hint, to, tone }: { label: string; value: string; hint?: string; to: string; tone?: "bad" }) {
  return (
    <Link to={to} className="block rounded-[var(--radius-card)] border border-line bg-paper p-4 transition-colors hover:border-line-strong">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className={cx("mt-1 text-xl font-semibold tracking-tight tabular sm:text-2xl", tone === "bad" && "text-bad")}>{value}</p>
      {hint && <p className="mt-1 text-[12px] text-subtle">{hint}</p>}
    </Link>
  );
}

/** A number that links to its underlying list. */
function L({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="tabular underline decoration-line-strong underline-offset-2 hover:decoration-ink">
      {children}
    </Link>
  );
}

function Rows({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[12px] text-muted">
            {head.map((h, i) => (
              <th key={h} scope="col" className={cx("px-5 py-2 font-medium", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((c, ci) => (
                <td key={ci} className={cx("px-5 py-2.5", ci > 0 && "text-right tabular")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
