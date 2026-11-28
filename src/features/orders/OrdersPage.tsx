import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, label, money } from "@/lib/format";
import { Button, ButtonLink, Card, EmptyState, PageHeader, SearchInput, StatusBadge, Tabs } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { ORDER_VIEWS, matchesView, type OrderRow, type OrderView } from "./types";

const columns: Column<OrderRow>[] = [
  { key: "ref", header: "Order", primary: true, className: "whitespace-nowrap", cell: (o) => o.ref },
  { key: "date", header: "Date", className: "whitespace-nowrap", cell: (o) => date(o.created_at), csv: (o) => o.created_at.slice(0, 10) },
  { key: "customer", header: "Customer", cell: (o) => o.customer_name ?? "No customer", csv: (o) => o.customer_name ?? "" },
  { key: "channel", header: "Channel", cell: (o) => o.channel_name, hideOnMobile: true },
  {
    key: "items",
    header: "Items",
    hideOnMobile: true,
    className: "max-w-[260px]",
    cell: (o) => <span className="line-clamp-2 text-muted">{o.items_summary ?? "—"}</span>,
    csv: (o) => o.items_summary ?? "",
  },
  { key: "total", header: "Total", align: "right", cell: (o) => money(o.total_paise), csv: (o) => (Number(o.total_paise) / 100).toFixed(2) },
  { key: "order", header: "Order status", cell: (o) => <StatusBadge status={o.order_status} prefix="Order" />, csv: (o) => label(o.order_status) },
  { key: "payment", header: "Payment", cell: (o) => <StatusBadge status={o.payment_status} prefix="Payment" />, csv: (o) => label(o.payment_status) },
  { key: "fulfilment", header: "Fulfilment", cell: (o) => <StatusBadge status={o.fulfilment_status} prefix="Fulfilment" />, csv: (o) => label(o.fulfilment_status) },
];

export default function OrdersPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const view = (ORDER_VIEWS.some((v) => v.value === params.get("view")) ? params.get("view") : "all") as OrderView;
  const search = params.get("q") ?? "";
  const q = useList<OrderRow>("v_orders", { order: [{ column: "created_at", ascending: false }], limit: 1000 });

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v && !(k === "view" && v === "all")) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const counts = useMemo(() => {
    const c = {} as Record<OrderView, number>;
    for (const v of ORDER_VIEWS) c[v.value] = (q.data ?? []).filter((o) => matchesView(o, v.value)).length;
    return c;
  }, [q.data]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? [])
      .filter((o) => matchesView(o, view))
      .filter((o) => !s || [o.ref, o.customer_name, o.external_ref, o.customer_phone].some((x) => x && x.toLowerCase().includes(s)));
  }, [q.data, view, search]);

  const canCreate = can("sales.manage");

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle="Every channel in one place. Order, payment and fulfilment are tracked separately."
        actions={
          canCreate ? (
            <ButtonLink to="/app/orders/new" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
              New order
            </ButtonLink>
          ) : (
            <div className="flex flex-col items-end gap-1">
              <Button variant="primary" disabled icon={<Plus className="size-4" aria-hidden />}>
                New order
              </Button>
              <span className="text-[12px] text-muted">Only founders with sales permission can create orders</span>
            </div>
          )
        }
      />

      <Tabs items={ORDER_VIEWS.map((v) => ({ ...v, count: q.data ? counts[v.value] : undefined }))} value={view} onChange={(v) => set("view", v)} />

      <Card padded={false}>
        <div className="border-b border-line px-4 py-3">
          <SearchInput value={search} onChange={(v) => set("q", v)} placeholder="Search order ref or customer" />
        </div>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(o) => o.id}
          href={(o) => `/app/orders/${o.id}`}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName={`orders-${view}`}
          empty={
            search ? (
              <EmptyState title="No orders match your search" body="Try the order ref (e.g. KN-000012) or part of the customer's name." />
            ) : view === "all" ? (
              <EmptyState
                title="No orders yet"
                body="Orders from Instagram, WhatsApp, the website and in person all go here."
                action={canCreate ? <ButtonLink to="/app/orders/new" variant="primary">Create the first order</ButtonLink> : undefined}
              />
            ) : (
              <EmptyState title={`Nothing in “${ORDER_VIEWS.find((v) => v.value === view)?.label}”`} body="Orders move here automatically as their status changes." />
            )
          }
        />
      </Card>
    </>
  );
}
