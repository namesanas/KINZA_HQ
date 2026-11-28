import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, ChevronRight, Plus, Wallet } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCall, useList } from "@/lib/queries";
import { date, dateTime, money, todayIST } from "@/lib/format";
import { Button, ButtonLink, Card, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/ui";
import { AddMoneyAccountSheet, RecordCapitalSheet, TransferSheet } from "./actions";
import { addMonthsISO, daysBetween, Dot, monthRange, n, PermissionNote, useAccounts, useFounderCapital, useSettings, type ProfitLoss } from "./shared";

type Reconciliation = { checked_at: string; all_ok: boolean; checks: { key: string; label: string; ok: boolean; detail: string }[] };

export default function FinanceOverviewPage() {
  const { can } = useSession();
  const canPost = can("finance.post");
  const [sheet, setSheet] = useState<null | "capital" | "transfer" | "account">(null);

  return (
    <>
      <PageHeader
        title="Finance"
        subtitle="Internal figures from the posted ledger. Not statutory accounts."
        actions={
          <>
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setSheet("capital")}>
              Record capital received
            </Button>
            <Button icon={<ArrowLeftRight className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setSheet("transfer")}>
              Move money
            </Button>
            <Button icon={<Wallet className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setSheet("account")}>
              Add money account
            </Button>
          </>
        }
      />
      {!canPost && <PermissionNote />}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <MoneyCard />
        <MonthCard />
        <OwedCard />
        <CapitalCard />
        <ReinvestmentCard />
        <ReconciliationCard />
      </div>

      <nav aria-label="Finance sections" className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["/app/finance/transactions", "Transactions", "Every posted entry, with reversals"],
          ["/app/finance/expenses", "Expenses", "Submit, approve and reimburse"],
          ["/app/finance/capital", "Capital", "Founder commitments and money received"],
          ["/app/finance/reports", "Reports", "Profit & loss, balances, stock value"],
        ].map(([to, title, body]) => (
          <Link key={to} to={to} className="flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-paper px-4 py-3 hover:border-line-strong">
            <span className="flex-1">
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-[13px] text-muted">{body}</span>
            </span>
            <ChevronRight className="size-4 text-subtle" aria-hidden />
          </Link>
        ))}
      </nav>

      <RecordCapitalSheet open={sheet === "capital"} onClose={() => setSheet(null)} />
      <TransferSheet open={sheet === "transfer"} onClose={() => setSheet(null)} />
      <AddMoneyAccountSheet open={sheet === "account"} onClose={() => setSheet(null)} />
    </>
  );
}

function Row({ label, value, hint, strong }: { label: ReactNode; value: ReactNode; hint?: ReactNode; strong?: boolean }) {
  return (
    <li className={`flex items-baseline justify-between gap-4 px-5 py-3 text-sm ${strong ? "bg-ivory/60 font-semibold" : ""}`}>
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-[12px] font-normal text-subtle">{hint}</span>}
      </span>
      <span className="tabular shrink-0 text-right">{value}</span>
    </li>
  );
}

function MoneyCard() {
  const q = useAccounts();
  const money_ = q.data?.filter((a) => a.is_money && a.active) ?? [];
  const total = money_.reduce((s, a) => s + n(a.balance_paise), 0);
  return (
    <Card title="Money" actions={<span className="text-[13px] text-muted">Cash, bank and UPI today</span>} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={3} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : money_.length ? (
        <ul className="divide-y divide-line">
          {money_.map((a) => (
            <Row key={a.id} label={a.name} value={money(a.balance_paise)} />
          ))}
          <Row label="Total money" value={money(total)} strong />
        </ul>
      ) : (
        <EmptyState title="No money accounts" body="Add the bank, UPI or cash accounts the business uses." />
      )}
    </Card>
  );
}

function MonthCard() {
  const { from, to } = monthRange(0);
  const q = useCall<ProfitLoss>("report_profit_loss", { p_from: from, p_to: to });
  const d = q.data;
  return (
    <Card title="This month" actions={<Link to="/app/finance/reports" className="text-[13px] text-muted hover:text-ink">Full report</Link>} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : d ? (
        <ul className="divide-y divide-line">
          <Row label="Net sales" hint="Sales and shipping charged, minus returns" value={money(d.net_sales_paise)} />
          <Row label="Gross profit" hint={`After the cost of goods sold (${money(d.cogs_paise)})`} value={money(d.gross_profit_paise)} />
          <Row label="Expenses" hint="Running costs: ads, packaging, courier, fees…" value={money(d.operating_expenses_paise)} />
          <Row label="Net profit" hint={`${date(from)} – ${date(to)}, before tax`} value={money(d.net_profit_paise)} strong />
        </ul>
      ) : null}
    </Card>
  );
}

