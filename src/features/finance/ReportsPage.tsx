import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { useCall, useList } from "@/lib/queries";
import { date, label, money, todayIST } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { Button, Card, Checkbox, EmptyState, ErrorState, Input, LoadingRows, PageHeader, Select } from "@/components/ui/ui";
import { monthRange, n, TYPE_LABELS, useAccounts, yearRange, type AccountBalance, type ProfitLoss } from "./shared";

type Range = "month" | "last_month" | "year" | "custom";
const RANGES: Record<Range, string> = { month: "This month", last_month: "Last month", year: "This year", custom: "Custom dates" };
const rupees = (p: unknown) => (n(p) / 100).toFixed(2);

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" icon={<Download className="size-4" aria-hidden />} onClick={onClick}>
      Export CSV
    </Button>
  );
}

export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const range = (params.get("range") as Range) || "month";
  const today = todayIST();
  const { from, to } = useMemo(() => {
    if (range === "last_month") return monthRange(-1);
    if (range === "year") return yearRange();
    if (range === "custom") {
      const def = monthRange(0);
      return { from: params.get("from") || def.from, to: params.get("to") || def.to };
    }
    return monthRange(0);
  }, [range, params]);

  const update = (patch: Record<string, string>) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
        return next;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader title="Reports" subtitle="Internal management figures from the posted ledger; not statutory accounts or tax filings." back="/app/finance" />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Period
          <Select
            value={range}
            onChange={(e) => {
              const r = e.target.value as Range;
              update(r === "custom" ? { range: r, from, to } : { range: r, from: "", to: "" });
            }}
            className="h-10 w-auto"
          >
            {(Object.keys(RANGES) as Range[]).map((r) => (
              <option key={r} value={r}>
                {RANGES[r]}
              </option>
            ))}
          </Select>
        </label>
        {range === "custom" && (
          <>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              From
              <Input type="date" value={from} max={to} onChange={(e) => e.target.value && update({ from: e.target.value })} className="h-10" />
            </label>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              To
              <Input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && update({ to: e.target.value })} className="h-10" />
            </label>
          </>
        )}
        <p className="pb-2 text-[13px] text-muted">
          {date(from)} – {date(to)}
        </p>
      </div>

      <div className="space-y-6">
        <ProfitLossCard from={from} to={to} />
        <TrialBalanceCard />
        <StockValueCard />
      </div>
    </>
  );
}

