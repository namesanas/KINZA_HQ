/** Types and read hooks for stock, shared by inventory, purchasing and production screens. */
import { useEffect, useRef } from "react";
import { useForm, type DefaultValues, type FieldValues } from "react-hook-form";
import { useList } from "@/lib/queries";
import { label } from "@/lib/format";

export type StockKind = "blank" | "packaging" | "finished" | "other";
export type StockState = "stock" | "wip" | "quarantine";

export interface StockRow {
  id: string;
  sku: string;
  name: string;
  kind: StockKind;
  unit: string;
  active: boolean;
  variant_id: string | null;
  product_id: string | null;
  product_title: string | null;
  size: string | null;
  colour: string | null;
  reorder_point: number;
  on_hand: number;
  reserved: number;
  available: number;
  in_production: number;
  quarantined: number;
  incoming: number;
  value_paise: number;
  avg_unit_cost_paise: number | null;
  low_stock: boolean;
}

export interface StockLocation {
  id: string;
  name: string;
  kind: "internal" | "vendor" | "transit";
  supplier_id: string | null;
  is_default: boolean;
  active: boolean;
}

export interface StockBalance {
  item_id: string;
  location_id: string;
  state: StockState;
  on_hand: number;
  value_paise: number;
}

export interface BusinessSettings {
  business_id: string;
  spending_approval_threshold_paise: number | null;
  production_wastage_policy: "absorb" | "expense";
  low_stock_default: number;
  sku_format_note: string;
}

export const STATES: { value: StockState; label: string; hint: string }[] = [
  { value: "stock", label: "In stock", hint: "Usable or sellable" },
  { value: "wip", label: "In production", hint: "Issued to printing" },
  { value: "quarantine", label: "Quarantine", hint: "Damaged, rejected or returned, awaiting a decision" },
];

export const stateLabel = (s: string) => STATES.find((x) => x.value === s)?.label ?? label(s);

export const KIND_LABEL: Record<string, string> = { blank: "Blank", packaging: "Packaging", finished: "Finished", other: "Other" };

export function useStockItems() {
  return useList<StockRow>("v_stock_overview", { order: [{ column: "sku" }] });
}

export function useLocations() {
  return useList<StockLocation>("stock_locations", { order: [{ column: "name" }] });
}

export function useSettings() {
  const q = useList<BusinessSettings>("business_settings", { limit: 1 });
  return { ...q, data: q.data?.[0] };
}

export function defaultLocationId(locs: StockLocation[] | undefined) {
  return locs?.find((l) => l.is_default)?.id ?? locs?.[0]?.id ?? "";
}

/** Num helper: view columns can come back as strings (bigint). */
export const n = (v: unknown) => Number(v ?? 0);

/**
 * A react-hook-form instance for a sheet: the form resets to `defaults` every
 * time the sheet opens, so a reopened sheet never shows stale values.
 */
export function useSheetForm<T extends FieldValues>(open: boolean, defaults: DefaultValues<T>) {
  const form = useForm<T>({ defaultValues: defaults });
  const latest = useRef(defaults);
  latest.current = defaults;
  const { reset } = form;
  useEffect(() => {
    if (open) reset(latest.current);
  }, [open, reset]);
  return form;
}

export const intRule = (opts: { min?: number; allowZero?: boolean; signed?: boolean; label?: string } = {}) => ({
  validate: (v: unknown) => {
    const s = String(v ?? "").trim();
    if (!/^-?\d+$/.test(s)) return `Enter a whole number${opts.label ? ` for ${opts.label}` : ""}.`;
    const x = Number(s);
    if (!opts.signed && x < 0) return "Can't be negative.";
    if (!opts.allowZero && x === 0) return "Can't be zero.";
    if (opts.min !== undefined && x < opts.min) return `At least ${opts.min}.`;
    return true;
  },
});
