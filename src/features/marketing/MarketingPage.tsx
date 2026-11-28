import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList } from "@/lib/queries";
import { date, label, money, rupeesInput, toPaise, todayIST } from "@/lib/format";
import { Badge, Button, Card, Details, EmptyState, MoneyField, PageHeader, SearchInput, SelectField, Tabs, TextField, TextareaField } from "@/components/ui/ui";
import { DataList } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";

type Tab = "campaigns" | "influencers" | "codes" | "followups";
type Founder = { id: string; full_name: string; status: string };

interface Campaign {
  id: string; name: string; channel: string; objective: string; status: string; owner_founder_id: string | null; owner_name: string | null;
  start_date: string | null; end_date: string | null; budget_paise: number | null; notes: string; creative_refs: string[];
  spend_paise: number; revenue_paise: number; orders_count: number; leads_count: number; clicks_count: number; reach_count: number;
  roas: number | null; cost_per_order_paise: number | null; sources: string[] | null; code_orders: number;
}
interface Metric { id: number; period_start: string; period_end: string; source: string; source_note: string; spend_paise: number | null; reach: number | null; clicks: number | null; visits: number | null; leads: number | null; orders: number | null; revenue_paise: number | null }
interface Influencer { id: string; name: string; handle: string; platform: string; followers: number | null; contact: string; status: string; fee_paise: number | null; gifted_items: string; deliverables: string; campaign_id: string | null; content_url: string; notes: string }
interface Promo { id: string; code: string; description: string; kind: "percent" | "fixed"; value: number; min_order_paise: number; max_discount_paise: number | null; starts_on: string | null; ends_on: string | null; usage_limit: number | null; active: boolean; campaign_id: string | null; times_used: number; discount_given_paise: number }
interface FollowUp { id: string; customer_id: string | null; customer_name: string | null; lead_name: string | null; contact: string; reason: string; owner_name: string | null; owner_founder_id: string | null; due_date: string | null; status: string; outcome: string }

const num = (v: unknown) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const iso = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");

export default function MarketingPage() {
  const [params, setParams] = useSearchParams();
  const tab = (["campaigns", "influencers", "codes", "followups"].includes(params.get("tab") ?? "") ? params.get("tab") : "campaigns") as Tab;
  const { can } = useSession();
  const canEdit = can("sales.manage");
  const founders = useList<Founder>("founders", { filters: [["status", "eq", "active"]], order: [{ column: "full_name" }] }).data ?? [];
  const campaigns = useList<Campaign>("v_campaigns", { order: [{ column: "created_at", ascending: false }] });

  return (
    <>
      <PageHeader
        title="Marketing"
        subtitle="Campaigns, collaborations, discount codes and follow-ups. Numbers you type are labelled manual; nothing here is presented as verified attribution."
      />
      {!canEdit && <p className="mb-4 text-[13px] text-muted">You can view everything here. Editing needs sales permission (Rehan by default).</p>}
      <Tabs
        items={[
          { value: "campaigns" as Tab, label: "Campaigns", count: campaigns.data?.length },
          { value: "influencers" as Tab, label: "Influencers" },
          { value: "codes" as Tab, label: "Discount codes" },
          { value: "followups" as Tab, label: "Follow-ups" },
        ]}
        value={tab}
        onChange={(t) => setParams(t === "campaigns" ? {} : { tab: t }, { replace: true })}
      />
      {tab === "campaigns" && <Campaigns q={campaigns} founders={founders} canEdit={canEdit} />}
      {tab === "influencers" && <Influencers campaigns={campaigns.data ?? []} canEdit={canEdit} />}
      {tab === "codes" && <Codes campaigns={campaigns.data ?? []} canEdit={canEdit} />}
      {tab === "followups" && <FollowUps founders={founders} />}
    </>
  );
}

