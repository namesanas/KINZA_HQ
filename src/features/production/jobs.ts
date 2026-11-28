export interface JobInput {
  stock_item_id: string;
  sku: string;
  issued: number;
  returned: number;
  consumed: number;
}

export interface Job {
  id: string;
  ref: string;
  title: string;
  design_ref: string;
  design_version_id?: string | null;
  output_item_id: string;
  output_sku: string;
  output_name: string;
  vendor_supplier_id: string | null;
  vendor_name: string | null;
  method: string;
  owner_founder_id: string | null;
  owner_name: string | null;
  wip_location_id: string;
  wip_location_name: string;
  planned_qty: number;
  status: "draft" | "materials_issued" | "qc" | "completed" | "cancelled";
  good_qty: number | null;
  rejected_qty: number | null;
  qc_checklist: Record<string, unknown> | null;
  notes: string;
  completion_note: string;
  created_at: string;
  completed_at: string | null;
  extra_costs_paise: number;
  materials_value_paise: number;
  inputs: JobInput[] | null;
}

export const METHODS: { value: string; label: string }[] = [
  { value: "dtf", label: "DTF" },
  { value: "screen", label: "Screen print" },
  { value: "dtg", label: "DTG" },
  { value: "embroidery", label: "Embroidery" },
  { value: "heat_transfer", label: "Heat transfer" },
  { value: "other", label: "Other" },
];
export const methodLabel = (m: string) => METHODS.find((x) => x.value === m)?.label ?? m;

export const ACTIVE_STATUSES = ["draft", "materials_issued", "qc"];

/** QC checklist stored in production_jobs.qc_checklist. */
export const QC_CHECKS: { key: string; label: string; hint: string }[] = [
  { key: "fabric_fit", label: "Fabric and fit checked", hint: "GSM, feel, size measurements match the spec" },
  { key: "print_alignment", label: "Print alignment checked", hint: "Placement, centring and size are right" },
  { key: "durability_sample", label: "Durability sample tested", hint: "Wash / stretch test on at least one piece" },
  { key: "packing_approved", label: "Packing approved", hint: "Folded, tagged and bagged to standard" },
];
