/** Action sheets for one order. Each sheet only opens when the action is valid; the database re-checks everything. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { money, rupeesInput, toPaise, todayIST } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { Sheet } from "@/components/ui/sheet";
import { Button, Checkbox, Field, Input, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { PAYMENT_METHODS, type MoneyAccount, type OrderLineRow, type OrderRow, type StockRow } from "./types";

export type SheetKind = "confirm" | "pack" | "dispatch" | "delivered" | "failed" | "payment" | "refund" | "cancel" | "return";

interface Common {
  order: OrderRow;
  onClose: () => void;
}

function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="mt-4 rounded-lg border border-bad/30 bg-bad-bg px-4 py-3 text-sm text-bad" role="alert">
      {errorMessage(error)}
    </p>
  );
}

function Footer({ form, label, loading, onClose, variant = "primary", disabled }: { form: string; label: string; loading: boolean; onClose: () => void; variant?: "primary" | "danger"; disabled?: boolean }) {
  return (
    <>
      <Button variant="ghost" onClick={onClose}>
        Close
      </Button>
      <Button type="submit" form={form} variant={variant} loading={loading} disabled={disabled}>
        {label}
      </Button>
    </>
  );
}

const moneyAmount = (max?: number) => (v: string) => {
  const p = toPaise(v);
  if (!Number.isFinite(p) || p <= 0) return "Enter an amount above zero";
  if (max !== undefined && p > max) return `At most ${money(max)}`;
  return true;
};

function AccountSelect({ accounts, register, error, label = "Into account", optional, name = "account_id" }: { accounts: MoneyAccount[]; register: any; error?: string; label?: string; optional?: boolean; name?: string }) {
  return (
    <SelectField label={label} optional={optional} error={error} {...register(name, optional ? {} : { required: "Choose an account" })}>
      <option value="">{optional ? "Not paid yet / billed later" : "Choose…"}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} · {money(a.balance_paise)}
        </option>
      ))}
    </SelectField>
  );
}

// ── Confirm ─────────────────────────────────────────────────────────────────
export function ConfirmSheet({ order, onClose, lines, stock }: Common & { lines: OrderLineRow[]; stock: StockRow[] }) {
  const idem = useIdempotencyKey("confirm");
  const m = useCommand<{ p_order: string; p_idempotency_key: string }>("confirm_order", { success: `Order ${order.ref} confirmed. Stock is reserved.`, silent: true });
  const byItem = new Map<string, number>();
  lines.forEach((l) => byItem.set(l.stock_item_id, (byItem.get(l.stock_item_id) ?? 0) + Number(l.qty)));
  const short = [...byItem.entries()]
    .map(([item, qty]) => ({ s: stock.find((x) => x.id === item), qty }))
    .filter(({ s, qty }) => s && Number(s.available) < qty);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Confirm ${order.ref}`}
      description="Confirming reserves stock for every item so it can't be sold twice."
      footer={<Footer form="confirm-form" label="Confirm order" loading={m.isPending} onClose={onClose} />}
    >
      <form
        id="confirm-form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ p_order: order.id, p_idempotency_key: idem.key }, { onSuccess: () => (idem.reset(), onClose()) });
        }}
      >
        <ul className="divide-y divide-line rounded-lg border border-line text-sm">
          {lines.map((l) => {
            const s = stock.find((x) => x.id === l.stock_item_id);
            return (
              <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block font-medium">{l.sku_snapshot}</span>
                  <span className="block truncate text-[13px] text-muted">{l.title_snapshot}</span>
                </span>
                <span className="shrink-0 text-right tabular">
                  ×{l.qty}
                  <span className={`block text-[12px] ${s && Number(s.available) < Number(l.qty) ? "text-bad" : "text-muted"}`}>{s ? `${s.available} available` : ""}</span>
                </span>
              </li>
            );
          })}
        </ul>
        {short.length > 0 && (
          <p className="mt-4 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn" role="status">
            Not enough stock for {short.map(({ s, qty }) => `${s!.sku} (${Math.max(Number(s!.available), 0)} available, ${qty} needed)`).join(", ")}. Confirming will be refused until
            more stock is received or the order is edited.
          </p>
        )}
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Pack ────────────────────────────────────────────────────────────────────
const PACK_ITEMS = [
  ["items_checked", "Items checked", "Right SKUs, sizes and quantities; no print defects"],
  ["label_printed", "Shipping label printed", "Address and phone match the order"],
  ["packaging", "Packed in branded packaging", "Mailer sealed, thank-you card inside"],
] as const;

export function PackSheet({ order, onClose }: Common) {
  const m = useCommand<{ p_order: string; p_checklist: Record<string, boolean> }>("pack_order", { success: `${order.ref} marked as packed.`, silent: true });
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const all = PACK_ITEMS.every(([k]) => checks[k]);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pack ${order.ref}`}
      description="Tick each step as you pack. This doesn't move stock; stock leaves at dispatch."
      footer={<Footer form="pack-form" label="Mark packed" loading={m.isPending} onClose={onClose} disabled={!all} />}
    >
      <form
        id="pack-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ p_order: order.id, p_checklist: { ...checks } }, { onSuccess: onClose });
        }}
      >
        {PACK_ITEMS.map(([k, l, h]) => (
          <Checkbox key={k} label={l} hint={h} checked={Boolean(checks[k])} onChange={(e) => setChecks((c) => ({ ...c, [k]: e.target.checked }))} />
        ))}
        {!all && <p className="text-[13px] text-muted">Tick all three to mark the order packed.</p>}
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Dispatch ────────────────────────────────────────────────────────────────
export function DispatchSheet({ order, onClose, accounts, revenuePolicy }: Common & { accounts: MoneyAccount[]; revenuePolicy: string | undefined }) {
  const idem = useIdempotencyKey("dispatch");
  const m = useCommand<{ p_order: string; p: Record<string, unknown>; p_idempotency_key: string }>("dispatch_order", { success: `${order.ref} dispatched.`, silent: true });
  const { register, handleSubmit, formState, watch } = useForm({ defaultValues: { courier: "", awb: "", tracking_url: "", cost: "", account: "" } });
  const e = formState.errors;
  const cost = watch("cost");
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Dispatch ${order.ref}`}
      description={`This removes ${order.item_count} ${Number(order.item_count) === 1 ? "unit" : "units"} from stock${
        revenuePolicy === "delivery" ? " and holds the cost as goods in transit; the sale is posted when it's delivered." : " and posts the sale now (your revenue setting is “on dispatch”)."
      }`}
      footer={<Footer form="dispatch-form" label="Dispatch" loading={m.isPending} onClose={onClose} />}
    >
      <form
        id="dispatch-form"
        className="grid gap-4"
        onSubmit={handleSubmit((v) => {
          const p: Record<string, unknown> = { courier: v.courier.trim(), awb: v.awb.trim(), tracking_url: v.tracking_url.trim() };
          if (v.cost.trim()) p.shipping_cost_paise = toPaise(v.cost);
          if (v.account) p.shipping_paid_from_account_id = v.account;
          m.mutate({ p_order: order.id, p, p_idempotency_key: idem.key }, { onSuccess: () => (idem.reset(), onClose()) });
        })}
      >
        <TextField label="Courier" placeholder="Delhivery, Shiprocket, hand delivery…" error={e.courier?.message} {...register("courier", { required: "Name the courier" })} />
        <TextField label="AWB / tracking number" optional {...register("awb")} />
        <TextField
          label="Tracking link"
          optional
          type="url"
          inputMode="url"
          placeholder="https://"
          error={e.tracking_url?.message}
          {...register("tracking_url", { validate: (v) => !v.trim() || /^https?:\/\//i.test(v.trim()) || "Start the link with https://" })}
        />
        <MoneyField
          label="Courier charge we paid"
          optional
          hint="What the courier charges us (not what the customer paid)."
          error={e.cost?.message}
          {...register("cost", { validate: (v) => !v.trim() || Number.isFinite(toPaise(v)) || "Enter an amount like 79" })}
        />
        {cost.trim() && Number.isFinite(toPaise(cost)) && toPaise(cost) > 0 && (
          <>
            <AccountSelect accounts={accounts} register={register} name="account" label="Paid from" optional />
            <p className="-mt-2 text-[13px] text-muted">If you choose an account, the courier charge is posted as a shipping expense from it.</p>
          </>
        )}
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Delivered / failed ──────────────────────────────────────────────────────
export function DeliveredSheet({ order, onClose, revenuePolicy }: Common & { revenuePolicy: string | undefined }) {
  const m = useCommand<{ p_order: string }>("mark_delivered", { success: `${order.ref} marked delivered.`, silent: true });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Mark ${order.ref} delivered`}
      description={revenuePolicy === "delivery" ? "This posts the sale and its cost (your revenue setting is “on delivery”)." : "The sale was already posted at dispatch; this records the delivery."}
      footer={<Footer form="delivered-form" label="Mark delivered" loading={m.isPending} onClose={onClose} />}
    >
      <form
        id="delivered-form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ p_order: order.id }, { onSuccess: onClose });
        }}
      >
        <p className="text-sm text-muted">Only do this once the courier or customer confirms it arrived.</p>
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

export function FailedSheet({ order, onClose }: Common) {
  const m = useCommand<{ p_order: string; p_note: string }>("mark_delivery_failed", { success: `Delivery failure recorded on ${order.ref}.`, silent: true });
  const { register, handleSubmit, formState } = useForm({ defaultValues: { note: "" } });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Delivery failed"
      description="Record what happened. You can still mark it delivered after a re-attempt, or start an RTO return when it comes back."
      footer={<Footer form="failed-form" label="Record failure" variant="danger" loading={m.isPending} onClose={onClose} />}
    >
      <form id="failed-form" onSubmit={handleSubmit((v) => m.mutate({ p_order: order.id, p_note: v.note.trim() }, { onSuccess: onClose }))}>
        <TextareaField label="What happened" placeholder="Customer not reachable, wrong address…" error={formState.errors.note?.message} {...register("note", { required: "Add a short note" })} />
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Payment / refund ────────────────────────────────────────────────────────
export function PaymentSheet({ order, onClose, accounts }: Common & { accounts: MoneyAccount[] }) {
  const idem = useIdempotencyKey("payment");
  const due = Math.max(Number(order.balance_due_paise), 0);
  const m = useCommand<{ p_order: string; p: Record<string, unknown>; p_idempotency_key: string }>("record_order_payment", { success: "Payment recorded.", silent: true });
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { amount: rupeesInput(due), account_id: "", method: order.payment_method, paid_date: todayIST(), reference: "" },
  });
  const e = formState.errors;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Record payment · ${order.ref}`}
      description={`Money received from the customer. ${money(due)} is due.`}
      footer={<Footer form="payment-form" label="Record payment" loading={m.isPending} onClose={onClose} />}
    >
      <form
        id="payment-form"
        className="grid gap-4"
        onSubmit={handleSubmit((v) =>
          m.mutate(
            { p_order: order.id, p: { amount_paise: toPaise(v.amount), account_id: v.account_id, method: v.method, paid_date: v.paid_date, reference: v.reference.trim() }, p_idempotency_key: idem.key },
            { onSuccess: () => (idem.reset(), onClose()) },
          ),
        )}
      >
        <MoneyField label="Amount" error={e.amount?.message} {...register("amount", { validate: moneyAmount(due) })} />
        <AccountSelect accounts={accounts} register={register} error={e.account_id?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Method" {...register("method")}>
            {PAYMENT_METHODS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <TextField label="Date received" type="date" max={todayIST()} error={e.paid_date?.message} {...register("paid_date", { required: "Pick a date" })} />
        </div>
        <TextField label="Reference" optional placeholder="UPI ref, COD remittance ID…" {...register("reference")} />
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

export function RefundSheet({ order, onClose, accounts }: Common & { accounts: MoneyAccount[] }) {
  const idem = useIdempotencyKey("refund");
  const max = Math.max(Number(order.paid_paise) - Number(order.refunded_paise), 0);
  const m = useCommand<{ p_order: string; p: Record<string, unknown>; p_idempotency_key: string }>("record_refund", { success: "Refund recorded.", silent: true });
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { amount: rupeesInput(max), account_id: "", method: "upi", paid_date: todayIST(), reference: "" },
  });
  const e = formState.errors;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Record refund · ${order.ref}`}
      description={`Record a refund you've actually paid out. Up to ${money(max)} can be refunded.`}
      footer={<Footer form="refund-form" label="Record refund" variant="danger" loading={m.isPending} onClose={onClose} />}
    >
      <form
        id="refund-form"
        className="grid gap-4"
        onSubmit={handleSubmit((v) =>
          m.mutate(
            { p_order: order.id, p: { amount_paise: toPaise(v.amount), account_id: v.account_id, method: v.method, paid_date: v.paid_date, reference: v.reference.trim() }, p_idempotency_key: idem.key },
            { onSuccess: () => (idem.reset(), onClose()) },
          ),
        )}
      >
        <MoneyField label="Amount refunded" error={e.amount?.message} {...register("amount", { validate: moneyAmount(max) })} />
        <AccountSelect accounts={accounts} register={register} label="Paid from" error={e.account_id?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Method" {...register("method")}>
            {PAYMENT_METHODS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <TextField label="Date paid" type="date" max={todayIST()} {...register("paid_date", { required: true })} />
        </div>
        <TextField
          label="Transaction reference"
          hint="Required as evidence: the UPI or bank reference of the refund."
          error={e.reference?.message}
          {...register("reference", { validate: (v) => v.trim().length >= 3 || "Add the refund's transaction reference" })}
        />
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Cancel ──────────────────────────────────────────────────────────────────
export function CancelSheet({ order, onClose }: Common) {
  const m = useCommand<{ p_order: string; p_reason: string }>("cancel_order", { success: `${order.ref} cancelled.`, silent: true });
  const { register, handleSubmit, formState } = useForm({ defaultValues: { reason: "" } });
  const paid = Number(order.paid_paise) - Number(order.refunded_paise);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Cancel ${order.ref}`}
      description={order.order_status === "confirmed" ? "This releases the reserved stock so it can be sold again." : "The draft will be kept for the record, marked cancelled."}
      footer={<Footer form="cancel-form" label="Cancel order" variant="danger" loading={m.isPending} onClose={onClose} />}
    >
      <form id="cancel-form" className="grid gap-4" onSubmit={handleSubmit((v) => m.mutate({ p_order: order.id, p_reason: v.reason.trim() }, { onSuccess: onClose }))}>
        <TextareaField
          label="Reason"
          placeholder="Customer changed their mind, duplicate order…"
          error={formState.errors.reason?.message}
          {...register("reason", { validate: (v) => v.trim().length >= 3 || "Say why it's cancelled" })}
        />
        {paid > 0 && (
          <p className="rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn">
            {money(paid)} has been received. After cancelling, the payment shows as “refund pending” until a refund is recorded.
          </p>
        )}
        <FormError error={m.error} />
      </form>
    </Sheet>
  );
}

// ── Start return ────────────────────────────────────────────────────────────
export function ReturnSheet({ order, onClose, lines }: Common & { lines: (OrderLineRow & { returnable: number })[] }) {
  const nav = useNavigate();
  const m = useCommand<{ p_order: string; p: Record<string, unknown> }, string>("create_return", { success: "Return opened.", silent: true });
  const returnable = lines.filter((l) => l.returnable > 0);
  const { register, handleSubmit, formState, watch } = useForm({
    defaultValues: {
      kind: order.fulfilment_status === "failed_delivery" ? "rto" : "return",
      reason: "",
      qty: Object.fromEntries(returnable.map((l) => [l.id, String(l.returnable)])) as Record<string, string>,
    },
  });
  const [err, setErr] = useState<string>();
  const kind = watch("kind");
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Start a return · ${order.ref}`}
      description="Opens a return request. Stock only comes back when the parcel is received, and it sits in quarantine until inspected."
      footer={<Footer form="return-form" label="Open return" loading={m.isPending} onClose={onClose} disabled={!returnable.length} />}
    >
      {!returnable.length ? (
        <p className="text-sm text-muted">Every dispatched item is already in a return.</p>
      ) : (
        <form
          id="return-form"
          className="grid gap-4"
          onSubmit={handleSubmit((v) => {
            setErr(undefined);
            const out = returnable.map((l) => ({ order_line_id: l.id, qty: Number(v.qty[l.id] || 0) })).filter((l) => l.qty > 0);
            if (!out.length) return setErr("Choose at least one item to return.");
            m.mutate({ p_order: order.id, p: { kind: v.kind, reason: v.reason.trim(), lines: out } }, { onSuccess: (id) => nav(`/app/returns?view=requested&id=${id}`) });
          })}
        >
          <SelectField label="Type" {...register("kind")}>
            <option value="return">Customer return</option>
            <option value="rto">RTO (courier returned it undelivered)</option>
            <option value="exchange">Exchange</option>
          </SelectField>
          {kind === "exchange" && <p className="-mt-2 text-[13px] text-muted">Create the replacement as a new order once this return is received.</p>}
          <TextareaField
            label="Reason"
            placeholder="Size too small, damaged in transit…"
            error={formState.errors.reason?.message}
            {...register("reason", { validate: (v) => v.trim().length > 0 || "Add a reason" })}
          />
          <fieldset className="grid gap-3">
            <legend className="mb-1 text-sm font-medium">Items coming back</legend>
            {returnable.map((l) => (
              <Field key={l.id} label={`${l.sku_snapshot} · up to ${l.returnable}`} htmlFor={`rq-${l.id}`} hint={l.title_snapshot}>
                <Input
                  id={`rq-${l.id}`}
                  inputMode="numeric"
                  className="max-w-[120px]"
                  {...register(`qty.${l.id}` as const, { validate: (v: string) => !v || (/^\d+$/.test(v) && Number(v) <= l.returnable) || `0 to ${l.returnable}` })}
                />
              </Field>
            ))}
          </fieldset>
          {err && (
            <p className="text-sm text-bad" role="alert">
              {err}
            </p>
          )}
          <FormError error={m.error} />
        </form>
      )}
    </Sheet>
  );
}

/** Money accounts for payments/refunds/courier charges. */
export function useMoneyAccounts() {
  return useList<MoneyAccount>("v_account_balances", { filters: [["is_money", "eq", true], ["active", "eq", true]], order: [{ column: "code" }] });
}
