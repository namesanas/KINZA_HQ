import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PackageCheck, Paperclip, Plus, Zap } from "lucide-react";
import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { date, money, todayIST } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Button, ButtonLink, Card, EmptyState, PageHeader, StatusBadge, Tabs } from "@/components/ui/ui";
import { PermissionNote } from "@/features/inventory/form-bits";
import { n, useSettings } from "@/features/inventory/stock";
import { ReceiveSheet } from "./ReceiveSheet";
import { NewPurchaseOrderSheet, PayBillSheet } from "./sheets";
import type { GoodsReceipt, PurchaseOrder, SupplierBill } from "./shared";
import { Sheet } from "@/components/ui/sheet";
import { LinkedFiles, type VaultFile } from "@/features/documents/vault";

type Tab = "orders" | "receipts" | "bills";
type Action = "new" | "receive" | "quick";

export default function PurchasesPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (["orders", "receipts", "bills"].includes(params.get("tab") ?? "") ? params.get("tab") : "orders") as Tab;
  const action = params.get("action") as Action | null;
  const [payBill, setPayBill] = useState<SupplierBill | null>(null);
  const settings = useSettings();

  const orders = useList<PurchaseOrder>("v_purchase_orders", { order: [{ column: "created_at", ascending: false }] });
  const receipts = useList<GoodsReceipt>("v_goods_receipts", { order: [{ column: "received_date", ascending: false }, { column: "created_at", ascending: false }] });
  const bills = useList<SupplierBill>("v_supplier_bills", { order: [{ column: "bill_date", ascending: false }, { column: "created_at", ascending: false }] });
  const billFiles = useList<VaultFile>("v_files", { columns: "id,linked_id,archived,is_latest", filters: [["linked_type", "eq", "supplier_bill"]] });
  const fileCount = useMemo(() => {
    const m = new Map<string, number>();
    billFiles.data?.filter((f) => f.is_latest && !f.archived).forEach((f) => f.linked_id && m.set(f.linked_id, (m.get(f.linked_id) ?? 0) + 1));
    return m;
  }, [billFiles.data]);
  const filesFor = params.get("files");
  const setFilesFor = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("files", id);
    else next.delete("files");
    setParams(next, { replace: !id });
  };

  const canBuy = can("purchasing.manage");
  const canPay = can("finance.post");
  const canReceive = canBuy; // a receipt without a PO is a purchase
  const canQuick = canBuy && canPay;

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === "orders") next.delete("tab");
    else next.set("tab", t);
    setParams(next, { replace: true });
  };
  const openAction = (a: Action) => {
    const next = new URLSearchParams(params);
    next.set("action", a);
    setParams(next);
  };
  const closeAction = () => {
    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
  };

  const openOrders = (orders.data ?? []).filter((o) => !["received", "closed", "cancelled"].includes(o.status)).length;
  const openBills = (bills.data ?? []).filter((b) => n(b.outstanding_paise) > 0 && b.status !== "void");
  const owed = openBills.reduce((s, b) => s + n(b.outstanding_paise), 0);
  const threshold = settings.data?.spending_approval_threshold_paise;

  const orderCols: Column<PurchaseOrder>[] = [
    { key: "ref", header: "PO", cell: (o) => o.ref },
    { key: "supplier", header: "Supplier", primary: true, cell: (o) => o.supplier_name },
    { key: "status", header: "Status", cell: (o) => <StatusBadge status={o.status} />, csv: (o) => o.status },
    { key: "total", header: "Total", align: "right", cell: (o) => money(o.total_paise), csv: (o) => n(o.total_paise) / 100 },
    { key: "received", header: "Received", align: "right", cell: (o) => `${n(o.received_qty)} of ${n(o.ordered_qty)}` },
    { key: "expected", header: "Expected", cell: (o) => (o.expected_date ? `Expected ${date(o.expected_date)}` : "No date"), csv: (o) => o.expected_date ?? "", hideOnMobile: true },
  ];

  const receiptCols: Column<GoodsReceipt>[] = [
    { key: "ref", header: "Receipt", cell: (r) => r.ref },
    { key: "supplier", header: "Supplier", primary: true, cell: (r) => r.supplier_name },
    { key: "date", header: "Received", cell: (r) => date(r.received_date), csv: (r) => r.received_date },
    {
      key: "po",
      header: "PO",
      csv: (r) => r.po_ref ?? "",
      cell: (r) =>
        r.purchase_order_id ? (
          <Link to={`/app/purchases/${r.purchase_order_id}`} className="underline hover:text-ink">
            {r.po_ref}
          </Link>
        ) : (
          "Direct"
        ),
    },
    { key: "items", header: "Items", cell: (r) => r.items_summary ?? "—" },
    { key: "value", header: "Accepted value", align: "right", cell: (r) => money(r.value_paise), csv: (r) => n(r.value_paise) / 100 },
  ];

  const billCols: Column<SupplierBill>[] = [
    { key: "ref", header: "Bill", cell: (b) => `${b.ref}${b.supplier_reference ? ` · ${b.supplier_reference}` : ""}`, csv: (b) => b.ref },
    { key: "supplier", header: "Supplier", primary: true, cell: (b) => b.supplier_name },
    { key: "date", header: "Billed", cell: (b) => date(b.bill_date), csv: (b) => b.bill_date, hideOnMobile: true },
    {
      key: "due",
      header: "Due",
      csv: (b) => b.due_date ?? "",
      cell: (b) => (b.due_date ? <span className={n(b.outstanding_paise) > 0 && b.due_date < todayIST() ? "text-bad" : undefined}>Due {date(b.due_date)}</span> : "No due date"),
    },
    { key: "amount", header: "Amount", align: "right", cell: (b) => money(b.amount_paise), csv: (b) => n(b.amount_paise) / 100, hideOnMobile: true },
    { key: "outstanding", header: "Outstanding", align: "right", cell: (b) => (n(b.outstanding_paise) > 0 ? `${money(b.outstanding_paise)} due` : "Nothing due"), csv: (b) => n(b.outstanding_paise) / 100 },
    { key: "status", header: "Status", cell: (b) => <StatusBadge status={b.status} />, csv: (b) => b.status },
    {
      key: "files",
      header: "Invoice files",
      csv: (b) => fileCount.get(b.id) ?? 0,
      cell: (b) => {
        const c = fileCount.get(b.id) ?? 0;
        return (
          <Button size="sm" variant="ghost" icon={<Paperclip className="size-4" aria-hidden />} onClick={() => setFilesFor(b.id)} aria-label={`${c ? `Invoice files (${c})` : "Attach invoice"} for ${b.ref}`}>
            {c ? `${c} file${c === 1 ? "" : "s"}` : "Attach invoice"}
          </Button>
        );
      },
    },
    {
      key: "pay",
      header: "",
      csv: () => "",
      cell: (b) =>
        canPay && n(b.outstanding_paise) > 0 && b.status !== "void" ? (
          <Button size="sm" onClick={() => setPayBill(b)}>
            Pay
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Purchases"
        subtitle={
          threshold === undefined
            ? "Orders, goods received and supplier bills"
            : threshold === null
              ? "No spending limit agreed yet · purchases don't need a proposal"
              : `Spending limit ${money(threshold)} · above it needs a passed proposal`
        }
        actions={
          <>
            {canBuy && (
              <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => openAction("new")}>
                New purchase order
              </Button>
            )}
            {canReceive && (
              <Button icon={<PackageCheck className="size-4" aria-hidden />} onClick={() => openAction("receive")}>
                Receive stock
              </Button>
            )}
            {canQuick && (
              <Button icon={<Zap className="size-4" aria-hidden />} onClick={() => openAction("quick")}>
                Quick purchase
              </Button>
            )}
            <ButtonLink to="/app/suppliers" variant="ghost">
              Suppliers
            </ButtonLink>
          </>
        }
      />
      {!canBuy && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with purchasing permission can create orders or receive stock without a PO.</PermissionNote>
        </div>
      )}

      <Tabs
        items={[
          { value: "orders" as Tab, label: "Orders", count: orders.data ? openOrders : undefined },
          { value: "receipts" as Tab, label: "Receipts", count: receipts.data?.length },
          { value: "bills" as Tab, label: "Bills", count: bills.data ? openBills.length : undefined },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "orders" && (
        <Card padded={false}>
          <DataList
            rows={orders.data}
            columns={orderCols}
            rowKey={(o) => o.id}
            href={(o) => `/app/purchases/${o.id}`}
            isLoading={orders.isLoading}
            error={orders.error}
            retry={() => void orders.refetch()}
            exportName="purchase-orders"
            empty={
              <EmptyState
                title="No purchase orders yet"
                body={canBuy ? "Use a PO when you order in advance. For stock that's already arrived, use Receive stock." : "Purchase orders appear here once a founder with purchasing permission creates one."}
                action={canBuy ? <Button onClick={() => openAction("new")}>New purchase order</Button> : undefined}
              />
            }
          />
        </Card>
      )}

      {tab === "receipts" && (
        <Card padded={false}>
          <DataList
            rows={receipts.data}
            columns={receiptCols}
            rowKey={(r) => r.id}
            isLoading={receipts.isLoading}
            error={receipts.error}
            retry={() => void receipts.refetch()}
            exportName="goods-receipts"
            empty={<EmptyState title="Nothing received yet" body="Receipts record what physically arrived, accepted and rejected." />}
          />
        </Card>
      )}

      {tab === "bills" && (
        <>
          {bills.data && (
            <p className="mb-3 text-sm text-muted tabular">
              {openBills.length ? `${money(owed)} owed to suppliers across ${openBills.length} open bill${openBills.length === 1 ? "" : "s"}.` : "No supplier bills are outstanding."}
              {!canPay && openBills.length > 0 && " Only founders with finance permission can record payments."}
            </p>
          )}
          <Card padded={false}>
            <DataList
              rows={bills.data}
              columns={billCols}
              rowKey={(b) => b.id}
              isLoading={bills.isLoading}
              error={bills.error}
              retry={() => void bills.refetch()}
              exportName="supplier-bills"
              empty={<EmptyState title="No supplier bills yet" body="A bill is created automatically when you receive stock (for the accepted units)." />}
            />
          </Card>
        </>
      )}

      <NewPurchaseOrderSheet open={action === "new" && canBuy} onClose={closeAction} />
      <ReceiveSheet open={action === "receive" && canReceive} onClose={closeAction} mode="direct" />
      <ReceiveSheet open={action === "quick" && canQuick} onClose={closeAction} mode="quick" />
      <PayBillSheet bill={payBill} onClose={() => setPayBill(null)} />
      <BillFilesSheet billId={filesFor} bill={bills.data?.find((b) => b.id === filesFor)} onClose={() => setFilesFor(null)} />
    </>
  );
}

/** Supplier invoices (PDF/photo) attached to a bill, stored in the document vault. */
function BillFilesSheet({ billId, bill, onClose }: { billId: string | null; bill?: SupplierBill; onClose: () => void }) {
  return (
    <Sheet open={Boolean(billId)} onClose={onClose} title={bill ? `Files for ${bill.ref}` : "Bill files"} description={bill ? `${bill.supplier_name} · ${money(bill.amount_paise)}` : undefined}>
      {billId && (
        <LinkedFiles
          linkedType="supplier_bill"
          linkedId={billId}
          category="invoice"
          attachLabel="Attach invoice"
          titleFor={(f) => `Invoice · ${bill?.ref ?? "bill"}${bill?.supplier_reference ? ` · ${bill.supplier_reference}` : ""} · ${f.name}`}
          emptyText="No invoice attached yet. Attach the supplier's invoice PDF or a photo of it."
        />
      )}
      <p className="mt-4 text-[12px] text-subtle">Files are private to the founders and kept in Documents. They're never deleted.</p>
    </Sheet>
  );
}
