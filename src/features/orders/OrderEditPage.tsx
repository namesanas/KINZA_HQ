import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useFieldArray, useForm, useWatch, type Control } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
import { useCommand, useIdempotencyKey, useList, useOne } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { money, rupeesInput, toPaise } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  MoneyField,
  PageHeader,
  SelectField,
  TextField,
  TextareaField,
  cx,
} from "@/components/ui/ui";
import { useToast } from "@/components/ui/toast";
import { maskPhone } from "@/features/customers/mask";
import { PAYMENT_METHODS, type OrderLineRow, type OrderRow, type ShipTo, type StockRow } from "./types";

interface Channel {
  id: string;
  code: string;
  name: string;
  active: boolean;
}
interface CustomerOpt {
  id: string;
  name: string;
  phone: string | null;
  instagram: string | null;
  email: string | null;
  default_address: ShipTo | null;
}

type CustomerMode = "existing" | "new" | "none";

interface LineForm {
  variant_id: string;
  qty: string;
  price: string; // optional override, rupees
}
interface FormValues {
  channel_code: string;
  external_ref: string;
  customer_mode: CustomerMode;
  customer_id: string;
  c_name: string;
  c_phone: string;
  c_instagram: string;
  c_email: string;
  ship: Required<ShipTo>;
  lines: LineForm[];
  discount: string;
  shipping: string;
  payment_method: string;
  notes: string;
}

