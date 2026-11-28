/** Purchase order, bill payment and PO state-change sheets. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFieldArray } from "react-hook-form";
import { Plus, X } from "lucide-react";
import { useCommand, useIdempotencyKey } from "@/lib/queries";
import { date, money, rupeesInput, toPaise, todayIST } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Button, Checkbox, Details, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, Note } from "@/features/inventory/form-bits";
import { useSheetForm, useStockItems } from "@/features/inventory/stock";
import { AccountSelect, ProposalSelect, SpendingLimitNote, useSuppliers, type PurchaseOrder, type SupplierBill } from "./shared";

// ── Pay a supplier bill ────────────────────────────────────────────────────
type PayForm = { account: string; amount: string; date: string; reference: string };

export function PayBillSheet({ bill, onClose }: { bill: SupplierBill | null; onClose: () => void }) {
  const open = Boolean(bill);
  const idem = useIdempotencyKey("paybill");
  const cmd = useCommand("pay_supplier_bill", { success: "Payment recorded" });
  const [err, setErr] = useState<unknown>(null);
  const outstanding = Number(bill?.outstanding_paise ?? 0);
  const { register, handleSubmit, formState } = useSheetForm<PayForm>(open, { account: "", amount: rupeesInput(outstanding), date: todayIST(), reference: "" });
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    if (!bill) return;
    setErr(null);
    try {
      await cmd.mutateAsync({ p_bill: bill.id, p_account: f.account, p_amount_paise: toPaise(f.amount), p_date: f.date || null, p_reference: f.reference.trim(), p_idempotency_key: idem.key });
      idem.reset();
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Pay ${bill?.ref ?? "bill"}`}
      description={bill ? `${bill.supplier_name} · ${money(outstanding)} outstanding` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="pay-form" loading={cmd.isPending}>
            Record payment
          </Button>
        </>
      }
    >
      {bill && (
        <form id="pay-form" onSubmit={submit} className="space-y-4" noValidate>
          <Details
            items={[
              ["Bill amount", <span className="tabular">{money(bill.amount_paise)}</span>],
              ["Already paid", <span className="tabular">{money(bill.paid_paise)}</span>],
              ["Supplier invoice", bill.supplier_reference || "—"],
              ["Due", date(bill.due_date)],
            ]}
          />
          <AccountSelect error={e.account?.message} {...register("account", { required: "Choose the account you paid from." })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyField
              label="Amount"
              hint="Partial payments are fine."
              error={e.amount?.message}
              {...register("amount", {
                validate: (x) => {
                  const p = toPaise(x);
                  if (!Number.isFinite(p) || p <= 0) return "Enter an amount above zero.";
                  return p <= outstanding || `At most ${money(outstanding)}.`;
                },
              })}
            />
            <TextField label="Paid on" type="date" max={todayIST()} {...register("date")} />
          </div>
          <TextField label="Payment reference" optional placeholder="UPI / bank reference" {...register("reference")} />
          <Note>This reduces what you owe the supplier and takes the money out of the chosen account.</Note>
          <FormError error={err} />
        </form>
      )}
    </Sheet>
  );
}

// ── New purchase order ─────────────────────────────────────────────────────
type PoLineForm = { stock_item_id: string; description: string; qty: string; unit_cost: string };
type PoForm = { supplier_id: string; expected_date: string; notes: string; lines: PoLineForm[]; submit_now: boolean; proposal_id: string };
const blankPoLine = (): PoLineForm => ({ stock_item_id: "", description: "", qty: "", unit_cost: "" });

export function NewPurchaseOrderSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const items = useStockItems();
  const suppliers = useSuppliers();
  const create = useCommand<Record<string, unknown>, string>("create_purchase_order", { silent: true, success: "Purchase order saved" });
  const submitPo = useCommand<Record<string, unknown>, { status: string }>("submit_purchase_order", { silent: true, success: (r) => (r?.status === "approved" ? "Approved: within the spending limit or covered by the proposal" : "Waiting for approval: link a passed proposal") });
  const [err, setErr] = useState<unknown>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const { register, handleSubmit, control, watch, formState } = useSheetForm<PoForm>(open, { supplier_id: "", expected_date: "", notes: "", lines: [blankPoLine()], submit_now: true, proposal_id: "" });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const v = watch();
  const e = formState.errors;
  const materials = (items.data ?? []).filter((i) => i.kind !== "finished" && i.active);
  const total = v.lines.reduce((s, l) => {
    const c = toPaise(l.unit_cost || "");
    const q = Number(l.qty);
    return s + (Number.isFinite(c) && Number.isInteger(q) ? c * q : 0);
  }, 0);

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      // a retry after a failed submit must not create a second PO
      const id =
        createdId ??
        (await create.mutateAsync({
          p: {
            supplier_id: f.supplier_id,
            expected_date: f.expected_date || null,
            notes: f.notes.trim(),
            lines: f.lines.map((l) => ({
              stock_item_id: l.stock_item_id || null,
              description: l.stock_item_id ? "" : l.description.trim(),
              qty: Number(l.qty),
              unit_cost_paise: toPaise(l.unit_cost),
            })),
          },
        }));
      setCreatedId(id);
      if (f.submit_now) await submitPo.mutateAsync({ p_po: id, p_proposal: f.proposal_id || null });
      setCreatedId(null);
      onClose();
      nav(`/app/purchases/${id}`);
    } catch (x) {
      setErr(x);
    }
  });

  const close = () => {
    const id = createdId;
    setCreatedId(null);
    onClose();
    if (id) nav(`/app/purchases/${id}`);
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title="New purchase order"
      description="A PO records what you plan to buy. It doesn't move stock or money."
      wide
      footer={
        <>
          <span className="mr-auto self-center text-sm tabular">
            Total: <strong>{money(total)}</strong>
          </span>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="po-form" loading={create.isPending || submitPo.isPending}>
            {createdId ? "Try submitting again" : v.submit_now ? "Create and submit" : "Save draft"}
          </Button>
        </>
      }
    >
      <form id="po-form" onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Supplier" error={e.supplier_id?.message} disabled={Boolean(createdId)} {...register("supplier_id", { required: "Choose a supplier." })}>
            <option value="">Choose…</option>
            {(suppliers.data ?? [])
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </SelectField>
          <TextField label="Expected by" type="date" optional min={todayIST()} {...register("expected_date")} />
        </div>

        <fieldset className="space-y-3" disabled={Boolean(createdId)}>
          <legend className="text-sm font-medium">Lines</legend>
          {fields.map((fld, i) => {
            const line = v.lines[i];
            return (
              <div key={fld.id} className="rounded-lg border border-line p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 space-y-3">
                    <SelectField label="Stock item" hint={line?.stock_item_id ? undefined : "Or leave empty and describe it below (can't be received into stock)."} {...register(`lines.${i}.stock_item_id`)}>
                      <option value="">Not a stock item</option>
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {`${m.sku} · ${m.name}`}
                        </option>
                      ))}
                    </SelectField>
                    {!line?.stock_item_id && (
                      <TextField
                        label="Description"
                        placeholder="e.g. Sample swatches"
                        error={e.lines?.[i]?.description?.message}
                        {...register(`lines.${i}.description`, { validate: (x, all) => Boolean(all.lines[i]?.stock_item_id) || x.trim().length > 0 || "Choose an item or describe it." })}
                      />
                    )}
                  </div>
                  {fields.length > 1 && (
                    <button type="button" onClick={() => remove(i)} className="mt-7 rounded-lg p-2 text-muted hover:bg-line/60 hover:text-ink" aria-label={`Remove line ${i + 1}`}>
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <TextField label="Qty" inputMode="numeric" error={e.lines?.[i]?.qty?.message} {...register(`lines.${i}.qty`, { validate: (x) => (/^\d+$/.test(x.trim()) && Number(x) > 0) || "Whole number above 0." })} />
                  <MoneyField label="Unit cost" error={e.lines?.[i]?.unit_cost?.message} {...register(`lines.${i}.unit_cost`, { validate: (x) => Number.isFinite(toPaise(x || "")) || "Enter a cost." })} />
                </div>
              </div>
            );
          })}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => append(blankPoLine())}>
            Add line
          </Button>
        </fieldset>

        <TextareaField label="Notes" optional {...register("notes")} />
        <Checkbox label="Submit for approval now" hint="Below the spending limit it's approved straight away; above it, it waits for a passed proposal." {...register("submit_now")} />
        {v.submit_now && (
          <>
            <SpendingLimitNote amount={total} hasProposal={Boolean(v.proposal_id)} />
            <ProposalSelect {...register("proposal_id")} />
          </>
        )}
        {createdId && <Note tone="warn">The PO was saved as a draft, but submitting it failed. Fix the approval and try again, or close to open the draft.</Note>}
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Submit PO for approval ─────────────────────────────────────────────────
export function SubmitPoSheet({ po, open, onClose }: { po: PurchaseOrder; open: boolean; onClose: () => void }) {
  const cmd = useCommand<Record<string, unknown>, { status: string }>("submit_purchase_order", {
    success: (r) => (r?.status === "approved" ? `${po.ref} approved` : `${po.ref} is waiting for approval`),
  });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, watch } = useSheetForm<{ proposal_id: string }>(open, { proposal_id: po.proposal_id ?? "" });
  const proposal = watch("proposal_id");
  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({ p_po: po.id, p_proposal: f.proposal_id || null });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Submit ${po.ref} for approval`}
      description={`Total ${money(po.total_paise)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="submit-po-form" loading={cmd.isPending}>
            Submit
          </Button>
        </>
      }
    >
      <form id="submit-po-form" onSubmit={submit} className="space-y-4" noValidate>
        <SpendingLimitNote amount={Number(po.total_paise)} hasProposal={Boolean(proposal)} />
        <ProposalSelect {...register("proposal_id")} />
        <p className="text-sm text-muted">Without a proposal, a PO above the limit is marked "awaiting approval" until you link one and submit again.</p>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Reason sheet (cancel PO / cancel job) ──────────────────────────────────
export function ReasonSheet({ open, onClose, title, description, confirm, onConfirm, pending }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirm: string;
  onConfirm: (reason: string) => Promise<unknown>;
  pending?: boolean;
}) {
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useSheetForm<{ reason: string }>(open, { reason: "" });
  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await onConfirm(f.reason.trim());
      onClose();
    } catch (x) {
      setErr(x);
    }
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="danger" type="submit" form="reason-form" loading={pending}>
            {confirm}
          </Button>
        </>
      }
    >
      <form id="reason-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextareaField label="Reason" error={formState.errors.reason?.message} {...register("reason", { validate: (x) => x.trim().length >= 3 || "Give a short reason (at least 3 characters)." })} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
