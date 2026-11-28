export interface Product {
  id: string;
  title: string;
  collection: string;
  category: string;
  description: string;
  care: string;
  fabric: string;
  gsm: number | null;
  design_ref: string;
  status: "draft" | "active" | "archived";
  created_at: string;
  updated_at: string;
}

export const CATEGORIES = [
  ["essentials", "Essentials"],
  ["trend_drop", "Trend drop"],
  ["signature", "Signature"],
] as const;

export const STANDARD_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];

export const SKU_PREFIX = /^[A-Z0-9][A-Z0-9-]{1,30}$/;
export const SKU = /^[A-Z0-9][A-Z0-9-]{1,60}$/;

/** PREFIX-CODE-SIZE, exactly as create_product builds it. */
export function skuFor(prefix: string, code: string, size: string) {
  return `${prefix.trim().toUpperCase()}-${code.trim().toUpperCase()}-${size.trim().toUpperCase()}`;
}
