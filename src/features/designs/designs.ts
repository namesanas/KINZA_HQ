/** Design pipeline types and helpers (contracts: supabase/migrations/20261129000100_phase2_designs_costing.sql). */
import { useList } from "@/lib/queries";

export type Stage =
  | "idea"
  | "researching"
  | "designing"
  | "sample_requested"
  | "sample_review"
  | "approved"
  | "ready_to_launch"
  | "launched"
  | "archived"
  | "rejected"
  | "cancelled";

export const PIPELINE: { key: Stage; label: string; short: string }[] = [
  { key: "idea", label: "Idea", short: "Idea" },
  { key: "researching", label: "Researching", short: "Research" },
  { key: "designing", label: "Designing", short: "Design" },
  { key: "sample_requested", label: "Sample requested", short: "Sample req." },
  { key: "sample_review", label: "Sample review", short: "Review" },
  { key: "approved", label: "Approved", short: "Approved" },
  { key: "ready_to_launch", label: "Ready to launch", short: "Ready" },
  { key: "launched", label: "Launched", short: "Launched" },
];

export const CLOSED: Stage[] = ["archived", "rejected", "cancelled"];

const LABELS: Record<Stage, string> = {
  ...Object.fromEntries(PIPELINE.map((s) => [s.key, s.label])),
  archived: "Archived",
  rejected: "Rejected",
  cancelled: "Cancelled",
} as Record<Stage, string>;

export function stageLabel(s: string | null | undefined) {
  return (s && LABELS[s as Stage]) || "—";
}

export function stageIndex(s: Stage) {
  return PIPELINE.findIndex((p) => p.key === s);
}

export type Rights = "pending" | "clear" | "concern";
export const RIGHTS_LABEL: Record<Rights, string> = {
  pending: "Rights check pending",
  clear: "Rights clear",
  concern: "Rights concern",
};
export const RIGHTS_TONE: Record<Rights, "warn" | "good" | "bad"> = { pending: "warn", clear: "good", concern: "bad" };

export interface Design {
  id: string;
  business_id: string;
  code: string;
  title: string;
  stage: Stage;
  category: string;
  owner_founder_id: string | null;
  owner_name: string | null;
  target_audience: string;
  inspiration_links: string[] | null;
  rights_status: Rights;
  rights_note: string;
  rights_checked_by: string | null;
  rights_checked_at: string | null;
  proposed_launch: string | null;
  product_id: string | null;
  product_title: string | null;
  product_status: string | null;
  launch_proposal_id: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  latest_version: number | null;
  approved_version: number | null;
  units_sold: number | string;
  revenue_paise: number | string;
  cost_paise: number | string;
  units_returned: number | string;
}

export interface DesignVersion {
  id: string;
  design_id: string;
  version_no: number;
  artwork_ref: string;
  mockup_ref: string;
  notes: string;
  test_result: string;
  status: "draft" | "approved" | "superseded" | "rejected";
  approved_by: string | null;
  approved_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface DesignNote {
  id: number;
  design_id: string;
  author: string;
  body: string;
  created_at: string;
}

export interface Founder {
  id: string;
  full_name: string;
  status: string;
}

export interface Member {
  user_id: string;
  full_name: string | null;
  display_name: string | null;
}

export function useFounders() {
  return useList<Founder>("founders", { order: [{ column: "full_name" }] });
}

/** user id → name, for notes, rights checks and approvals (recorded as auth user ids). */
export function useMemberNames() {
  const q = useList<Member>("v_members", { columns: "user_id,full_name,display_name" });
  const map = new Map((q.data ?? []).map((m) => [m.user_id, m.full_name || m.display_name || "A founder"]));
  return (userId: string | null | undefined) => (userId ? map.get(userId) ?? "A founder" : "—");
}

export function parseLinks(text: string) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isUrl(s: string) {
  return /^https?:\/\/\S+$/i.test(s.trim());
}

export const VAULT_PREFIX = "vault:";
export function vaultId(ref: string) {
  return ref.startsWith(VAULT_PREFIX) ? ref.slice(VAULT_PREFIX.length) : null;
}

/** What needs to be true before moving to a stage (mirrors move_design_stage). */
export function gateProblems(d: Design, target: Stage, hasApproved: boolean): string[] {
  const out: string[] = [];
  if (target === "approved" || target === "ready_to_launch" || target === "launched") {
    if (!hasApproved) out.push("Approve an artwork version first.");
    if (d.rights_status !== "clear") out.push("Record the originality and rights check as clear.");
  }
  if ((target === "ready_to_launch" || target === "launched") && !d.product_id) out.push("Link the sellable product.");
  if (target === "launched" && d.product_id && d.product_status !== "active") out.push("Set the linked product to active.");
  return out;
}

/**
 * Next free D### code. Sent explicitly because the server's counter
 * (app.next_ref) doesn't skip codes that were typed by hand, so a blank code
 * can collide with an existing one.
 */
export function nextFreeCode(codes: string[]) {
  const max = codes.reduce((m, c) => {
    const x = /^D(\d+)$/.exec(c);
    return x ? Math.max(m, Number(x[1])) : m;
  }, 0);
  return `D${String(max + 1).padStart(3, "0")}`;
}
