import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { label, money } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Button, ButtonLink, Card, EmptyState, PageHeader, SearchInput, StatusBadge, Tabs } from "@/components/ui/ui";
import type { StockRow } from "@/features/orders/types";
import type { Product } from "./types";

interface Row extends Product {
  variant_count: number;
  available: number;
  on_hand: number;
  min_price: number | null;
  max_price: number | null;
}

type View = "all" | "active" | "draft" | "archived";
const VIEWS: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
];

const priceRange = (r: Row) => (r.min_price === null ? "—" : r.min_price === r.max_price ? money(r.min_price, { whole: true }) : `${money(r.min_price, { whole: true })}–${money(r.max_price, { whole: true })}`);

const columns: Column<Row>[] = [
  { key: "title", header: "Product", primary: true, cell: (p) => p.title },
  { key: "collection", header: "Collection", cell: (p) => p.collection || "—", hideOnMobile: true },
  { key: "category", header: "Category", cell: (p) => label(p.category), hideOnMobile: true },
  { key: "price", header: "Price", align: "right", cell: priceRange },
  { key: "variants", header: "Variants", align: "right", cell: (p) => `${p.variant_count} ${p.variant_count === 1 ? "variant" : "variants"}`, csv: (p) => p.variant_count },
  { key: "available", header: "Available", align: "right", cell: (p) => `${p.available} available`, csv: (p) => p.available },
  { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} />, csv: (p) => p.status },
];

export default function ProductsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === params.get("view")) ? params.get("view") : "all") as View;
  const search = params.get("q") ?? "";
  const products = useList<Product>("products", { order: [{ column: "created_at", ascending: false }] });
  const stock = useList<StockRow>("v_stock_overview", { filters: [["kind", "eq", "finished"]] });

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v && !(k === "view" && v === "all")) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const all = useMemo<Row[]>(() => {
    return (products.data ?? []).map((p) => {
      const vs = (stock.data ?? []).filter((s) => s.product_id === p.id);
      const prices = vs.map((s) => Number(s.price_paise)).filter((n) => Number.isFinite(n));
      return {
        ...p,
        variant_count: vs.length,
        available: vs.reduce((n, s) => n + Math.max(Number(s.available), 0), 0),
        on_hand: vs.reduce((n, s) => n + Number(s.on_hand), 0),
        min_price: prices.length ? Math.min(...prices) : null,
        max_price: prices.length ? Math.max(...prices) : null,
      };
    });
  }, [products.data, stock.data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length };
    all.forEach((p) => (c[p.status] = (c[p.status] ?? 0) + 1));
    return c;
  }, [all]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const skus = (id: string) => (stock.data ?? []).filter((x) => x.product_id === id).map((x) => x.sku.toLowerCase());
    return all
      .filter((p) => view === "all" || p.status === view)
      .filter((p) => !s || [p.title, p.collection, p.design_ref].some((x) => x && x.toLowerCase().includes(s)) || skus(p.id).some((k) => k.includes(s)));
  }, [all, view, search, stock.data]);

  const canCreate = can("catalog.manage");

  return (
    <>
      <PageHeader
        title="Products"
        subtitle="Designs and their size/colour variants. Stock figures are finished units."
        actions={
          canCreate ? (
            <ButtonLink to="/app/products/new" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
              New product
            </ButtonLink>
          ) : (
            <div className="flex flex-col items-end gap-1">
              <Button variant="primary" disabled icon={<Plus className="size-4" aria-hidden />}>
                New product
              </Button>
              <span className="text-[12px] text-muted">Only founders with catalogue permission can add products</span>
            </div>
          )
        }
      />
      <Tabs items={VIEWS.map((v) => ({ ...v, count: products.data ? (counts[v.value] ?? 0) : undefined }))} value={view} onChange={(v) => set("view", v)} />
      <Card padded={false}>
        <div className="border-b border-line px-4 py-3">
          <SearchInput value={search} onChange={(v) => set("q", v)} placeholder="Search title, collection or SKU" />
        </div>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(p) => p.id}
          href={(p) => `/app/products/${p.id}`}
          isLoading={products.isLoading || stock.isLoading}
          error={products.error ?? stock.error}
          retry={() => (void products.refetch(), void stock.refetch())}
          exportName={`products-${view}`}
          empty={
            search ? (
              <EmptyState title="No products match your search" />
            ) : (
              <EmptyState
                title={view === "all" ? "No products yet" : `No ${view} products`}
                body={view === "all" ? "Add a design with its sizes and colours. The SKUs and stock items are created for you." : undefined}
                action={view === "all" && canCreate ? <ButtonLink to="/app/products/new" variant="primary">New product</ButtonLink> : undefined}
              />
            )
          }
        />
      </Card>
    </>
  );
}
