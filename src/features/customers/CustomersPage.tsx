import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, money } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { Button, Card, Details, EmptyState, LoadingRows, PageHeader, SearchInput, StatusBadge, TextField, TextareaField } from "@/components/ui/ui";
import { formatAddress, type OrderRow, type ShipTo } from "@/features/orders/types";
import { maskPhone } from "./mask";

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  instagram: string | null;
  default_address: ShipTo | null;
  notes: string;
  created_at: string;
  order_count: number;
  lifetime_paise: number;
  last_order_at: string | null;
}

const columns: Column<Customer>[] = [
  { key: "name", header: "Name", primary: true, cell: (c) => c.name },
  { key: "phone", header: "Phone", cell: (c) => (c.phone ? <span className="tabular">{maskPhone(c.phone)}</span> : "—"), csv: (c) => maskPhone(c.phone) },
  { key: "instagram", header: "Instagram", cell: (c) => c.instagram ?? "—", hideOnMobile: true },
  { key: "orders", header: "Orders", align: "right", cell: (c) => `${c.order_count} ${Number(c.order_count) === 1 ? "order" : "orders"}`, csv: (c) => c.order_count },
  { key: "ltv", header: "Lifetime value", align: "right", cell: (c) => money(c.lifetime_paise), csv: (c) => (Number(c.lifetime_paise) / 100).toFixed(2) },
  { key: "last", header: "Last order", cell: (c) => (c.last_order_at ? date(c.last_order_at) : "No orders"), csv: (c) => c.last_order_at?.slice(0, 10) ?? "", hideOnMobile: true },
];

export default function CustomersPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const openId = params.get("id");
  const [adding, setAdding] = useState(false);
  const q = useList<Customer>("v_customers", { order: [{ column: "name" }], limit: 5000 });

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const digits = s.replace(/\D/g, "");
    return (q.data ?? []).filter(
      (c) => !s || [c.name, c.instagram, c.email].some((x) => x && x.toLowerCase().includes(s)) || (digits.length >= 3 && (c.phone ?? "").replace(/\D/g, "").includes(digits)),
    );
  }, [q.data, search]);
  const open = q.data?.find((c) => c.id === openId);
  const canEdit = can("sales.manage");

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Only what's needed to deliver and follow up. Phone numbers are masked in the list."
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
              Add customer
            </Button>
          ) : (
            <span className="text-[13px] text-muted">Only founders with sales permission can add customers</span>
          )
        }
      />
      <Card padded={false}>
        <div className="border-b border-line px-4 py-3">
          <SearchInput value={search} onChange={(v) => set({ q: v || null })} placeholder="Search name, phone or Instagram" />
        </div>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(c) => c.id}
          href={(c) => `/app/customers?id=${c.id}${search ? `&q=${encodeURIComponent(search)}` : ""}`}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName="customers"
          empty={
            search ? (
              <EmptyState title="No customers match your search" />
            ) : (
              <EmptyState title="No customers yet" body="Customers are added automatically when you save an order with a new customer, or you can add one here." />
            )
          }
        />
      </Card>
      {openId && open && <CustomerSheet key={open.id} c={open} canEdit={canEdit} onClose={() => set({ id: null })} />}
      {adding && <CustomerSheet canEdit={canEdit} onClose={() => setAdding(false)} onCreated={(id) => (setAdding(false), set({ id }))} />}
    </>
  );
}

