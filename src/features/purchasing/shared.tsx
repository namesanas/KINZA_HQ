/** Purchasing reads, spending-limit copy and the proposal/account pickers. */
import { Link } from "react-router-dom";
import { useList } from "@/lib/queries";
import { money } from "@/lib/format";
import { SelectField } from "@/components/ui/ui";
import { Note } from "@/features/inventory/form-bits";
import { useSettings } from "@/features/inventory/stock";

export interface Supplier {
  id: string;
  name: string;
  kind: "garments" | "printing" | "packaging" | "services" | "other";
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  payment_terms: string | null;
  lead_time_days: number | null;
  min_order_qty: number | null;
  notes: string;
  active: boolean;
}

export interface PurchaseOrder {
  id: string;
  ref: string;
  supplier_id: string;
  supplier_name: string;
  status: string;
  expected_date: string | null;
  notes: string;
  proposal_id: string | null;
  total_paise: number;
  ordered_qty: number;
  received_qty: number;
  created_at: string;
}

export interface PoLine {
  id: string;
  purchase_order_id: string;
  stock_item_id: string | null;
  description: string;
  qty: number;
  unit_cost_paise: number;
  received_qty: number;
  sku: string | null;
  item_name: string | null;
}

export interface GoodsReceipt {
  id: string;
  ref: string;
  purchase_order_id: string | null;
  po_ref: string | null;
  supplier_id: string;
  supplier_name: string;
  received_date: string;
  value_paise: number;
  items_summary: string | null;
  notes: string;
  created_at: string;
}

export interface SupplierBill {
  id: string;
  ref: string;
  supplier_id: string;
  supplier_name: string;
  source_type: string;
  source_id: string | null;
  supplier_reference: string;
  bill_date: string;
  due_date: string | null;
  amount_paise: number;
  paid_paise: number;
  outstanding_paise: number;
  status: string;
  created_at: string;
}

export interface MoneyAccount {
  id: string;
  name: string;
  balance_paise: number;
  is_money: boolean;
  active: boolean;
}

export interface Proposal {
  id: string;
  ref: string;
  title: string;
  type: string;
  amount_paise: number | null;
  effective_status: string;
}

export const SUPPLIER_KINDS: { value: Supplier["kind"]; label: string }[] = [
  { value: "garments", label: "Garments / blanks" },
  { value: "printing", label: "Printing" },
  { value: "packaging", label: "Packaging" },
  { value: "services", label: "Services" },
  { value: "other", label: "Other" },
];

export function useSuppliers() {
  return useList<Supplier>("suppliers", { order: [{ column: "name" }] });
}

export function useMoneyAccounts() {
  return useList<MoneyAccount>("v_account_balances", { filters: [["is_money", "eq", true], ["active", "eq", true]], order: [{ column: "code" }] });
}

const SPEND_TYPES = ["purchase", "budget", "expense", "major_commitment"];
export function usePassedProposals() {
  return useList<Proposal>("v_proposals", { filters: [["effective_status", "eq", "passed"], ["type", "in", SPEND_TYPES]], order: [{ column: "created_at", ascending: false }] });
}

/** One line about the agreed spending limit, with what it means for this form. */
export function SpendingLimitNote({ amount, hasProposal }: { amount?: number; hasProposal?: boolean }) {
  const s = useSettings();
  if (!s.data) return null;
  const t = s.data.spending_approval_threshold_paise;
  if (t === null || t === undefined) {
    return <Note>No spending limit agreed yet, so no founder approval is required. You can still link a passed proposal.</Note>;
  }
  const over = amount !== undefined && amount > Number(t);
  return (
    <Note tone={over && !hasProposal ? "warn" : "info"}>
      Spending limit: {money(t)}. Anything above it needs a passed purchase or budget proposal.
      {over && !hasProposal && (
        <>
          {" "}
          This one is above the limit, so link a proposal or{" "}
          <Link to="/app/proposals?action=new" className="font-medium underline">
            start one
          </Link>
          .
        </>
      )}
    </Note>
  );
}

export function ProposalSelect(props: React.ComponentProps<"select"> & { hint?: string }) {
  const q = usePassedProposals();
  const { hint, ...rest } = props;
  return (
    <SelectField label="Approval (passed proposal)" optional hint={hint ?? (q.data && !q.data.length ? "No passed spending proposals yet." : undefined)} {...rest}>
      <option value="">None</option>
      {(q.data ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {`${p.ref} · ${p.title}${p.amount_paise !== null ? ` · up to ${money(p.amount_paise)}` : ""}`}
        </option>
      ))}
    </SelectField>
  );
}

export function AccountSelect({ label = "Paid from", ...rest }: React.ComponentProps<"select"> & { label?: string; error?: string }) {
  const q = useMoneyAccounts();
  return (
    <SelectField label={label} {...rest}>
      <option value="">Choose an account…</option>
      {(q.data ?? []).map((a) => (
        <option key={a.id} value={a.id}>
          {`${a.name} · balance ${money(a.balance_paise)}`}
        </option>
      ))}
    </SelectField>
  );
}
