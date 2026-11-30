import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeftRight, ClipboardCheck, MapPin, PackagePlus, Plus, Trash2 } from "lucide-react";
import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { money } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorState, LoadingRows, PageHeader, SearchInput, Tabs } from "@/components/ui/ui";
import { KIND_LABEL, n, useLocations, useStockItems, type StockRow } from "./stock";
import { AddLocationSheet, AddMaterialSheet, AdjustStockSheet, TransferStockSheet, WriteOffSheet } from "./stock-sheets";
import { PermissionNote } from "./form-bits";

type View = "all" | "finished" | "blanks" | "packaging" | "low" | "quarantine";
const VIEWS: { value: View; label: string; test: (r: StockRow) => boolean }[] = [
  { value: "all", label: "All", test: () => true },
  { value: "finished", label: "Finished", test: (r) => r.kind === "finished" },
  { value: "blanks", label: "Blanks", test: (r) => r.kind === "blank" },
  { value: "packaging", label: "Packaging", test: (r) => r.kind === "packaging" },
  { value: "low", label: "Low stock", test: (r) => r.low_stock },
  { value: "quarantine", label: "Quarantine", test: (r) => n(r.quarantined) > 0 },
];

type SheetName = "material" | "adjust" | "transfer" | "writeoff" | "location" | null;

