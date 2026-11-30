import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeftRight, ClipboardCheck, Trash2 } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList, useOne } from "@/lib/queries";
import { dateTime, label, money } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Badge, Button, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, Stat, TextField } from "@/components/ui/ui";
import { KIND_LABEL, n, stateLabel, useLocations, useSettings, useStockItems, type StockBalance } from "./stock";
import { AdjustStockSheet, TransferStockSheet, WriteOffSheet } from "./stock-sheets";
import { FormError, PermissionNote } from "./form-bits";

interface Movement {
  id: number;
  item_id: string;
  location_name: string;
  state: string;
  qty: number;
  value_paise: number;
  movement_type: string;
  source_type: string | null;
  source_id: string | null;
  reason: string;
  created_at: string;
  actor_name: string;
}

const SOURCE_LABEL: Record<string, string> = {
  goods_receipt: "Goods receipt",
  production_job: "Print run",
  order: "Order",
  return: "Return",
  adjustment: "Correction",
  transfer: "Move",
  write_off: "Write-off",
};

function sourceLink(m: Movement): string | null {
  if (!m.source_id) return null;
  if (m.source_type === "production_job") return `/app/production/${m.source_id}`;
  if (m.source_type === "order") return `/app/orders/${m.source_id}`;
  return null;
}

