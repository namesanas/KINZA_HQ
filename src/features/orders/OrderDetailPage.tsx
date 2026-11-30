import { DiscountCode } from "./DiscountCode";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { useList, useOne } from "@/lib/queries";
import { useSession, type Capability } from "@/lib/session";
import { date, dateTime, label, money, relative } from "@/lib/format";
import { Button, ButtonLink, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge } from "@/components/ui/ui";
import { describeActivity } from "@/features/activity/describe";
import { DISPATCHED_STATES, formatAddress, methodLabel, type OrderLineRow, type OrderRow, type StockRow } from "./types";
import {
  CancelSheet,
  ConfirmSheet,
  DeliveredSheet,
  DispatchSheet,
  FailedSheet,
  PackSheet,
  PaymentSheet,
  RefundSheet,
  ReturnSheet,
  useMoneyAccounts,
  type SheetKind,
} from "./OrderSheets";

interface Payment {
  id: string;
  kind: "receipt" | "refund";
  account_id: string;
  method: string;
  amount_paise: number;
  paid_date: string;
  reference: string;
  created_at: string;
}
interface Shipment {
  id: string;
  courier: string;
  awb: string;
  tracking_url: string;
  shipping_cost_paise: number;
  status: string;
  dispatched_at: string;
  delivered_at: string | null;
}
interface ReturnRow {
  id: string;
  ref: string;
  status: string;
  kind: string;
  created_at: string;
  lines: { order_line_id: string; qty: number }[] | null;
}
interface Activity {
  id: number;
  action: string;
  summary: Record<string, unknown> | null;
  created_at: string;
  actor_name: string;
}

interface Action {
  key: SheetKind | "edit";
  label: string;
  variant?: "primary" | "secondary" | "danger";
  need: Capability[];
  needLabel: string;
}