// ── Campaigns ──────────────────────────────────────────────────────────────
function Campaigns({ q, founders, canEdit }: { q: ReturnType<typeof useList<Campaign>>; founders: Founder[]; canEdit: boolean }) {
  const [open, setOpen] = useState<Campaign | "new" | null>(null);
  return (
    <Card padded={false} title="Campaigns" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>New campaign</Button>}>
      <DataList
        rows={q.data}
        isLoading={q.isLoading}
        error={q.error}
        retry={() => void q.refetch()}
        rowKey={(r) => r.id}
        exportName="campaigns"
        empty={<EmptyState title="No campaigns yet" body="Plan a launch, an ad push or a collab and track what it cost and brought in." />}
        columns={[
          { key: "name", header: "Campaign", primary: true, cell: (r) => <button className="text-left font-medium hover:underline" onClick={() => setOpen(r)}>{r.name}</button>, csv: (r) => r.name },
          { key: "status", header: "Status", cell: (r) => <Badge tone={r.status === "active" ? "good" : r.status === "paused" ? "warn" : "neutral"}>{label(r.status)}</Badge>, csv: (r) => r.status },
          { key: "dates", header: "Dates", cell: (r) => (r.start_date ? `${date(r.start_date)}${r.end_date ? ` – ${date(r.end_date)}` : ""}` : "—"), hideOnMobile: true },
          { key: "budget", header: "Budget", align: "right", cell: (r) => money(r.budget_paise, { whole: true }), csv: (r) => r.budget_paise },
          { key: "spend", header: "Spend", align: "right", cell: (r) => money(r.spend_paise, { whole: true }), csv: (r) => r.spend_paise },
          { key: "orders", header: "Orders", align: "right", cell: (r) => r.orders_count, hideOnMobile: true },
          { key: "roas", header: "Return on spend", align: "right", cell: (r) => (r.roas !== null ? `${r.roas}×` : "—"), csv: (r) => r.roas ?? "" },
          { key: "src", header: "Source", cell: (r) => (r.sources?.length ? r.sources.map(label).join(", ") : "No numbers yet"), hideOnMobile: true },
        ]}
      />
      {open && <CampaignSheet campaign={open === "new" ? null : open} founders={founders} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function CampaignSheet({ campaign, founders, canEdit, onClose }: { campaign: Campaign | null; founders: Founder[]; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_campaign", { success: "Campaign saved" });
  const metrics = useList<Metric>("campaign_metrics", { filters: [["campaign_id", "eq", campaign?.id ?? ""]], order: [{ column: "period_start", ascending: false }] }, { enabled: Boolean(campaign) });
  const [addMetrics, setAddMetrics] = useState(false);
  const f = useForm({
    defaultValues: {
      name: campaign?.name ?? "", channel: campaign?.channel ?? "instagram", objective: campaign?.objective ?? "sales", status: campaign?.status ?? "planned",
      owner_founder_id: campaign?.owner_founder_id ?? "", start_date: iso(campaign?.start_date), end_date: iso(campaign?.end_date),
      budget: rupeesInput(campaign?.budget_paise), creative: (campaign?.creative_refs ?? []).join("\n"), notes: campaign?.notes ?? "",
    },
  });
  const submit = f.handleSubmit(async (v) => {
    const budget = v.budget ? toPaise(v.budget) : null;
    if (budget !== null && !Number.isFinite(budget)) return f.setError("budget", { message: "Enter an amount like 2500" });
    await save.mutateAsync({ p: {
      ...(campaign ? { id: campaign.id } : {}), name: v.name.trim(), channel: v.channel, objective: v.objective, status: v.status,
      owner_founder_id: v.owner_founder_id || null, start_date: v.start_date || null, end_date: v.end_date || null, budget_paise: budget,
      creative_refs: v.creative.split("\n").map((s) => s.trim()).filter(Boolean), notes: v.notes,
    } });
    onClose();
  });
  return (
    <Sheet open onClose={onClose} title={campaign ? campaign.name : "New campaign"} wide
      footer={canEdit ? <><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="campaign-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="campaign-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <TextField label="Name" className="sm:col-span-2" {...f.register("name", { required: "Name it" })} error={f.formState.errors.name?.message} />
          <SelectField label="Channel" {...f.register("channel")}>
            {["instagram", "whatsapp", "website", "marketplace", "offline", "influencer", "other"].map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </SelectField>
          <SelectField label="Objective" {...f.register("objective")}>
            {["awareness", "engagement", "traffic", "leads", "sales", "launch"].map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </SelectField>
          <SelectField label="Status" {...f.register("status")}>
            {["planned", "active", "paused", "completed", "cancelled"].map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </SelectField>
          <SelectField label="Owner" {...f.register("owner_founder_id")}>
            <option value="">—</option>
            {founders.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
          </SelectField>
          <TextField label="Starts" type="date" {...f.register("start_date")} />
          <TextField label="Ends" type="date" optional {...f.register("end_date")} />
          <MoneyField label="Budget" optional {...f.register("budget")} error={f.formState.errors.budget?.message} />
          <TextareaField label="Creative assets" optional hint="One link or vault reference per line (reels, posters, ad copy)" {...f.register("creative")} />
          <TextareaField label="Notes" optional className="sm:col-span-2" {...f.register("notes")} />
        </fieldset>
      </form>

      {campaign && (
        <div className="mt-6 border-t border-line pt-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="font-semibold">Results</h3>
            {canEdit && <Button size="sm" onClick={() => setAddMetrics(true)}>Add numbers</Button>}
          </div>
          <Details items={[
            ["Spend", money(campaign.spend_paise)], ["Revenue reported", money(campaign.revenue_paise)],
            ["Orders reported", campaign.orders_count], ["Return on spend", campaign.roas !== null ? `${campaign.roas}×` : "—"],
            ["Cost per order", money(campaign.cost_per_order_paise)], ["Orders using its discount codes", campaign.code_orders],
          ]} />
          <p className="mt-2 text-[12px] text-subtle">Reported numbers come from the entries below and their source. Orders using the campaign's discount codes are counted from real orders.</p>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
            {(metrics.data ?? []).map((m) => (
              <li key={m.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{date(m.period_start)}{m.period_end !== m.period_start ? ` – ${date(m.period_end)}` : ""}</span>
                  <Badge tone={m.source === "manual" ? "neutral" : "info"}>{label(m.source)}</Badge>
                  {m.source_note && <span className="text-[12px] text-muted">{m.source_note}</span>}
                </div>
                <p className="mt-1 text-[13px] text-muted tabular">
                  {[m.spend_paise !== null && `spend ${money(m.spend_paise)}`, m.reach !== null && `reach ${m.reach}`, m.clicks !== null && `clicks ${m.clicks}`,
                    m.visits !== null && `visits ${m.visits}`, m.leads !== null && `leads ${m.leads}`, m.orders !== null && `orders ${m.orders}`,
                    m.revenue_paise !== null && `revenue ${money(m.revenue_paise)}`].filter(Boolean).join(" · ") || "—"}
                </p>
              </li>
            ))}
            {!metrics.data?.length && <li className="px-4 py-3 text-sm text-muted">No numbers recorded yet.</li>}
          </ul>
        </div>
      )}
      {addMetrics && campaign && <MetricsSheet campaignId={campaign.id} onClose={() => setAddMetrics(false)} />}
    </Sheet>
  );
}

function MetricsSheet({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const add = useCommand("add_campaign_metrics", { success: "Numbers added" });
  const f = useForm({ defaultValues: { period_start: todayIST(), period_end: todayIST(), source: "manual", source_note: "", spend: "", reach: "", clicks: "", visits: "", leads: "", orders: "", revenue: "" } });
  const submit = f.handleSubmit(async (v) => {
    const spend = v.spend ? toPaise(v.spend) : null;
    const revenue = v.revenue ? toPaise(v.revenue) : null;
    if ((spend !== null && !Number.isFinite(spend)) || (revenue !== null && !Number.isFinite(revenue))) return f.setError("spend", { message: "Check the amounts" });
    await add.mutateAsync({ p: { campaign_id: campaignId, period_start: v.period_start, period_end: v.period_end || v.period_start, source: v.source, source_note: v.source_note,
      spend_paise: spend, revenue_paise: revenue, reach: num(v.reach), clicks: num(v.clicks), visits: num(v.visits), leads: num(v.leads), orders: num(v.orders) } });
    onClose();
  });
  return (
    <Sheet open onClose={onClose} title="Add campaign numbers" description="Leave blank anything you don't know. Never guess."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="metrics-form" loading={add.isPending}>Add</Button></>}>
      <form id="metrics-form" onSubmit={submit} className="grid grid-cols-2 gap-4" noValidate>
        <TextField label="From" type="date" {...f.register("period_start", { required: true })} />
        <TextField label="To" type="date" {...f.register("period_end")} />
        <SelectField label="Where from" {...f.register("source")}>
          <option value="manual">Typed in by hand</option>
          <option value="platform_export">Platform report / export</option>
        </SelectField>
        <TextField label="Source note" optional placeholder="e.g. Meta Ads report 1–7 Dec" {...f.register("source_note")} />
        <MoneyField label="Spend" optional {...f.register("spend")} error={f.formState.errors.spend?.message} />
        <MoneyField label="Revenue" optional {...f.register("revenue")} />
        <TextField label="Reach" optional inputMode="numeric" {...f.register("reach")} />
        <TextField label="Clicks" optional inputMode="numeric" {...f.register("clicks")} />
        <TextField label="Visits" optional inputMode="numeric" {...f.register("visits")} />
        <TextField label="Leads" optional inputMode="numeric" {...f.register("leads")} />
        <TextField label="Orders" optional inputMode="numeric" {...f.register("orders")} />
      </form>
    </Sheet>
  );
}

// ── Influencers ────────────────────────────────────────────────────────────
const INF_STATUS = ["prospect", "contacted", "negotiating", "agreed", "content_live", "paid", "declined"];

function Influencers({ campaigns, canEdit }: { campaigns: Campaign[]; canEdit: boolean }) {
  const q = useList<Influencer>("influencers", { order: [{ column: "updated_at", ascending: false }] });
  const [open, setOpen] = useState<Influencer | "new" | null>(null);
  const [search, setSearch] = useState("");
  const rows = (q.data ?? []).filter((r) => !search || `${r.name} ${r.handle}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <Card padded={false} title="Influencer collaborations" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>Add</Button>}>
      <div className="border-b border-line px-4 py-3"><SearchInput value={search} onChange={setSearch} placeholder="Search name or handle" /></div>
      <DataList
        rows={rows} isLoading={q.isLoading} error={q.error} rowKey={(r) => r.id} exportName="influencers"
        empty={<EmptyState title="No collaborations yet" body="Track who you've contacted, what was agreed and when content went live." />}
        columns={[
          { key: "name", header: "Name", primary: true, cell: (r) => <button className="text-left font-medium hover:underline" onClick={() => setOpen(r)}>{r.name}{r.handle && <span className="ml-1 font-normal text-muted">{r.handle}</span>}</button>, csv: (r) => r.name },
          { key: "status", header: "Status", cell: (r) => <Badge tone={r.status === "declined" ? "neutral" : r.status === "paid" || r.status === "content_live" ? "good" : "info"}>{label(r.status)}</Badge>, csv: (r) => r.status },
          { key: "platform", header: "Platform", cell: (r) => label(r.platform), hideOnMobile: true },
          { key: "followers", header: "Followers", align: "right", cell: (r) => (r.followers ?? "—"), hideOnMobile: true },
          { key: "fee", header: "Fee", align: "right", cell: (r) => money(r.fee_paise, { whole: true }), csv: (r) => r.fee_paise },
          { key: "campaign", header: "Campaign", cell: (r) => campaigns.find((c) => c.id === r.campaign_id)?.name ?? "—", hideOnMobile: true },
        ]}
      />
      {open && <InfluencerSheet item={open === "new" ? null : open} campaigns={campaigns} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function InfluencerSheet({ item, campaigns, canEdit, onClose }: { item: Influencer | null; campaigns: Campaign[]; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_influencer", { success: "Saved" });
  const f = useForm({ defaultValues: {
    name: item?.name ?? "", handle: item?.handle ?? "", platform: item?.platform ?? "instagram", followers: item?.followers?.toString() ?? "", contact: item?.contact ?? "",
    status: item?.status ?? "prospect", fee: rupeesInput(item?.fee_paise), gifted_items: item?.gifted_items ?? "", deliverables: item?.deliverables ?? "",
    campaign_id: item?.campaign_id ?? "", content_url: item?.content_url ?? "", notes: item?.notes ?? "",
  } });
  const submit = f.handleSubmit(async (v) => {
    const fee = v.fee ? toPaise(v.fee) : null;
    if (fee !== null && !Number.isFinite(fee)) return f.setError("fee", { message: "Enter an amount" });
    await save.mutateAsync({ p: { ...(item ? { id: item.id } : {}), ...v, followers: num(v.followers), fee_paise: fee, campaign_id: v.campaign_id || null, fee: undefined } });
    onClose();
  });
  return (
    <Sheet open onClose={onClose} title={item ? item.name : "Add influencer"}
      footer={canEdit ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="inf-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="inf-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <TextField label="Name" {...f.register("name", { required: "Required" })} error={f.formState.errors.name?.message} />
          <TextField label="Handle" optional placeholder="@handle" {...f.register("handle")} />
          <SelectField label="Platform" {...f.register("platform")}>{["instagram", "youtube", "x", "other"].map((p) => <option key={p} value={p}>{label(p)}</option>)}</SelectField>
          <TextField label="Followers" optional inputMode="numeric" {...f.register("followers")} />
          <SelectField label="Status" {...f.register("status")}>{INF_STATUS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</SelectField>
          <MoneyField label="Fee" optional {...f.register("fee")} error={f.formState.errors.fee?.message} />
          <TextField label="Contact" optional {...f.register("contact")} />
          <SelectField label="Campaign" {...f.register("campaign_id")}><option value="">—</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
          <TextField label="Gifted items" optional className="sm:col-span-2" {...f.register("gifted_items")} />
          <TextareaField label="Deliverables" optional {...f.register("deliverables")} />
          <TextareaField label="Notes" optional {...f.register("notes")} />
          <TextField label="Content link" optional className="sm:col-span-2" type="url" {...f.register("content_url")} />
        </fieldset>
      </form>
    </Sheet>
  );
}

// ── Discount codes ─────────────────────────────────────────────────────────
function Codes({ campaigns, canEdit }: { campaigns: Campaign[]; canEdit: boolean }) {
  const q = useList<Promo>("v_promotions", { order: [{ column: "created_at", ascending: false }] });
  const [open, setOpen] = useState<Promo | "new" | null>(null);
  const today = todayIST();
  const live = (p: Promo) => p.active && (!p.starts_on || iso(p.starts_on) <= today) && (!p.ends_on || iso(p.ends_on) >= today) && (!p.usage_limit || p.times_used < p.usage_limit);
  return (
    <Card padded={false} title="Discount codes" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>New code</Button>}>
      <p className="border-b border-line px-5 py-3 text-[13px] text-muted">Apply a code on a draft order. The discount is worked out and checked (dates, minimum, usage limit) by the database.</p>
      <DataList
        rows={q.data} isLoading={q.isLoading} error={q.error} rowKey={(r) => r.id} exportName="discount-codes"
        empty={<EmptyState title="No codes yet" />}
        columns={[
          { key: "code", header: "Code", primary: true, cell: (r) => <button className="font-mono font-medium hover:underline" onClick={() => setOpen(r)}>{r.code}</button>, csv: (r) => r.code },
          { key: "off", header: "Discount", cell: (r) => (r.kind === "percent" ? `${r.value / 100}%` : money(r.value, { whole: true })) + (r.max_discount_paise ? ` (max ${money(r.max_discount_paise, { whole: true })})` : "") },
          { key: "live", header: "Status", cell: (r) => <Badge tone={live(r) ? "good" : "neutral"}>{live(r) ? "Live" : r.active ? "Not live" : "Off"}</Badge> },
          { key: "used", header: "Used", align: "right", cell: (r) => `${r.times_used}${r.usage_limit ? ` / ${r.usage_limit}` : ""}` },
          { key: "given", header: "Discount given", align: "right", cell: (r) => money(r.discount_given_paise, { whole: true }), hideOnMobile: true },
          { key: "dates", header: "Valid", cell: (r) => (r.starts_on || r.ends_on ? `${r.starts_on ? date(r.starts_on) : "now"} – ${r.ends_on ? date(r.ends_on) : "no end"}` : "Always"), hideOnMobile: true },
        ]}
      />
      {open && <PromoSheet item={open === "new" ? null : open} campaigns={campaigns} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function PromoSheet({ item, campaigns, canEdit, onClose }: { item: Promo | null; campaigns: Campaign[]; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_promotion", { success: "Code saved" });
  const f = useForm({ defaultValues: {
    code: item?.code ?? "", description: item?.description ?? "", kind: item?.kind ?? "percent",
    value: item ? (item.kind === "percent" ? String(item.value / 100) : rupeesInput(item.value)) : "", min: rupeesInput(item?.min_order_paise || null),
    max: rupeesInput(item?.max_discount_paise), starts_on: iso(item?.starts_on), ends_on: iso(item?.ends_on), usage_limit: item?.usage_limit?.toString() ?? "",
    active: item?.active ?? true, campaign_id: item?.campaign_id ?? "",
  } });
  const kind = f.watch("kind");
  const submit = f.handleSubmit(async (v) => {
    const value = v.kind === "percent" ? Math.round(Number(v.value) * 100) : toPaise(v.value);
    if (!Number.isFinite(value) || value <= 0 || (v.kind === "percent" && value > 10000)) return f.setError("value", { message: v.kind === "percent" ? "1–100" : "Enter an amount" });
    await save.mutateAsync({ p: { ...(item ? { id: item.id } : {}), code: v.code, description: v.description, kind: v.kind, value,
      min_order_paise: v.min ? toPaise(v.min) : 0, max_discount_paise: v.max ? toPaise(v.max) : null, starts_on: v.starts_on || null, ends_on: v.ends_on || null,
      usage_limit: num(v.usage_limit), active: v.active, campaign_id: v.campaign_id || null } });
    onClose();
  });
  return (
    <Sheet open onClose={onClose} title={item ? item.code : "New discount code"}
      footer={canEdit ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="promo-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="promo-form" onSubmit={submit} className="grid grid-cols-2 gap-4" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <TextField label="Code" hint="3–30 letters, numbers, - or _" className="uppercase" {...f.register("code", { required: "Required", setValueAs: (s: string) => s.toUpperCase().trim() })} error={f.formState.errors.code?.message} />
          <SelectField label="Type" {...f.register("kind")}><option value="percent">Percent off</option><option value="fixed">Fixed amount off</option></SelectField>
          {kind === "percent"
            ? <TextField label="Percent" inputMode="decimal" {...f.register("value")} error={f.formState.errors.value?.message} />
            : <MoneyField label="Amount off" {...f.register("value")} error={f.formState.errors.value?.message} />}
          <MoneyField label="Max discount" optional {...f.register("max")} />
          <MoneyField label="Minimum order" optional {...f.register("min")} />
          <TextField label="Usage limit" optional inputMode="numeric" {...f.register("usage_limit")} />
          <TextField label="Starts" optional type="date" {...f.register("starts_on")} />
          <TextField label="Ends" optional type="date" {...f.register("ends_on")} />
          <SelectField label="Campaign" className="col-span-2" {...f.register("campaign_id")}><option value="">—</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
          <TextField label="Description" optional className="col-span-2" {...f.register("description")} />
          <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" className="size-[18px] accent-obsidian" {...f.register("active")} /> Code is switched on</label>
        </fieldset>
      </form>
    </Sheet>
  );
}

// ── Follow-ups ─────────────────────────────────────────────────────────────
function FollowUps({ founders }: { founders: Founder[] }) {
  const { can } = useSession();
  const canEdit = can("sales.manage") || can("operations");
  const [status, setStatus] = useState<"open" | "done" | "dropped">("open");
  const q = useList<FollowUp>("v_follow_ups", { filters: [["status", "eq", status]], order: [{ column: "due_date" }] });
  const customers = useList<{ id: string; name: string }>("customers", { columns: "id,name", order: [{ column: "name" }] }).data ?? [];
  const [open, setOpen] = useState<FollowUp | "new" | null>(null);
  const save = useCommand("save_follow_up", { success: "Saved" });
  const today = todayIST();
  return (
    <Card padded={false} title="Customer follow-ups" actions={canEdit && <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen("new")}>Add</Button>}>
      <div className="px-4 pt-3"><Tabs items={[{ value: "open" as const, label: "Open" }, { value: "done" as const, label: "Done" }, { value: "dropped" as const, label: "Dropped" }]} value={status} onChange={setStatus} /></div>
      <DataList
        rows={q.data} isLoading={q.isLoading} error={q.error} rowKey={(r) => r.id} exportName="follow-ups"
        empty={<EmptyState title={status === "open" ? "Nothing to follow up" : "None"} body="Leads, wholesale enquiries, repeat buyers, unhappy customers." />}
        columns={[
          { key: "who", header: "Who", primary: true, cell: (r) => <button className="text-left font-medium hover:underline" onClick={() => setOpen(r)}>{r.customer_name ?? r.lead_name}</button>, csv: (r) => r.customer_name ?? r.lead_name },
          { key: "reason", header: "About", cell: (r) => r.reason },
          { key: "due", header: "Due", cell: (r) => (r.due_date ? <span className={status === "open" && iso(r.due_date) < today ? "text-bad" : undefined}>{date(r.due_date)}{status === "open" && iso(r.due_date) < today ? " (overdue)" : ""}</span> : "—"), csv: (r) => iso(r.due_date) },
          { key: "owner", header: "Owner", cell: (r) => r.owner_name ?? "—", hideOnMobile: true },
          ...(status === "open" && canEdit ? [{ key: "done", header: "", cell: (r: FollowUp) => <Button size="sm" variant="ghost" loading={save.isPending && (save.variables as any)?.p?.id === r.id} onClick={() => save.mutate({ p: { id: r.id, status: "done" } })}>Mark done</Button> }] : []),
        ]}
      />
      {open && <FollowUpSheet item={open === "new" ? null : open} founders={founders} customers={customers} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function FollowUpSheet({ item, founders, customers, canEdit, onClose }: { item: FollowUp | null; founders: Founder[]; customers: { id: string; name: string }[]; canEdit: boolean; onClose: () => void }) {
  const save = useCommand("save_follow_up", { success: "Saved" });
  const f = useForm({ defaultValues: { customer_id: item?.customer_id ?? "", lead_name: item?.lead_name ?? "", contact: item?.contact ?? "", reason: item?.reason ?? "",
    owner_founder_id: item?.owner_founder_id ?? "", due_date: iso(item?.due_date), status: item?.status ?? "open", outcome: item?.outcome ?? "" } });
  const [err, setErr] = useState("");
  useEffect(() => setErr(""), [item]);
  const submit = f.handleSubmit(async (v) => {
    if (!v.customer_id && !v.lead_name.trim()) return setErr("Pick a customer or type a lead's name.");
    await save.mutateAsync({ p: { ...(item ? { id: item.id } : {}), ...v, customer_id: v.customer_id || null, lead_name: v.lead_name || null, owner_founder_id: v.owner_founder_id || null, due_date: v.due_date || null } });
    onClose();
  });
  return (
    <Sheet open onClose={onClose} title={item ? "Follow-up" : "New follow-up"}
      footer={canEdit ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="fu-form" loading={save.isPending}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      <form id="fu-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <fieldset disabled={!canEdit} className="contents">
          <SelectField label="Customer" {...f.register("customer_id")}><option value="">— not a customer yet —</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
          <TextField label="Or lead name" optional {...f.register("lead_name")} />
          <TextField label="Contact" optional placeholder="phone, @handle or email" {...f.register("contact")} />
          <TextField label="Due" type="date" optional {...f.register("due_date")} />
          <TextField label="About" className="sm:col-span-2" {...f.register("reason", { required: "Say what it's about" })} error={f.formState.errors.reason?.message} />
          <SelectField label="Owner" {...f.register("owner_founder_id")}><option value="">—</option>{founders.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</SelectField>
          <SelectField label="Status" {...f.register("status")}><option value="open">Open</option><option value="done">Done</option><option value="dropped">Dropped</option></SelectField>
          <TextareaField label="Outcome" optional className="sm:col-span-2" {...f.register("outcome")} />
          {err && <p role="alert" className="text-sm text-bad sm:col-span-2">{err}</p>}
        </fieldset>
      </form>
    </Sheet>
  );
}
