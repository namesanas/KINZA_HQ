/**
 * Proposal domain helpers shared by the proposal screens and Business settings:
 * types, governance setting metadata, and "change X from A to B" sentences.
 */
import { date, money, percent, label } from "@/lib/format";
import type { Capability } from "@/lib/session";

export interface BusinessSettings {
  business_id: string;
  reinvestment_start: string | null;
  reinvestment_months: number;
  ordinary_approvals_required: number;
  major_approvals_required: number;
  major_proposal_types: string[];
  vote_change_allowed: boolean;
  default_vote_days: number;
  spending_approval_threshold_paise: number | null;
  inventory_cost_method: string;
  revenue_recognition: string;
  production_wastage_policy: string;
  order_ref_prefix: string;
  reservation_expiry_hours: number | null;
  low_stock_default: number;
  sku_format_note: string;
  operations_coordinator_founder_id: string | null;
  operations_coordinator_from: string | null;
  operations_coordinator_to: string | null;
  updated_at: string;
}

export interface Founder {
  id: string;
  full_name: string;
  designation: string;
  ownership_bps: number;
  committed_capital_paise: number;
  status: "active" | "departed";
}

export interface Member {
  id: string;
  user_id: string;
  founder_id: string | null;
  capabilities: Capability[];
  active: boolean;
  full_name: string | null;
  designation: string | null;
  display_name: string | null;
  email: string | null;
  created_at: string;
  revoked_at: string | null;
}

export interface Proposal {
  id: string;
  ref: string;
  type: ProposalType;
  title: string;
  description: string;
  amount_paise: number | null;
  linked_type: string | null;
  linked_id: string | null;
  payload: Record<string, unknown>;
  version: number;
  supersedes: string | null;
  rule: "ordinary" | "major" | null;
  required_approvals: number | null;
  eligible_founders: string[] | null;
  status: string;
  effective_status: string;
  deadline: string | null;
  opened_at: string | null;
  decided_at: string | null;
  applied_at: string | null;
  applied_by: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  approvals: number;
  rejections: number;
  abstentions: number;
  my_vote: string | null;
}

export const PROPOSAL_TYPES = [
  "purchase",
  "budget",
  "expense",
  "major_commitment",
  "product_launch",
  "policy",
  "team",
  "ownership",
  "capital",
  "other",
] as const;
export type ProposalType = (typeof PROPOSAL_TYPES)[number];

export const TYPE_LABEL: Record<ProposalType, string> = {
  purchase: "Purchase",
  budget: "Budget",
  expense: "Expense",
  major_commitment: "Major commitment",
  product_launch: "Product launch",
  policy: "Policy (business settings)",
  team: "Team access",
  ownership: "Ownership",
  capital: "Capital commitment",
  other: "Other",
};

export const TYPE_HINT: Record<ProposalType, string> = {
  purchase: "A purchase above the spending limit. Link it from the purchase order once it passes.",
  budget: "A spending budget for a drop, campaign or period.",
  expense: "An expense above the spending limit.",
  major_commitment: "A large or long-term commitment (lease, big contract, loan).",
  product_launch: "Launching a product or drop.",
  policy: "Changes one or more founder decisions in Business settings. Applied exactly as written once it passes.",
  team: "Changes what a member can do in HQ, or removes their access.",
  ownership: "Changes ownership percentages. They must total exactly 100%.",
  capital: "Changes how much capital each founder has committed. Never changes ownership.",
  other: "Any other decision you want on record.",
};

export const AMOUNT_TYPES: ProposalType[] = ["purchase", "budget", "expense", "major_commitment"];
export const PAYLOAD_TYPES: ProposalType[] = ["policy", "team", "ownership", "capital"];

export const CAPABILITIES: { value: Capability; label: string; hint: string }[] = [
  { value: "operations", label: "Operations", hint: "Stock, fulfilment, production and tasks" },
  { value: "expense.submit", label: "Submit expenses", hint: "Expense and reimbursement requests" },
  { value: "proposals", label: "Proposals", hint: "Create proposals and vote" },
  { value: "finance.post", label: "Finance", hint: "Post and reconcile money" },
  { value: "purchasing.manage", label: "Purchasing", hint: "Suppliers, purchase orders, receiving" },
  { value: "catalog.manage", label: "Catalogue", hint: "Products, variants and designs" },
  { value: "sales.manage", label: "Sales", hint: "Customers and orders" },
  { value: "content.manage", label: "Content", hint: "Content workspace" },
  { value: "settings.manage", label: "Operational settings", hint: "Order prefix, stock defaults, coordinator" },
];
export const capLabel = (c: string) => CAPABILITIES.find((x) => x.value === c)?.label ?? label(c);

// ── Governance settings (change only through a passed policy proposal) ──────
export type FieldKind = "date" | "int" | "money" | "bool" | "enum" | "types";
export interface GovField {
  key: keyof BusinessSettings & string;
  label: string;
  kind: FieldKind;
  explain: string;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  nullable?: boolean;
}