export default function StockItemPage() {
  const { id } = useParams();
  const { can } = useSession();
  const item = useOne("v_stock_overview", id);
  const raw = useOne<{ id: string; reorder_point: number | null }>("stock_items", id);
  const balances = useList<StockBalance>("stock_balances", { filters: [["item_id", "eq", id ?? ""]] }, { enabled: Boolean(id) });
  const moves = useList<Movement>("v_stock_movements", { filters: [["item_id", "eq", id ?? ""]], order: [{ column: "created_at", ascending: false }, { column: "id", ascending: false }] }, { enabled: Boolean(id) });
  const locations = useLocations();
  const allItems = useStockItems();
  const [sheet, setSheet] = useState<"adjust" | "transfer" | "writeoff" | null>(null);
  const close = () => setSheet(null);

  if (item.isLoading) return <LoadingRows rows={6} />;
  if (item.error) return <ErrorState error={item.error} retry={() => void item.refetch()} />;
  const it = item.data;
  if (!it) return <EmptyState title="Stock item not found" body="It may have been removed, or the link is wrong." />;

  const locs = locations.data ?? [];
  const items = allItems.data ?? [it];
  const canOps = can("operations");
  const locName = (lid: string) => locs.find((l) => l.id === lid)?.name ?? "Location";
  const nonZero = (balances.data ?? []).filter((b) => n(b.on_hand) > 0);

  const columns: Column<Movement>[] = [
    { key: "date", header: "Date", cell: (m) => dateTime(m.created_at), csv: (m) => m.created_at },
    { key: "type", header: "Type", primary: true, cell: (m) => label(m.movement_type), csv: (m) => m.movement_type },
    { key: "state", header: "State", cell: (m) => `${stateLabel(m.state)} · ${m.location_name}` },
    {
      key: "qty",
      header: "Qty",
      align: "right",
      csv: (m) => `${n(m.qty)}`,
      cell: (m) => <span className={n(m.qty) < 0 ? "text-bad" : "text-good"}>{n(m.qty) > 0 ? `+${n(m.qty)}` : `−${Math.abs(n(m.qty))}`}</span>,
    },
    { key: "value", header: "Value", align: "right", cell: (m) => money(m.value_paise), csv: (m) => n(m.value_paise) / 100 },
    { key: "reason", header: "Reason", cell: (m) => m.reason || "—", csv: (m) => m.reason },
    { key: "actor", header: "By", cell: (m) => m.actor_name, hideOnMobile: true },
    {
      key: "source",
      header: "Source",
      hideOnMobile: true,
      csv: (m) => SOURCE_LABEL[m.source_type ?? ""] ?? m.source_type ?? "",
      cell: (m) => {
        const text = SOURCE_LABEL[m.source_type ?? ""] ?? (m.source_type ? label(m.source_type) : "—");
        const to = sourceLink(m);
        return to ? (
          <Link to={to} className="underline hover:text-ink" onClick={(e) => e.stopPropagation()}>
            {text}
          </Link>
        ) : (
          text
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        back="/app/inventory"
        title={it.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="tabular">{it.sku}</span>
            <span>· {KIND_LABEL[it.kind] ?? it.kind}</span>
            {it.low_stock && <Badge tone="warn">Low stock</Badge>}
            {!it.active && <Badge>Inactive</Badge>}
          </span>
        }
        actions={
          canOps ? (
            <>
              <Button variant="primary" icon={<ClipboardCheck className="size-4" aria-hidden />} onClick={() => setSheet("adjust")}>
                Correct count
              </Button>
              <Button icon={<ArrowLeftRight className="size-4" aria-hidden />} onClick={() => setSheet("transfer")}>
                Move / quarantine
              </Button>
              <Button icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setSheet("writeoff")}>
                Write off
              </Button>
            </>
          ) : undefined
        }
      />
      {!canOps && <div className="-mt-3 mb-4"><PermissionNote>Only founders with operations permission can change stock.</PermissionNote></div>}

      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Available" value={n(it.available)} hint={`${n(it.on_hand)} on hand − ${n(it.reserved)} reserved`} />
          <Stat label="In production" value={n(it.in_production)} hint="Issued to printing" />
          <Stat label="Quarantined" value={n(it.quarantined)} hint="Not sellable until released" />
          <Stat label="Incoming" value={n(it.incoming)} hint="On open purchase orders, not available yet" />
        </div>

        <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <Card title="Value and balances">
            <Details
              items={[
                ["Stock value", <span className="tabular">{money(it.value_paise)}</span>],
                ["Average unit cost", <span className="tabular">{it.avg_unit_cost_paise === null ? "No stock on hand" : money(it.avg_unit_cost_paise)}</span>],
                ["Unit", it.unit],
                [
                  "Product",
                  it.product_id ? (
                    <Link to={`/app/products/${it.product_id}`} className="underline hover:text-ink">
                      {it.product_title}
                      {it.size || it.colour ? ` · ${[it.colour, it.size].filter(Boolean).join(" · ")}` : ""}
                    </Link>
                  ) : (
                    "Material (not sold directly)"
                  ),
                ],
              ]}
            />
            <h3 className="mt-6 text-sm font-medium">By location and state</h3>
            {balances.isLoading ? (
              <LoadingRows rows={2} />
            ) : nonZero.length ? (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-sm">
                {nonZero.map((b) => (
                  <li key={b.location_id + b.state} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span>
                      {locName(b.location_id)} <span className="text-muted">· {stateLabel(b.state)}</span>
                    </span>
                    <span className="tabular">
                      {n(b.on_hand)} <span className="text-muted">· {money(b.value_paise)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">No units anywhere right now.</p>
            )}
          </Card>

          <ReorderCard itemId={it.id} current={raw.data?.reorder_point ?? null} effective={n(it.reorder_point)} canEdit={can("catalog.manage") || can("purchasing.manage") || canOps} />
        </div>

        <Card title="Movement ledger" padded={false}>
          <DataList
            rows={moves.data}
            columns={columns}
            rowKey={(m) => String(m.id)}
            isLoading={moves.isLoading}
            error={moves.error}
            retry={() => void moves.refetch()}
            exportName={`movements-${it.sku}`}
            empty={<EmptyState title="No movements yet" body="Receipts, print runs, sales and corrections will be listed here." />}
          />
        </Card>
      </div>

      <AdjustStockSheet open={sheet === "adjust"} onClose={close} items={items} locations={locs} itemId={it.id} />
      <TransferStockSheet open={sheet === "transfer"} onClose={close} items={items} locations={locs} itemId={it.id} initialFrom={n(it.quarantined) > 0 && n(it.on_hand) === 0 ? "quarantine" : "stock"} initialTo={n(it.quarantined) > 0 && n(it.on_hand) === 0 ? "stock" : "quarantine"} />
      <WriteOffSheet open={sheet === "writeoff"} onClose={close} items={items} locations={locs} itemId={it.id} />
    </>
  );
}

function ReorderCard({ itemId, current, effective, canEdit }: { itemId: string; current: number | null; effective: number; canEdit: boolean }) {
  const settings = useSettings();
  const [value, setValue] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const cmd = useCommand("update_stock_item", { success: "Reorder point saved" });
  const shown = value ?? (current === null ? "" : String(current));
  const invalid = shown.trim() !== "" && !/^\d+$/.test(shown.trim());

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setErr(null);
    try {
      await cmd.mutateAsync({ p_item: itemId, p: { reorder_point: shown.trim() === "" ? null : Number(shown) } });
      setValue(null);
    } catch (x) {
      setErr(x);
    }
  };

  return (
    <Card title="Reorder point">
      <p className="text-sm text-muted">
        The item shows as low stock when available units are at or below <span className="tabular font-medium text-ink">{effective}</span>
        {current === null ? ` (the business default${settings.data ? `, ${settings.data.low_stock_default}` : ""})` : ""}.
      </p>
      {canEdit ? (
        <form onSubmit={save} className="mt-4 flex flex-wrap items-start gap-3" noValidate>
          <TextField
            label="Reorder at"
            inputMode="numeric"
            className="w-40"
            value={shown}
            onChange={(e) => setValue(e.target.value)}
            placeholder={settings.data ? `Default ${settings.data.low_stock_default}` : ""}
            error={invalid ? "Whole number." : undefined}
            hint="Leave empty to use the default."
          />
          <Button type="submit" className="mt-7" loading={cmd.isPending} disabled={value === null}>
            Save
          </Button>
        </form>
      ) : (
        <div className="mt-3">
          <PermissionNote>Only founders with catalog, purchasing or operations permission can change this.</PermissionNote>
        </div>
      )}
      <div className="mt-3">
        <FormError error={err} />
      </div>
    </Card>
  );
}
