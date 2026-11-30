import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FileImage, Globe } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { dateTime, money, relative, rupeesInput, toPaise } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { openFile } from "@/lib/data/files";
import { useToast } from "@/components/ui/toast";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { Badge, Button, Card, Checkbox, Details, EmptyState, Field, Input, MoneyField, PageHeader, Select, SelectField, StatusBadge, Tabs, TextareaField } from "@/components/ui/ui";
import { PAYMENT_METHODS, type StockRow } from "@/features/orders/types";
import { PermissionNote } from "@/features/inventory/form-bits";

interface WebLine {
  listing_id?: string;
  slug?: string;
  title: string;
  colour?: string;
  size?: string;
  qty: number;
  unit_price_paise?: number;
  print_text?: string;
  custom?: Record<string, unknown>;
}
export interface WebOrder {
  id: string;
  external_ref: string;
  kind: "order" | "quote" | "custom";
  status: "new" | "converted" | "dismissed";
  customer: { name: string; phone: string; email?: string; instagram?: string };
  ship_to: { line1?: string; city?: string; state?: string; pincode?: string } | null;
  payment_method: string;
  lines: WebLine[];
  quoted_subtotal_paise: number | null;
  quoted_shipping_paise: number | null;
  quoted_total_paise: number | null;
  note: string;
  artwork: { path: string; name: string; mime: string; size: number }[];
  order_id: string | null;
  order_ref: string | null;
  dismissed_reason: string | null;
  received_at: string;
  handled_at: string | null;
  item_count: number;
}

type View = "new" | "converted" | "dismissed" | "all";
const KIND_LABEL = { order: "Order", quote: "Quote request", custom: "Custom print" } as const;
const payLabel = (v: string) => PAYMENT_METHODS.find(([k]) => k === v)?.[1] ?? "Not chosen";

export default function WebOrdersPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") as View) || "new";
  const openId = params.get("id");
  const all = useList<WebOrder>("v_web_orders", { order: [{ column: "received_at", ascending: false }], limit: 500 });
  const rows = useMemo(() => (all.data ?? []).filter((r) => view === "all" || r.status === view), [all.data, view]);
  const open = all.data?.find((r) => r.id === openId);
  const count = (s: View) => (all.data ? all.data.filter((r) => s === "all" || r.status === s).length : undefined);
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };

  const columns: Column<WebOrder>[] = [
    { key: "ref", header: "Website ref", primary: true, cell: (r) => <span className="font-medium">{r.external_ref}</span> },
    { key: "customer", header: "Customer", cell: (r) => r.customer.name },
    {
      key: "items", header: "Items",
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {r.item_count} {r.item_count === 1 ? "piece" : "pieces"}
          {r.kind !== "order" && <Badge tone={r.kind === "custom" ? "info" : "neutral"}>{KIND_LABEL[r.kind]}</Badge>}
        </span>
      ),
      csv: (r) => r.item_count,
    },
    { key: "total", header: "Website total", align: "right", cell: (r) => (r.quoted_total_paise != null ? money(r.quoted_total_paise) : "To quote"), csv: (r) => r.quoted_total_paise },
    { key: "received", header: "Received", cell: (r) => relative(r.received_at), csv: (r) => r.received_at, hideOnMobile: true },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title="Website orders" subtitle="Orders and print requests from kinzanoir.live. Nothing moves stock or money until you create the order." />
      {!can("sales.manage") && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with sales permission can create orders from these.</PermissionNote>
        </div>
      )}
      <Tabs
        items={[
          { value: "new", label: "To review", count: count("new") },
          { value: "converted", label: "Ordered", count: count("converted") },
          { value: "dismissed", label: "Dismissed", count: count("dismissed") },
          { value: "all", label: "All", count: count("all") },
        ]}
        value={view}
        onChange={(v) => set({ view: v === "new" ? null : v })}
      />
      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          isLoading={all.isLoading}
          error={all.error}
          retry={() => void all.refetch()}
          exportName="website-orders"
          href={(r) => `/app/web-orders?${new URLSearchParams({ ...(view !== "new" ? { view } : {}), id: r.id })}`}
          empty={
            <EmptyState
              title={view === "new" ? "No website orders waiting" : "Nothing here"}
              body={view === "new" ? "When someone orders on kinzanoir.live, it shows up here and you get a notification." : undefined}
            />
          }
        />
      </Card>
      <WebOrderSheet order={open} onClose={() => set({ id: null })} />
    </>
  );
}