function OwedCard() {
  const accounts = useAccounts();
  const bills = useList<{ id: string; outstanding_paise: number; status: string }>("v_supplier_bills", { filters: [["status", "neq", "void"], ["outstanding_paise", "gt", 0]] });
  const pendingReimb = useList<{ id: string }>("v_expenses", { filters: [["status", "eq", "posted"], ["paid_by", "eq", "founder"]] });
  const bal = (keys: string[]) => (accounts.data ?? []).filter((a) => a.system_key && keys.includes(a.system_key)).reduce((s, a) => s + n(a.balance_paise), 0);
  return (
    <Card title="Owed" padded={false}>
      {accounts.isLoading ? (
        <LoadingRows rows={3} />
      ) : accounts.error ? (
        <ErrorState error={accounts.error} retry={() => void accounts.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          <Row label="Customers owe us" hint="Unpaid orders, cash-on-delivery and marketplace payouts still to arrive" value={money(bal(["receivables", "marketplace_receivables"]))} />
          <Row
            label="We owe suppliers"
            hint={bills.data ? `${bills.data.length} open supplier bill${bills.data.length === 1 ? "" : "s"}` : undefined}
            value={money(bal(["payables"]))}
          />
          <Row
            label={
              <Link to="/app/finance/expenses?view=posted" className="hover:underline">
                We owe founders
              </Link>
            }
            hint={pendingReimb.data ? `${pendingReimb.data.length} expense${pendingReimb.data.length === 1 ? "" : "s"} paid personally, not yet paid back` : undefined}
            value={money(bal(["reimbursements"]))}
          />
        </ul>
      )}
    </Card>
  );
}

function CapitalCard() {
  const q = useFounderCapital();
  const rows = q.data?.filter((f) => f.status === "active" || n(f.received_paise) !== 0) ?? [];
  const committed = rows.reduce((s, f) => s + n(f.committed_capital_paise), 0);
  const received = rows.reduce((s, f) => s + n(f.received_paise), 0);
  return (
    <Card title="Capital" actions={<Link to="/app/finance/capital" className="text-[13px] text-muted hover:text-ink">Details</Link>} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((f) => {
            const done = n(f.received_paise) >= n(f.committed_capital_paise);
            return (
              <Row
                key={f.founder_id}
                label={f.full_name}
                hint={
                  <span className="inline-flex items-center gap-1.5">
                    <Dot tone={done ? "good" : "warn"} />
                    {done ? "Received in full" : `${money(Math.max(n(f.committed_capital_paise) - n(f.received_paise), 0))} still to come`}
                  </span>
                }
                value={`${money(f.received_paise, { whole: true })} of ${money(f.committed_capital_paise, { whole: true })}`}
              />
            );
          })}
          <Row label="Total received" value={`${money(received, { whole: true })} of ${money(committed, { whole: true })}`} strong />
        </ul>
      ) : (
        <EmptyState title="No founders set up" />
      )}
    </Card>
  );
}

function ReinvestmentCard() {
  const s = useSettings();
  const start = s.data?.reinvestment_start ?? null;
  const months = s.data?.reinvestment_months ?? 6;
  const today = todayIST();
  const end = start ? addMonthsISO(start, months) : null;
  const plTo = end && end < today ? end : today;
  const pl = useCall<ProfitLoss>("report_profit_loss", { p_from: start ?? today, p_to: plTo }, { enabled: Boolean(start && start <= today) });

  return (
    <Card title="Reinvestment window">
      {s.isLoading ? (
        <LoadingRows rows={2} />
      ) : s.error ? (
        <ErrorState error={s.error} retry={() => void s.refetch()} />
      ) : !start ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-start gap-2">
            <Dot tone="warn" className="mt-1.5" />
            <span>
              <strong className="font-semibold">Start date not confirmed:</strong> decide it through a policy proposal.
            </span>
          </p>
          <p className="text-muted">
            The founders agreed to reinvest 100% of profit for {months} months from a confirmed start date. Until a policy proposal sets that date, the window isn't tracked.
          </p>
          <ButtonLink to="/app/proposals?action=new" size="sm">
            Propose a start date
          </ButtonLink>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="text-[13px] text-muted">Starts</dt>
              <dd className="mt-0.5 font-medium">{date(start)}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Ends</dt>
              <dd className="mt-0.5 font-medium">{date(end)}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">{today < start ? "Starts in" : "Days left"}</dt>
              <dd className="mt-0.5 font-medium tabular">
                {today < start ? `${daysBetween(today, start)} days` : end! > today ? `${daysBetween(today, end!)} days` : "Ended"}
              </dd>
            </div>
          </dl>
          {start <= today && (
            <div className="flex items-baseline justify-between gap-4 rounded-lg bg-ivory/70 px-3 py-2.5">
              <span>
                Profit retained since start
                <span className="block text-[12px] text-subtle">
                  Net profit {date(start)} – {date(plTo)}, all kept in the business
                </span>
              </span>
              <span className="tabular font-semibold">{pl.isLoading ? "…" : pl.error ? "Couldn't load" : money(pl.data?.net_profit_paise)}</span>
            </div>
          )}
        </div>
      )}
      <p className="mt-4 text-[13px] text-muted">
        Paying profit out to founders (a distribution) needs a recorded founder approval through a proposal. This app doesn't pay out profit on its own.
      </p>
    </Card>
  );
}

function ReconciliationCard() {
  const q = useCall<Reconciliation>("report_reconciliation");
  const d = q.data;
  return (
    <Card title="Reconciliation checks" actions={d && <span className="text-[13px] text-muted">{d.all_ok ? "All passing" : `${d.checks.filter((c) => !c.ok).length} to look at`}</span>} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : d ? (
        <>
          <ul className="divide-y divide-line">
            {d.checks.map((c) => (
              <li key={c.key} className="flex items-start gap-3 px-5 py-3 text-sm">
                <Dot tone={c.ok ? "good" : "bad"} className="mt-1.5" />
                <span className="min-w-0 flex-1">
                  {c.label}
                  <span className="block break-words text-[12px] text-subtle">{c.detail}</span>
                </span>
                <span className={`shrink-0 text-[13px] font-medium ${c.ok ? "text-good" : "text-bad"}`}>{c.ok ? "Pass" : "Mismatch"}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-[12px] text-subtle">
            Checked {dateTime(d.checked_at)}. These checks only report; nothing is changed automatically. If something doesn't match, find the cause and correct it with a reversal or a new entry.
          </p>
        </>
      ) : null}
    </Card>
  );
}
