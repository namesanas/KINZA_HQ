import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Download, Plus, Upload } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { dateTime, label } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { downloadCsv } from "@/lib/csv";
import { Badge, Button, Card, Checkbox, EmptyState, Field, PageHeader, Select, SelectField, Tabs, TextField } from "@/components/ui/ui";
import { DataList } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";
import { FIELDS, TEMPLATE, guessMapping, parseCsv, toImportRows } from "./csv";

type Tab = "import" | "listings" | "channels";
interface Channel { id: string; code: string; name: string; kind: string; active: boolean }
interface Listing { id: string; channel_code: string; channel_name: string; external_listing_id: string; sku: string; product_title: string; size: string; colour: string; url: string; status: string; variant_id: string }
interface Report { row: number; external_ref: string; status: string; message?: string; order_ref?: string; order_id?: string; lines?: number }
interface ImportResult { dry_run: boolean; created: number; duplicates: number; errors: number; report: Report[] }

export default function ChannelsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (["import", "listings", "channels"].includes(params.get("tab") ?? "") ? params.get("tab") : "import") as Tab;
  const { can } = useSession();
  const canEdit = can("sales.manage");
  const channels = useList<Channel>("channels", { order: [{ column: "name" }] });
  return (
    <>
      <PageHeader title="Channels & import" subtitle="All channels share one stock pool. Marketplace orders come in by CSV for now. Live connections are added only when sales justify them." />
      {!canEdit && <p className="mb-4 text-[13px] text-muted">Importing and editing need sales permission.</p>}
      <Tabs items={[{ value: "import" as Tab, label: "Import orders" }, { value: "listings" as Tab, label: "Listings" }, { value: "channels" as Tab, label: "Channels", count: channels.data?.length }]}
        value={tab} onChange={(t) => setParams(t === "import" ? {} : { tab: t }, { replace: true })} />
      {tab === "import" && <ImportOrders channels={channels.data ?? []} canEdit={canEdit} />}
      {tab === "listings" && <Listings channels={channels.data ?? []} canEdit={canEdit} />}
      {tab === "channels" && <Channels q={channels} canEdit={canEdit} />}
    </>
  );
}