function WebOrderSheet({ order, onClose }: { order: WebOrder | undefined; onClose: () => void }) {
  const { can } = useSession();
  const [mode, setMode] = useState<"view" | "convert" | "dismiss">("view");
  useEffect(() => setMode("view"), [order?.id]);
  if (!order) return <Sheet open={false} onClose={onClose} title="" children={null} />;
  const o = order;
  const canAct = o.status === "new" && can("sales.manage");

  if (mode === "convert") return <ConvertSheet order={o} onClose={() => setMode("view")} />;
  if (mode === "dismiss") return <DismissSheet order={o} onClose={() => setMode("view")} />;

  const address = [o.ship_to?.line1, o.ship_to?.city, o.ship_to?.state, o.ship_to?.pincode].filter(Boolean).join(", ");
  return (
    <Sheet
      open
      wide
      onClose={onClose}
      title={`Website order ${o.external_ref}`}
      description={`${KIND_LABEL[o.kind]} · received ${dateTime(o.received_at)}`}
      footer={
        canAct ? (
          <>
            <Button variant="ghost" onClick={() => setMode("dismiss")}>
              Dismiss
            </Button>
            <Button variant="primary" onClick={() => setMode("convert")}>
              Create order
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-6">
        {o.status === "converted" && o.order_id && (
          <p className="rounded-xl bg-good/10 px-4 py-3 text-sm">
            Created as order{" "}
            <Link className="font-semibold underline" to={`/app/orders/${o.order_id}`}>
              {o.order_ref}
            </Link>
            .
          </p>
        )}
        {o.status === "dismissed" && <p className="rounded-xl bg-line/60 px-4 py-3 text-sm">Dismissed: {o.dismissed_reason}</p>}

        <Details
          items={[
            ["Customer", o.customer.name],
            ["Phone", <a className="underline" href={`https://wa.me/${o.customer.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">{o.customer.phone}</a>],
            ...(o.customer.instagram ? [["Instagram", o.customer.instagram] as [string, string]] : []),
            ...(o.customer.email ? [["Email", o.customer.email] as [string, string]] : []),
            ["Deliver to", address || "Not given"],
            ["Payment", payLabel(o.payment_method)],
          ]}
        />

        <div>
          <h3 className="mb-2 text-sm font-semibold">Items</h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {o.lines.map((l, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{l.title}</p>
                  <p className="text-muted">{[l.colour, l.size && `Size ${l.size}`, `Qty ${l.qty}`].filter(Boolean).join(" · ")}</p>
                  {l.print_text && <p className="text-muted">Print text: “{l.print_text}”</p>}
                  {l.custom && <CustomSpec spec={l.custom} />}
                </div>
                <span className="shrink-0 tabular-nums">{l.unit_price_paise != null ? money(l.unit_price_paise * l.qty) : "To quote"}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1 text-sm">
            <Total label="Subtotal (website)" v={o.quoted_subtotal_paise} />
            <Total label="Shipping (website)" v={o.quoted_shipping_paise} free />
            <Total label="Total (website)" v={o.quoted_total_paise} strong />
          </dl>
          <p className="mt-2 text-[13px] text-muted">Website prices are shown for reference. You set the final prices when you create the order.</p>
        </div>

        {o.note && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">Customer note</h3>
            <p className="whitespace-pre-wrap text-sm">{o.note}</p>
          </div>
        )}

        {o.artwork.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">Artwork</h3>
            <div className="flex flex-wrap gap-2">
              {o.artwork.map((a) => (
                <Button key={a.path} size="sm" icon={<FileImage className="size-4" aria-hidden />} onClick={() => void openFile(a.path, a.name)}>
                  {a.name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function Total({ label, v, strong, free }: { label: string; v: number | null; strong?: boolean; free?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold" : "text-muted"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{v == null ? "To quote" : v === 0 && free ? "Free" : money(v)}</dd>
    </div>
  );
}

/** Shows the print-studio spec (garment, areas, layers…) in plain words. */
function CustomSpec({ spec }: { spec: Record<string, unknown> }) {
  const parts = Object.entries(spec)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && typeof v !== "object" || Array.isArray(v))
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return (
    <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
      <Globe className="size-3.5" aria-hidden /> Print studio · {parts.join(" · ")}
    </p>
  );
}

interface MapLine {
  variant_id: string;
  qty: string;
  price: string;
}

function ConvertSheet({ order, onClose }: { order: WebOrder; onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const stock = useList<StockRow>("v_stock_overview", { filters: [["kind", "eq", "finished"], ["active", "eq", true]], order: [{ column: "sku" }] });
  const channels = useList<{ id: string; code: string }>("channels", { filters: [["code", "eq", "website"]] });
  const websiteId = channels.data?.[0]?.id;
  const listings = useList<{ external_listing_id: string; variant_id: string }>(
    "channel_listings",
    { filters: [["channel_id", "eq", websiteId ?? ""], ["status", "neq", "removed"]] },
    { enabled: Boolean(websiteId) },
  );
  const convert = useCommand<{ p_web_order: string; p_lines: unknown[]; p_shipping_paise: number; p_payment_method: string; p_remember: boolean }, { order_id: string; ref: string }>(
    "convert_web_order",
    { silent: true },
  );

  const [lines, setLines] = useState<MapLine[]>(() => order.lines.map((l) => ({ variant_id: "", qty: String(l.qty), price: rupeesInput(l.unit_price_paise ?? null) })));
  const [shipping, setShipping] = useState(rupeesInput(order.quoted_shipping_paise ?? 0));
  const [payment, setPayment] = useState(order.payment_method === "other" ? "upi" : order.payment_method);
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState<string>();
  const [prefilled, setPrefilled] = useState(false);

  // prefill matches remembered from earlier website orders
  useEffect(() => {
    if (prefilled || !listings.data) return;
    const byListing = new Map(listings.data.map((l) => [l.external_listing_id, l.variant_id]));
    setLines((cur) => cur.map((x, i) => ({ ...x, variant_id: x.variant_id || byListing.get(order.lines[i].listing_id ?? "") || "" })));
    setPrefilled(true);
  }, [listings.data, order.lines, prefilled]);

  const variants = (stock.data ?? []).filter((s) => s.variant_id);
  const update = (i: number, patch: Partial<MapLine>) => setLines((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async () => {
    setErr(undefined);
    const missing = lines.findIndex((l) => !l.variant_id);
    if (missing >= 0) return setErr(`Choose a product for “${order.lines[missing].title}”.`);
    const bad = lines.findIndex((l) => !/^\d+$/.test(l.qty) || Number(l.qty) < 1 || (l.price.trim() && !Number.isFinite(toPaise(l.price))));
    if (bad >= 0) return setErr(`Check the quantity and price for “${order.lines[bad].title}”.`);
    if (shipping.trim() && !Number.isFinite(toPaise(shipping))) return setErr("Check the shipping amount.");
    try {
      const r = await convert.mutateAsync({
        p_web_order: order.id,
        p_lines: lines.map((l, i) => ({
          variant_id: l.variant_id,
          qty: Number(l.qty),
          ...(l.price.trim() ? { unit_price_paise: toPaise(l.price) } : {}),
          ...(order.lines[i].listing_id ? { listing_id: order.lines[i].listing_id } : {}),
        })),
        p_shipping_paise: shipping.trim() ? toPaise(shipping) : 0,
        p_payment_method: payment,
        p_remember: remember,
      });
      toast.show({ tone: "good", text: `Draft order ${r.ref} created` });
      nav(`/app/orders/${r.order_id}`);
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <Sheet
      open
      wide
      onClose={onClose}
      title={`Create order from ${order.external_ref}`}
      description="Match each website item to one of your products. The order is saved as a draft: confirm it from the order page to reserve stock."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button variant="primary" loading={convert.isPending} onClick={() => void submit()}>
            Create draft order
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {order.lines.map((l, i) => (
          <div key={i} className="rounded-xl border border-line p-4">
            <p className="font-medium">{l.title}</p>
            <p className="text-sm text-muted">
              {[l.colour, l.size && `Size ${l.size}`, `Qty ${l.qty}`, l.print_text && `Print: “${l.print_text}”`].filter(Boolean).join(" · ")}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem]">
              <Field label="Your product" htmlFor={`v-${i}`}>
                <Select id={`v-${i}`} value={lines[i].variant_id} onChange={(e) => update(i, { variant_id: e.target.value })}>
                  <option value="">Choose…</option>
                  {variants.map((s) => (
                    <option key={s.variant_id!} value={s.variant_id!}>
                      {s.sku} · {s.product_title} · {s.colour} · {s.size} ({s.available} available)
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Qty" htmlFor={`q-${i}`}>
                <Input id={`q-${i}`} inputMode="numeric" value={lines[i].qty} onChange={(e) => update(i, { qty: e.target.value })} />
              </Field>
              <MoneyField label="Unit price" optional value={lines[i].price} onChange={(e) => update(i, { price: e.target.value })} hint="Blank = product price" />
            </div>
            {l.custom && <p className="mt-2 text-[13px] text-muted">Custom print: choose the product you use for custom pieces (add one in Products if you don't have it yet).</p>}
          </div>
        ))}
        {!variants.length && !stock.isLoading && <p className="text-sm text-bad">You have no active products yet. Add one in Products first.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <MoneyField label="Shipping" value={shipping} onChange={(e) => setShipping(e.target.value)} />
          <SelectField label="Payment method" value={payment} onChange={(e) => setPayment(e.target.value)}>
            {PAYMENT_METHODS.filter(([k]) => k !== "marketplace").map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectField>
        </div>
        <Checkbox label="Remember these matches" hint="Next time the same website item arrives, its product is picked for you." checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {err && (
          <p role="alert" className="text-sm text-bad">
            {err}
          </p>
        )}
      </div>
    </Sheet>
  );
}

function DismissSheet({ order, onClose }: { order: WebOrder; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string>();
  const dismiss = useCommand<{ p_web_order: string; p_reason: string }>("dismiss_web_order", { success: "Website order dismissed", silent: true });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Dismiss ${order.external_ref}`}
      description="Use this for spam, test orders or duplicates. It stays in the Dismissed tab."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button
            variant="danger"
            loading={dismiss.isPending}
            onClick={async () => {
              setErr(undefined);
              if (!reason.trim()) return setErr("Add a short reason.");
              try {
                await dismiss.mutateAsync({ p_web_order: order.id, p_reason: reason.trim() });
                onClose();
              } catch (e) {
                setErr(errorMessage(e));
              }
            }}
          >
            Dismiss
          </Button>
        </>
      }
    >
      <TextareaField label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Test order, duplicate of KN-…" error={err} />
    </Sheet>
  );
}
