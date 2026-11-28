import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, label } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { Button, Card, Details, EmptyState, Input, PageHeader, SearchInput, SelectField, StatusBadge, Tabs, TextareaField } from "@/components/ui/ui";

interface ReturnLine {
  id: string;
  order_line_id: string;
  sku: string;
  title: string;
  qty: number;
  restocked: number;
  written_off: number;
}
interface ReturnRow {
  id: string;
  ref: string;
  order_id: string;
  order_ref: string;
  customer_name: string | null;
  status: "requested" | "received" | "closed" | "rejected";
  kind: string;
  reason: string;
  notes: string;
  location_id: string | null;
  created_at: string;
  received_at: string | null;
  closed_at: string | null;
  lines: ReturnLine[] | null;
}
interface Location {
  id: string;
  name: string;
  is_default: boolean;
  active: boolean;
}

type View = ReturnRow["status"];
const VIEWS: { value: View; label: string }[] = [
  { value: "requested", label: "Requested" },
  { value: "received", label: "In quarantine" },
  { value: "closed", label: "Closed" },
  { value: "rejected", label: "Rejected" },
];

const KIND: Record<string, string> = { return: "Return", rto: "RTO", exchange: "Exchange" };
const units = (r: ReturnRow) => (r.lines ?? []).reduce((n, l) => n + Number(l.qty), 0);

const columns: Column<ReturnRow>[] = [
  { key: "ref", header: "Return", primary: true, cell: (r) => r.ref },
  { key: "order", header: "Order", cell: (r) => r.order_ref },
  { key: "customer", header: "Customer", cell: (r) => r.customer_name ?? "No customer", csv: (r) => r.customer_name ?? "" },
  { key: "kind", header: "Type", cell: (r) => KIND[r.kind] ?? label(r.kind) },
  {
    key: "items",
    header: "Items",
    hideOnMobile: true,
    cell: (r) => (r.lines ?? []).map((l) => `${l.sku} ×${l.qty}`).join(", "),
  },
  { key: "units", header: "Units", align: "right", hideOnMobile: true, cell: (r) => units(r) },
  { key: "date", header: "Opened", cell: (r) => date(r.created_at), csv: (r) => r.created_at.slice(0, 10) },
  { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} />, csv: (r) => r.status },
];

export default function ReturnsPage() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === params.get("view")) ? params.get("view") : "requested") as View;
  const openId = params.get("id");
  const search = params.get("q") ?? "";
  const q = useList<ReturnRow>("v_returns", { order: [{ column: "created_at", ascending: false }], limit: 1000 });

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (q.data ?? []).forEach((r) => (c[r.status] = (c[r.status] ?? 0) + 1));
    return c;
  }, [q.data]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? []).filter((r) => r.status === view).filter((r) => !s || [r.ref, r.order_ref, r.customer_name].some((x) => x && x.toLowerCase().includes(s)));
  }, [q.data, view, search]);
  const open = q.data?.find((r) => r.id === openId);

  return (
    <>
      <PageHeader title="Returns" subtitle="Returned goods sit in quarantine until someone inspects them. Only then do they go back to sellable stock or get written off." />
      <Tabs items={VIEWS.map((v) => ({ ...v, count: q.data ? (counts[v.value] ?? 0) : undefined }))} value={view} onChange={(v) => set({ view: v, id: null })} />
      <Card padded={false}>
        <div className="border-b border-line px-4 py-3">
          <SearchInput value={search} onChange={(v) => set({ q: v || null })} placeholder="Search return, order or customer" />
        </div>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          href={(r) => `/app/returns?view=${r.status}&id=${r.id}${search ? `&q=${encodeURIComponent(search)}` : ""}`}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName={`returns-${view}`}
          empty={
            search ? (
              <EmptyState title="No returns match your search" />
            ) : (
              <EmptyState
                title={view === "requested" ? "No returns waiting" : view === "received" ? "Nothing in quarantine" : `No ${view} returns`}
                body={view === "requested" ? "Start a return from a dispatched or delivered order." : undefined}
                action={view === "requested" ? <Link to="/app/orders?view=done" className="text-sm underline underline-offset-2">Delivered orders</Link> : undefined}
              />
            )
          }
        />
      </Card>
      {openId && open && <ReturnSheet key={open.id} r={open} onClose={() => set({ id: null })} />}
      {openId && q.data && !open && (
        <p className="mt-4 text-sm text-muted" role="status">
          That return could not be found.
        </p>
      )}
    </>
  );
}

type Mode = "view" | "receive" | "inspect" | "reject";

