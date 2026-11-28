/** Row shapes and small domain helpers for the order screens. */

export interface ShipTo {
  name?: string;
  phone?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

export interface OrderRow {
  id: string;
  ref: string;
  channel_id: string;
  channel_code: string;
  channel_name: string;
  external_ref: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  order_status: string;
  payment_status: string;
  fulfilment_status: string;
  payment_method: string;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number;
  tax_paise: number;
  total_paise: number;
  paid_paise: number;
  refunded_paise: number;
  balance_due_paise: number;
  ship_to: ShipTo | null;
  notes: string;
  packing_checklist: Record<string, unknown> | null;
  cancel_reason: string | null;
  item_count: number;
  items_summary: string | null;
  courier: string | null;
  awb: string | null;
  tracking_url: string | null;
  created_at: string;
  confirmed_at: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
}

export interface OrderLineRow {
  id: string;
  order_id: string;
  variant_id: string;
  stock_item_id: string;
  sku_snapshot: string;
  title_snapshot: string;
  qty: number;
  unit_price_paise: number;
  line_total_paise: number;
  unit_cost_paise: number | null;
  dispatched_qty: number;
  returned_qty: number;
  reservation_state: string;
}

export interface StockRow {
  id: string;
  sku: string;
  name: string;
  kind: string;
  active: boolean;
  variant_id: string | null;
  product_id: string | null;
  product_title: string | null;
  size: string | null;
  colour: string | null;
  price_paise: number | null;
  reorder_point: number | null;
  on_hand: number;
  reserved: number;
  available: number;
  quarantined: number;
}

export interface MoneyAccount {
  id: string;
  name: string;
  code: string;
  is_money: boolean;
  active: boolean;
  balance_paise: number;
}

export const PAYMENT_METHODS = [
  ["upi", "UPI"],
  ["cod", "Cash on delivery"],
  ["cash", "Cash"],
  ["bank", "Bank transfer"],
  ["marketplace", "Marketplace settlement"],
  ["other", "Other"],
] as const;

export function methodLabel(m: string | null | undefined) {
  return PAYMENT_METHODS.find(([k]) => k === m)?.[1] ?? m ?? "—";
}

export type OrderView = "all" | "draft" | "to_ship" | "open" | "unpaid" | "done" | "cancelled";

export const ORDER_VIEWS: { value: OrderView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "To confirm" },
  { value: "to_ship", label: "To ship" },
  { value: "open", label: "Open" },
  { value: "unpaid", label: "Unpaid" },
  { value: "done", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];

export function matchesView(o: Pick<OrderRow, "order_status" | "fulfilment_status" | "payment_status">, v: OrderView) {
  switch (v) {
    case "all":
      return true;
    case "draft":
      return o.order_status === "draft";
    case "to_ship":
      return o.order_status === "confirmed" && ["allocated", "picking", "qc", "packed"].includes(o.fulfilment_status);
    case "open":
      return o.order_status === "confirmed" && !["delivered", "returned"].includes(o.fulfilment_status);
    case "unpaid":
      return o.order_status === "confirmed" && ["unpaid", "partial"].includes(o.payment_status);
    case "done":
      return o.fulfilment_status === "delivered";
    case "cancelled":
      return o.order_status === "cancelled";
  }
}

export function formatAddress(a: ShipTo | null | undefined) {
  if (!a) return "";
  return [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(", "), a.pincode].filter((s) => s && String(s).trim()).join("\n");
}

export const DISPATCHED_STATES = ["dispatched", "delivered", "failed_delivery", "returned"];
