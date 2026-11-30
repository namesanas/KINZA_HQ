import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useCommand, useList, useOne } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, label, money, rupeesInput, toPaise } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { Sheet } from "@/components/ui/sheet";
import { Badge, Button, ButtonLink, Card, Checkbox, Details, EmptyState, ErrorState, Field, Input, LoadingRows, MoneyField, PageHeader, SelectField, StatusBadge, TextField, TextareaField } from "@/components/ui/ui";
import type { StockRow } from "@/features/orders/types";
import { CATEGORIES, type Product } from "./types";

interface Variant extends StockRow {
  variant_active: boolean;
}

export default function ProductDetailPage() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const canEdit = can("catalog.manage");
  const q = useOne<Product>("products", id);
  const stock = useList<StockRow>("v_stock_overview", { filters: [["product_id", "eq", id]], order: [{ column: "sku" }] });
  const variants = useList<{ id: string; active: boolean }>("variants", { filters: [["product_id", "eq", id]], columns: "id,active" });
  const linkedDesigns = useList<{ id: string; code: string; title: string }>("v_designs", { filters: [["product_id", "eq", id]], columns: "id,code,title" });
  const [editing, setEditing] = useState(false);
  const [variantId, setVariantId] = useState<string | null>(null);
  const status = useCommand<{ p_product: string; p: Record<string, unknown> }>("update_product", { success: "Product status updated." });

  const rows = useMemo<Variant[]>(
    () => (stock.data ?? []).map((s) => ({ ...s, variant_active: variants.data?.find((v) => v.id === s.variant_id)?.active ?? true })),
    [stock.data, variants.data],
  );
  const editVariant = rows.find((r) => r.variant_id === variantId);

  if (q.isLoading) return <LoadingRows rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const p = q.data;
  if (!p) {
    return (
      <>
        <PageHeader title="Product not found" back="/app/products" />
        <Card>
          <EmptyState title="This product doesn't exist" action={<ButtonLink to="/app/products">All products</ButtonLink>} />
        </Card>
      </>
    );
  }

  const totals = rows.reduce((t, r) => ({ on_hand: t.on_hand + Number(r.on_hand), reserved: t.reserved + Number(r.reserved), available: t.available + Number(r.available) }), {
    on_hand: 0,
    reserved: 0,
    available: 0,
  });
  const setStatus = (s: Product["status"]) => status.mutate({ p_product: p.id, p: { status: s } });

  return (
    <>
      <PageHeader
        back="/app/products"
        title={p.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={p.status} />
            <span>
              {[p.collection, label(p.category)].filter(Boolean).join(" · ")} · {totals.available} available
            </span>
          </span>
        }
        actions={
          canEdit ? (
            <>
              {p.status !== "active" && (
                <Button variant="primary" loading={status.isPending && status.variables?.p.status === "active"} onClick={() => setStatus("active")}>
                  {p.status === "archived" ? "Restore as active" : "Make active"}
                </Button>
              )}
              <Button onClick={() => setEditing(true)}>Edit details</Button>
              {p.status !== "archived" && (
                <Button variant="danger" loading={status.isPending && status.variables?.p.status === "archived"} onClick={() => setStatus("archived")}>
                  Archive
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {!canEdit && <p className="-mt-3 mb-5 text-[13px] text-muted">Editing products needs catalogue permission.</p>}
      <p className="-mt-2 mb-5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link to={`/app/costing?product=${p.id}${linkedDesigns.data?.[0] ? `&design=${linkedDesigns.data[0].id}` : ""}`} className="underline hover:text-ink">
          Plan costs
        </Link>
        {(linkedDesigns.data ?? []).map((d) => (
          <Link key={d.id} to={`/app/designs/${d.id}`} className="underline hover:text-ink">
            Design {d.code}: {d.title}
          </Link>
        ))}
      </p>
      {p.status === "archived" && <p className="mb-5 text-sm text-muted">Archived products stay in history and reports. Their variants can be switched off individually below.</p>}

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title="Variants" padded={false}>
          {stock.isLoading ? (
            <LoadingRows rows={3} />
          ) : stock.error ? (
            <ErrorState error={stock.error} retry={() => void stock.refetch()} />
          ) : !rows.length ? (
            <EmptyState title="No variants" />
          ) : (
            <>
              {/* desktop */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[13px] text-muted">
                      <th scope="col" className="px-4 py-2.5 font-medium">SKU</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Size</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Colour</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Price</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">On hand</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Reserved</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Available</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Reorder at</th>
                      <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-b border-line last:border-0">
                        <td className="px-4 py-3">
                          <Link to={`/app/inventory/${r.id}`} className="font-medium hover:underline">
                            {r.sku}
                          </Link>
                          {!r.variant_active && <span className="ml-2"><Badge>Inactive</Badge></span>}
                        </td>
                        <td className="px-3 py-3">{r.size}</td>
                        <td className="px-3 py-3">{r.colour}</td>
                        <td className="px-3 py-3 text-right tabular">{money(r.price_paise)}</td>
                        <td className="px-3 py-3 text-right tabular">{r.on_hand}</td>
                        <td className="px-3 py-3 text-right tabular">{r.reserved}</td>
                        <td className="px-3 py-3 text-right tabular">
                          {r.available}
                          {Number(r.available) <= Number(r.reorder_point ?? 0) && <span className="ml-1.5"><Badge tone="warn">Low</Badge></span>}
                        </td>
                        <td className="px-3 py-3 text-right tabular">{r.reorder_point ?? "—"}</td>
                        <td className="px-4 py-3 text-right">
                          {canEdit && (
                            <Button size="sm" variant="ghost" onClick={() => setVariantId(r.variant_id)} aria-label={`Edit ${r.sku}`}>
                              Edit
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* phones */}
              <ul className="divide-y divide-line md:hidden">
                {rows.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <Link to={`/app/inventory/${r.id}`} className="font-medium hover:underline">
                        {r.sku}
                      </Link>
                      {!r.variant_active && <span className="ml-2"><Badge>Inactive</Badge></span>}
                      <p className="text-muted">
                        {r.colour} · {r.size} · {money(r.price_paise)}
                      </p>
                      <p className="tabular text-[13px] text-muted">
                        {r.on_hand} on hand · {r.reserved} reserved · <span className="font-medium text-ink">{r.available} available</span>
                        {Number(r.available) <= Number(r.reorder_point ?? 0) && " · low"}
                      </p>
                    </div>
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => setVariantId(r.variant_id)} aria-label={`Edit ${r.sku}`}>
                        Edit
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted tabular">
                Total: {totals.on_hand} on hand · {totals.reserved} reserved · {totals.available} available. Tap a SKU for its stock history.
              </p>
            </>
          )}
        </Card>

        <Card title="Product details">
          <Details
            items={[
              ["Collection", p.collection || "—"],
              ["Category", label(p.category)],
              ["GSM", p.gsm ?? "—"],
              ["Fabric", p.fabric || "—"],
              ["Design reference", /^https?:\/\//i.test(p.design_ref) ? <a href={p.design_ref} target="_blank" rel="noreferrer noopener" className="underline">Open design</a> : p.design_ref || "—"],
              ["Care", p.care ? <span className="whitespace-pre-line">{p.care}</span> : "—"],
              ["Description", p.description ? <span className="whitespace-pre-line">{p.description}</span> : "—"],
              ["Last updated", date(p.updated_at)],
            ]}
          />
        </Card>
      </div>

      {editing && <EditProductSheet p={p} onClose={() => setEditing(false)} />}
      {editVariant && <VariantSheet v={editVariant} onClose={() => setVariantId(null)} />}
    </>
  );
}

function EditProductSheet({ p, onClose }: { p: Product; onClose: () => void }) {
  const m = useCommand<{ p_product: string; p: Record<string, unknown> }>("update_product", { success: "Product updated.", silent: true });
  const { register, handleSubmit, formState } = useForm({
    defaultValues: {
      title: p.title,
      collection: p.collection,
      category: p.category,
      gsm: p.gsm ? String(p.gsm) : "",
      fabric: p.fabric,
      care: p.care,
      design_ref: p.design_ref,
      description: p.description,
      status: p.status,
    },
  });
  const e = formState.errors;
  return (
    <Sheet
      open
      onClose={onClose}
      wide
      title={`Edit ${p.title}`}
      description="SKUs don't change when you rename a product."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" form="product-form" variant="primary" loading={m.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="product-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((v) =>
          m.mutate(
            {
              p_product: p.id,
              p: {
                title: v.title.trim(),
                collection: v.collection.trim(),
                category: v.category.trim().toLowerCase().replace(/\s+/g, "_"),
                gsm: v.gsm.trim() ? Number(v.gsm) : null,
                fabric: v.fabric.trim(),
                care: v.care.trim(),
                design_ref: v.design_ref.trim(),
                description: v.description.trim(),
                status: v.status,
              },
            },
            { onSuccess: onClose },
          ),
        )}
      >
        <TextField label="Title" className="sm:col-span-2" error={e.title?.message} {...register("title", { validate: (x) => Boolean(x.trim()) || "Give it a title" })} />
        <TextField label="Collection" optional {...register("collection")} />
        <Field label="Category" htmlFor="edit-category">
          <Input id="edit-category" list="edit-category-options" autoComplete="off" {...register("category")} />
          <datalist id="edit-category-options">
            {CATEGORIES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </datalist>
        </Field>
        <TextField label="GSM" optional inputMode="numeric" error={e.gsm?.message} {...register("gsm", { validate: (x) => !x.trim() || (/^\d+$/.test(x) && Number(x) > 0) || "Whole number above 0" })} />
        <TextField label="Fabric" optional {...register("fabric")} />
        <TextField label="Design reference" optional {...register("design_ref")} />
        <SelectField label="Status" {...register("status")}>
          <option value="draft">Draft</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </SelectField>
        <TextareaField label="Care" optional className="sm:col-span-2" {...register("care")} />
        <TextareaField label="Description" optional className="sm:col-span-2" {...register("description")} />
        {m.error && (
          <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad sm:col-span-2" role="alert">
            {errorMessage(m.error)}
          </p>
        )}
      </form>
    </Sheet>
  );
}

function VariantSheet({ v, onClose }: { v: Variant; onClose: () => void }) {
  const m = useCommand<{ p_variant: string; p: Record<string, unknown> }>("update_variant", { success: `${v.sku} updated.`, silent: true });
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { price: rupeesInput(v.price_paise), reorder_point: v.reorder_point === null ? "" : String(v.reorder_point), active: v.variant_active },
  });
  const e = formState.errors;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Edit ${v.sku}`}
      description={`${v.colour} · ${v.size}. Price changes apply to new orders only; existing orders keep their price.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" form="variant-form" variant="primary" loading={m.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="variant-form"
        className="grid gap-4"
        onSubmit={handleSubmit((x) =>
          m.mutate(
            {
              p_variant: v.variant_id!,
              p: { price_paise: toPaise(x.price), active: x.active, ...(x.reorder_point.trim() ? { reorder_point: Number(x.reorder_point) } : {}) },
            },
            { onSuccess: onClose },
          ),
        )}
      >
        <MoneyField label="Selling price" error={e.price?.message} {...register("price", { validate: (x) => Number.isFinite(toPaise(x)) || "Enter a price like 1199" })} />
        <TextField
          label="Low-stock alert at"
          optional
          inputMode="numeric"
          hint="Warn when available units fall to this number."
          error={e.reorder_point?.message}
          {...register("reorder_point", { validate: (x) => !x.trim() || /^\d+$/.test(x) || "Whole number" })}
        />
        <Checkbox label="Available to sell" hint="Turn off to stop this variant appearing in new orders. Stock and history stay." {...register("active")} />
        {m.error && (
          <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
            {errorMessage(m.error)}
          </p>
        )}
      </form>
    </Sheet>
  );
}