export default function InventoryPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === params.get("view")) ? params.get("view") : "all") as View;
  const [search, setSearch] = useState("");
  const [sheet, setSheet] = useState<SheetName>(null);
  const items = useStockItems();
  const locations = useLocations();
  const suppliers = useList<{ id: string; name: string }>("suppliers");

  const rows = useMemo(() => {
    const t = VIEWS.find((v) => v.value === view)!.test;
    const s = search.trim().toLowerCase();
    return (items.data ?? []).filter((r) => t(r) && (!s || r.sku.toLowerCase().includes(s) || r.name.toLowerCase().includes(s)));
  }, [items.data, view, search]);

  const canMaterial = can("catalog.manage") || can("purchasing.manage");
  const canOps = can("operations");
  const close = () => setSheet(null);
  const allItems = items.data ?? [];
  const locs = locations.data ?? [];

  const columns: Column<StockRow>[] = [
    { key: "sku", header: "SKU", cell: (r) => r.sku, hideOnMobile: true, className: "whitespace-nowrap" },
    {
      key: "name",
      header: "Item",
      primary: true,
      csv: (r) => r.name,
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>{r.name}</span>
          <span className="text-[12px] font-normal text-subtle md:hidden">{r.sku}</span>
          {r.low_stock && <Badge tone="warn">Low stock</Badge>}
        </span>
      ),
    },
    { key: "kind", header: "Kind", cell: (r) => KIND_LABEL[r.kind] ?? r.kind, hideOnMobile: true },
    { key: "on_hand", header: "On hand", align: "right", csv: (r) => r.on_hand, cell: (r) => <MobileLabel label="On hand">{n(r.on_hand)}</MobileLabel> },
    { key: "reserved", header: "Reserved", align: "right", csv: (r) => r.reserved, cell: (r) => <MobileLabel label="Reserved">{n(r.reserved)}</MobileLabel>, hideOnMobile: true },
    { key: "available", header: "Available", align: "right", csv: (r) => r.available, cell: (r) => <MobileLabel label="Available"><strong className="font-semibold text-ink">{n(r.available)}</strong></MobileLabel> },
    { key: "wip", header: "In production", align: "right", csv: (r) => r.in_production, cell: (r) => <MobileLabel label="In production">{n(r.in_production)}</MobileLabel>, hideOnMobile: true },
    { key: "quarantined", header: "Quarantined", align: "right", csv: (r) => r.quarantined, cell: (r) => <MobileLabel label="Quarantined">{n(r.quarantined)}</MobileLabel> },
    { key: "incoming", header: "Incoming", align: "right", csv: (r) => r.incoming, cell: (r) => <MobileLabel label="Incoming">{n(r.incoming)}</MobileLabel>, hideOnMobile: true },
    { key: "value", header: "Value", align: "right", csv: (r) => n(r.value_paise) / 100, cell: (r) => money(r.value_paise) },
  ];

  const totalValue = (items.data ?? []).reduce((s, r) => s + n(r.value_paise), 0);

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Available = on hand − reserved. Incoming purchases aren't available until they're received."
        actions={
          canOps ? (
            <>
              <Button variant="primary" icon={<ClipboardCheck className="size-4" aria-hidden />} onClick={() => setSheet("adjust")}>
                Stock count / correction
              </Button>
              <Button icon={<ArrowLeftRight className="size-4" aria-hidden />} onClick={() => setSheet("transfer")}>
                Move / quarantine
              </Button>
              <Button icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setSheet("writeoff")}>
                Write off
              </Button>
              {canMaterial && (
                <Button icon={<PackagePlus className="size-4" aria-hidden />} onClick={() => setSheet("material")}>
                  Add material
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {!canOps && <div className="-mt-3 mb-4"><PermissionNote>Only founders with operations permission can change stock.</PermissionNote></div>}

      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <Tabs
          items={VIEWS.map((v) => ({ value: v.value, label: v.label, count: items.data ? items.data.filter(v.test).length : undefined }))}
          value={view}
          onChange={(v) => setParams(v === "all" ? {} : { view: v }, { replace: true })}
        />
        <SearchInput value={search} onChange={setSearch} placeholder="Search SKU or name" />
      </div>

      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          href={(r) => `/app/inventory/${r.id}`}
          isLoading={items.isLoading}
          error={items.error}
          retry={() => void items.refetch()}
          exportName={`inventory-${view}`}
          empty={
            search || view !== "all" ? (
              <EmptyState title="No items match" body="Try another tab or clear the search." />
            ) : (
              <EmptyState
                title="No stock items yet"
                body="Add blank tees and packaging here. Finished items appear when you create a product."
                action={canMaterial ? <Button onClick={() => setSheet("material")}>Add material</Button> : undefined}
              />
            )
          }
        />
      </Card>
      {items.data && items.data.length > 0 && (
        <p className="mt-2 text-[12px] text-subtle tabular">
          Total stock value {money(totalValue)} at weighted-average cost (stock, in production and quarantine).
        </p>
      )}

      <Card
        className="mt-6"
        title="Stock locations"
        actions={
          canOps ? (
            <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setSheet("location")}>
              Add location
            </Button>
          ) : undefined
        }
        padded={false}
      >
        {locations.isLoading ? (
          <LoadingRows rows={2} />
        ) : locations.error ? (
          <ErrorState error={locations.error} retry={() => void locations.refetch()} />
        ) : locs.length ? (
          <ul className="divide-y divide-line">
            {locs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
                <MapPin className="size-4 text-subtle" aria-hidden />
                <span className="font-medium">{l.name}</span>
                <span className="text-muted">{l.kind === "internal" ? "Internal" : l.kind === "vendor" ? "Vendor" : "Transit"}</span>
                {l.supplier_id && <span className="text-muted">· {suppliers.data?.find((s) => s.id === l.supplier_id)?.name ?? "Supplier"}</span>}
                {l.is_default && <Badge tone="dark">Default</Badge>}
                {!l.active && <Badge>Inactive</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No locations yet" body="Add where stock is kept, such as your studio or a printer's workshop." />
        )}
      </Card>

      <div className="mt-4 flex flex-wrap gap-2">
        <ButtonLink to="/app/purchases?action=receive" variant="ghost" size="sm">
          Receive stock from a supplier
        </ButtonLink>
        <ButtonLink to="/app/production?action=new" variant="ghost" size="sm">
          Start a print run
        </ButtonLink>
      </div>

      <AdjustStockSheet open={sheet === "adjust"} onClose={close} items={allItems} locations={locs} />
      <TransferStockSheet open={sheet === "transfer"} onClose={close} items={allItems} locations={locs} />
      <WriteOffSheet open={sheet === "writeoff"} onClose={close} items={allItems} locations={locs} />
      <AddMaterialSheet open={sheet === "material"} onClose={close} onCreated={(id) => nav(`/app/inventory/${id}`)} />
      <AddLocationSheet open={sheet === "location"} onClose={close} />
    </>
  );
}

/** Numbers on phone cards need a label; on desktop the column header does that job. */
function MobileLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="md:hidden">{label} </span>
      {children}
    </>
  );
}