export default function OrderDetailPage() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const [sheet, setSheet] = useState<SheetKind | null>(null);

  const q = useOne<OrderRow>("v_orders", id);
  const lines = useList<OrderLineRow>("v_order_lines", { filters: [["order_id", "eq", id]], order: [{ column: "sku_snapshot" }] });
  const payments = useList<Payment>("payments", { filters: [["order_id", "eq", id]], order: [{ column: "created_at" }] });
  const shipments = useList<Shipment>("shipments", { filters: [["order_id", "eq", id]], order: [{ column: "dispatched_at", ascending: false }] });
  const returns = useList<ReturnRow>("v_returns", { filters: [["order_id", "eq", id]], order: [{ column: "created_at", ascending: false }] });
  const activity = useList<Activity>("v_activity", { filters: [["entity_type", "eq", "order"], ["entity_id", "eq", id]], order: [{ column: "created_at", ascending: false }] });
  const accounts = useMoneyAccounts();
  const settings = useList<{ revenue_recognition: string }>("business_settings", { columns: "revenue_recognition" });
  const itemIds = useMemo(() => [...new Set((lines.data ?? []).map((l) => l.stock_item_id))], [lines.data]);
  const stock = useList<StockRow>("v_stock_overview", { filters: [["id", "in", itemIds]] }, { enabled: itemIds.length > 0 });

  const o = q.data;
  const accountName = (aid: string) => accounts.data?.find((a) => a.id === aid)?.name ?? "Account";

  const returnable = useMemo(() => {
    const inReturns = new Map<string, number>();
    (returns.data ?? [])
      .filter((r) => r.status !== "rejected")
      .forEach((r) => (r.lines ?? []).forEach((l) => inReturns.set(l.order_line_id, (inReturns.get(l.order_line_id) ?? 0) + Number(l.qty))));
    return (lines.data ?? []).map((l) => ({ ...l, returnable: Math.max(Number(l.dispatched_qty) - (inReturns.get(l.id) ?? 0), 0) }));
  }, [returns.data, lines.data]);

  if (q.isLoading) return <LoadingRows rows={8} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!o) {
    return (
      <>
        <PageHeader title="Order not found" back="/app/orders" />
        <Card>
          <EmptyState title="This order doesn't exist or was removed" action={<ButtonLink to="/app/orders">All orders</ButtonLink>} />
        </Card>
      </>
    );
  }

  const fs = o.fulfilment_status;
  const confirmed = o.order_status === "confirmed";
  const netPaid = Number(o.paid_paise) - Number(o.refunded_paise);
  const shipped = DISPATCHED_STATES.includes(fs);

  // Actions valid for the current state.
  const actions: Action[] = [];
  if (o.order_status === "draft") {
    actions.push({ key: "confirm", label: "Confirm order", variant: "primary", need: ["sales.manage"], needLabel: "sales" });
    actions.push({ key: "edit", label: "Edit", need: ["sales.manage"], needLabel: "sales" });
  }
  if (confirmed && ["allocated", "picking", "qc"].includes(fs)) actions.push({ key: "pack", label: "Pack", variant: "secondary", need: ["operations"], needLabel: "operations" });
  if (confirmed && ["allocated", "picking", "qc", "packed"].includes(fs))
    actions.push({ key: "dispatch", label: "Dispatch", variant: fs === "packed" ? "primary" : "secondary", need: ["operations"], needLabel: "operations" });
  if (fs === "dispatched" || fs === "failed_delivery") actions.push({ key: "delivered", label: "Mark delivered", variant: "primary", need: ["operations"], needLabel: "operations" });
  if (fs === "dispatched") actions.push({ key: "failed", label: "Delivery failed", need: ["operations"], needLabel: "operations" });
  if (o.order_status !== "draft" && o.order_status !== "cancelled" && Number(o.balance_due_paise) > 0)
    actions.push({ key: "payment", label: "Record payment", variant: actions.some((a) => a.variant === "primary") ? "secondary" : "primary", need: ["finance.post", "sales.manage"], needLabel: "finance or sales" });
  if (netPaid > 0) actions.push({ key: "refund", label: "Refund", need: ["finance.post"], needLabel: "finance" });
  if (["dispatched", "delivered", "failed_delivery"].includes(fs) && returnable.some((l) => l.returnable > 0))
    actions.push({ key: "return", label: "Start return", need: ["sales.manage", "operations"], needLabel: "sales or operations" });
  if (o.order_status !== "cancelled" && !shipped) actions.push({ key: "cancel", label: "Cancel order", variant: "danger", need: ["sales.manage"], needLabel: "sales" });

  const allowed = (a: Action) => a.need.some((c) => can(c));
  const blocked = actions.filter((a) => !allowed(a));

  const close = () => setSheet(null);
  const shipment = shipments.data?.[0];

  return (
    <>
      <PageHeader
        back="/app/orders"
        title={o.ref}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={o.order_status} prefix="Order" />
            <StatusBadge status={o.payment_status} prefix="Payment" />
            <StatusBadge status={o.fulfilment_status} prefix="Fulfilment" />
            <span className="text-muted">
              {o.channel_name}
              {o.external_ref ? ` #${o.external_ref}` : ""} · {date(o.created_at)}
            </span>
          </span>
        }
        actions={actions.filter(allowed).map((a) =>
          a.key === "edit" ? (
            <ButtonLink key={a.key} to={`/app/orders/${o.id}/edit`}>
              Edit
            </ButtonLink>
          ) : (
            <Button key={a.key} variant={a.variant ?? "secondary"} onClick={() => setSheet(a.key as SheetKind)}>
              {a.label}
            </Button>
          ),
        )}
      />

      {blocked.length > 0 && (
        <p className="-mt-3 mb-5 text-[13px] text-muted">
          {blocked.map((a) => `${a.label} needs ${a.needLabel} permission`).join(" · ")}.
        </p>
      )}

      {o.order_status === "cancelled" && (
        <p className="mb-5 rounded-lg border border-line bg-paper px-4 py-3 text-sm">
          <span className="font-medium">Cancelled.</span> {o.cancel_reason || "No reason recorded."}
          {o.payment_status === "refund_pending" && <span className="text-bad"> {money(netPaid)} was received and still needs to be refunded.</span>}
        </p>
      )}

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card title="Items" padded={false}>
            {lines.isLoading ? (
              <LoadingRows rows={2} />
            ) : lines.error ? (
              <ErrorState error={lines.error} retry={() => void lines.refetch()} />
            ) : (
              <ul className="divide-y divide-line">
                {(lines.data ?? []).map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <Link to={`/app/inventory/${l.stock_item_id}`} className="font-medium hover:underline">
                        {l.sku_snapshot}
                      </Link>
                      <p className="text-muted">{l.title_snapshot}</p>
                      <p className="mt-0.5 text-[12px] text-subtle">
                        {lineStockNote(l)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular">
                      <p>
                        {l.qty} × {money(l.unit_price_paise)}
                      </p>
                      <p className="font-medium">{money(l.line_total_paise)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Totals">
            <dl className="space-y-1.5 text-sm">
              <TotalRow k="Subtotal" v={money(o.subtotal_paise)} />
              {Number(o.discount_paise) > 0 && <TotalRow k="Discount" v={`− ${money(o.discount_paise)}`} />}
              <TotalRow k="Shipping charged" v={money(o.shipping_paise)} />
              {Number(o.tax_paise) > 0 && <TotalRow k="Tax" v={money(o.tax_paise)} />}
              <TotalRow k="Total" v={money(o.total_paise)} strong />
              <TotalRow k="Paid" v={money(o.paid_paise)} />
              {Number(o.refunded_paise) > 0 && <TotalRow k="Refunded" v={`− ${money(o.refunded_paise)}`} />}
              <TotalRow k="Balance due" v={money(Math.max(Number(o.balance_due_paise), 0))} strong tone={Number(o.balance_due_paise) > 0 && o.order_status !== "cancelled" ? "warn" : undefined} />
            </dl>
            <p className="mt-3 text-[12px] text-subtle">Payment method: {methodLabel(o.payment_method)}</p>
            {o.order_status === "draft" && can("sales.manage") && <DiscountCode orderId={o.id} current={(o as any).discount_code ?? null} discountPaise={Number(o.discount_paise)} />}
            {o.order_status !== "draft" && (o as any).discount_code && <p className="mt-1 text-[12px] text-subtle">Discount code: {(o as any).discount_code}</p>}
          </Card>

          <Card title="Payments" padded={false}>
            {payments.isLoading ? (
              <LoadingRows rows={1} />
            ) : payments.error ? (
              <ErrorState error={payments.error} retry={() => void payments.refetch()} />
            ) : payments.data?.length ? (
              <ul className="divide-y divide-line">
                {payments.data.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{p.kind === "refund" ? "Refund paid" : "Payment received"}</p>
                      <p className="text-muted">
                        {date(p.paid_date)} · {methodLabel(p.method)} · {p.kind === "refund" ? "from" : "into"} {accountName(p.account_id)}
                      </p>
                      {p.reference && <p className="break-words text-[12px] text-subtle">Ref: {p.reference}</p>}
                    </div>
                    <p className={`shrink-0 tabular font-medium ${p.kind === "refund" ? "text-bad" : ""}`}>
                      {p.kind === "refund" ? "− " : ""}
                      {money(p.amount_paise)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No payments recorded"
                body={o.order_status === "draft" ? "Confirm the order first, then record what the customer paid." : "Record UPI, COD remittances or marketplace settlements as they arrive."}
              />
            )}
          </Card>

          <Card title="Timeline" padded={false}>
            {activity.isLoading ? (
              <LoadingRows rows={2} />
            ) : activity.data?.length ? (
              <ol className="divide-y divide-line">
                {activity.data.map((a) => (
                  <li key={a.id} className="px-5 py-3 text-sm">
                    <span className="font-medium">{a.actor_name}</span> <span className="text-muted">{describeActivity(a)}</span>
                    <time dateTime={a.created_at} className="block text-[12px] text-subtle" title={dateTime(a.created_at)}>
                      {dateTime(a.created_at)} · {relative(a.created_at)}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState title="No activity recorded yet" />
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card title="Customer & ship-to">
            <Details
              items={[
                [
                  "Customer",
                  o.customer_id ? (
                    <Link to={`/app/customers?id=${o.customer_id}`} className="underline-offset-2 hover:underline">
                      {o.customer_name}
                    </Link>
                  ) : (
                    "No customer"
                  ),
                ],
                ["Phone", o.customer_phone ? <a href={`tel:${o.customer_phone}`}>{o.customer_phone}</a> : "—"],
                ["Ship to", o.ship_to && (o.ship_to.name || o.ship_to.line1) ? <ShipTo o={o} /> : "No address"],
              ]}
            />
          </Card>

          <Card title="Shipment">
            {shipment ? (
              <Details
                items={[
                  ["Courier", shipment.courier || "—"],
                  ["AWB", shipment.awb ? <span className="tabular">{shipment.awb}</span> : "—"],
                  [
                    "Tracking",
                    /^https?:\/\//i.test(shipment.tracking_url) ? (
                      <a href={shipment.tracking_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline underline-offset-2">
                        Track parcel <ExternalLink className="size-3.5" aria-hidden />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    ) : (
                      "No link"
                    ),
                  ],
                  ["Status", label(shipment.status)],
                  ["Dispatched", dateTime(shipment.dispatched_at)],
                  ["Delivered", shipment.delivered_at ? dateTime(shipment.delivered_at) : "—"],
                  ["Courier charge", Number(shipment.shipping_cost_paise) ? money(shipment.shipping_cost_paise) : "—"],
                ]}
              />
            ) : (
              <p className="text-sm text-muted">
                {o.order_status === "cancelled" ? "Not shipped." : o.order_status === "draft" ? "Confirm the order to reserve stock, then pack and dispatch it." : "Not dispatched yet."}
              </p>
            )}
            {o.packing_checklist && Object.keys(o.packing_checklist).length > 0 && (
              <p className="mt-4 text-[13px] text-muted">
                Packing checklist: {Object.entries(o.packing_checklist).map(([k, v]) => `${label(k)} ${v ? "✓" : "✗"}`).join(" · ")}
              </p>
            )}
          </Card>

          <Card title="Returns" actions={<Link to="/app/returns" className="text-[13px] text-muted hover:text-ink">All returns</Link>}>
            {returns.data?.length ? (
              <ul className="space-y-2 text-sm">
                {returns.data.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3">
                    <Link to={`/app/returns?view=${r.status}&id=${r.id}`} className="font-medium hover:underline">
                      {r.ref}
                    </Link>
                    <span className="flex items-center gap-2 text-muted">
                      {label(r.kind)} <StatusBadge status={r.status} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{shipped ? "No returns for this order." : "Returns can be started once the order is dispatched."}</p>
            )}
          </Card>

          {o.notes?.trim() && (
            <Card title="Notes">
              <p className="whitespace-pre-line text-sm">{o.notes.trim()}</p>
            </Card>
          )}
        </div>
      </div>

      {sheet === "confirm" && <ConfirmSheet order={o} onClose={close} lines={lines.data ?? []} stock={stock.data ?? []} />}
      {sheet === "pack" && <PackSheet order={o} onClose={close} />}
      {sheet === "dispatch" && <DispatchSheet order={o} onClose={close} accounts={accounts.data ?? []} revenuePolicy={settings.data?.[0]?.revenue_recognition} />}
      {sheet === "delivered" && <DeliveredSheet order={o} onClose={close} revenuePolicy={settings.data?.[0]?.revenue_recognition} />}
      {sheet === "failed" && <FailedSheet order={o} onClose={close} />}
      {sheet === "payment" && <PaymentSheet order={o} onClose={close} accounts={accounts.data ?? []} />}
      {sheet === "refund" && <RefundSheet order={o} onClose={close} accounts={accounts.data ?? []} />}
      {sheet === "cancel" && <CancelSheet order={o} onClose={close} />}
      {sheet === "return" && <ReturnSheet order={o} onClose={close} lines={returnable} />}
    </>
  );
}

function lineStockNote(l: OrderLineRow) {
  if (Number(l.returned_qty) > 0) return `${l.dispatched_qty} dispatched · ${l.returned_qty} returned`;
  if (Number(l.dispatched_qty) > 0) return `${l.dispatched_qty} dispatched`;
  if (l.reservation_state === "active") return "Stock reserved";
  if (l.reservation_state === "released") return "Reservation released";
  return "Not reserved yet";
}

function ShipTo({ o }: { o: OrderRow }) {
  const a = o.ship_to!;
  return (
    <span className="block whitespace-pre-line">
      {a.name && <span className="block font-medium">{a.name}</span>}
      {a.phone && <span className="block text-muted">{a.phone}</span>}
      {formatAddress(a)}
    </span>
  );
}

function TotalRow({ k, v, strong, tone }: { k: string; v: ReactNode; strong?: boolean; tone?: "warn" }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "border-t border-line pt-2 font-semibold" : ""} ${tone === "warn" ? "text-warn" : ""}`}>
      <dt className={strong ? undefined : "text-muted"}>{k}</dt>
      <dd className="tabular">{v}</dd>
    </div>
  );
}
