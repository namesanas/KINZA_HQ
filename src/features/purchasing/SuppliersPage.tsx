import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList } from "@/lib/queries";
import { date, money } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";
import { Badge, Button, EmptyState, Card, PageHeader, SearchInput, SelectField, StatusBadge, Tabs, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, PermissionNote } from "@/features/inventory/form-bits";
import { n, useSheetForm } from "@/features/inventory/stock";
import { SUPPLIER_KINDS, useSuppliers, type Supplier, type SupplierBill } from "./shared";

type Tab = "active" | "inactive";
const kindLabel = (k: string) => SUPPLIER_KINDS.find((x) => x.value === k)?.label ?? k;

export default function SuppliersPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>("active");
  const [search, setSearch] = useState("");
  const suppliers = useSuppliers();
  const bills = useList<SupplierBill>("v_supplier_bills", { filters: [["status", "in", ["open", "partial"]]] });
  const canEdit = can("purchasing.manage");

  const owed = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of bills.data ?? []) m.set(b.supplier_id, (m.get(b.supplier_id) ?? 0) + n(b.outstanding_paise));
    return m;
  }, [bills.data]);

  const selectedId = params.get("id");
  const isNew = params.get("action") === "new";
  const selected = selectedId ? suppliers.data?.find((s) => s.id === selectedId) ?? null : null;
  const sheetOpen = isNew || Boolean(selected);
  const closeSheet = () => setParams({}, { replace: true });

  const rows = (suppliers.data ?? []).filter((s) => (tab === "active" ? s.active : !s.active) && (!search.trim() || s.name.toLowerCase().includes(search.trim().toLowerCase())));

  const columns: Column<Supplier>[] = [
    { key: "name", header: "Name", primary: true, cell: (s) => s.name },
    { key: "kind", header: "Kind", cell: (s) => kindLabel(s.kind), csv: (s) => s.kind },
    { key: "contact", header: "Contact", cell: (s) => [s.contact_name, s.phone].filter(Boolean).join(" · ") || "—", csv: (s) => [s.contact_name, s.phone, s.email].filter(Boolean).join(" ") },
    { key: "lead", header: "Lead time", cell: (s) => (s.lead_time_days === null ? "Lead time not set" : `${s.lead_time_days} day${s.lead_time_days === 1 ? "" : "s"} lead time`), csv: (s) => s.lead_time_days ?? "" },
    { key: "terms", header: "Payment terms", cell: (s) => s.payment_terms || "—", hideOnMobile: true },
    {
      key: "owed",
      header: "Open bills",
      align: "right",
      csv: (s) => (owed.get(s.id) ?? 0) / 100,
      cell: (s) => (owed.get(s.id) ? <span className="text-warn">{money(owed.get(s.id))} owed</span> : <span className="text-subtle">Nothing owed</span>),
    },
  ];

  return (
    <>
      <PageHeader
        back="/app/purchases"
        title="Suppliers"
        subtitle="Blank, printing and packaging vendors"
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setParams({ action: "new" })}>
              Add supplier
            </Button>
          ) : undefined
        }
      />
      {!canEdit && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with purchasing permission can add or edit suppliers.</PermissionNote>
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <Tabs
          items={[
            { value: "active" as Tab, label: "Active", count: suppliers.data?.filter((s) => s.active).length },
            { value: "inactive" as Tab, label: "Inactive", count: suppliers.data?.filter((s) => !s.active).length },
          ]}
          value={tab}
          onChange={setTab}
        />
        <SearchInput value={search} onChange={setSearch} placeholder="Search suppliers" />
      </div>
      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(s) => s.id}
          href={(s) => `/app/suppliers?id=${s.id}`}
          isLoading={suppliers.isLoading}
          error={suppliers.error}
          retry={() => void suppliers.refetch()}
          exportName="suppliers"
          empty={
            <EmptyState
              title={tab === "active" ? "No suppliers yet" : "No inactive suppliers"}
              body={tab === "active" ? "Add the vendors you buy blanks, printing and packaging from." : undefined}
              action={tab === "active" && canEdit ? <Button onClick={() => setParams({ action: "new" })}>Add supplier</Button> : undefined}
            />
          }
        />
      </Card>

      <SupplierSheet open={sheetOpen} supplier={selected} onClose={closeSheet} canEdit={canEdit} bills={(bills.data ?? []).filter((b) => b.supplier_id === selected?.id)} />
    </>
  );
}

type Form = { name: string; kind: Supplier["kind"]; contact_name: string; phone: string; email: string; payment_terms: string; lead_time_days: string; min_order_qty: string; notes: string };