function CustomerSheet({ c, canEdit, onClose, onCreated }: { c?: Customer; canEdit: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const [editing, setEditing] = useState(!c);
  const orders = useList<OrderRow>("v_orders", { filters: [["customer_id", "eq", c?.id ?? ""]], order: [{ column: "created_at", ascending: false }], limit: 20 }, { enabled: Boolean(c) });
  const m = useCommand<{ p: Record<string, unknown> }, string>("save_customer", { success: c ? "Customer updated." : "Customer added.", silent: true });
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { name: c?.name ?? "", phone: c?.phone ?? "", instagram: c?.instagram ?? "", email: c?.email ?? "", notes: c?.notes ?? "" },
  });
  const e = formState.errors;

  return (
    <Sheet
      open
      onClose={onClose}
      title={c ? (editing ? `Edit ${c.name}` : c.name) : "Add customer"}
      description={c && !editing ? `Customer since ${date(c.created_at)}` : "Keep it minimal: a name and one way to reach them is enough."}
      footer={
        editing ? (
          <>
            <Button variant="ghost" onClick={c ? () => setEditing(false) : onClose}>
              {c ? "Back" : "Close"}
            </Button>
            <Button type="submit" form="customer-form" variant="primary" loading={m.isPending}>
              Save
            </Button>
          </>
        ) : canEdit ? (
          <Button onClick={() => setEditing(true)}>Edit details</Button>
        ) : undefined
      }
    >
      {editing ? (
        <form
          id="customer-form"
          className="grid gap-4"
          onSubmit={handleSubmit((v) =>
            m.mutate(
              { p: { ...(c ? { id: c.id } : {}), name: v.name.trim(), phone: v.phone.trim(), instagram: v.instagram.trim(), email: v.email.trim(), notes: v.notes.trim() } },
              { onSuccess: (id) => (c ? setEditing(false) : onCreated?.(id)) },
            ),
          )}
        >
          <TextField label="Name" autoComplete="off" error={e.name?.message} {...register("name", { validate: (x) => Boolean(x.trim()) || "Enter a name" })} />
          <TextField
            label="Phone"
            optional
            inputMode="tel"
            autoComplete="off"
            error={e.phone?.message}
            {...register("phone", { validate: (x) => !x.trim() || /^\+?[\d\s-]{7,15}$/.test(x.trim()) || "Use digits only, e.g. 98xxxxxx01" })}
          />
          <TextField label="Instagram" optional placeholder="@handle" autoComplete="off" {...register("instagram")} />
          <TextField
            label="Email"
            optional
            type="email"
            autoComplete="off"
            error={e.email?.message}
            {...register("email", { validate: (x) => !x.trim() || /^\S+@\S+\.\S+$/.test(x.trim()) || "Check the email address" })}
          />
          <TextareaField label="Notes" optional hint="Sizes they like, delivery preferences. Avoid sensitive personal details." {...register("notes")} />
          {m.error && (
            <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
              {errorMessage(m.error)}
            </p>
          )}
          {!canEdit && <p className="text-sm text-muted">Only founders with sales permission can save customers.</p>}
        </form>
      ) : c ? (
        <div className="space-y-6">
          <Details
            items={[
              ["Phone", c.phone ? <a href={`tel:${c.phone}`} className="tabular underline-offset-2 hover:underline">{c.phone}</a> : "—"],
              ["Instagram", c.instagram ?? "—"],
              ["Email", c.email ? <a href={`mailto:${c.email}`} className="underline-offset-2 hover:underline">{c.email}</a> : "—"],
              ["Orders", c.order_count],
              ["Lifetime value", <span className="tabular">{money(c.lifetime_paise)}</span>],
              ["Last order", c.last_order_at ? date(c.last_order_at) : "—"],
              ...(c.default_address && formatAddress(c.default_address) ? ([["Saved address", <span className="whitespace-pre-line">{formatAddress(c.default_address)}</span>]] as [string, ReactNode][]) : []),
              ...(c.notes ? ([["Notes", <span className="whitespace-pre-line">{c.notes}</span>]] as [string, ReactNode][]) : []),
            ]}
          />
          <div>
            <h3 className="mb-2 text-sm font-medium">Orders</h3>
            {orders.isLoading ? (
              <LoadingRows rows={2} />
            ) : orders.data?.length ? (
              <ul className="divide-y divide-line rounded-lg border border-line text-sm">
                {orders.data.map((o) => (
                  <li key={o.id}>
                    <Link to={`/app/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-ivory/60">
                      <span>
                        <span className="font-medium">{o.ref}</span> <span className="text-muted">· {date(o.created_at)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="tabular">{money(o.total_paise)}</span>
                        <StatusBadge status={o.order_status} prefix="Order" />
                        <StatusBadge status={o.payment_status} prefix="Payment" />
                        <StatusBadge status={o.fulfilment_status} prefix="Fulfilment" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No orders yet.</p>
            )}
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}
