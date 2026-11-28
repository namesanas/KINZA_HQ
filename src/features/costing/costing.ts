/**
 * Costing scenario helpers. The client-side formula mirrors
 * public.estimate_contribution exactly, for live feedback only; when a
 * scenario is saved the database recomputes the result and stores it.
 */
import { rupeesInput, toPaise } from "@/lib/format";

/** Stored inputs: paise, except *_bps (percent × 100). */
export interface CostInputs {
  selling_price: number;
  garment_cost: number;
  printing: number;
  packaging: number;
  shipping: number;
  channel_fee_bps: number;
  channel_fee_fixed: number;
  marketing: number;
  return_allowance_bps: number;
}

export interface CostResult {
  selling_price: number;
  channel_fees: number;
  return_allowance: number;
  direct_costs: number;
  contribution: number;
  margin_bps: number | null;
  break_even_units_for_100k: number | null;
}

export interface CostEstimate {
  id: string;
  name: string;
  product_id: string | null;
  design_id: string | null;
  inputs: CostInputs;
  result: CostResult;
  created_at: string;
  updated_at: string;
}

export interface CostingDefaults {
  selling_price: number | null;
  finished_unit_cost: number | null;
  blank_unit_cost: number | null;
  packaging_unit_cost: number | null;
  last_printing_per_unit: number | null;
}

/** Form values as typed (rupees and percents). */
export type CostForm = {
  selling_price: string;
  garment_cost: string;
  printing: string;
  packaging: string;
  shipping: string;
  channel_fee_pct: string;
  channel_fee_fixed: string;
  marketing: string;
  return_pct: string;
};

export const EMPTY_FORM: CostForm = {
  selling_price: "",
  garment_cost: "",
  printing: "",
  packaging: "",
  shipping: "",
  channel_fee_pct: "",
  channel_fee_fixed: "",
  marketing: "",
  return_pct: "",
};

export const MONEY_FIELDS = ["selling_price", "garment_cost", "printing", "packaging", "shipping", "channel_fee_fixed", "marketing"] as const;

/** "2.5" → 250 bps. Blank = 0. NaN when invalid or over 100%. */
export function toBps(s: string): number {
  const t = s.replace(/[%\s]/g, "");
  if (!t) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const v = Math.round(Number(t) * 100);
  return v > 10000 ? NaN : v;
}

export function bpsInput(bps: number | null | undefined) {
  if (!bps) return "";
  return String(Number(bps) / 100);
}

/** Blank money = 0 for planning. NaN when invalid. */
export function moneyOrZero(s: string) {
  return s.trim() === "" ? 0 : toPaise(s);
}

export function formToInputs(f: CostForm): CostInputs | null {
  const i: CostInputs = {
    selling_price: moneyOrZero(f.selling_price),
    garment_cost: moneyOrZero(f.garment_cost),
    printing: moneyOrZero(f.printing),
    packaging: moneyOrZero(f.packaging),
    shipping: moneyOrZero(f.shipping),
    channel_fee_bps: toBps(f.channel_fee_pct),
    channel_fee_fixed: moneyOrZero(f.channel_fee_fixed),
    marketing: moneyOrZero(f.marketing),
    return_allowance_bps: toBps(f.return_pct),
  };
  return Object.values(i).every(Number.isFinite) ? i : null;
}

export function inputsToForm(i: Partial<CostInputs>): CostForm {
  const m = (v: number | undefined) => (v ? rupeesInput(v) : "");
  return {
    selling_price: m(i.selling_price),
    garment_cost: m(i.garment_cost),
    printing: m(i.printing),
    packaging: m(i.packaging),
    shipping: m(i.shipping),
    channel_fee_pct: bpsInput(i.channel_fee_bps),
    channel_fee_fixed: m(i.channel_fee_fixed),
    marketing: m(i.marketing),
    return_pct: bpsInput(i.return_allowance_bps),
  };
}

/** Postgres round() on numeric rounds half away from zero. */
const pgRound = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export function estimate(i: CostInputs): CostResult {
  const price = i.selling_price;
  const fee = pgRound((price * i.channel_fee_bps) / 10000) + i.channel_fee_fixed;
  const ret = pgRound((price * i.return_allowance_bps) / 10000);
  const costs = i.garment_cost + i.printing + i.packaging + i.shipping + i.marketing;
  const contribution = price - costs - fee - ret;
  return {
    selling_price: price,
    channel_fees: fee,
    return_allowance: ret,
    direct_costs: costs,
    contribution,
    margin_bps: price > 0 ? pgRound((contribution * 10000) / price) : null,
    break_even_units_for_100k: contribution > 0 ? Math.ceil(10000000 / contribution) : null,
  };
}

export function marginText(bps: number | null | undefined) {
  if (bps === null || bps === undefined) return "—";
  return `${(Number(bps) / 100).toFixed(1)}%`;
}
