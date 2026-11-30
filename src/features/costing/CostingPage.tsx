import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useSession } from "@/lib/session";
import { useCall, useCommand, useList } from "@/lib/queries";
import { date, money } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRows, MoneyField, PageHeader, Select, SelectField, TextField, cx } from "@/components/ui/ui";
import { FormError, Note, PermissionNote } from "@/features/inventory/form-bits";
import {
  EMPTY_FORM,
  estimate,
  formToInputs,
  inputsToForm,
  marginText,
  moneyOrZero,
  toBps,
  type CostEstimate,
  type CostForm,
  type CostInputs,
  type CostResult,
  type CostingDefaults,
} from "./costing";

interface ProductOption {
  id: string;
  title: string;
  status: string;
}
interface DesignOption {
  id: string;
  code: string;
  title: string;
  product_id: string | null;
}

const moneyRule = { validate: (v: string) => Number.isFinite(moneyOrZero(v)) || "Enter an amount like 499 or 499.50." };
const pctRule = { validate: (v: string) => Number.isFinite(toBps(v)) || "Enter a percent from 0 to 100, like 2.5." };

// ── Breakdown bar ──────────────────────────────────────────────────────────
function Breakdown({ i, r }: { i: CostInputs; r: CostResult }) {
  const parts = [
    { key: "garment", label: "Garment / blank", value: i.garment_cost, cls: "bg-obsidian" },
    { key: "printing", label: "Printing", value: i.printing, cls: "bg-ink/70" },
    { key: "packaging", label: "Packaging", value: i.packaging, cls: "bg-ink/50" },
    { key: "shipping", label: "Shipping", value: i.shipping, cls: "bg-ink/35" },
    { key: "marketing", label: "Marketing", value: i.marketing, cls: "bg-champagne" },
    { key: "fees", label: "Channel fees", value: r.channel_fees, cls: "bg-info" },
    { key: "returns", label: "Returns allowance", value: r.return_allowance, cls: "bg-warn" },
    ...(r.contribution > 0 ? [{ key: "contribution", label: "Contribution", value: r.contribution, cls: "bg-good" }] : []),
  ].filter((p) => p.value > 0);
  const total = Math.max(r.selling_price, parts.reduce((s, p) => s + p.value, 0));
  if (total <= 0) return <p className="text-sm text-muted">Enter a selling price and costs to see the split.</p>;
  const pct = (v: number) => (v / total) * 100;
  return (
    <div>
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-line" role="img" aria-label={`Price split: ${parts.map((p) => `${p.label} ${money(p.value)}`).join(", ")}`}>
        {parts.map((p) => (
          <span key={p.key} className={cx("h-full border-r border-paper last:border-r-0", p.cls)} style={{ width: `${pct(p.value)}%` }} title={`${p.label}: ${money(p.value)}`} />
        ))}
      </div>
      <ul className="mt-3 grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cx("size-2.5 shrink-0 rounded-sm", p.cls)} aria-hidden />
              <span className="truncate">{p.label}</span>
            </span>
            <span className="tabular text-muted">
              {money(p.value)} · {r.selling_price > 0 ? `${((p.value / r.selling_price) * 100).toFixed(1)}%` : "—"}
            </span>
          </li>
        ))}
      </ul>
      {r.contribution < 0 && <p className="mt-3 text-[13px] text-bad">Costs are more than the price by {money(-r.contribution)}, so each sale loses money.</p>}
    </div>
  );
}

