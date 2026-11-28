import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useList } from "@/lib/queries";
import { dateTime, label, relative } from "@/lib/format";
import { Button, Card, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import type { Founder } from "@/features/proposals/model";
import { describeActivity } from "./describe";

interface Activity {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: Record<string, unknown> | null;
  created_at: string;
  actor_name: string;
}

const LIMIT = 500;

const ENTITY_TYPES: { value: string; label: string }[] = [
  { value: "order", label: "Orders" },
  { value: "return", label: "Returns" },
  { value: "customer", label: "Customers" },
  { value: "product", label: "Products" },
  { value: "variant", label: "Variants" },
  { value: "stock_item", label: "Stock items" },
  { value: "stock_location", label: "Stock locations" },
  { value: "supplier", label: "Suppliers" },
  { value: "purchase_order", label: "Purchase orders" },
  { value: "goods_receipt", label: "Goods receipts" },
  { value: "supplier_bill", label: "Supplier bills" },
  { value: "production_job", label: "Print runs" },
  { value: "expense", label: "Expenses" },
  { value: "journal_entry", label: "Ledger entries" },
  { value: "account", label: "Money accounts" },
  { value: "proposal", label: "Proposals" },
  { value: "task", label: "Tasks" },
  { value: "business_settings", label: "Settings" },
  { value: "membership", label: "Members" },
  { value: "business", label: "Business" },
];

/** Where an audited record lives in the app, when it has its own page. */
function recordHref(a: Activity): string | null {
  if (!a.entity_id) return null;
  switch (a.entity_type) {
    case "order":
      return `/app/orders/${a.entity_id}`;
    case "product":
      return `/app/products/${a.entity_id}`;
    case "stock_item":
      return `/app/inventory/${a.entity_id}`;
    case "purchase_order":
      return `/app/purchases/${a.entity_id}`;
    case "production_job":
      return `/app/production/${a.entity_id}`;
    case "proposal":
      return `/app/proposals/${a.entity_id}`;
    case "task":
      return `/app/tasks?id=${a.entity_id}`;
    default:
      return null;
  }
}

const startOfDay = (d: string) => `${d}T00:00:00+05:30`;
const endOfDay = (d: string) => `${d}T23:59:59.999+05:30`;

export default function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const actor = params.get("actor") ?? "";
  const type = params.get("type") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const founders = useList<Founder>("founders", { order: [{ column: "created_at" }] });

  const filters = useMemo(() => {
    const f: [string, "eq" | "gte" | "lte", unknown][] = [];
    if (actor) f.push(["actor_name", "eq", actor]);
    if (type) f.push(["entity_type", "eq", type]);
    if (from) f.push(["created_at", "gte", startOfDay(from)]);
    if (to) f.push(["created_at", "lte", endOfDay(to)]);
    return f;
  }, [actor, type, from, to]);
  const q = useList<Activity>("v_activity", { filters, order: [{ column: "created_at", ascending: false }, { column: "id", ascending: false }], limit: LIMIT });

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const filtered = Boolean(actor || type || from || to);

  const columns: Column<Activity>[] = [
    {
      key: "what",
      header: "What happened",
      primary: true,
      cell: (a) => (
        <span>
          <span className="font-medium">{a.actor_name}</span> <span className="font-normal">{describeActivity(a)}</span>
        </span>
      ),
      csv: (a) => `${a.actor_name} ${describeActivity(a)}`,
    },
    {
      key: "when",
      header: "When",
      cell: (a) => (
        <span>
          {relative(a.created_at)} <span className="text-subtle">· {dateTime(a.created_at)}</span>
        </span>
      ),
      csv: (a) => new Date(a.created_at).toISOString(),
    },
    { key: "type", header: "Record type", hideOnMobile: true, cell: (a) => ENTITY_TYPES.find((t) => t.value === a.entity_type)?.label ?? label(a.entity_type), csv: (a) => a.entity_type },
    {
      key: "record",
      header: "Record",
      cell: (a) => {
        const href = recordHref(a);
        return href ? (
          <Link to={href} className="underline hover:text-ink">
            Open {String(a.summary?.ref ?? ENTITY_TYPES.find((t) => t.value === a.entity_type)?.label.replace(/s$/, "").toLowerCase() ?? "record")}
          </Link>
        ) : (
          ""
        );
      },
      csv: (a) => a.entity_id,
    },
    { key: "action", header: "Action code", hideOnMobile: true, cell: (a) => <code className="text-[12px] text-muted">{a.action}</code>, csv: (a) => a.action },
  ];

  return (
    <>
      <PageHeader title="Activity" subtitle="Every recorded change, newest first. The log can't be edited or deleted." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-[repeat(4,minmax(0,12rem))_auto] md:items-end">
        <Field label="Who" htmlFor="act-actor">
          <Select id="act-actor" value={actor} onChange={(e) => setParam("actor", e.target.value)} className="h-10">
            <option value="">Everyone</option>
            {founders.data?.map((f) => (
              <option key={f.id} value={f.full_name}>
                {f.full_name}
              </option>
            ))}
            <option value="System">System</option>
          </Select>
        </Field>
        <Field label="Record type" htmlFor="act-type">
          <Select id="act-type" value={type} onChange={(e) => setParam("type", e.target.value)} className="h-10">
            <option value="">All records</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From" htmlFor="act-from">
          <Input id="act-from" type="date" value={from} max={to || undefined} onChange={(e) => setParam("from", e.target.value)} className="h-10" />
        </Field>
        <Field label="To" htmlFor="act-to">
          <Input id="act-to" type="date" value={to} min={from || undefined} onChange={(e) => setParam("to", e.target.value)} className="h-10" />
        </Field>
        {filtered && (
          <Button size="sm" variant="ghost" className="col-span-2 justify-self-start md:col-span-1" onClick={() => setParams({}, { replace: true })}>
            Clear filters
          </Button>
        )}
      </div>
      <Card padded={false}>
        <DataList
          rows={q.data}
          columns={columns}
          rowKey={(a) => String(a.id)}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName="activity"
          empty={<EmptyState title={filtered ? "No activity matches these filters" : "No activity yet"} body={filtered ? "Try a wider date range or another person." : "Changes appear here as founders use HQ."} />}
        />
      </Card>
      {q.data?.length === LIMIT && <p className="mt-3 text-[13px] text-muted">Showing the latest {LIMIT} events. Narrow the dates to see older ones.</p>}
    </>
  );
}
