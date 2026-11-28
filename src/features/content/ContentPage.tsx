import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { ExternalLink, Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList } from "@/lib/queries";
import { date, label, todayIST } from "@/lib/format";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader, SelectField, Tabs, TextField, TextareaField, cx } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";

const STAGES = ["idea", "script", "shoot", "edit", "review", "approved", "scheduled", "published"] as const;
type View = "board" | "calendar" | "published";

interface Item {
  id: string; title: string; format: string; platform: string; stage: string; owner_founder_id: string | null; owner_name: string | null;
  campaign_id: string | null; campaign_name: string | null; product_id: string | null; product_title: string | null;
  script: string; caption: string; shot_list: string; asset_refs: string[]; planned_date: string | null;
  published_url: string; published_at: string | null; metrics: Record<string, number>; metrics_source: string; metrics_at: string | null; approved_at: string | null;
}

const iso = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
const safeUrl = (u: string) => /^https?:\/\//i.test(u);

export default function ContentPage() {
  const [params, setParams] = useSearchParams();
  const view = (["board", "calendar", "published"].includes(params.get("view") ?? "") ? params.get("view") : "board") as View;
  const { can } = useSession();
  const canEdit = can("content.manage");
  const q = useList<Item>("v_content_items", { order: [{ column: "planned_date" }] });
  const [open, setOpen] = useState<Item | "new" | null>(null);
  const items = (q.data ?? []).filter((i) => i.stage !== "archived");

  return (
    <>
      <PageHeader
        title="Content studio"
        subtitle="Reels, posts and shoots from idea to published. Scheduling here is a plan; posting still happens in the app itself."
        actions={canEdit && <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>New idea</Button>}
      />
      {!canEdit && <p className="mb-4 text-[13px] text-muted">You can view everything here. Editing needs content permission (Ayan by default).</p>}
      <Tabs
        items={[{ value: "board" as View, label: "Board" }, { value: "calendar" as View, label: "Calendar" }, { value: "published" as View, label: "Published", count: items.filter((i) => i.stage === "published").length }]}
        value={view}
        onChange={(v) => setParams(v === "board" ? {} : { view: v }, { replace: true })}
      />
      {q.isLoading ? <LoadingRows /> : q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : (
        <>
          {view === "board" && <Board items={items} onOpen={setOpen} />}
          {view === "calendar" && <Calendar items={items} onOpen={setOpen} />}
          {view === "published" && <Published items={items.filter((i) => i.stage === "published")} onOpen={setOpen} />}
        </>
      )}
      {open && <ItemSheet item={open === "new" ? null : open} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </>
  );
}

function Board({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  if (!items.length) return <Card><EmptyState title="No content planned yet" body="Start with an idea: a reel, a product shoot, a behind-the-scenes post." /></Card>;
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
      <div className="flex gap-3">
        {STAGES.map((s) => {
          const col = items.filter((i) => i.stage === s);
          return (
            <section key={s} className={cx("shrink-0 rounded-[var(--radius-card)] border border-line bg-paper/70 p-2", col.length ? "w-64" : "w-36")} aria-label={label(s)}>
              <h2 className="flex items-center justify-between px-2 py-1.5 text-[13px] font-semibold">{label(s)} <span className="font-normal text-muted">{col.length}</span></h2>
              <ul className="space-y-2">
                {col.map((i) => (
                  <li key={i.id}>
                    <button onClick={() => onOpen(i)} className="w-full rounded-xl border border-line bg-paper p-3 text-left text-sm hover:border-line-strong">
                      <span className="block font-medium">{i.title}</span>
                      <span className="mt-1 block text-[12px] text-muted">{label(i.format)} · {label(i.platform)}{i.owner_name ? ` · ${i.owner_name}` : ""}</span>
                      {i.planned_date && <span className={cx("mt-1 block text-[12px]", iso(i.planned_date) < todayIST() && i.stage !== "published" ? "text-bad" : "text-muted")}>Planned {date(i.planned_date)}{iso(i.planned_date) < todayIST() && i.stage !== "published" ? " (past)" : ""}</span>}
                    </button>
                  </li>
                ))}
                {!col.length && <li className="px-2 py-1 text-[12px] text-subtle">None</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Calendar({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  const [offset, setOffset] = useState(0);
  const days = useMemo(() => {
    const start = new Date(todayIST() + "T00:00:00+05:30");
    const dow = (start.getDay() + 6) % 7; // Monday = 0
    start.setDate(start.getDate() - dow + offset * 14);
    return Array.from({ length: 14 }, (_, k) => { const d = new Date(start); d.setDate(start.getDate() + k); return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d); });
  }, [offset]);
  const unscheduled = items.filter((i) => !i.planned_date && i.stage !== "published");
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => setOffset((o) => o - 1)}>Earlier</Button>
        <Button size="sm" onClick={() => setOffset(0)} disabled={offset === 0}>This fortnight</Button>
        <Button size="sm" onClick={() => setOffset((o) => o + 1)}>Later</Button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
        {days.map((d) => {
          const list = items.filter((i) => iso(i.planned_date) === d);
          return (
            <div key={d} className={cx("min-h-24 rounded-xl border border-line bg-paper p-2", d === todayIST() && "border-ink")}>
              <p className="text-[12px] font-medium text-muted">{date(d)}{d === todayIST() ? " · today" : ""}</p>
              <ul className="mt-1 space-y-1">
                {list.map((i) => (
                  <li key={i.id}><button onClick={() => onOpen(i)} className="w-full rounded-lg bg-ivory px-2 py-1 text-left text-[13px] hover:bg-line/60">{i.title} <span className="text-muted">· {label(i.stage)}</span></button></li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <Card title="Not scheduled yet" padded={false}>
        {unscheduled.length ? (
          <ul className="divide-y divide-line">{unscheduled.map((i) => <li key={i.id}><button className="w-full px-5 py-3 text-left text-sm hover:bg-ivory/60" onClick={() => onOpen(i)}>{i.title} <span className="text-muted">· {label(i.stage)}</span></button></li>)}</ul>
        ) : <EmptyState title="Everything has a date" />}
      </Card>
    </div>
  );
}

function Published({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  if (!items.length) return <Card><EmptyState title="Nothing published yet" /></Card>;
  return (
    <Card padded={false}>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <button className="font-medium hover:underline" onClick={() => onOpen(i)}>{i.title}</button>
            <span className="text-muted">{date(i.published_at)}</span>
            <span className="tabular text-muted">{Object.entries(i.metrics ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "no numbers yet"}</span>
            {i.metrics_source && <Badge>{i.metrics_source}</Badge>}
            {safeUrl(i.published_url) && <a href={i.published_url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-[13px] underline">Open <ExternalLink className="size-3.5" aria-hidden /></a>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ItemSheet({ item, canEdit, onClose }: { item: Item | null; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_content_item", { success: "Saved" });
  const founders = useList<{ id: string; full_name: string }>("founders", { filters: [["status", "eq", "active"]] }).data ?? [];
  const campaigns = useList<{ id: string; name: string }>("campaigns", { columns: "id,name" }).data ?? [];
  const products = useList<{ id: string; title: string }>("products", { columns: "id,title", order: [{ column: "title" }] }).data ?? [];
  const f = useForm({ defaultValues: {
    title: item?.title ?? "", format: item?.format ?? "reel", platform: item?.platform ?? "instagram", stage: item?.stage ?? "idea",
    owner_founder_id: item?.owner_founder_id ?? "", campaign_id: item?.campaign_id ?? "", product_id: item?.product_id ?? "", planned_date: iso(item?.planned_date),
    script: item?.script ?? "", caption: item?.caption ?? "", shot_list: item?.shot_list ?? "", assets: (item?.asset_refs ?? []).join("\n"), published_url: item?.published_url ?? "",
    views: item?.metrics?.views?.toString() ?? "", likes: item?.metrics?.likes?.toString() ?? "", comments: item?.metrics?.comments?.toString() ?? "",
    shares: item?.metrics?.shares?.toString() ?? "", saves: item?.metrics?.saves?.toString() ?? "", metrics_source: item?.metrics_source ?? "",
  } });
  const stage = f.watch("stage");
  const submit = f.handleSubmit(async (v) => {
    const m: Record<string, number> = {};
    for (const k of ["views", "likes", "comments", "shares", "saves"] as const) if (v[k] !== "" && Number.isFinite(Number(v[k]))) m[k] = Number(v[k]);
    const metricsChanged = JSON.stringify(m) !== JSON.stringify(item?.metrics ?? {});
    await save.mutateAsync({ p: {
      ...(item ? { id: item.id } : {}), title: v.title.trim(), format: v.format, platform: v.platform, stage: v.stage,
      owner_founder_id: v.owner_founder_id || null, campaign_id: v.campaign_id || null, product_id: v.product_id || null, planned_date: v.planned_date || null,
      script: v.script, caption: v.caption, shot_list: v.shot_list, asset_refs: v.assets.split("\n").map((s) => s.trim()).filter(Boolean),
      published_url: v.published_url.trim(),
      ...(metricsChanged && Object.keys(m).length ? { metrics: m, metrics_source: v.metrics_source } : {}),
    } });
    onClose();
  });
  const showMetrics = stage === "published" || item?.stage === "published";
  return (
    <Sheet open onClose={onClose} title={item ? item.title : "New content"} wide
      description={item?.approved_at ? `Approved ${date(item.approved_at)}` : "Scheduling and publishing need the item approved first."}
      footer={canEdit ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="content-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="content-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <TextField label="Title" className="sm:col-span-2" {...f.register("title", { required: "Required" })} error={f.formState.errors.title?.message} />
          <SelectField label="Stage" {...f.register("stage")}>{[...STAGES, "archived"].map((s) => <option key={s} value={s}>{label(s)}</option>)}</SelectField>
          <TextField label="Planned date" type="date" optional {...f.register("planned_date")} />
          <SelectField label="Format" {...f.register("format")}>{["reel", "post", "carousel", "story", "video", "photo_shoot", "other"].map((s) => <option key={s} value={s}>{label(s)}</option>)}</SelectField>
          <SelectField label="Platform" {...f.register("platform")}>{["instagram", "youtube", "whatsapp", "website", "other"].map((s) => <option key={s} value={s}>{label(s)}</option>)}</SelectField>
          <SelectField label="Owner" {...f.register("owner_founder_id")}><option value="">—</option>{founders.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</SelectField>
          <SelectField label="Campaign" {...f.register("campaign_id")}><option value="">—</option>{campaigns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
          <SelectField label="Product" className="sm:col-span-2" {...f.register("product_id")}><option value="">—</option>{products.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</SelectField>
          <TextareaField label="Script" optional {...f.register("script")} />
          <TextareaField label="Shot list" optional {...f.register("shot_list")} />
          <TextareaField label="Caption" optional className="sm:col-span-2" {...f.register("caption")} />
          <TextareaField label="Footage & assets" optional className="sm:col-span-2" hint="One per line: shared-drive links for raw video (large files stay there), or vault references" {...f.register("assets")} />
          {(stage === "published" || stage === "scheduled") && <TextField label="Published link" className="sm:col-span-2" type="url" {...f.register("published_url")} />}
          {showMetrics && (
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-line p-4 sm:col-span-2 sm:grid-cols-5">
              <p className="col-span-2 text-sm font-medium sm:col-span-5">Engagement (typed from the app's insights)</p>
              {(["views", "likes", "comments", "shares", "saves"] as const).map((k) => <TextField key={k} label={label(k)} inputMode="numeric" optional {...f.register(k)} />)}
              <TextField label="Source" className="col-span-2 sm:col-span-5" placeholder='e.g. "Instagram Insights, 3 Dec"' {...f.register("metrics_source")} />
            </div>
          )}
        </fieldset>
      </form>
    </Sheet>
  );
}
