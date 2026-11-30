import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronRight, Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCall } from "@/lib/queries";
import { money, date, relative, todayIST } from "@/lib/format";
import { ButtonLink, Card, EmptyState, ErrorState, LoadingRows, PageHeader, Select, Stat, StatusBadge } from "@/components/ui/ui";
import { describeActivity } from "@/features/activity/describe";

export interface Dashboard {
  from: string;
  to: string;
  cash_balance_paise: number;
  net_sales_paise: number;
  gross_profit_paise: number;
  net_profit_paise: number;
  open_orders: number;
  stock_available_units: number;
  attention: { kind: string; count: number; label: string; href: string }[];
  sales_trend: { date: string; net_sales_paise: number }[];
  my_tasks: { id: string; title: string; status: string; priority: string; due_date: string | null }[];
  recent_activity: { id: number; action: string; entity_type: string; entity_id: string; summary: Record<string, unknown>; created_at: string; actor_name: string }[];
}

type Range = "month" | "30d" | "year";

function rangeDates(r: Range) {
  const today = todayIST();
  const [y, m] = today.split("-").map(Number);
  if (r === "month") return { from: `${y}-${String(m).padStart(2, "0")}-01`, to: today };
  if (r === "year") return { from: `${y}-01-01`, to: today };
  const d = new Date(today + "T00:00:00+05:30");
  d.setDate(d.getDate() - 29);
  return { from: d.toISOString().slice(0, 10), to: today };
}

const RANGE_LABEL: Record<Range, string> = { month: "This month", "30d": "Last 30 days", year: "This year" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function HomePage() {
  const { displayName } = useSession();
  const [range, setRange] = useState<Range>("month");
  const { from, to } = useMemo(() => rangeDates(range), [range]);
  const q = useCall<Dashboard>("dashboard", { p_from: from, p_to: to });
  const d = q.data;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${displayName.split(" ")[0]}`}
        subtitle={`${date(from)} – ${date(to)} · figures come from posted records`}
        actions={
          <>
            <Select value={range} onChange={(e) => setRange(e.target.value as Range)} aria-label="Date range" className="h-10 w-auto">
              {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                <option key={r} value={r}>
                  {RANGE_LABEL[r]}
                </option>
              ))}
            </Select>
            <ButtonLink to="/app/review" variant="ghost">
              Weekly review
            </ButtonLink>
            <ButtonLink to="/app/orders/new" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
              New order
            </ButtonLink>
          </>
        }
      />

      {q.isLoading ? (
        <LoadingRows rows={6} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : d ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Cash balance" value={money(d.cash_balance_paise)} hint="All cash, bank and UPI accounts, today" to="/app/finance" />
            <Stat label="Net sales" value={money(d.net_sales_paise)} hint={`Revenue posted, ${RANGE_LABEL[range].toLowerCase()}`} to="/app/finance/reports" />
            <Stat label="Open orders" value={d.open_orders} hint="Confirmed, not yet delivered" to="/app/orders?view=open" />
            <Stat label="Stock available" value={d.stock_available_units} hint="Finished units on hand minus reserved" to="/app/inventory" />
          </div>

          <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card title="Net sales" actions={<span className="text-[13px] text-muted">Gross profit {money(d.gross_profit_paise)}</span>}>
              {d.sales_trend.some((p) => Number(p.net_sales_paise) !== 0) ? (
                <div className="h-56" role="img" aria-label={`Daily net sales from ${date(from)} to ${date(to)}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={d.sales_trend.map((p) => ({ ...p, rupees: Number(p.net_sales_paise) / 100 }))} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                      <defs>
                        <linearGradient id="sales" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#b59b70" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#b59b70" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(8, 10)} tick={{ fontSize: 12, fill: "#6b655c" }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} tick={{ fontSize: 12, fill: "#6b655c" }} axisLine={false} tickLine={false} width={44} />
                      <Tooltip formatter={(v) => [money(Number(v) * 100), "Net sales"]} labelFormatter={(l) => date(String(l))} />
                      <Area type="monotone" dataKey="rupees" stroke="#7a6440" strokeWidth={2} fill="url(#sales)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No sales posted in this period" body="Sales appear here once orders are dispatched (or delivered, depending on your revenue setting)." />
              )}
            </Card>

            <Card title="Needs attention" padded={false}>
              {d.attention.length ? (
                <ul className="divide-y divide-line">
                  {d.attention.map((a) => (
                    <li key={a.kind + a.label}>
                      <Link to={a.href} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-ivory/60">
                        <span className={`size-2 shrink-0 rounded-full ${a.kind === "decision" ? "bg-champagne" : "bg-warn"}`} aria-hidden />
                        <span className="flex-1">{a.label}</span>
                        <ChevronRight className="size-4 text-subtle" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="All clear" body="Nothing is waiting on anyone right now." />
              )}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="My tasks" actions={<Link to="/app/tasks" className="text-[13px] text-muted hover:text-ink">All tasks</Link>} padded={false}>
              {d.my_tasks.length ? (
                <ul className="divide-y divide-line">
                  {d.my_tasks.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                      <span className="flex-1">{t.title}</span>
                      {t.due_date && <span className={`text-[13px] ${t.due_date < todayIST() ? "text-bad" : "text-muted"}`}>{date(t.due_date)}</span>}
                      <StatusBadge status={t.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No open tasks assigned to you" />
              )}
            </Card>
            <Card title="Recent activity" actions={<Link to="/app/activity" className="text-[13px] text-muted hover:text-ink">Full log</Link>} padded={false}>
              {d.recent_activity.length ? (
                <ul className="divide-y divide-line">
                  {d.recent_activity.map((a) => (
                    <li key={a.id} className="px-5 py-3 text-sm">
                      <span className="font-medium">{a.actor_name}</span> <span className="text-muted">{describeActivity(a)}</span>
                      <span className="block text-[12px] text-subtle">{relative(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No activity yet" />
              )}
            </Card>
          </div>
          <p className="text-[12px] text-subtle">
            Net profit for the period: {money(d.net_profit_paise)} (posted ledger, before tax; internal figures, not reviewed by an accountant).
          </p>
        </div>
      ) : null}
    </>
  );
}
