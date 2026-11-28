import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList } from "@/lib/queries";
import { date } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";
import { Button, Card, EmptyState, PageHeader, SelectField, StatusBadge, Tabs, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, Note, PermissionNote } from "@/features/inventory/form-bits";
import { LocationOptions } from "@/features/inventory/stock-sheets";
import { defaultLocationId, intRule, n, useLocations, useSheetForm, useStockItems } from "@/features/inventory/stock";
import { useSuppliers } from "@/features/purchasing/shared";
import { useState } from "react";
import { ACTIVE_STATUSES, METHODS, methodLabel, type Job } from "./jobs";

type Tab = "active" | "completed" | "cancelled";

export default function ProductionPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (["active", "completed", "cancelled"].includes(params.get("tab") ?? "") ? params.get("tab") : "active") as Tab;
  const jobs = useList<Job>("v_production_jobs", { order: [{ column: "created_at", ascending: false }] });
  const canOps = can("operations");

  const match = (j: Job, t: Tab) => (t === "active" ? ACTIVE_STATUSES.includes(j.status) : j.status === t);
  const rows = (jobs.data ?? []).filter((j) => match(j, tab));
  const count = (t: Tab) => (jobs.data ? jobs.data.filter((j) => match(j, t)).length : undefined);

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === "active") next.delete("tab");
    else next.set("tab", t);
    setParams(next, { replace: true });
  };
  const open = params.get("action") === "new";
  const setOpen = (o: boolean) => {
    const next = new URLSearchParams(params);
    if (o) next.set("action", "new");
    else next.delete("action");
    setParams(next, { replace: !o });
  };

  const columns: Column<Job>[] = [
    { key: "ref", header: "Run", cell: (j) => j.ref },
    { key: "title", header: "Title", primary: true, cell: (j) => j.title },
    { key: "output", header: "Output", cell: (j) => j.output_sku },
    { key: "status", header: "Status", cell: (j) => <StatusBadge status={j.status} />, csv: (j) => j.status },
    { key: "planned", header: "Planned", align: "right", cell: (j) => `${n(j.planned_qty)} planned`, csv: (j) => n(j.planned_qty) },
    {
      key: "result",
      header: "Good / rejected",
      align: "right",
      csv: (j) => (j.good_qty === null ? "" : `${j.good_qty}/${j.rejected_qty}`),
      cell: (j) => (j.good_qty === null ? "—" : `${n(j.good_qty)} good · ${n(j.rejected_qty)} rejected`),
    },
    { key: "method", header: "Method", cell: (j) => methodLabel(j.method), hideOnMobile: true },
    { key: "vendor", header: "Vendor", cell: (j) => j.vendor_name ?? "In-house", hideOnMobile: true },
    { key: "owner", header: "Owner", cell: (j) => j.owner_name ?? "—", hideOnMobile: true },
    { key: "created", header: "Started", cell: (j) => date(j.created_at), csv: (j) => j.created_at, hideOnMobile: true },
  ];

  return (
    <>
      <PageHeader
        title="Production"
        subtitle="Print runs: blanks go in, finished tees come out after QC"
        actions={
          canOps ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
              New print run
            </Button>
          ) : undefined
        }
      />
      {!canOps && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with operations permission can start print runs.</PermissionNote>
        </div>
      )}
      <Tabs
        items={[
          { value: "active" as Tab, label: "Active", count: count("active") },
          { value: "completed" as Tab, label: "Completed", count: count("completed") },
          { value: "cancelled" as Tab, label: "Cancelled", count: count("cancelled") },
        ]}
        value={tab}
        onChange={setTab}
      />
      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(j) => j.id}
          href={(j) => `/app/production/${j.id}`}
          isLoading={jobs.isLoading}
          error={jobs.error}
          retry={() => void jobs.refetch()}
          exportName={`print-runs-${tab}`}
          empty={
            tab === "active" ? (
              <EmptyState title="No print runs in progress" body="Start one when you send blanks to be printed." action={canOps ? <Button onClick={() => setOpen(true)}>New print run</Button> : undefined} />
            ) : (
              <EmptyState title={tab === "completed" ? "No completed print runs yet" : "No cancelled print runs"} />
            )
          }
        />
      </Card>
      <NewJobSheet open={open && canOps} onClose={() => setOpen(false)} />
    </>
  );
}

/** Approved design versions (one per design at most), labelled with the design code and title. */
function useApprovedArtwork(enabled: boolean) {
  const versions = useList<{ id: string; design_id: string; version_no: number }>("design_versions", { columns: "id,design_id,version_no", filters: [["status", "eq", "approved"]] }, { enabled });
  const designs = useList<{ id: string; code: string; title: string }>("designs", { columns: "id,code,title", order: [{ column: "code" }] }, { enabled });
  const byId = new Map((designs.data ?? []).map((d) => [d.id, d]));
  const options = (versions.data ?? [])
    .map((v) => ({ ...v, code: byId.get(v.design_id)?.code ?? "", title: byId.get(v.design_id)?.title ?? "" }))
    .filter((v) => v.code)
    .sort((a, b) => a.code.localeCompare(b.code));
  return { options, isLoading: versions.isLoading || designs.isLoading, error: versions.error ?? designs.error };
}