const emptyShip = { name: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" };

const defaults: FormValues = {
  channel_code: "instagram",
  external_ref: "",
  customer_mode: "new",
  customer_id: "",
  c_name: "",
  c_phone: "",
  c_instagram: "",
  c_email: "",
  ship: emptyShip,
  lines: [{ variant_id: "", qty: "1", price: "" }],
  discount: "",
  shipping: "",
  payment_method: "upi",
  notes: "",
};

const optionalMoney = (v: string) => !v.trim() || Number.isFinite(toPaise(v)) || "Enter an amount like 1199 or 1,199.50";

export default function OrderEditPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const nav = useNavigate();
  const { can } = useSession();
  const toast = useToast();

  const order = useOne<OrderRow>("v_orders", id);
  const lines = useList<OrderLineRow>("v_order_lines", { filters: [["order_id", "eq", id ?? ""]] }, { enabled: editing });
  const channels = useList<Channel>("channels", { filters: [["active", "eq", true]], order: [{ column: "name" }] });
  const customers = useList<CustomerOpt>("v_customers", { order: [{ column: "name" }], limit: 2000 });
  const stock = useList<StockRow>("v_stock_overview", { filters: [["kind", "eq", "finished"], ["active", "eq", true]], order: [{ column: "sku" }] });
  const variants = useList<{ id: string; active: boolean }>("variants", { columns: "id,active" });
  const products = useList<{ id: string; status: string }>("products", { columns: "id,status" });

  const save = useCommand<{ p: Record<string, unknown> }, { order_id: string; ref: string }>("save_order", { silent: true });
  const confirm = useCommand<{ p_order: string; p_idempotency_key: string }>("confirm_order", { silent: true });
  const idem = useIdempotencyKey("confirm");
  const [formError, setFormError] = useState<string>();
  const [submitting, setSubmitting] = useState<"save" | "confirm" | null>(null);

  const form = useForm<FormValues>({ defaultValues: defaults });
  const { register, handleSubmit, control, reset, setValue, formState } = form;
  const errors = formState.errors;
  const fields = useFieldArray({ control, name: "lines" });
  const mode = useWatch({ control, name: "customer_mode" });

  // Prefill when editing a draft (once).
  const loaded = useRef(false);
  useEffect(() => {
    if (!editing || loaded.current || !order.data || !lines.data || !stock.data) return;
    loaded.current = true;
    const o = order.data;
    const priceOf = (vid: string) => stock.data!.find((s) => s.variant_id === vid)?.price_paise;
    reset({
      ...defaults,
      channel_code: o.channel_code,
      external_ref: o.external_ref ?? "",
      customer_mode: o.customer_id ? "existing" : "none",
      customer_id: o.customer_id ?? "",
      ship: { ...emptyShip, ...(o.ship_to ?? {}) },
      lines: lines.data.length
        ? lines.data.map((l) => ({
            variant_id: l.variant_id,
            qty: String(l.qty),
            price: Number(priceOf(l.variant_id)) === Number(l.unit_price_paise) ? "" : rupeesInput(l.unit_price_paise),
          }))
        : defaults.lines,
      discount: o.discount_paise ? rupeesInput(o.discount_paise) : "",
      shipping: o.shipping_paise ? rupeesInput(o.shipping_paise) : "",
      payment_method: o.payment_method,
      notes: o.notes ?? "",
    });
  }, [editing, order.data, lines.data, stock.data, reset]);

  const activeVariant = useMemo(() => new Set((variants.data ?? []).filter((v) => v.active).map((v) => v.id)), [variants.data]);
  // sellable = active variant of an active product (drafts and archived designs are left out)
  const activeProduct = useMemo(() => new Set((products.data ?? []).filter((p) => p.status === "active").map((p) => p.id)), [products.data]);
  const sellable = useMemo(
    () =>
      (stock.data ?? []).filter(
        (s) =>
          s.variant_id &&
          // keep anything already on the draft so editing doesn't silently drop a line
          ((lines.data ?? []).some((l) => l.variant_id === s.variant_id) ||
            ((variants.data ? activeVariant.has(s.variant_id) : true) && (products.data ? Boolean(s.product_id && activeProduct.has(s.product_id)) : true))),
      ),
    [stock.data, variants.data, activeVariant, products.data, activeProduct, lines.data],
  );

  const submit = (andConfirm: boolean) =>
    handleSubmit(async (v) => {
      setFormError(undefined);
      const linesOut = v.lines
        .filter((l) => l.variant_id)
        .map((l) => ({
          variant_id: l.variant_id,
          qty: Number(l.qty),
          ...(l.price.trim() ? { unit_price_paise: toPaise(l.price) } : {}),
        }));
      if (!linesOut.length) {
        setFormError("Add at least one item.");
        return;
      }
      const ship = Object.fromEntries(Object.entries(v.ship).map(([k, x]) => [k, String(x ?? "").trim()]).filter(([, x]) => x));
      const p: Record<string, unknown> = {
        ...(id ? { id } : {}),
        channel_code: v.channel_code,
        external_ref: v.external_ref.trim(),
        ship_to: Object.keys(ship).length ? ship : null,
        lines: linesOut,
        discount_paise: v.discount.trim() ? toPaise(v.discount) : 0,
        shipping_paise: v.shipping.trim() ? toPaise(v.shipping) : 0,
        payment_method: v.payment_method,
        notes: v.notes.trim(),
      };
      if (v.customer_mode === "existing" && v.customer_id) p.customer_id = v.customer_id;
      if (v.customer_mode === "new" && v.c_name.trim()) {
        p.customer = {
          name: v.c_name.trim(),
          phone: v.c_phone.trim(),
          instagram: v.c_instagram.trim(),
          email: v.c_email.trim(),
          ...(Object.keys(ship).length ? { default_address: ship } : {}),
        };
      }
      setSubmitting(andConfirm ? "confirm" : "save");
      let saved: { order_id: string; ref: string };
      try {
        saved = await save.mutateAsync({ p });
      } catch (e) {
        setFormError(errorMessage(e));
        setSubmitting(null);
        return;
      }
      if (andConfirm) {
        try {
          await confirm.mutateAsync({ p_order: saved.order_id, p_idempotency_key: idem.key });
          idem.reset();
          toast.show({ tone: "good", text: `Order ${saved.ref} saved and confirmed. Stock is reserved.` });
          nav(`/app/orders/${saved.order_id}`);
        } catch (e) {
          // the draft is saved; open it so the founder can fix stock and confirm from there
          toast.show({ tone: "bad", text: `Saved ${saved.ref} as a draft, but it couldn't be confirmed: ${errorMessage(e)}` });
          nav(`/app/orders/${saved.order_id}`);
        }
      } else {
        toast.show({ tone: "good", text: `Draft ${saved.ref} saved.` });
        nav(`/app/orders/${saved.order_id}`);
      }
      setSubmitting(null);
    });

  const title = editing ? `Edit ${order.data?.ref ?? "order"}` : "New order";
  const back = editing ? `/app/orders/${id}` : "/app/orders";

  if (!can("sales.manage")) {
    return (
      <>
        <PageHeader title={title} back={back} />
        <Card>
          <EmptyState title="Only founders with sales permission can create or edit orders" body="You can still see every order and its status." />
        </Card>
      </>
    );
  }
  if (editing && (order.isLoading || lines.isLoading)) return <LoadingRows rows={8} />;
  if (editing && order.error) return <ErrorState error={order.error} retry={() => void order.refetch()} />;
  if (editing && !order.data) {
    return (
      <>
        <PageHeader title="Order not found" back="/app/orders" />
      </>
    );
  }
  if (editing && order.data && order.data.order_status !== "draft") {
    return (
      <>
        <PageHeader title={title} back={back} />
        <Card>
          <EmptyState
            title="Only draft orders can be edited"
            body={`${order.data.ref} is ${order.data.order_status}. Use the actions on the order page instead (cancel, return, payment).`}
            action={<ButtonLink to={back}>Open the order</ButtonLink>}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title={title} subtitle="Saved as a draft. Stock is only reserved when the order is confirmed." back={back} />
      <form id="order-form" onSubmit={submit(false)} className="space-y-6" noValidate>
        <Card title="Channel">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Sales channel" {...register("channel_code", { required: true })} disabled={channels.isLoading}>
              {(channels.data ?? []).map((c) => (
                <option key={c.id} value={c.code}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <TextField label="External reference" optional hint="Marketplace or website order number, to prevent duplicates" {...register("external_ref")} />
          </div>
        </Card>

        <Card title="Customer">
          <CustomerSection control={control} register={register} setValue={setValue} errors={errors} mode={mode} customers={customers.data ?? []} loading={customers.isLoading} />
        </Card>

        <Card title="Ship to">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Recipient name" optional autoComplete="off" {...register("ship.name")} />
            <TextField label="Recipient phone" optional inputMode="tel" autoComplete="off" {...register("ship.phone")} />
            <TextField label="Address line 1" optional className="sm:col-span-2" autoComplete="off" {...register("ship.line1")} />
            <TextField label="Address line 2" optional className="sm:col-span-2" autoComplete="off" {...register("ship.line2")} />
            <TextField label="City" optional autoComplete="off" {...register("ship.city")} />
            <TextField label="State" optional autoComplete="off" {...register("ship.state")} />
            <TextField
              label="PIN code"
              optional
              inputMode="numeric"
              autoComplete="off"
              error={errors.ship?.pincode?.message}
              {...register("ship.pincode", { validate: (v) => !v.trim() || /^\d{6}$/.test(v.trim()) || "PIN codes have 6 digits" })}
            />
          </div>
        </Card>

        <Card title="Items" padded={false}>
          {stock.isLoading ? (
            <LoadingRows rows={2} />
          ) : stock.error ? (
            <ErrorState error={stock.error} retry={() => void stock.refetch()} />
          ) : !sellable.length ? (
            <EmptyState title="No active products to sell" body="Create a product and receive stock first." action={<ButtonLink to="/app/products">Go to products</ButtonLink>} />
          ) : (
            <div className="divide-y divide-line">
              {fields.fields.map((f, i) => (
                <LineRow key={f.id} index={i} control={control} register={register} stock={sellable} errors={errors} onRemove={fields.fields.length > 1 ? () => fields.remove(i) : undefined} />
              ))}
              <div className="px-5 py-3">
                <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => fields.append({ variant_id: "", qty: "1", price: "" })}>
                  Add item
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card title="Charges & payment">
          <div className="grid gap-4 sm:grid-cols-3">
            <MoneyField label="Discount" optional error={errors.discount?.message} {...register("discount", { validate: optionalMoney })} />
            <MoneyField label="Shipping charged" optional error={errors.shipping?.message} {...register("shipping", { validate: optionalMoney })} />
            <SelectField label="Payment method" {...register("payment_method")}>
              {PAYMENT_METHODS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </SelectField>
            <TextareaField label="Notes" optional className="sm:col-span-3" {...register("notes")} />
          </div>
        </Card>

        <Estimate control={control} stock={sellable} />

        {formError && (
          <p className="rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
            {formError}
          </p>
        )}

        <div className="sticky bottom-16 z-10 -mx-4 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:bottom-0 md:mx-0 md:rounded-xl md:border">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ButtonLink to={back} variant="ghost">
              Cancel
            </ButtonLink>
            <Button type="submit" loading={submitting === "save"} disabled={Boolean(submitting) || !sellable.length}>
              Save draft
            </Button>
            <Button variant="primary" loading={submitting === "confirm"} disabled={Boolean(submitting) || !sellable.length} onClick={() => void submit(true)()}>
              Save & confirm
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

// ── Customer ────────────────────────────────────────────────────────────────
function CustomerSection({
  control,
  register,
  setValue,
  errors,
  mode,
  customers,
  loading,
}: {
  control: Control<FormValues>;
  register: ReturnType<typeof useForm<FormValues>>["register"];
  setValue: ReturnType<typeof useForm<FormValues>>["setValue"];
  errors: ReturnType<typeof useForm<FormValues>>["formState"]["errors"];
  mode: CustomerMode;
  customers: CustomerOpt[];
  loading: boolean;
}) {
  const [filter, setFilter] = useState("");
  const selected = useWatch({ control, name: "customer_id" });
  const ship = useWatch({ control, name: "ship" });
  const list = useMemo(() => {
    const s = filter.trim().toLowerCase();
    const found = customers.filter((c) => !s || [c.name, c.phone, c.instagram, c.email].some((x) => x && x.toLowerCase().includes(s)));
    // keep the selected customer visible even if it doesn't match the filter
    const sel = customers.find((c) => c.id === selected);
    return sel && !found.includes(sel) ? [sel, ...found] : found;
  }, [customers, filter, selected]);
  const chosen = customers.find((c) => c.id === selected);
  const shipEmpty = !Object.values(ship ?? {}).some((x) => String(x ?? "").trim());

  const modes: [CustomerMode, string][] = [
    ["existing", "Existing customer"],
    ["new", "New customer"],
    ["none", "No customer"],
  ];

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="sr-only">Customer</legend>
        <div className="flex flex-wrap gap-2">
          {modes.map(([m, l]) => (
            <label
              key={m}
              className={cx(
                "flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink/30",
                mode === m ? "border-obsidian bg-obsidian text-ivory" : "border-line-strong text-ink hover:border-ink",
              )}
            >
              <input type="radio" value={m} className="sr-only" {...register("customer_mode")} />
              {l}
            </label>
          ))}
        </div>
      </fieldset>

      {mode === "existing" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Find customer" htmlFor="cust-filter">
            <Input id="cust-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name, phone or Instagram" />
          </Field>
          <SelectField
            label="Customer"
            disabled={loading}
            error={errors.customer_id?.message}
            {...register("customer_id", { validate: (v, all) => all.customer_mode !== "existing" || Boolean(v) || "Choose a customer" })}
          >
            <option value="">{loading ? "Loading…" : list.length ? "Choose…" : "No matches"}</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.phone ? ` · ${maskPhone(c.phone)}` : c.instagram ? ` · ${c.instagram}` : ""}
              </option>
            ))}
          </SelectField>
          {chosen && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted sm:col-span-2">
              <span>
                {[chosen.phone, chosen.instagram, chosen.email].filter(Boolean).join(" · ") || "No contact details saved"}
              </span>
              {chosen.default_address && shipEmpty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setValue("ship", { ...emptyShip, name: chosen.name, phone: chosen.phone ?? "", ...chosen.default_address })}
                >
                  Use saved address
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {mode === "new" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Name"
            autoComplete="off"
            error={errors.c_name?.message}
            {...register("c_name", { validate: (v, all) => all.customer_mode !== "new" || Boolean(v.trim()) || "Enter the customer's name, or choose “No customer”" })}
          />
          <TextField label="Phone" optional inputMode="tel" autoComplete="off" {...register("c_phone")} />
          <TextField label="Instagram" optional placeholder="@handle" autoComplete="off" {...register("c_instagram")} />
          <TextField label="Email" optional type="email" autoComplete="off" {...register("c_email")} />
          <p className="text-[13px] text-muted sm:col-span-2">Saved to Customers when you save the order. Only add what you need to deliver the order.</p>
        </div>
      )}

      {mode === "none" && <p className="text-sm text-muted">Fine for walk-in or cash sales. The order won't appear in anyone's customer history.</p>}
    </div>
  );
}

// ── Line items ──────────────────────────────────────────────────────────────
function LineRow({
  index,
  control,
  register,
  stock,
  errors,
  onRemove,
}: {
  index: number;
  control: Control<FormValues>;
  register: ReturnType<typeof useForm<FormValues>>["register"];
  stock: StockRow[];
  errors: ReturnType<typeof useForm<FormValues>>["formState"]["errors"];
  onRemove?: () => void;
}) {
  const line = useWatch({ control, name: `lines.${index}` });
  const all = useWatch({ control, name: "lines" });
  const item = stock.find((s) => s.variant_id === line?.variant_id);
  // total qty of this variant across all lines (duplicates add up)
  const wanted = (all ?? []).filter((l) => l.variant_id && l.variant_id === line?.variant_id).reduce((n, l) => n + (Number(l.qty) || 0), 0);
  const short = item && wanted > Number(item.available);
  const err = errors.lines?.[index];

  return (
    <div className="grid grid-cols-2 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_88px_140px_auto] sm:items-start">
      <SelectField
        label="Product"
        className="col-span-2 sm:col-span-1"
        error={err?.variant_id?.message}
        {...register(`lines.${index}.variant_id`, { validate: (v) => Boolean(v) || "Choose a product" })}
      >
        <option value="">Choose…</option>
        {stock.map((s) => (
          <option key={s.id} value={s.variant_id!}>
            {s.sku} · {s.product_title ?? s.name} · {money(s.price_paise, { whole: true })} · {s.available} available
          </option>
        ))}
      </SelectField>
      <TextField
        label="Qty"
        inputMode="numeric"
        error={err?.qty?.message}
        {...register(`lines.${index}.qty`, { validate: (v) => (/^\d+$/.test(v) && Number(v) > 0) || "At least 1" })}
      />
      <MoneyField
        label="Price"
        optional
        placeholder={item ? rupeesInput(item.price_paise) : "List price"}
        error={err?.price?.message}
        {...register(`lines.${index}.price`, { validate: optionalMoney })}
      />
      <div className="col-span-2 flex sm:col-span-1 sm:pt-7">
        {onRemove && (
          <Button variant="ghost" size="md" onClick={onRemove} aria-label={`Remove item ${index + 1}`} icon={<Trash2 className="size-4" aria-hidden />}>
            <span className="sm:hidden">Remove</span>
          </Button>
        )}
      </div>
      {item && (
        <p className={cx("col-span-2 text-[13px] sm:col-span-4", short ? "text-warn" : "text-muted")} role={short ? "status" : undefined}>
          {item.colour} · {item.size} · {item.on_hand} on hand, {item.reserved} reserved, <strong className="font-medium">{item.available} available</strong>
          {short && ` — only ${Math.max(Number(item.available), 0)} available, so confirming will fail until more stock arrives.`}
        </p>
      )}
    </div>
  );
}

// ── Estimate ────────────────────────────────────────────────────────────────
function Estimate({ control, stock }: { control: Control<FormValues>; stock: StockRow[] }) {
  const v = useWatch({ control });
  const sub = (v.lines ?? []).reduce((n, l) => {
    const item = stock.find((s) => s.variant_id === l?.variant_id);
    if (!item) return n;
    const price = l?.price?.trim() ? toPaise(l.price) : Number(item.price_paise);
    const qty = Number(l?.qty);
    return Number.isFinite(price) && Number.isInteger(qty) && qty > 0 ? n + price * qty : n;
  }, 0);
  const disc = v.discount?.trim() ? toPaise(v.discount) : 0;
  const ship = v.shipping?.trim() ? toPaise(v.shipping) : 0;
  const ok = Number.isFinite(disc) && Number.isFinite(ship);
  const total = sub - (ok ? disc : 0) + (ok ? ship : 0);
  return (
    <Card title="Estimate">
      <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
        <Row k="Items" v={money(sub)} />
        <Row k="Discount" v={ok && disc ? `− ${money(disc)}` : money(0)} />
        <Row k="Shipping" v={ok ? money(ship) : "—"} />
        <div className="flex justify-between border-t border-line pt-2 font-semibold">
          <dt>Estimated total</dt>
          <dd className="tabular">{money(Math.max(total, 0))}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[12px] text-subtle sm:text-right">This is an estimate. The final totals are calculated by the server when you save.</p>
      {ok && disc > sub && <p className="mt-1 text-[13px] text-bad sm:text-right" role="alert">The discount is more than the items total; saving will be refused.</p>}
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-6">
      <dt className="text-muted">{k}</dt>
      <dd className="tabular">{v}</dd>
    </div>
  );
}