// ── Profit & loss ───────────────────────────────────────────────────────────
function ProfitLossCard({ from, to }: { from: string; to: string }) {
  const valid = from <= to;
  const q = useCall<ProfitLoss>("report_profit_loss", { p_from: from, p_to: to }, { enabled: valid });
  const d = q.data;
  const revenue = d?.lines.filter((l) => l.type === "revenue") ?? [];
  const cogs = d?.lines.filter((l) => l.type === "expense" && l.code === "5000") ?? [];
  const opex = d?.lines.filter((l) => l.type === "expense" && l.code !== "5000") ?? [];

  const exportCsv = () =>
    d &&
    downloadCsv(
      `kinza-profit-loss-${from}-to-${to}`,
      ["Section", "Code", "Account", "Amount (INR)"],
      [
        ...d.lines.map((l) => [l.type === "revenue" ? "Income" : l.code === "5000" ? "Cost of goods sold" : "Expenses", l.code, l.name, rupees(l.amount_paise)]),
        ["Total", "", "Net sales", rupees(d.net_sales_paise)],
        ["Total", "", "Cost of goods sold", rupees(d.cogs_paise)],
        ["Total", "", "Gross profit", rupees(d.gross_profit_paise)],
        ["Total", "", "Operating expenses", rupees(d.operating_expenses_paise)],
        ["Total", "", "Net profit", rupees(d.net_profit_paise)],
      ],
    );

  return (
    <Card title="Profit & loss" actions={d && d.lines.length > 0 && <CsvButton onClick={exportCsv} />} padded={false}>
      {!valid ? (
        <p className="px-5 py-6 text-sm text-bad" role="alert">
          The start date is after the end date.
        </p>
      ) : q.isLoading ? (
        <LoadingRows rows={5} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : !d || !d.lines.length ? (
        <EmptyState title="Nothing posted in this period" body="Sales, costs and expenses appear once they're posted to the ledger." />
      ) : (
        <div className="text-sm">
          <Section title="Income (revenue)" lines={revenue} />
          <TotalRow label="Net sales" value={d.net_sales_paise} />
          <Section title="Cost of goods sold" lines={cogs} />
          <TotalRow label="Gross profit" value={d.gross_profit_paise} hint="Net sales minus the cost of the goods sold" />
          <Section title="Running costs (expenses)" lines={opex} />
          <TotalRow label="Operating expenses" value={d.operating_expenses_paise} />
          <TotalRow label="Net profit" value={d.net_profit_paise} hint="Before tax" strong />
        </div>
      )}
    </Card>
  );
}

function Section({ title, lines }: { title: string; lines: ProfitLoss["lines"] }) {
  if (!lines.length) return null;
  return (
    <div className="border-b border-line">
      <h3 className="px-5 pb-1 pt-3 text-[13px] font-medium text-muted">{title}</h3>
      <ul>
        {lines.map((l) => (
          <li key={l.code} className="flex justify-between gap-4 px-5 py-1.5">
            <span className="min-w-0">
              <span className="text-subtle tabular">{l.code}</span> {l.name}
            </span>
            <span className="tabular shrink-0">{money(l.amount_paise)}</span>
          </li>
        ))}
      </ul>
      <div className="h-2" />
    </div>
  );
}

function TotalRow({ label: l, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 border-b border-line px-5 py-2.5 last:border-0 ${strong ? "bg-ivory/70 text-[15px] font-semibold" : "font-medium"}`}>
      <span>
        {l}
        {hint && <span className="block text-[12px] font-normal text-subtle">{hint}</span>}
      </span>
      <span className="tabular">{money(value)}</span>
    </div>
  );
}

// ── Trial balance ───────────────────────────────────────────────────────────
function TrialBalanceCard() {
  const q = useAccounts();
  const [hideEmpty, setHideEmpty] = useState(true);
  const all = q.data ?? [];
  const rows = hideEmpty ? all.filter((a) => n(a.debit_paise) !== 0 || n(a.credit_paise) !== 0) : all;
  const totalDr = all.reduce((s, a) => s + n(a.debit_paise), 0);
  const totalCr = all.reduce((s, a) => s + n(a.credit_paise), 0);

  const exportCsv = () =>
    downloadCsv(
      "kinza-account-balances",
      ["Code", "Account", "Type", "Total debits (INR)", "Total credits (INR)", "Balance (INR)"],
      all.map((a) => [a.code, a.name, a.type, rupees(a.debit_paise), rupees(a.credit_paise), rupees(a.balance_paise)]),
    );

  return (
    <Card title="Account balances (trial balance)" actions={all.length > 0 && <CsvButton onClick={exportCsv} />} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={6} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <p className="text-[13px] text-muted">All posted entries to date (not limited to the period above). Debit and credit totals are in the CSV and on wider screens.</p>
            <Checkbox label="Hide accounts with no entries" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:min-w-[34rem]">
              <thead>
                <tr className="border-b border-line text-[13px] text-muted">
                  <th scope="col" className="px-5 py-2 font-medium">Account</th>
                  <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">Debits</th>
                  <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">Credits</th>
                  <th scope="col" className="px-5 py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              {(Object.keys(TYPE_LABELS) as AccountBalance["type"][]).map((t) => {
                const group = rows.filter((a) => a.type === t);
                if (!group.length) return null;
                return (
                  <tbody key={t}>
                    <tr className="bg-ivory/60">
                      <th scope="rowgroup" colSpan={4} className="px-5 py-1.5 text-[12px] font-medium text-muted">
                        {TYPE_LABELS[t]}
                      </th>
                    </tr>
                    {group.map((a) => (
                      <tr key={a.id} className="border-b border-line">
                        <td className="px-5 py-2">
                          <span className="text-subtle tabular">{a.code}</span> {a.name}
                          {!a.active && <span className="ml-1 text-[12px] text-subtle">(inactive)</span>}
                        </td>
                        <td className="hidden px-3 py-2 text-right tabular sm:table-cell">{money(a.debit_paise)}</td>
                        <td className="hidden px-3 py-2 text-right tabular sm:table-cell">{money(a.credit_paise)}</td>
                        <td className="px-5 py-2 text-right tabular font-medium">{money(a.balance_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
              <tfoot>
                <tr className="font-semibold">
                  <td className="px-5 py-2.5">
                    Total
                    <span className="block text-[12px] font-normal text-muted sm:hidden">
                      Debits {money(totalDr)} · credits {money(totalCr)}
                    </span>
                  </td>
                  <td className="hidden px-3 py-2.5 text-right tabular sm:table-cell">{money(totalDr)}</td>
                  <td className="hidden px-3 py-2.5 text-right tabular sm:table-cell">{money(totalCr)}</td>
                  <td className="px-5 py-2.5 text-right text-[13px] font-medium">{totalDr === totalCr ? "Balanced" : "Not balanced"}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="border-t border-line px-5 py-3 text-[12px] text-subtle">
            Balance is shown the natural way for each account: assets and costs as debits minus credits; liabilities, equity and income as credits minus debits.
          </p>
        </>
      )}
    </Card>
  );
}

// ── Stock valuation ─────────────────────────────────────────────────────────
type StockRow = { id: string; sku: string; name: string; kind: string; unit: string; on_hand: number; in_production: number; quarantined: number; value_paise: number; avg_unit_cost_paise: number | null; active: boolean };

function StockValueCard() {
  const q = useList<StockRow>("v_stock_overview", { order: [{ column: "kind" }, { column: "sku" }] });
  const items = q.data ?? [];
  const byKind = useMemo(() => {
    const m = new Map<string, { units: number; value: number; items: number }>();
    for (const r of items) {
      const k = m.get(r.kind) ?? { units: 0, value: 0, items: 0 };
      k.units += n(r.on_hand) + n(r.in_production) + n(r.quarantined);
      k.value += n(r.value_paise);
      k.items += 1;
      m.set(r.kind, k);
    }
    return [...m.entries()];
  }, [items]);
  const total = byKind.reduce((s, [, k]) => s + k.value, 0);

  const exportCsv = () =>
    downloadCsv(
      "kinza-stock-valuation",
      ["SKU", "Item", "Kind", "On hand", "In production", "Quarantined", "Average unit cost (INR)", "Value (INR)"],
      items.map((r) => [r.sku, r.name, r.kind, n(r.on_hand), n(r.in_production), n(r.quarantined), r.avg_unit_cost_paise === null ? "" : rupees(r.avg_unit_cost_paise), rupees(r.value_paise)]),
    );

  return (
    <Card title="Stock valuation" actions={items.length > 0 && <CsvButton onClick={exportCsv} />} padded={false}>
      {q.isLoading ? (
        <LoadingRows rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : !items.length ? (
        <EmptyState title="No stock items yet" />
      ) : (
        <>
          <ul className="divide-y divide-line text-sm">
            {byKind.map(([kind, k]) => (
              <li key={kind} className="flex items-baseline justify-between gap-4 px-5 py-3">
                <span>
                  {label(kind)}
                  <span className="block text-[12px] text-subtle">
                    {k.items} item{k.items === 1 ? "" : "s"} · {k.units} units
                  </span>
                </span>
                <span className="tabular">{money(k.value)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-4 bg-ivory/60 px-5 py-3 font-semibold">
              <span>Total stock value</span>
              <span className="tabular">{money(total)}</span>
            </li>
          </ul>
          <p className="border-t border-line px-5 py-3 text-[12px] text-subtle">
            Today, at weighted average cost. Includes units in stock, in production and set aside for quality checks. The CSV lists every item.
          </p>
        </>
      )}
    </Card>
  );
}