// ── Import ─────────────────────────────────────────────────────────────────
function ImportOrders({ channels, canEdit }: { channels: Channel[]; canEdit: boolean }) {
  const { backend, businessId } = useSession();
  const idem = useIdempotencyKey("import");
  const [channel, setChannel] = useState("marketplace");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [data, setData] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState(true);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const runs = useList<any>("import_runs", { order: [{ column: "created_at", ascending: false }], limit: 10 });

  async function onFile(file: File | undefined) {
    setResult(null); setErr("");
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setErr("That file is over 2 MB; split it into smaller files.");
    const rows = parseCsv(await file.text());
    if (rows.length < 2) return setErr("The file needs a header row and at least one order row.");
    setFileName(file.name);
    setHeaders(rows[0]);
    setData(rows.slice(1));
    setMap(guessMapping(rows[0]));
    idem.reset();
  }

  async function run(dry: boolean) {
    setErr(""); setBusy(true);
    try {
      const { rows, problems } = toImportRows(data, map);
      if (problems.length) { setErr(problems.slice(0, 5).join(" ")); return; }
      const res = await backend!.rpc<ImportResult>("import_orders", {
        p_business: businessId, p_channel_code: channel, p_rows: rows, p_dry_run: dry, p_confirm: confirm, p_file_name: fileName,
        p_idempotency_key: dry ? null : idem.key,
      });
      setResult(res);
      if (!dry) { idem.reset(); void runs.refetch(); }
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const missing = FIELDS.filter((f) => f.required && map[f.key] === undefined).map((f) => f.label);
  const noProduct = map.sku === undefined && map.listing_id === undefined;

  return (
    <div className="space-y-6">
      <Card title="1. Choose the file">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Channel" value={channel} onChange={(e) => { setChannel(e.target.value); setResult(null); }}>
            {channels.filter((c) => c.active).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </SelectField>
          <Field label="CSV file" htmlFor="csv-file" hint="Export orders from the marketplace's seller panel as CSV. Up to 2,000 rows.">
            <input id="csv-file" type="file" accept=".csv,text/csv" disabled={!canEdit} onChange={(e) => void onFile(e.target.files?.[0])}
              className="block w-full text-sm file:mr-3 file:h-10 file:rounded-lg file:border file:border-line-strong file:bg-paper file:px-3 file:text-sm" />
          </Field>
        </div>
        <button className="mt-3 inline-flex items-center gap-1 text-[13px] text-muted underline" onClick={() => {
          const blob = new Blob([TEMPLATE], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "kinza-order-import-template.csv"; a.click();
        }}><Download className="size-3.5" aria-hidden /> Download a template</button>
      </Card>

      {headers.length > 0 && (
        <Card title={`2. Match the columns · ${fileName} · ${data.length} rows`}>
          <p className="mb-4 text-[13px] text-muted">We guessed from the headers. Rows with the same order reference become one order with several items. Products are matched by listing ID first, then SKU.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <Field key={f.key} label={f.label + (f.required ? "" : "")} optional={!f.required} htmlFor={`map-${f.key}`}>
                <Select id={`map-${f.key}`} value={map[f.key] ?? ""} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === "") delete n[f.key]; else n[f.key] = Number(e.target.value); return n; })}>
                  <option value="">— not in file —</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <div className="mt-4"><Checkbox label="Confirm orders as they're imported" hint="Reserves stock immediately. Orders that can't be fully reserved are reported and left out." checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /></div>
          {(missing.length > 0 || noProduct) && <p role="alert" className="mt-3 text-sm text-bad">Match {[...missing, ...(noProduct ? ["SKU or Listing ID"] : [])].join(", ")} to continue.</p>}
          {err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => void run(true)} loading={busy && !result} disabled={!canEdit || missing.length > 0 || noProduct}>Preview</Button>
            <Button variant="primary" icon={<Upload className="size-4" aria-hidden />} onClick={() => void run(false)} loading={busy}
              disabled={!canEdit || !result?.dry_run || missing.length > 0 || noProduct}>Import {result?.dry_run ? result.report.filter((r) => r.status === "ready").length : ""} orders</Button>
          </div>
          {!result?.dry_run && <p className="mt-2 text-[12px] text-subtle">Preview first. Nothing is saved until you import.</p>}
        </Card>
      )}

      {result && (
        <Card title={result.dry_run ? "Preview" : "Import report"} actions={
          <Button size="sm" variant="ghost" icon={<Download className="size-4" aria-hidden />} onClick={() => downloadCsv("import-report", ["Row", "Order ref", "Status", "Message", "Order"], result.report.map((r) => [r.row, r.external_ref, r.status, r.message ?? "", r.order_ref ?? ""]))}>Report CSV</Button>
        }>
          <p className="mb-3 text-sm">
            {result.dry_run
              ? `${result.report.filter((r) => r.status === "ready").length} ready · ${result.duplicates} already imported · ${result.errors} with problems`
              : `${result.created} created · ${result.duplicates} skipped as duplicates · ${result.errors} with problems`}
          </p>
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {result.report.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="w-14 text-[12px] text-muted">Row {r.row}</span>
                <span className="font-medium">{r.external_ref || "(no ref)"}</span>
                <Badge tone={r.status === "error" ? "bad" : r.status === "duplicate" ? "neutral" : "good"}>{label(r.status)}</Badge>
                {r.message && <span className="text-[13px] text-muted">{r.message}</span>}
                {r.order_id && <Link className="ml-auto text-[13px] underline" to={`/app/orders/${r.order_id}`}>{r.order_ref}</Link>}
                {!r.order_id && r.order_ref && <span className="ml-auto text-[13px] text-muted">{r.order_ref}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Recent imports" padded={false}>
        <DataList rows={runs.data} isLoading={runs.isLoading} error={runs.error} rowKey={(r) => r.id}
          empty={<EmptyState title="No imports yet" />}
          columns={[
            { key: "when", header: "When", primary: true, cell: (r) => dateTime(r.created_at) },
            { key: "file", header: "File", cell: (r) => r.file_name || "—" },
            { key: "c", header: "Created", align: "right", cell: (r) => r.created },
            { key: "d", header: "Duplicates", align: "right", cell: (r) => r.duplicates },
            { key: "e", header: "Problems", align: "right", cell: (r) => r.errors },
          ]} />
      </Card>
    </div>
  );
}

// ── Listings ───────────────────────────────────────────────────────────────
function Listings({ channels, canEdit }: { channels: Channel[]; canEdit: boolean }) {
  const q = useList<Listing>("v_channel_listings", { order: [{ column: "channel_name" }] });
  const variants = useList<{ id: string; sku: string; product_title: string }>("v_stock_overview", { columns: "variant_id,sku,product_title", filters: [["kind", "eq", "finished"]], order: [{ column: "sku" }] }).data ?? [];
  const [open, setOpen] = useState<Listing | "new" | null>(null);
  return (
    <Card padded={false} title="Listing IDs" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>Map a listing</Button>}>
      <p className="border-b border-line px-5 py-3 text-[13px] text-muted">Map each marketplace listing (ASIN, FSN, product ID…) to your SKU so imports find the right product. Stock is never duplicated per channel.</p>
      <DataList rows={q.data} isLoading={q.isLoading} error={q.error} rowKey={(r) => r.id} exportName="listings"
        empty={<EmptyState title="No listings mapped" body="Imports can still match by SKU if the marketplace file includes it." />}
        columns={[
          { key: "ext", header: "Listing ID", primary: true, cell: (r) => <button className="font-medium hover:underline" onClick={() => setOpen(r)}>{r.external_listing_id}</button>, csv: (r) => r.external_listing_id },
          { key: "ch", header: "Channel", cell: (r) => r.channel_name },
          { key: "sku", header: "SKU", cell: (r) => r.sku },
          { key: "p", header: "Product", cell: (r) => `${r.product_title} · ${r.colour} · ${r.size}`, hideOnMobile: true },
          { key: "s", header: "Status", cell: (r) => <Badge tone={r.status === "active" ? "good" : "neutral"}>{label(r.status)}</Badge> },
        ]} />
      {open && <ListingSheet item={open === "new" ? null : open} channels={channels} variants={variants as any} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function ListingSheet({ item, channels, variants, canEdit, onClose }: { item: Listing | null; channels: Channel[]; variants: { variant_id: string; sku: string; product_title: string }[]; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_channel_listing", { success: "Listing saved" });
  const f = useForm({ defaultValues: { channel_code: item?.channel_code ?? "marketplace", variant_id: item?.variant_id ?? "", external_listing_id: item?.external_listing_id ?? "", url: item?.url ?? "", status: item?.status ?? "active" } });
  const submit = f.handleSubmit(async (v) => { await save.mutateAsync({ p: { ...(item ? { id: item.id } : {}), ...v } }); onClose(); });
  return (
    <Sheet open onClose={onClose} title={item ? item.external_listing_id : "Map a listing"}
      footer={canEdit ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="listing-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="listing-form" onSubmit={submit} className="grid gap-4" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <SelectField label="Channel" {...f.register("channel_code")}>{channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>
          <SelectField label="Your SKU" {...f.register("variant_id", { required: "Choose the product" })} error={f.formState.errors.variant_id?.message}>
            <option value="">Choose…</option>{variants.map((v) => <option key={v.variant_id} value={v.variant_id}>{v.sku} · {v.product_title}</option>)}
          </SelectField>
          <TextField label="Listing ID on the channel" {...f.register("external_listing_id", { required: "Required" })} error={f.formState.errors.external_listing_id?.message} />
          <TextField label="Listing link" optional type="url" {...f.register("url")} />
          <SelectField label="Status" {...f.register("status")}><option value="active">Active</option><option value="paused">Paused</option><option value="removed">Removed</option></SelectField>
        </fieldset>
      </form>
    </Sheet>
  );
}

// ── Channels ───────────────────────────────────────────────────────────────
function Channels({ q, canEdit }: { q: ReturnType<typeof useList<Channel>>; canEdit: boolean }) {
  const save = useCommand("save_channel", { success: "Channel saved" });
  const [open, setOpen] = useState(false);
  const f = useForm({ defaultValues: { code: "", name: "", kind: "marketplace" } });
  const submit = f.handleSubmit(async (v) => { await save.mutateAsync({ p_code: v.code, p_name: v.name, p_kind: v.kind, p_active: true }); setOpen(false); f.reset(); });
  return (
    <Card padded={false} title="Sales channels" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen(true)}>Add channel</Button>}>
      <DataList rows={q.data} isLoading={q.isLoading} error={q.error} rowKey={(r) => r.id}
        columns={[
          { key: "n", header: "Channel", primary: true, cell: (r) => r.name },
          { key: "c", header: "Code", cell: (r) => <code className="text-[13px]">{r.code}</code> },
          { key: "k", header: "Kind", cell: (r) => label(r.kind) },
          { key: "a", header: "", cell: (r) => canEdit ? <Button size="sm" variant="ghost" onClick={() => save.mutate({ p_code: r.code, p_name: r.name, p_kind: r.kind, p_active: !r.active })}>{r.active ? "Switch off" : "Switch on"}</Button> : (r.active ? "Active" : "Off") },
        ]} />
      <p className="border-t border-line px-5 py-3 text-[12px] text-subtle">Live connections (marketplace APIs, couriers, payment gateways) aren't set up. Each needs seller eligibility and permitted API access checked first. Orders come in by CSV import or are typed in.</p>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add a channel" footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="channel-form" loading={save.isPending}>Add</Button></>}>
        <form id="channel-form" onSubmit={submit} className="grid gap-4" noValidate>
          <TextField label="Name" placeholder="e.g. Myntra" {...f.register("name", { required: "Required" })} error={f.formState.errors.name?.message} />
          <TextField label="Code" hint="lowercase letters, numbers, _ (used in imports)" {...f.register("code", { required: "Required", pattern: { value: /^[a-z0-9_]{2,30}$/, message: "lowercase letters, numbers, _" } })} error={f.formState.errors.code?.message} />
          <SelectField label="Kind" {...f.register("kind")}><option value="marketplace">Marketplace</option><option value="direct">Direct</option><option value="offline">Offline</option></SelectField>
        </form>
      </Sheet>
    </Card>
  );
}
