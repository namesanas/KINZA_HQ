import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSession } from "@/lib/session";
import { useCommand, useList, useOne } from "@/lib/queries";
import { date, dateTime, money } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Button, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge } from "@/components/ui/ui";
import { Note, PermissionNote } from "@/features/inventory/form-bits";
import { n, useSettings } from "@/features/inventory/stock";
import { ReceiveSheet } from "./ReceiveSheet";
import { ReasonSheet, SubmitPoSheet } from "./sheets";
import type { GoodsReceipt, PoLine, PurchaseOrder } from "./shared";

type SheetName = "submit" | "receive" | "cancel" | null;

export default function PurchaseOrderPage() {
  const { id } = useParams();
  const { can } = useSession();
  const po = useOne<PurchaseOrder>("v_purchase_orders", id);
  const lines = useList<PoLine>("v_purchase_order_lines", { filters: [["purchase_order_id", "eq", id ?? ""]] }, { enabled: Boolean(id) });
  const receipts = useList<GoodsReceipt>("v_goods_receipts", { filters: [["purchase_order_id", "eq", id ?? ""]], order: [{ column: "created_at", ascending: false }] }, { enabled: Boolean(id) });
  const proposal = useOne<{ id: string; ref: string; title: string }>("v_proposals", po.data?.proposal_id ?? undefined);
  const settings = useSettings();
  const markOrdered = useCommand("mark_purchase_order_ordered", { success: "Marked as ordered" });
  const cancel = useCommand("cancel_purchase_order", { success: "Purchase order cancelled" });
  const [sheet, setSheet] = useState<SheetName>(null);
  const close = () => setSheet(null);

  if (po.isLoading) return <LoadingRows rows={6} />;
  if (po.error) return <ErrorState error={po.error} retry={() => void po.refetch()} />;
  const o = po.data;
  if (!o) return <EmptyState title="Purchase order not found" body="It may have been removed, or the link is wrong." />;

  const canBuy = can("purchasing.manage");
  const canReceive = canBuy || can("operations");
  const anyReceived = (lines.data ?? []).some((l) => n(l.received_qty) > 0);
  const receivable = (lines.data ?? []).some((l) => l.stock_item_id && n(l.received_qty) < n(l.qty));
  const canSubmit = ["draft", "awaiting_approval"].includes(o.status);
  const canMark = o.status === "approved";
  const canRecv = ["approved", "ordered", "partially_received"].includes(o.status) && receivable;
  const canCancel = ["draft", "awaiting_approval", "approved", "ordered"].includes(o.status) && !anyReceived;
  const threshold = settings.data?.spending_approval_threshold_paise;

  const lineCols: Column<PoLine>[] = [
    { key: "item", header: "Item", primary: true, cell: (l) => (l.stock_item_id ? <Link to={`/app/inventory/${l.stock_item_id}`} className="hover:underline">{`${l.sku} · ${l.item_name}`}</Link> : `${l.description} (not a stock item)`), csv: (l) => l.sku ?? l.description },
    { key: "ordered", header: "Ordered", align: "right", cell: (l) => `${n(l.qty)} ordered` , csv: (l) => n(l.qty) },
    { key: "received", header: "Received", align: "right", cell: (l) => `${n(l.received_qty)} received`, csv: (l) => n(l.received_qty) },
    { key: "cost", header: "Unit cost", align: "right", cell: (l) => money(l.unit_cost_paise), csv: (l) => n(l.unit_cost_paise) / 100 },
    { key: "total", header: "Line total", align: "right", cell: (l) => money(n(l.qty) * n(l.unit_cost_paise)), csv: (l) => (n(l.qty) * n(l.unit_cost_paise)) / 100 },
  ];

  const receiptCols: Column<GoodsReceipt>[] = [
    { key: "ref", header: "Receipt", primary: true, cell: (r) => r.ref },
    { key: "date", header: "Received", cell: (r) => date(r.received_date) },
    { key: "items", header: "Items", cell: (r) => r.items_summary ?? "—" },
    { key: "value", header: "Accepted value", align: "right", cell: (r) => money(r.value_paise) },
  ];

  return (
    <>
      <PageHeader
        back="/app/purchases"
        title={`${o.ref} · ${o.supplier_name}`}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={o.status} /> <span className="tabular">{money(o.total_paise)}</span></span>}
        actions={
          canBuy || canReceive ? (
            <>
              {canRecv && canReceive && (
                <Button variant="primary" onClick={() => setSheet("receive")}>
                  Receive against PO
                </Button>
              )}
              {canSubmit && canBuy && (
                <Button variant={canRecv ? "secondary" : "primary"} onClick={() => setSheet("submit")}>
                  {o.status === "awaiting_approval" ? "Link approval and resubmit" : "Submit for approval"}
                </Button>
              )}
              {canMark && canBuy && (
                <Button loading={markOrdered.isPending} onClick={() => void markOrdered.mutateAsync({ p_po: o.id }).catch(() => {})}>
                  Mark ordered
                </Button>
              )}
              {canCancel && canBuy && (
                <Button variant="danger" onClick={() => setSheet("cancel")}>
                  Cancel PO
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {!canBuy && (canSubmit || canMark || canCancel) && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with purchasing permission can submit, order or cancel purchase orders.</PermissionNote>
        </div>
      )}

      <div className="space-y-6">
        {o.status === "awaiting_approval" && (
          <Note tone="warn">
            This PO is above the spending limit{threshold ? ` (${money(threshold)})` : ""}. Link a passed purchase or budget proposal and submit again.{" "}
            <Link to="/app/proposals?action=new" className="font-medium underline">
              Start a proposal
            </Link>
          </Note>
        )}
        {o.status === "draft" && <Note>Draft: submit it for approval before ordering. Nothing has moved yet.</Note>}
        {o.status === "approved" && <Note>Approved. Mark it ordered once you've placed the order, or receive stock directly when it arrives.</Note>}

        <Card title="Details">
          <Details
            items={[
              ["Supplier", <Link to={`/app/suppliers?id=${o.supplier_id}`} className="underline hover:text-ink">{o.supplier_name}</Link>],
              ["Total", <span className="tabular">{money(o.total_paise)}</span>],
              ["Expected", o.expected_date ? date(o.expected_date) : "No date set"],
              ["Approval", o.proposal_id ? <Link to={`/app/proposals/${o.proposal_id}`} className="underline hover:text-ink">{proposal.data ? `${proposal.data.ref} · ${proposal.data.title}` : "Linked proposal"}</Link> : "No proposal linked"],
              ["Created", dateTime(o.created_at)],
              ["Notes", o.notes ? <span className="whitespace-pre-line">{o.notes}</span> : "—"],
            ]}
          />
        </Card>

        <Card title="Lines" padded={false}>
          <DataList rows={lines.data} columns={lineCols} rowKey={(l) => l.id} isLoading={lines.isLoading} error={lines.error} retry={() => void lines.refetch()} empty={<EmptyState title="No lines" />} />
        </Card>

        <Card title="Receipts for this PO" padded={false}>
          <DataList
            rows={receipts.data}
            columns={receiptCols}
            rowKey={(r) => r.id}
            isLoading={receipts.isLoading}
            error={receipts.error}
            retry={() => void receipts.refetch()}
            empty={<EmptyState title="Nothing received yet" body={canRecv ? "Use Receive against PO when the goods arrive." : undefined} />}
          />
        </Card>
      </div>

      <SubmitPoSheet po={o} open={sheet === "submit"} onClose={close} />
      <ReceiveSheet open={sheet === "receive"} onClose={close} mode="po" po={o} poLines={lines.data ?? []} />
      <ReasonSheet
        open={sheet === "cancel"}
        onClose={close}
        title={`Cancel ${o.ref}?`}
        description="Only possible while nothing has been received. The reason is added to the PO notes."
        confirm="Cancel PO"
        pending={cancel.isPending}
        onConfirm={(reason) => cancel.mutateAsync({ p_po: o.id, p_reason: reason })}
      />
    </>
  );
}