type Form = { title: string; output_item_id: string; planned_qty: string; method: string; vendor_supplier_id: string; owner_founder_id: string; wip_location_id: string; design_ref: string; design_version_id: string; notes: string };

function NewJobSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const items = useStockItems();
  const suppliers = useSuppliers();
  const locations = useLocations();
  const founders = useList<{ id: string; full_name: string; status: string }>("founders", { order: [{ column: "full_name" }] });
  const artwork = useApprovedArtwork(open);
  const cmd = useCommand<Record<string, unknown>, string>("create_production_job", { success: "Print run created" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState, watch, setValue } = useSheetForm<Form>(open, {
    title: "",
    output_item_id: "",
    planned_qty: "",
    method: "dtf",
    vendor_supplier_id: "",
    owner_founder_id: "",
    wip_location_id: defaultLocationId(locations.data),
    design_ref: "",
    design_version_id: "",
    notes: "",
  });
  const e = formState.errors;
  const vendor = watch("vendor_supplier_id");
  const locs = locations.data ?? [];
  const finished = (items.data ?? []).filter((i) => i.kind === "finished" && i.active);
  const printers = (suppliers.data ?? []).filter((s) => s.active && s.kind === "printing");
  const vendorLoc = vendor ? locs.find((l) => l.active && l.kind === "vendor" && l.supplier_id === vendor) : undefined;

  const vendorField = register("vendor_supplier_id");

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      const id = await cmd.mutateAsync({
        p: {
          title: f.title.trim(),
          output_item_id: f.output_item_id,
          planned_qty: Number(f.planned_qty),
          method: f.method,
          vendor_supplier_id: f.vendor_supplier_id || null,
          owner_founder_id: f.owner_founder_id || null,
          wip_location_id: f.wip_location_id || null,
          design_ref: f.design_ref.trim() || artwork.options.find((a) => a.id === f.design_version_id)?.code || "",
          design_version_id: f.design_version_id || null,
          notes: f.notes.trim(),
        },
      });
      onClose();
      nav(`/app/production/${id}`);
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New print run"
      description="Creates a draft. Nothing moves until you issue materials."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="job-form" loading={cmd.isPending}>
            Create print run
          </Button>
        </>
      }
    >
      <form id="job-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" placeholder="e.g. Drop 02 · Black L · 20 pcs" error={e.title?.message} {...register("title", { validate: (x) => x.trim().length > 0 || "Give the run a title." })} />
        <SelectField label="Output (finished item)" error={e.output_item_id?.message} hint={!finished.length && !items.isLoading ? "No finished items yet: create a product first." : undefined} {...register("output_item_id", { required: "Choose what this run produces." })}>
          <option value="">Choose a product variant…</option>
          {finished.map((i) => (
            <option key={i.id} value={i.id}>
              {`${i.sku} · ${i.name}`}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-4">
          <TextField label="Planned qty" inputMode="numeric" error={e.planned_qty?.message} {...register("planned_qty", intRule())} />
          <SelectField label="Method" {...register("method")}>
            {METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </SelectField>
        </div>
        <SelectField
          label="Printing vendor"
          optional
          hint={!printers.length && !suppliers.isLoading ? "No printing suppliers yet. Leave empty for in-house." : undefined}
          {...vendorField}
          onChange={(ev) => {
            void vendorField.onChange(ev);
            const loc = locs.find((l) => l.active && l.kind === "vendor" && l.supplier_id === ev.target.value);
            if (loc) setValue("wip_location_id", loc.id);
          }}
        >
          <option value="">In-house</option>
          {printers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Where the blanks sit while printing" hint={vendor && !vendorLoc ? "Outsourced? Add a vendor location for this printer in Inventory to track stock held there." : "Work-in-progress location."} {...register("wip_location_id")}>
          <LocationOptions locations={locs} />
        </SelectField>
        <SelectField label="Owner" optional {...register("owner_founder_id")}>
          <option value="">No owner</option>
          {(founders.data ?? [])
            .filter((f) => f.status === "active")
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.full_name}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="Artwork version"
          optional
          hint={artwork.isLoading ? "Loading approved artwork…" : artwork.error ? "Couldn't load approved artwork." : !artwork.options.length ? "No approved artwork yet. Approve a version on a design first, or leave this empty." : "Only approved versions can be printed."}
          {...register("design_version_id")}
        >
          <option value="">No linked artwork</option>
          {artwork.options.map((a) => (
            <option key={a.id} value={a.id}>
              {`${a.code} · ${a.title} · v${a.version_no}`}
            </option>
          ))}
        </SelectField>
        <TextField label="Design reference" optional placeholder="Design code or artwork link" {...register("design_ref")} />
        <TextareaField label="Notes" optional {...register("notes")} />
        <Note>Next: issue blanks and packaging, add printing costs, then complete with QC.</Note>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
