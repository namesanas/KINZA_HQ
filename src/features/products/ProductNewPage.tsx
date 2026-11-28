import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Plus, Trash2, X } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { toPaise } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { Button, ButtonLink, Card, EmptyState, Field, Input, MoneyField, PageHeader, SelectField, TextField, TextareaField, cx } from "@/components/ui/ui";
import { CATEGORIES, SKU, SKU_PREFIX, STANDARD_SIZES, skuFor } from "./types";

interface FormValues {
  title: string;
  collection: string;
  category: string;
  sku_prefix: string;
  price: string;
  colours: { name: string; code: string }[];
  gsm: string;
  fabric: string;
  care: string;
  design_ref: string;
  description: string;
  reorder_point: string;
  status: "draft" | "active";
}

export default function ProductNewPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [sizes, setSizes] = useState<string[]>(["M", "L"]);
  const [custom, setCustom] = useState("");
  const [sizeError, setSizeError] = useState<string>();
  const existing = useList<{ sku: string }>("v_stock_overview", { columns: "sku" });
  const m = useCommand<{ p: Record<string, unknown> }, string>("create_product", { success: "Product created.", silent: true });

  const { register, handleSubmit, control, formState } = useForm<FormValues>({
    defaultValues: {
      title: "",
      collection: "",
      category: "essentials",
      sku_prefix: "",
      price: "",
      colours: [{ name: "Black", code: "BLK" }],
      gsm: "",
      fabric: "",
      care: "",
      design_ref: "",
      description: "",
      reorder_point: "",
      status: "draft",
    },
  });
  const e = formState.errors;
  const colours = useFieldArray({ control, name: "colours" });
  const prefix = useWatch({ control, name: "sku_prefix" });
  const colourVals = useWatch({ control, name: "colours" });

  const preview = useMemo(() => {
    const p = (prefix ?? "").trim().toUpperCase();
    if (!p) return [];
    return (colourVals ?? []).filter((c) => c.code?.trim()).flatMap((c) => sizes.map((s) => skuFor(p, c.code, s)));
  }, [prefix, colourVals, sizes]);
  const taken = useMemo(() => new Set((existing.data ?? []).map((r) => r.sku)), [existing.data]);
  const clashes = preview.filter((s) => taken.has(s));
  const dupes = preview.filter((s, i) => preview.indexOf(s) !== i);

  const toggle = (s: string) => {
    setSizeError(undefined);
    setSizes((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]));
  };
  const addCustom = () => {
    const s = custom.trim().toUpperCase();
    if (!s) return;
    if (!/^[A-Z0-9]{1,6}$/.test(s)) return setSizeError("Sizes use letters or numbers only, up to 6 characters (e.g. 3XL, 32).");
    setSizeError(undefined);
    setSizes((xs) => (xs.includes(s) ? xs : [...xs, s]));
    setCustom("");
  };

  if (!can("catalog.manage")) {
    return (
      <>
        <PageHeader title="New product" back="/app/products" />
        <Card>
          <EmptyState title="Only founders with catalogue permission can add products" action={<ButtonLink to="/app/products">Back to products</ButtonLink>} />
        </Card>
      </>
    );
  }

  const submit = handleSubmit((v) => {
    if (!sizes.length) return setSizeError("Choose at least one size.");
    if (clashes.length || dupes.length) return;
    const p: Record<string, unknown> = {
      title: v.title.trim(),
      collection: v.collection.trim(),
      category: v.category.trim().toLowerCase().replace(/\s+/g, "_") || "essentials",
      sku_prefix: v.sku_prefix.trim().toUpperCase(),
      price_paise: toPaise(v.price),
      sizes,
      colours: v.colours.map((c) => ({ name: c.name.trim(), code: c.code.trim().toUpperCase() })),
      fabric: v.fabric.trim(),
      care: v.care.trim(),
      design_ref: v.design_ref.trim(),
      description: v.description.trim(),
      status: v.status,
    };
    if (v.gsm.trim()) p.gsm = Number(v.gsm);
    if (v.reorder_point.trim()) p.reorder_point = Number(v.reorder_point);
    m.mutate({ p }, { onSuccess: (id) => nav(`/app/products/${id}`) });
  });

  return (
    <>
      <PageHeader title="New product" subtitle="One product, many variants: every colour × size gets its own SKU and stock item." back="/app/products" />
      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card title="Basics">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Title" className="sm:col-span-2" placeholder="Through-Needle Tee" error={e.title?.message} {...register("title", { validate: (x) => Boolean(x.trim()) || "Give the product a title" })} />
            <TextField label="Collection" optional placeholder="Drop 01" {...register("collection")} />
            <Field label="Category" htmlFor="category" hint="Pick one or type your own.">
              <Input id="category" list="category-options" autoComplete="off" {...register("category")} />
              <datalist id="category-options">
                {CATEGORIES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </datalist>
            </Field>
            <TextField
              label="SKU prefix"
              placeholder="KN-D001"
              autoCapitalize="characters"
              autoComplete="off"
              hint="Uppercase letters, numbers and dashes."
              error={e.sku_prefix?.message}
              className="[&_input]:uppercase"
              {...register("sku_prefix", { validate: (x) => SKU_PREFIX.test(x.trim().toUpperCase()) || "Use a prefix like KN-D001" })}
            />
            <MoneyField
              label="Selling price"
              hint="Applies to every variant; you can change single variants later."
              error={e.price?.message}
              {...register("price", { validate: (x) => Number.isFinite(toPaise(x)) || "Enter a price like 1199" })}
            />
            <SelectField label="Status" hint="Drafts can't be sold yet." {...register("status")}>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
            </SelectField>
          </div>
        </Card>

        <Card title="Sizes">
          <fieldset>
            <legend className="sr-only">Sizes</legend>
            <div className="flex flex-wrap gap-2">
              {[...STANDARD_SIZES, ...sizes.filter((s) => !STANDARD_SIZES.includes(s))].map((s) => {
                const on = sizes.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(s)}
                    className={cx(
                      "flex h-11 min-w-11 items-center justify-center gap-1 rounded-full border px-4 text-sm font-medium",
                      on ? "border-obsidian bg-obsidian text-ivory" : "border-line-strong bg-paper text-ink hover:border-ink",
                    )}
                  >
                    {s}
                    {on && !STANDARD_SIZES.includes(s) && <X className="size-3.5" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="mt-4 flex items-end gap-2">
            <Field label="Custom size" htmlFor="custom-size" className="max-w-[180px] flex-1">
              <Input
                id="custom-size"
                value={custom}
                placeholder="3XL"
                className="uppercase"
                onChange={(ev) => setCustom(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") {
                    ev.preventDefault();
                    addCustom();
                  }
                }}
              />
            </Field>
            <Button onClick={addCustom}>Add size</Button>
          </div>
          {sizeError && (
            <p className="mt-2 text-[13px] text-bad" role="alert">
              {sizeError}
            </p>
          )}
        </Card>

        <Card title="Colours">
          <div className="space-y-3">
            {colours.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[minmax(0,1fr)_96px_auto] items-start gap-2">
                <TextField
                  label="Colour name"
                  placeholder="Black"
                  error={e.colours?.[i]?.name?.message}
                  {...register(`colours.${i}.name`, { validate: (x) => Boolean(x.trim()) || "Name it" })}
                />
                <TextField
                  label="Code"
                  placeholder="BLK"
                  className="[&_input]:uppercase"
                  autoCapitalize="characters"
                  error={e.colours?.[i]?.code?.message}
                  {...register(`colours.${i}.code`, { validate: (x) => /^[A-Za-z]{2,4}$/.test(x.trim()) || "2–4 letters" })}
                />
                <div className="pt-7">
                  <Button variant="ghost" aria-label={`Remove colour ${i + 1}`} disabled={colours.fields.length === 1} onClick={() => colours.remove(i)} icon={<Trash2 className="size-4" aria-hidden />} />
                </div>
              </div>
            ))}
            <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => colours.append({ name: "", code: "" })}>
              Add colour
            </Button>
          </div>
        </Card>

        <Card title="Details">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="GSM" optional inputMode="numeric" placeholder="240" error={e.gsm?.message} {...register("gsm", { validate: (x) => !x.trim() || (/^\d+$/.test(x) && Number(x) > 0) || "Whole number above 0" })} />
            <TextField label="Fabric" optional placeholder="100% cotton" {...register("fabric")} />
            <TextField label="Design reference" optional placeholder="D001 or a link to the artwork" {...register("design_ref")} />
            <TextField
              label="Low-stock alert at"
              optional
              inputMode="numeric"
              hint="Units available per variant. Leave blank to use the business default."
              error={e.reorder_point?.message}
              {...register("reorder_point", { validate: (x) => !x.trim() || /^\d+$/.test(x) || "Whole number" })}
            />
            <TextareaField label="Care" optional className="sm:col-span-2" placeholder="Wash inside out, cold…" {...register("care")} />
            <TextareaField label="Description" optional className="sm:col-span-2" {...register("description")} />
          </div>
        </Card>

        <Card title={`SKUs to be created (${preview.length})`}>
          {preview.length ? (
            <>
              <ul className="flex flex-wrap gap-2" aria-label="SKU preview">
                {preview.map((s, i) => (
                  <li key={s + i} className={cx("rounded-md border px-2.5 py-1 font-mono text-[13px]", taken.has(s) || dupes.includes(s) ? "border-bad/40 bg-bad-bg text-bad" : "border-line bg-ivory")}>
                    {s}
                    {!SKU.test(s) && " (invalid)"}
                  </li>
                ))}
              </ul>
              {clashes.length > 0 && (
                <p className="mt-3 text-sm text-bad" role="alert">
                  {clashes.join(", ")} already {clashes.length === 1 ? "exists" : "exist"}. Use a different prefix or colour code.
                </p>
              )}
              {dupes.length > 0 && (
                <p className="mt-3 text-sm text-bad" role="alert">
                  Two colours share the same code. Give each colour its own code.
                </p>
              )}
              <p className="mt-3 text-[13px] text-muted">Each SKU gets a stock item starting at zero. Stock arrives through a print run or a stock correction.</p>
            </>
          ) : (
            <p className="text-sm text-muted">Enter a SKU prefix, at least one size and one colour code to see the SKUs.</p>
          )}
        </Card>

        {m.error && (
          <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
            {errorMessage(m.error)}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <ButtonLink to="/app/products" variant="ghost">
            Cancel
          </ButtonLink>
          <Button type="submit" variant="primary" loading={m.isPending}>
            Create product
          </Button>
        </div>
      </form>
    </>
  );
}