function ReturnSheet({ r, onClose }: { r: ReturnRow; onClose: () => void }) {
  const { can } = useSession();
  const [mode, setMode] = useState<Mode>("view");
  const ops = can("operations");
  const canReject = can("sales.manage") || ops;
  const back = () => setMode("view");

  const title = mode === "receive" ? `Receive ${r.ref}` : mode === "inspect" ? `Inspect ${r.ref}` : mode === "reject" ? `Reject ${r.ref}` : r.ref;
  const description =
    mode === "receive"
      ? "Record that the parcel has physically arrived. Items go into quarantine (not sellable) at their original cost."
      : mode === "inspect"
        ? "Decide every unit: restock it as sellable, or write it off as damaged."
        : mode === "reject"
          ? "Close the request without receiving anything. Stock and money don't change."
          : `${KIND[r.kind] ?? label(r.kind)} for order ${r.order_ref}`;

  return (
    <Sheet open onClose={onClose} title={title} description={description} wide={mode === "inspect"}>
      {mode === "view" && (
        <div className="space-y-5">
          <div className="flex items-center gap-2">
            <StatusBadge status={r.status} />
            {r.status === "received" && <span className="text-sm text-warn">In quarantine, waiting for inspection</span>}
          </div>
          <Details
            items={[
              ["Order", <Link to={`/app/orders/${r.order_id}`} className="underline underline-offset-2">{r.order_ref}</Link>],
              ["Customer", r.customer_name ?? "No customer"],
              ["Reason", r.reason],
              ["Opened", dateTime(r.created_at)],
              ["Received", r.received_at ? dateTime(r.received_at) : "—"],
              ["Closed", r.closed_at ? dateTime(r.closed_at) : "—"],
              ...(r.notes ? ([["Notes", r.notes]] as [string, string][]) : []),
            ]}
          />
          <div>
            <h3 className="mb-2 text-sm font-medium">Items</h3>
            <ul className="divide-y divide-line rounded-lg border border-line text-sm">
              {(r.lines ?? []).map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium">{l.sku}</span>
                    <span className="block text-[13px] text-muted">{l.title}</span>
                  </span>
                  <span className="shrink-0 text-right tabular">
                    ×{l.qty}
                    {r.status === "closed" && (
                      <span className="block text-[12px] text-muted">
                        {l.restocked} restocked · {l.written_off} written off
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {(r.status === "requested" || r.status === "received") && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {r.status === "requested" && (
                <>
                  <Button variant="primary" disabled={!ops} onClick={() => setMode("receive")}>
                    Receive parcel
                  </Button>
                  <Button variant="danger" disabled={!canReject} onClick={() => setMode("reject")}>
                    Reject
                  </Button>
                </>
              )}
              {r.status === "received" && (
                <Button variant="primary" disabled={!ops} onClick={() => setMode("inspect")}>
                  Inspect
                </Button>
              )}
              {!ops && <p className="w-full text-[13px] text-muted">Receiving and inspecting need operations permission.</p>}
            </div>
          )}
        </div>
      )}
      {mode === "receive" && <ReceiveForm r={r} onBack={back} onDone={back} />}
      {mode === "inspect" && <InspectForm r={r} onBack={back} onDone={back} />}
      {mode === "reject" && <RejectForm r={r} onBack={back} onDone={back} />}
    </Sheet>
  );
}

function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
      {errorMessage(error)}
    </p>
  );
}

function Actions({ onBack, label, loading, variant = "primary", disabled }: { onBack: () => void; label: string; loading: boolean; variant?: "primary" | "danger"; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
      <Button variant="ghost" onClick={onBack}>
        Back
      </Button>
      <Button type="submit" variant={variant} loading={loading} disabled={disabled}>
        {label}
      </Button>
    </div>
  );
}

function ReceiveForm({ r, onBack, onDone }: { r: ReturnRow; onBack: () => void; onDone: () => void }) {
  const idem = useIdempotencyKey("receive");
  const locations = useList<Location>("stock_locations", { filters: [["active", "eq", true]], order: [{ column: "name" }] });
  const m = useCommand<{ p_return: string; p_location: string | null; p_idempotency_key: string }>("receive_return", {
    success: `${r.ref} received into quarantine.`,
    silent: true,
  });
  const [loc, setLoc] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate({ p_return: r.id, p_location: loc || null, p_idempotency_key: idem.key }, { onSuccess: () => (idem.reset(), onDone()) });
      }}
    >
      <SelectField label="Received at" value={loc} onChange={(e) => setLoc(e.target.value)} disabled={locations.isLoading}>
        <option value="">Default location{locations.data?.find((l) => l.is_default) ? ` (${locations.data.find((l) => l.is_default)!.name})` : ""}</option>
        {(locations.data ?? [])
          .filter((l) => !l.is_default)
          .map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
      </SelectField>
      <p className="text-sm text-muted">
        {units(r)} {units(r) === 1 ? "unit" : "units"} will be added to quarantine. They aren't sellable until inspected.
      </p>
      <FormError error={m.error} />
      <Actions onBack={onBack} label="Receive into quarantine" loading={m.isPending} />
    </form>
  );
}