function ResultCard({ inputs }: { inputs: CostInputs | null }) {
  const r = inputs ? estimate(inputs) : null;
  return (
    <Card title="Result per sale">
      <p className="mb-4">
        <Badge tone="warn">Planning estimate: not ledger results, before tax</Badge>
      </p>
      {!inputs || !r ? (
        <p className="text-sm text-bad" role="alert">
          Fix the highlighted inputs to see the result.
        </p>
      ) : (
        <div className="space-y-5" aria-live="polite">
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-[13px] text-muted">Contribution per sale</dt>
              <dd className={cx("mt-0.5 text-2xl font-semibold tracking-tight tabular", r.contribution < 0 && "text-bad")}>{money(r.contribution)}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Margin</dt>
              <dd className="mt-0.5 text-2xl font-semibold tracking-tight tabular">{marginText(r.margin_bps)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[13px] text-muted">Sales needed to earn ₹1,00,000 contribution</dt>
              <dd className="mt-0.5 text-[15px] tabular">
                {r.break_even_units_for_100k !== null ? `${r.break_even_units_for_100k.toLocaleString("en-IN")} sales` : "Not reachable: contribution must be above zero"}
              </dd>
            </div>
          </dl>
          <Breakdown i={inputs} r={r} />
          <div className="rounded-lg bg-ivory px-3 py-2.5 text-[13px] text-muted">
            <p className="font-medium text-ink">How it's worked out</p>
            <p className="mt-1">
              Contribution = selling price − (garment + printing + packaging + seller-paid shipping + marketing) − channel fees (fee % of price + fixed fee) − returns allowance (returns % of price).
            </p>
            <p className="mt-1">Margin = contribution ÷ selling price. Sales needed = ₹1,00,000 ÷ contribution, rounded up. Fixed costs like rent and salaries aren't included.</p>
          </div>
        </div>
      )}
    </Card>
  );
}

// ── Save sheet ─────────────────────────────────────────────────────────────
function SaveSheet({ open, onClose, inputs, loaded, productId, designId, onSaved }: {
  open: boolean;
  onClose: () => void;
  inputs: CostInputs | null;
  loaded: CostEstimate | null;
  productId: string;
  designId: string;
  onSaved: (id: string) => void;
}) {
  const cmd = useCommand<{ p: Record<string, unknown> }, string>("save_cost_estimate", { success: "Scenario saved" });
  const [err, setErr] = useState<unknown>(null);
  const [asNew, setAsNew] = useState(false);
  const { register, handleSubmit, formState, reset } = useForm<{ name: string }>({ defaultValues: { name: "" } });
  useEffect(() => {
    if (open) {
      reset({ name: loaded?.name ?? "" });
      setAsNew(!loaded);
      setErr(null);
    }
  }, [open, loaded, reset]);

  const submit = handleSubmit(async (f) => {
    if (!inputs) return;
    setErr(null);
    try {
      const id = await cmd.mutateAsync({
        p: { ...(loaded && !asNew ? { id: loaded.id } : {}), name: f.name.trim(), product_id: productId || null, design_id: designId || null, inputs },
      });
      onSaved(id);
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={loaded && !asNew ? `Update “${loaded.name}”` : "Save scenario"}
      description="Saves these inputs. The database works out the result again and stores it with the scenario."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="save-estimate" loading={cmd.isPending} disabled={!inputs}>
            {loaded && !asNew ? "Update scenario" : "Save scenario"}
          </Button>
        </>
      }
    >
      <form id="save-estimate" onSubmit={submit} className="space-y-4" noValidate>
        {loaded && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Save as">
            {[
              [false, `Update “${loaded.name}”`],
              [true, "Save as a new scenario"],
            ].map(([v, l]) => (
              <button
                key={String(v)}
                type="button"
                role="radio"
                aria-checked={asNew === v}
                onClick={() => setAsNew(v as boolean)}
                className={cx("h-9 rounded-full px-3 text-sm", asNew === v ? "bg-obsidian text-ivory" : "border border-line-strong hover:border-ink")}
              >
                {l as string}
              </button>
            ))}
          </div>
        )}
        <TextField label="Name" placeholder="e.g. Tee at ₹999 on website" error={formState.errors.name?.message} {...register("name", { validate: (v) => v.trim().length > 0 || "Give the scenario a name." })} />
        {!inputs && <Note tone="warn">Fix the calculator inputs first.</Note>}
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Compare ────────────────────────────────────────────────────────────────
const COMPARE_ROWS: [string, (e: CostEstimate) => string][] = [
  ["Selling price", (e) => money(e.inputs.selling_price)],
  ["Garment / blank", (e) => money(e.inputs.garment_cost ?? 0)],
  ["Printing", (e) => money(e.inputs.printing ?? 0)],
  ["Packaging", (e) => money(e.inputs.packaging ?? 0)],
  ["Shipping (seller-paid)", (e) => money(e.inputs.shipping ?? 0)],
  ["Channel fee", (e) => `${((e.inputs.channel_fee_bps ?? 0) / 100).toFixed(2).replace(/\.00$/, "")}% + ${money(e.inputs.channel_fee_fixed ?? 0)}`],
  ["Marketing", (e) => money(e.inputs.marketing ?? 0)],
  ["Returns allowance", (e) => `${((e.inputs.return_allowance_bps ?? 0) / 100).toFixed(2).replace(/\.00$/, "")}% (${money(e.result.return_allowance)})`],
  ["Fees", (e) => money(e.result.channel_fees)],
  ["Contribution", (e) => money(e.result.contribution)],
  ["Margin", (e) => marginText(e.result.margin_bps)],
  ["Sales for ₹1,00,000", (e) => (e.result.break_even_units_for_100k ? Number(e.result.break_even_units_for_100k).toLocaleString("en-IN") : "—")],
];

function Compare({ a, b, onClear }: { a: CostEstimate; b: CostEstimate; onClear: () => void }) {
  return (
    <Card
      title="Compare"
      actions={
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      }
      padded={false}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[13px] text-muted">
              <th scope="col" className="px-4 py-2.5 font-medium">
                <span className="sr-only">Figure</span>
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium text-ink">{a.name}</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium text-ink">{b.name}</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map(([l, f]) => (
              <tr key={l} className={cx("border-b border-line last:border-0", l === "Contribution" && "font-semibold")}>
                <th scope="row" className="px-4 py-2 font-normal text-muted">{l}</th>
                <td className="px-4 py-2 text-right tabular">{f(a)}</td>
                <td className="px-4 py-2 text-right tabular">{f(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function CostingPage() {
  const { can } = useSession();
  const canSave = can("catalog.manage") || can("finance.post") || can("sales.manage");
  const [params, setParams] = useSearchParams();
  const productId = params.get("product") ?? "";
  const designId = params.get("design") ?? "";
  const products = useList<ProductOption>("products", { order: [{ column: "title" }], columns: "id,title,status" });
  const designs = useList<DesignOption>("v_designs", { order: [{ column: "code" }], columns: "id,code,title,product_id" });
  const defaults = useCall<CostingDefaults>("costing_defaults", { p_product: productId }, { enabled: Boolean(productId) });
  const [filter, setFilter] = useState<string>("all");
  const estimates = useList<CostEstimate>("cost_estimates", { order: [{ column: "updated_at", ascending: false }], filters: filter === "all" ? [] : [["product_id", "eq", filter]] });
  const [loaded, setLoaded] = useState<CostEstimate | null>(null);
  const [saving, setSaving] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [sources, setSources] = useState<{ field: string; text: string }[] | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const { register, watch, reset, formState, setValue, getValues } = useForm<CostForm>({ defaultValues: EMPTY_FORM, mode: "onChange" });
  const values = watch();
  const inputs = formToInputs(values);
  const e = formState.errors;

  const productTitle = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.title])), [products.data]);
  const designById = useMemo(() => new Map((designs.data ?? []).map((d) => [d.id, d])), [designs.data]);

  // a design link without a product: use the design's linked product
  useEffect(() => {
    if (designId && !productId) {
      const d = designById.get(designId);
      if (d?.product_id) setParam({ product: d.product_id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designId, productId, designById]);

  function setParam(kv: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(kv)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  }

  function fill() {
    const dft = defaults.data;
    if (!dft) return;
    const out: { field: string; text: string }[] = [];
    const set = (k: keyof CostForm, paise: number) => setValue(k, String(paise / 100).replace(/\.0+$/, ""), { shouldValidate: true });
    if (dft.selling_price !== null) {
      set("selling_price", dft.selling_price);
      out.push({ field: "Selling price", text: `${money(dft.selling_price)}: average price of the product's active variants.` });
    } else out.push({ field: "Selling price", text: "No active variants with a price, left as it was." });

    if (dft.blank_unit_cost !== null && dft.last_printing_per_unit !== null) {
      set("garment_cost", dft.blank_unit_cost);
      set("printing", dft.last_printing_per_unit);
      out.push({ field: "Garment / blank", text: `${money(dft.blank_unit_cost)}: weighted-average cost of all blank stock on hand.` });
      out.push({ field: "Printing", text: `${money(dft.last_printing_per_unit)}: printing and other run costs per good piece from this product's completed print runs.` });
    } else if (dft.finished_unit_cost !== null) {
      set("garment_cost", dft.finished_unit_cost);
      set("printing", 0);
      out.push({ field: "Garment / blank", text: `${money(dft.finished_unit_cost)}: weighted-average cost of this product's finished stock on hand. It already includes printing, so printing is set to ₹0.` });
    } else if (dft.blank_unit_cost !== null) {
      set("garment_cost", dft.blank_unit_cost);
      out.push({ field: "Garment / blank", text: `${money(dft.blank_unit_cost)}: weighted-average cost of all blank stock on hand.` });
      out.push({ field: "Printing", text: "No completed print runs for this product yet, left as it was." });
    } else out.push({ field: "Garment / blank", text: "No finished or blank stock on hand, left as it was." });

    if (dft.packaging_unit_cost !== null) {
      set("packaging", dft.packaging_unit_cost);
      out.push({ field: "Packaging", text: `${money(dft.packaging_unit_cost)}: weighted-average cost of packaging stock on hand.` });
    } else out.push({ field: "Packaging", text: "No packaging stock on hand, left as it was." });
    out.push({ field: "Not filled", text: "Shipping, fees, marketing and returns depend on the channel. Enter your own." });
    setSources(out);
  }

  function load(est: CostEstimate) {
    reset(inputsToForm(est.inputs));
    setLoaded(est);
    setSources(null);
    setParam({ product: est.product_id ?? "", design: est.design_id ?? "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function newScenario() {
    reset(EMPTY_FORM);
    setLoaded(null);
    setSources(null);
  }

  const rows = estimates.data ?? [];
  // after a save, the stored row (with the server's result) becomes the loaded scenario
  useEffect(() => {
    const row = savedId ? estimates.data?.find((r) => r.id === savedId) : undefined;
    if (row) {
      setLoaded(row);
      setSavedId(null);
    }
  }, [savedId, estimates.data]);
  const compared = compare.map((id) => rows.find((r) => r.id === id)).filter((x): x is CostEstimate => Boolean(x));
  const toggleCompare = (id: string) => setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c.slice(-1), id]));
  const dirty = loaded ? JSON.stringify(formToInputs(getValues())) !== JSON.stringify(formToInputs(inputsToForm(loaded.inputs))) : false;

  return (
    <>
      <PageHeader
        title="Product costing"
        subtitle="What one sale leaves after direct costs. Planning estimate: not ledger results, before tax."
        actions={
          canSave ? (
            <Button variant="primary" onClick={() => setSaving(true)} disabled={!inputs}>
              {loaded ? "Save changes" : "Save scenario"}
            </Button>
          ) : (
            <PermissionNote>Saving scenarios needs catalogue, finance or sales permission. You can still use the calculator.</PermissionNote>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <Card
          title={loaded ? `Scenario: ${loaded.name}${dirty ? " (edited)" : ""}` : "New scenario"}
          actions={
            loaded ? (
              <Button size="sm" variant="ghost" onClick={newScenario}>
                Start new
              </Button>
            ) : undefined
          }
        >
          <form className="space-y-5" noValidate onSubmit={(ev) => ev.preventDefault()}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Product" optional value={productId} onChange={(ev) => (setParam({ product: ev.target.value }), setSources(null))}>
                <option value="">No product</option>
                {(products.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {`${p.title}${p.status !== "active" ? ` (${p.status})` : ""}`}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Design" optional value={designId} onChange={(ev) => setParam({ design: ev.target.value })}>
                <option value="">No design</option>
                {(designs.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {`${d.code} · ${d.title}`}
                  </option>
                ))}
              </SelectField>
            </div>
            {designId && designById.get(designId) && (
              <p className="-mt-2 text-[13px] text-muted">
                <Link to={`/app/designs/${designId}`} className="underline hover:text-ink">
                  Open {designById.get(designId)!.code}
                </Link>
              </p>
            )}

            <div className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">{productId ? "Start from this product's current price and stock costs." : "Choose a product to fill in its current figures."}</p>
                <Button size="sm" onClick={fill} disabled={!productId || !defaults.data} loading={Boolean(productId) && defaults.isLoading}>
                  Fill from current figures
                </Button>
              </div>
              {defaults.error && (
                <div className="mt-2">
                  <FormError error={defaults.error} />
                </div>
              )}
              {sources && (
                <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[13px] text-muted" aria-live="polite">
                  {sources.map((s) => (
                    <li key={s.field}>
                      <span className="font-medium text-ink">{s.field}:</span> {s.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <fieldset className="space-y-4">
              <legend className="mb-3 text-sm font-semibold">Price and unit costs</legend>
              <MoneyField label="Selling price" hint="What the customer pays, including any shipping charged." error={e.selling_price?.message} {...register("selling_price", moneyRule)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <MoneyField label="Garment / blank cost" error={e.garment_cost?.message} {...register("garment_cost", moneyRule)} />
                <MoneyField label="Printing per unit" error={e.printing?.message} {...register("printing", moneyRule)} />
                <MoneyField label="Packaging" error={e.packaging?.message} {...register("packaging", moneyRule)} />
                <MoneyField label="Shipping paid by us" hint="Leave blank if the customer pays." error={e.shipping?.message} {...register("shipping", moneyRule)} />
              </div>
            </fieldset>
            <fieldset className="space-y-4">
              <legend className="mb-3 text-sm font-semibold">Selling costs</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Channel / payment fee" inputMode="decimal" placeholder="0" hint="Percent of the price, e.g. 2.5" error={e.channel_fee_pct?.message} {...register("channel_fee_pct", pctRule)} />
                <MoneyField label="Fixed fee per order" error={e.channel_fee_fixed?.message} {...register("channel_fee_fixed", moneyRule)} />
                <MoneyField label="Marketing per unit" error={e.marketing?.message} {...register("marketing", moneyRule)} />
                <TextField label="Expected returns" inputMode="decimal" placeholder="0" hint="Percent of the price set aside for returns" error={e.return_pct?.message} {...register("return_pct", pctRule)} />
              </div>
            </fieldset>
            <p className="text-[13px] text-muted">Blank fields count as ₹0.</p>
          </form>
        </Card>

        <div className="lg:sticky lg:top-4">
          <ResultCard inputs={inputs} />
        </div>
      </div>

      {compared.length === 2 && (
        <div className="mt-6">
          <Compare a={compared[0]} b={compared[1]} onClear={() => setCompare([])} />
        </div>
      )}

      <div className="mt-6">
        <Card
          title="Saved scenarios"
          actions={
            <Select aria-label="Filter scenarios by product" value={filter} onChange={(ev) => setFilter(ev.target.value)} className="h-9 w-40 text-sm sm:w-56">
              <option value="all">All products</option>
              {(products.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>
          }
          padded={false}
        >
          {estimates.isLoading ? (
            <LoadingRows rows={3} />
          ) : estimates.error ? (
            <ErrorState error={estimates.error} retry={() => void estimates.refetch()} />
          ) : !rows.length ? (
            <EmptyState
              title={filter === "all" ? "No saved scenarios yet" : "No scenarios for this product"}
              body={canSave ? "Fill the calculator and save it to compare prices and costs later." : "Founders with catalogue, finance or sales permission can save scenarios."}
            />
          ) : (
            <>
              <p className="border-b border-line px-5 py-2.5 text-[13px] text-muted">Tick two scenarios to compare them side by side. Results were worked out by the database when each was saved.</p>
              <ul className="divide-y divide-line">
                {rows.map((r) => (
                  <li key={r.id} className={cx("flex flex-wrap items-center gap-3 px-5 py-3", loaded?.id === r.id && "bg-ivory/70")}>
                    <input
                      type="checkbox"
                      className="size-[18px] shrink-0 accent-obsidian"
                      checked={compare.includes(r.id)}
                      onChange={() => toggleCompare(r.id)}
                      aria-label={`Compare ${r.name}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words">
                        {r.name} {loaded?.id === r.id && <span className="text-[13px] font-normal text-muted">(in the calculator)</span>}
                      </p>
                      <p className="text-[13px] text-muted">
                        {[r.product_id ? productTitle.get(r.product_id) ?? "Product" : "No product", r.design_id ? designById.get(r.design_id)?.code : null, `updated ${date(r.updated_at)}`].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="text-right text-sm tabular">
                      <p>
                        {money(r.inputs.selling_price)} → <span className={cx("font-semibold", r.result.contribution < 0 && "text-bad")}>{money(r.result.contribution)}</span>
                      </p>
                      <p className="text-[13px] text-muted">{marginText(r.result.margin_bps)} margin</p>
                    </div>
                    <Button size="sm" onClick={() => load(r)}>
                      Load
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      {canSave && (
        <SaveSheet
          open={saving}
          onClose={() => setSaving(false)}
          inputs={inputs}
          loaded={loaded}
          productId={productId}
          designId={designId}
          onSaved={setSavedId}
        />
      )}
    </>
  );
}
