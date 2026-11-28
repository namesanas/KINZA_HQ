/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** Our import fields and the header names we recognise for each. */
export const FIELDS: { key: string; label: string; aliases: string[]; money?: boolean; required?: boolean }[] = [
  { key: "external_ref", label: "Order reference", aliases: ["external_ref", "order id", "order_id", "order number", "order no", "order ref", "suborder id"], required: true },
  { key: "sku", label: "SKU", aliases: ["sku", "seller sku", "sku id", "product sku"] },
  { key: "listing_id", label: "Listing ID", aliases: ["listing_id", "listing id", "asin", "fsn", "product id", "item id"] },
  { key: "qty", label: "Quantity", aliases: ["qty", "quantity", "units"], required: true },
  { key: "unit_price_paise", label: "Unit price (₹)", aliases: ["unit_price", "unit price", "price", "selling price", "item price"], money: true },
  { key: "customer_name", label: "Customer name", aliases: ["customer_name", "customer", "name", "buyer name", "ship to name"] },
  { key: "phone", label: "Phone", aliases: ["phone", "mobile", "phone number", "contact"] },
  { key: "email", label: "Email", aliases: ["email", "e-mail"] },
  { key: "address_line1", label: "Address", aliases: ["address", "address_line1", "address line 1", "shipping address"] },
  { key: "city", label: "City", aliases: ["city", "town"] },
  { key: "state", label: "State", aliases: ["state", "province"] },
  { key: "pincode", label: "PIN code", aliases: ["pincode", "pin", "pin code", "postal code", "zip"] },
  { key: "shipping_paise", label: "Shipping charged (₹)", aliases: ["shipping", "shipping charge", "shipping_fee", "delivery charge"], money: true },
  { key: "discount_paise", label: "Discount (₹)", aliases: ["discount", "discount amount"], money: true },
  { key: "payment_method", label: "Payment method", aliases: ["payment_method", "payment method", "payment mode", "payment"] },
  { key: "notes", label: "Notes", aliases: ["notes", "note", "remarks"] },
];

export function guessMapping(headers: string[]): Record<string, number> {
  const norm = (h: string) => h.toLowerCase().replace(/[_\s]+/g, " ").trim();
  const map: Record<string, number> = {};
  FIELDS.forEach((f) => {
    const i = headers.findIndex((h) => f.aliases.map(norm).includes(norm(h)));
    if (i >= 0) map[f.key] = i;
  });
  return map;
}

/** "1,199.50" → 119950; returns undefined for blank, NaN for junk. */
function moneyToPaise(v: string): number | undefined {
  const s = v.replace(/[₹,\s]/g, "");
  if (!s) return undefined;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}

export function toImportRows(rows: string[][], map: Record<string, number>) {
  const problems: string[] = [];
  const out = rows.map((r, idx) => {
    const o: Record<string, unknown> = {};
    for (const f of FIELDS) {
      const i = map[f.key];
      if (i === undefined || i < 0) continue;
      const raw = (r[i] ?? "").trim();
      if (!raw) continue;
      if (f.money) {
        const p = moneyToPaise(raw);
        if (Number.isNaN(p)) problems.push(`Row ${idx + 1}: "${raw}" isn't an amount (${f.label}).`);
        else if (p !== undefined) o[f.key] = p;
      } else if (f.key === "qty") {
        o.qty = Number(raw);
      } else if (f.key === "payment_method") {
        const m = raw.toLowerCase();
        o.payment_method = m.includes("cod") || m.includes("cash on") ? "cod" : m.includes("upi") ? "upi" : "marketplace";
      } else o[f.key] = raw;
    }
    return o;
  });
  return { rows: out, problems };
}

export const TEMPLATE = "order_id,sku,quantity,unit_price,customer_name,phone,address,city,state,pincode,shipping,payment_method\nMKT-1001,KN-D001-BLK-L,1,1199,Asha,9000000000,12 MG Road,Pune,Maharashtra,411001,0,prepaid\n";
