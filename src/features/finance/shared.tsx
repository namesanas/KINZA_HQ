/** Finance feature: shared types, reads and small helpers. */
import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { useList } from "@/lib/queries";
import { label, todayIST } from "@/lib/format";
import { Badge } from "@/components/ui/ui";

export interface AccountBalance {
  id: string;
  business_id: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
  subtype: string;
  is_money: boolean;
  is_expense_category: boolean;
  founder_id: string | null;
  system_key: string | null;
  active: boolean;
  debit_paise: number;
  credit_paise: number;
  balance_paise: number;
}

export interface JournalLine {
  account: string;
  code: string;
  debit: number;
  credit: number;
  description: string;
}

export interface JournalRow {
  id: string;
  ref: string;
  effective_date: string;
  memo: string;
  source_type: string;
  source_id: string | null;
  reversal_of: string | null;
  reversed_by: string | null;
  posted_at: string;
  posted_by: string;
  amount_paise: number;
  lines: JournalLine[] | null;
}

export interface FounderCapital {
  founder_id: string;
  full_name: string;
  designation: string;
  ownership_bps: number;
  status: string;
  committed_capital_paise: number;
  received_paise: number;
}

export interface ProfitLoss {
  from: string;
  to: string;
  net_sales_paise: number;
  cogs_paise: number;
  gross_profit_paise: number;
  operating_expenses_paise: number;
  net_profit_paise: number;
  lines: { code: string; name: string; type: "revenue" | "expense"; amount_paise: number }[];
}

export interface BusinessSettings {
  business_id: string;
  reinvestment_start: string | null;
  reinvestment_months: number;
  spending_approval_threshold_paise: number | null;
  revenue_recognition: "dispatch" | "delivery";
}

/** Numbers from Postgres may arrive as strings or bigints; display maths uses this. */
export const n = (v: unknown) => Number(v ?? 0) || 0;

export function useAccounts() {
  return useList<AccountBalance>("v_account_balances", { order: [{ column: "code" }] });
}

export function useMoneyAccounts() {
  const q = useAccounts();
  return { ...q, data: q.data?.filter((a) => a.is_money && a.active) };
}

export function useSettings() {
  const q = useList<BusinessSettings>("business_settings", { limit: 1 });
  return { ...q, data: q.data?.[0] };
}

export function useFounderCapital() {
  return useList<FounderCapital>("v_founder_capital", { order: [{ column: "full_name" }] });
}

export const NO_FINANCE_REASON = "Only founders with finance permission can post money entries. You can still see everything.";

/** One short line explaining why actions are disabled. */
export function PermissionNote({ children = NO_FINANCE_REASON }: { children?: ReactNode }) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-lg bg-line/50 px-3 py-2 text-[13px] text-muted">
      <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** Plain-language names for journal sources. */
const SOURCE_LABELS: Record<string, string> = {
  capital: "Capital received",
  expense: "Expense",
  reimbursement: "Founder reimbursed",
  transfer: "Transfer between accounts",
  manual: "Manual entry",
  reversal: "Reversal",
  order: "Order",
  order_dispatch: "Order dispatched",
  order_payment: "Customer payment",
  order_refund: "Customer refund",
  shipment: "Shipment",
  return: "Return",
  goods_receipt: "Goods received",
  supplier_payment: "Supplier payment",
  production_job: "Production",
  stock_adjustment: "Stock adjustment",
  write_off: "Write-off",
};
export const SOURCE_TYPES = Object.keys(SOURCE_LABELS);
export const sourceLabel = (s: string) => SOURCE_LABELS[s] ?? label(s);

export const TYPE_LABELS: Record<AccountBalance["type"], string> = {
  asset: "What we have (assets)",
  liability: "What we owe (liabilities)",
  equity: "Founders' stake (equity)",
  revenue: "Income (revenue)",
  expense: "Costs (expenses)",
};

// ── Dates ──────────────────────────────────────────────────────────────────
const pad = (x: number) => String(x).padStart(2, "0");

function lastDayOfMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Calendar month containing today (offset -1 = last month). `to` is capped at today for the current month. */
export function monthRange(offset = 0) {
  const today = todayIST();
  let [y, m] = today.split("-").map(Number);
  m += offset;
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  const from = `${y}-${pad(m)}-01`;
  const end = `${y}-${pad(m)}-${pad(lastDayOfMonth(y, m))}`;
  return { from, to: offset === 0 ? today : end };
}

export function yearRange() {
  const today = todayIST();
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

/** YYYY-MM-DD plus n calendar months (clamped to month end). */
export function addMonthsISO(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, lastDayOfMonth(ny, nm)))}`;
}

export function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(toIso + "T00:00:00Z") - Date.parse(fromIso + "T00:00:00Z")) / 86400000);
}

/** Small inline status shown as text plus a dot (never colour alone). */
export function Dot({ tone, className = "" }: { tone: "good" | "bad" | "warn" | "neutral"; className?: string }) {
  const c = { good: "bg-good", bad: "bg-bad", warn: "bg-warn", neutral: "bg-subtle" }[tone];
  return <span className={`inline-block size-2 shrink-0 rounded-full ${c} ${className}`} aria-hidden />;
}

export function EntryBadges({ row }: { row: Pick<JournalRow, "reversal_of" | "reversed_by"> }) {
  return (
    <>
      {row.reversed_by && <Badge tone="warn">Reversed</Badge>}
      {row.reversal_of && <Badge tone="neutral">Reversal</Badge>}
    </>
  );
}