export const GOV_FIELDS: GovField[] = [
  { key: "reinvestment_start", label: "Reinvestment start date", kind: "date", nullable: true, explain: "The reinvestment window (profits stay in the business) starts on this date." },
  { key: "reinvestment_months", label: "Reinvestment months", kind: "int", min: 0, max: 120, explain: "How many months profits are reinvested before any distribution is discussed." },
  { key: "spending_approval_threshold_paise", label: "Spending approval limit", kind: "money", nullable: true, explain: "Purchases and expenses above this amount need a passed founder proposal." },
  { key: "ordinary_approvals_required", label: "Approvals for ordinary decisions", kind: "int", min: 1, max: 50, explain: "Approvals an ordinary proposal needs to pass (capped at the number of active founders)." },
  { key: "major_approvals_required", label: "Approvals for major decisions", kind: "int", min: 1, max: 50, explain: "Approvals a major proposal needs to pass (capped at the number of active founders)." },
  { key: "major_proposal_types", label: "Major proposal types", kind: "types", explain: "Proposal types that count as major decisions." },
  { key: "vote_change_allowed", label: "Votes can be changed", kind: "bool", explain: "Whether a founder can change their vote while voting is still open." },
  { key: "default_vote_days", label: "Default voting period", kind: "int", min: 1, max: 90, explain: "Days a proposal stays open when no deadline is set." },
  {
    key: "revenue_recognition", label: "Revenue recognised on", kind: "enum",
    options: [{ value: "dispatch", label: "Dispatch" }, { value: "delivery", label: "Delivery" }],
    explain: "When a sale counts as revenue. Confirm with your accountant.",
  },
  {
    key: "production_wastage_policy", label: "Production wastage", kind: "enum",
    options: [{ value: "absorb", label: "Absorb into good units' cost" }, { value: "expense", label: "Expense separately" }],
    explain: "How the cost of rejected print-run pieces is treated.",
  },
  {
    key: "inventory_cost_method", label: "Inventory cost method", kind: "enum",
    options: [{ value: "weighted_average", label: "Weighted average" }],
    explain: "How stock is valued. Weighted average is the only method supported today.",
  },
];
export const govField = (k: string) => GOV_FIELDS.find((f) => f.key === k);

/** Plain text for a setting value. */
export function formatSetting(key: string, v: unknown): string {
  const f = govField(key);
  if (v === null || v === undefined || v === "") return "Not decided yet";
  if (!f) return String(v);
  switch (f.kind) {
    case "date":
      return date(v as string | Date);
    case "money":
      return money(Number(v));
    case "bool":
      return v ? "Yes" : "No";
    case "int":
      return key === "default_vote_days" ? `${v} days` : key === "reinvestment_months" ? `${v} months` : String(v);
    case "enum":
      return f.options?.find((o) => o.value === v)?.label ?? label(String(v));
    case "types":
      return (v as string[]).length ? (v as string[]).map((t) => TYPE_LABEL[t as ProposalType]?.replace(/ \(.*\)$/, "") ?? label(t)).join(", ") : "None";
  }
}

export interface Change {
  what: string;
  from: string;
  to: string;
}

/** Human list of what applying a proposal's payload changes, using current records as "from". */
export function describeChanges(
  p: Pick<Proposal, "type" | "payload">,
  ctx: { settings?: BusinessSettings; founders?: Founder[]; members?: Member[] },
): Change[] {
  const payload = (p.payload ?? {}) as Record<string, any>;
  const founderName = (id: string) => ctx.founders?.find((f) => f.id === id)?.full_name ?? "Unknown founder";
  if (p.type === "policy") {
    return Object.keys(payload).map((k) => ({
      what: govField(k)?.label ?? label(k),
      from: ctx.settings ? formatSetting(k, (ctx.settings as any)[k]) : "…",
      to: formatSetting(k, payload[k]),
    }));
  }
  if (p.type === "team") {
    const m = ctx.members?.find((x) => x.id === payload.membership_id);
    const who = m ? memberName(m) : "Unknown member";
    const out: Change[] = [];
    if (Array.isArray(payload.capabilities)) {
      out.push({
        what: `${who}: permissions`,
        from: m ? m.capabilities.map(capLabel).join(", ") || "None" : "…",
        to: (payload.capabilities as string[]).map(capLabel).join(", ") || "None",
      });
    }
    if (typeof payload.active === "boolean") {
      out.push({ what: `${who}: access`, from: m ? (m.active ? "Active" : "Removed") : "…", to: payload.active ? "Active" : "Removed" });
    }
    return out;
  }
  if (p.type === "ownership") {
    return Object.entries(payload).map(([id, bps]) => {
      const f = ctx.founders?.find((x) => x.id === id);
      return { what: `${founderName(id)}: ownership`, from: f ? percent(f.ownership_bps) : "…", to: percent(Number(bps)) };
    });
  }
  if (p.type === "capital") {
    return Object.entries(payload).map(([id, paise]) => {
      const f = ctx.founders?.find((x) => x.id === id);
      return { what: `${founderName(id)}: committed capital`, from: f ? money(f.committed_capital_paise) : "…", to: money(Number(paise)) };
    });
  }
  return [];
}

export const memberName = (m: Pick<Member, "full_name" | "display_name" | "email">) => m.full_name ?? m.display_name ?? m.email ?? "Unnamed member";

export const DECIDED = ["passed", "rejected", "expired", "withdrawn"];

/** Deadline as end of the chosen day in India. */
export const deadlineFromDate = (d: string) => (d ? `${d}T23:59:59+05:30` : null);

export const VOTE_LABEL: Record<string, string> = { approve: "Approved", reject: "Rejected", abstain: "Abstained" };