function SupplierSheet({ open, supplier, onClose, canEdit, bills }: { open: boolean; supplier: Supplier | null; onClose: () => void; canEdit: boolean; bills: SupplierBill[] }) {
  const save = useCommand<Record<string, unknown>, string>("save_supplier", { success: supplier ? "Supplier saved" : "Supplier added" });
  const toggle = useCommand<Record<string, unknown>, string>("save_supplier", { success: supplier?.active ? "Supplier deactivated" : "Supplier reactivated" });
  const [err, setErr] = useState<unknown>(null);
  const s = supplier;
  const { register, handleSubmit, formState } = useSheetForm<Form>(open, {
    name: s?.name ?? "",
    kind: s?.kind ?? "garments",
    contact_name: s?.contact_name ?? "",
    phone: s?.phone ?? "",
    email: s?.email ?? "",
    payment_terms: s?.payment_terms ?? "",
    lead_time_days: s?.lead_time_days === null || s?.lead_time_days === undefined ? "" : String(s.lead_time_days),
    min_order_qty: s?.min_order_qty === null || s?.min_order_qty === undefined ? "" : String(s.min_order_qty),
    notes: s?.notes ?? "",
  });
  const e = formState.errors;
  const intOrNull = (x: string) => (x.trim() === "" ? null : Number(x));
  const payload = (f: Form) => ({
    ...(s ? { id: s.id } : {}),
    name: f.name.trim(),
    kind: f.kind,
    contact_name: f.contact_name.trim() || null,
    phone: f.phone.trim() || null,
    email: f.email.trim() || null,
    payment_terms: f.payment_terms.trim() || null,
    lead_time_days: intOrNull(f.lead_time_days),
    min_order_qty: intOrNull(f.min_order_qty),
    notes: f.notes.trim(),
  });

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await save.mutateAsync({ p: payload(f) });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  const setActive = async (active: boolean) => {
    if (!s) return;
    setErr(null);
    try {
      // save_supplier overwrites every field, so send the saved values with the new flag
      await toggle.mutateAsync({
        p: { id: s.id, name: s.name, kind: s.kind, contact_name: s.contact_name, phone: s.phone, email: s.email, payment_terms: s.payment_terms, lead_time_days: s.lead_time_days, min_order_qty: s.min_order_qty, notes: s.notes, active },
      });
      onClose();
    } catch (x) {
      setErr(x);
    }
  };

  const intRule = { validate: (x: string) => x.trim() === "" || /^\d+$/.test(x.trim()) || "Whole number." };
  const owed = bills.reduce((t, b) => t + n(b.outstanding_paise), 0);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={s ? s.name : "Add supplier"}
      description={s ? `${kindLabel(s.kind)}${s.active ? "" : " · inactive"}` : undefined}
      footer={
        canEdit ? (
          <>
            {s && (
              <Button variant={s.active ? "danger" : "secondary"} className="mr-auto" loading={toggle.isPending} onClick={() => void setActive(!s.active)}>
                {s.active ? "Deactivate" : "Reactivate"}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="supplier-form" loading={save.isPending}>
              {s ? "Save changes" : "Add supplier"}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {s && (
        <div className="mb-5 rounded-lg border border-line p-3 text-sm">
          <p className="font-medium">
            Open bills {owed > 0 ? <Badge tone="warn">{money(owed)} owed</Badge> : <span className="font-normal text-muted">· nothing owed</span>}
          </p>
          {bills.length > 0 && (
            <ul className="mt-2 space-y-1">
              {bills.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 tabular">
                  <span>
                    {b.ref} · {date(b.bill_date)}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    {money(b.outstanding_paise)} <StatusBadge status={b.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {bills.length > 0 && (
            <Link to="/app/purchases?tab=bills" className="mt-2 inline-block text-[13px] underline">
              Pay in Purchases → Bills
            </Link>
          )}
        </div>
      )}
      <form id="supplier-form" onSubmit={submit} className="space-y-4" noValidate>
        <fieldset disabled={!canEdit} className="space-y-4">
          <TextField label="Name" error={e.name?.message} {...register("name", { validate: (x) => x.trim().length > 0 || "Name is required." })} />
          <SelectField label="Kind" {...register("kind")}>
            {SUPPLIER_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </SelectField>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Contact person" optional {...register("contact_name")} />
            <TextField label="Phone" optional type="tel" inputMode="tel" {...register("phone")} />
          </div>
          <TextField label="Email" optional type="email" {...register("email")} />
          <TextField label="Payment terms" optional placeholder="e.g. 50% advance, rest on delivery" {...register("payment_terms")} />
          <div className="grid grid-cols-2 gap-4">
            <TextField label="Lead time (days)" optional inputMode="numeric" error={e.lead_time_days?.message} {...register("lead_time_days", intRule)} />
            <TextField label="Minimum order" optional inputMode="numeric" error={e.min_order_qty?.message} {...register("min_order_qty", intRule)} />
          </div>
          <TextareaField label="Notes" optional {...register("notes")} />
        </fieldset>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