function InspectForm({ r, onBack, onDone }: { r: ReturnRow; onBack: () => void; onDone: () => void }) {
  const idem = useIdempotencyKey("inspect");
  const lines = r.lines ?? [];
  const m = useCommand<{ p_return: string; p: Record<string, unknown>; p_idempotency_key: string }>("inspect_return", { success: `${r.ref} inspected and closed.`, silent: true });
  const { register, handleSubmit, watch, formState } = useForm({
    defaultValues: {
      note: "",
      lines: Object.fromEntries(lines.map((l) => [l.id, { restock: String(l.qty), write_off: "0" }])) as Record<string, { restock: string; write_off: string }>,
    },
  });
  const values = watch("lines");
  const bad = lines.filter((l) => {
    const v = values?.[l.id];
    const a = Number(v?.restock || 0);
    const b = Number(v?.write_off || 0);
    return !/^\d*$/.test(v?.restock ?? "") || !/^\d*$/.test(v?.write_off ?? "") || a + b !== Number(l.qty);
  });
  const wo = lines.reduce((n, l) => n + Number(values?.[l.id]?.write_off || 0), 0);
  return (
    <form
      className="space-y-4"
      onSubmit={handleSubmit((v) => {
        if (bad.length) return;
        m.mutate(
          {
            p_return: r.id,
            p: {
              note: v.note.trim() || undefined,
              lines: lines.map((l) => ({ return_line_id: l.id, restock_qty: Number(v.lines[l.id].restock || 0), write_off_qty: Number(v.lines[l.id].write_off || 0) })),
            },
            p_idempotency_key: idem.key,
          },
          { onSuccess: () => (idem.reset(), onDone()) },
        );
      })}
    >
      <ul className="divide-y divide-line rounded-lg border border-line">
        {lines.map((l) => {
          const off = bad.includes(l);
          return (
            <li key={l.id} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_110px_110px] sm:items-end">
              <div className="min-w-0 text-sm">
                <p className="font-medium">
                  {l.sku} <span className="font-normal text-muted">· {l.qty} returned</span>
                </p>
                <p className="text-[13px] text-muted">{l.title}</p>
                {off && (
                  <p className="text-[13px] text-bad" role="alert">
                    Restock + write-off must equal {l.qty}.
                  </p>
                )}
              </div>
              <label className="text-sm">
                <span className="mb-1 block font-medium">Restock</span>
                <Input inputMode="numeric" aria-invalid={off} aria-label={`Restock quantity for ${l.sku}`} {...register(`lines.${l.id}.restock` as const)} />
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium">Write off</span>
                <Input inputMode="numeric" aria-invalid={off} aria-label={`Write-off quantity for ${l.sku}`} {...register(`lines.${l.id}.write_off` as const)} />
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">
        Restocked units become sellable again. {wo > 0 ? `${wo} written-off ${wo === 1 ? "unit is" : "units are"} removed from stock and posted as a loss.` : "Nothing will be written off."}
      </p>
      <TextareaField label="Inspection note" optional {...register("note")} />
      {formState.isSubmitted && bad.length > 0 && <p className="text-sm text-bad">Fix the highlighted lines first.</p>}
      <FormError error={m.error} />
      <Actions onBack={onBack} label="Save inspection" loading={m.isPending} disabled={bad.length > 0} />
    </form>
  );
}

function RejectForm({ r, onBack, onDone }: { r: ReturnRow; onBack: () => void; onDone: () => void }) {
  const m = useCommand<{ p_return: string; p_note: string }>("reject_return", { success: `${r.ref} rejected.`, silent: true });
  const { register, handleSubmit, formState } = useForm({ defaultValues: { note: "" } });
  return (
    <form className="space-y-4" onSubmit={handleSubmit((v) => m.mutate({ p_return: r.id, p_note: v.note.trim() }, { onSuccess: onDone }))}>
      <TextareaField
        label="Why is it rejected?"
        placeholder="Outside the return window, item was worn…"
        error={formState.errors.note?.message}
        {...register("note", { validate: (v) => v.trim().length >= 3 || "Add a short reason" })}
      />
      <FormError error={m.error} />
      <Actions onBack={onBack} label="Reject return" variant="danger" loading={m.isPending} />
    </form>
  );
}
