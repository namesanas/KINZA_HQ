/**
 * Goods receipt sheet in three modes:
 *   direct: receive_purchase without a PO (creates a supplier bill)
 *   quick:  quick_purchase (receive + bill + pay in one go)
 *   po:     receive_purchase against an approved purchase order
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useFieldArray } from "react-hook-form";
import { Plus, X } from "lucide-react";
import { useCommand, useIdempotencyKey } from "@/lib/queries";
import { money, rupeesInput, toPaise, todayIST } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Button, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, Note } from "@/features/inventory/form-bits";
import { LocationOptions } from "@/features/inventory/stock-sheets";
import { defaultLocationId, n, useLocations, useSheetForm, useStockItems } from "@/features/inventory/stock";
import { AccountSelect, ProposalSelect, SpendingLimitNote, useSuppliers, type PoLine, type PurchaseOrder } from "./shared";

type Line = {
  stock_item_id: string;
  received_qty: string;
  accepted_qty: string;
  unit_cost: string;
  variance_note: string;
  po_line_id: string;
  // display only (PO mode)
  remaining: number;
  po_cost: number;
  label: string;
};

type Form = {
  supplier_id: string;
  location_id: string;
  received_date: string;
  supplier_reference: string;
  due_date: string;
  proposal_id: string;
  paid_from_account_id: string;
  notes: string;
  lines: Line[];
};

const blankLine = (): Line => ({ stock_item_id: "", received_qty: "", accepted_qty: "", unit_cost: "", variance_note: "", po_line_id: "", remaining: 0, po_cost: 0, label: "" });
const isInt = (s: string) => /^\d+$/.test(String(s ?? "").trim());

export function ReceiveSheet({ open, onClose, mode, po, poLines }: { open: boolean; onClose: () => void; mode: "direct" | "quick" | "po"; po?: PurchaseOrder; poLines?: PoLine[] }) {
  const items = useStockItems();
  const locations = useLocations();
  const suppliers = useSuppliers();
  const idem = useIdempotencyKey(mode === "quick" ? "quickbuy" : "receive");
  const receive = useCommand<Record<string, unknown>, { receipt_ref: string; value_paise: number }>("receive_purchase", {
    success: (r) => `Received ${r?.receipt_ref ?? ""}${n(r?.value_paise) > 0 ? ` · bill of ${money(r.value_paise)} created` : ""}`,
  });
  const quick = useCommand<Record<string, unknown>, { receipt_ref: string; value_paise: number }>("quick_purchase", {
    success: (r) => `Received and paid ${r?.receipt_ref ?? ""} · ${money(r?.value_paise)}`,
  });
  const cmd = mode === "quick" ? quick : receive;
  const [err, setErr] = useState<unknown>(null);

  const poDefaults: Line[] = (poLines ?? [])
    .filter((l) => l.stock_item_id && n(l.received_qty) < n(l.qty))
    .map((l) => ({
      ...blankLine(),
      stock_item_id: l.stock_item_id!,
      po_line_id: l.id,
      received_qty: String(n(l.qty) - n(l.received_qty)),
      unit_cost: rupeesInput(n(l.unit_cost_paise)),
      remaining: n(l.qty) - n(l.received_qty),
      po_cost: n(l.unit_cost_paise),
      label: `${l.sku} · ${l.item_name}`,
    }));

  const { register, handleSubmit, watch, control, formState } = useSheetForm<Form>(open, {
    supplier_id: po?.supplier_id ?? "",
    location_id: defaultLocationId(locations.data),
    received_date: todayIST(),
    supplier_reference: "",
    due_date: "",
    proposal_id: "",
    paid_from_account_id: "",
    notes: "",
    lines: mode === "po" ? poDefaults : [blankLine()],
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const v = watch();
  const e = formState.errors;

  const materials = (items.data ?? []).filter((i) => i.kind !== "finished" && i.active);
  const activeSuppliers = (suppliers.data ?? []).filter((s) => s.active);

  const lineView = v.lines.map((l) => {
    const rec = isInt(l.received_qty) ? Number(l.received_qty) : 0;
    const acc = l.accepted_qty.trim() === "" ? rec : isInt(l.accepted_qty) ? Number(l.accepted_qty) : 0;
    const cost = toPaise(l.unit_cost || "");
    const over = mode === "po" && rec > l.remaining;
    const priceDiff = mode === "po" && Number.isFinite(cost) && cost !== l.po_cost;
    return { rec, acc, rejected: Math.max(rec - acc, 0), cost, over, priceDiff, billed: Number.isFinite(cost) ? acc * cost : 0 };
  });
  const total = lineView.reduce((s, l) => s + l.billed, 0);
  const anyRejected = lineView.some((l) => l.rejected > 0);

  const submit = handleSubmit(async (f) => {
    setErr(null);
    const lines = f.lines
      .map((l, i) => ({ l, lv: lineView[i] }))
      .filter(({ lv }) => mode !== "po" || lv.rec > 0)
      .map(({ l, lv }) => ({
        ...(l.po_line_id ? { po_line_id: l.po_line_id } : {}),
        stock_item_id: l.stock_item_id,
        received_qty: lv.rec,
        accepted_qty: lv.acc,
        unit_cost_paise: lv.cost,
        ...(l.variance_note.trim() ? { variance_note: l.variance_note.trim() } : {}),
      }));
    if (!lines.length) {
      setErr(new Error("Enter at least one received quantity."));
      return;
    }
    const p: Record<string, unknown> = {
      location_id: f.location_id || null,
      received_date: f.received_date || null,
      supplier_reference: f.supplier_reference.trim(),
      notes: f.notes.trim(),
      lines,
      idempotency_key: idem.key,
    };
    if (mode === "po") p.purchase_order_id = po!.id;
    else p.supplier_id = f.supplier_id;
    if (mode !== "quick" && f.due_date) p.due_date = f.due_date;
    if (mode !== "po" && f.proposal_id) p.proposal_id = f.proposal_id;
    if (mode === "quick") p.paid_from_account_id = f.paid_from_account_id;
    try {
      await cmd.mutateAsync({ p });
      idem.reset();
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  const title = mode === "quick" ? "Quick purchase" : mode === "po" ? `Receive against ${po?.ref ?? "PO"}` : "Receive stock";
  const description =
    mode === "quick"
      ? "For small purchases paid on the spot: receives the stock, records the bill and pays it together."
      : mode === "po"
        ? "Record what physically arrived. Lines are prefilled with what's still due at the PO price."
        : "A direct receipt without a purchase order. Creates a supplier bill to pay later.";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      wide
      footer={
        <>
          <span className="mr-auto self-center text-sm tabular">
            Billed: <strong>{money(total)}</strong>
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="receive-form" loading={cmd.isPending}>
            {mode === "quick" ? "Receive and pay" : "Record receipt"}
          </Button>
        </>
      }
    >
      <form id="receive-form" onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-3">
          {mode === "po" ? (
            <div>
              <p className="text-sm font-medium">Supplier</p>
              <p className="mt-1 text-[15px]">{po?.supplier_name}</p>
            </div>
          ) : (
            <SelectField label="Supplier" error={e.supplier_id?.message} {...register("supplier_id", { required: "Choose a supplier." })}>
              <option value="">Choose…</option>
              {activeSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField label="Received into" {...register("location_id")}>
            <LocationOptions locations={locations.data ?? []} />
          </SelectField>
          <TextField label="Received on" type="date" max={todayIST()} {...register("received_date")} />
        </div>
        {mode !== "po" && !activeSuppliers.length && !suppliers.isLoading && (
          <Note tone="warn">
            No suppliers yet. <Link to="/app/suppliers?action=new" className="font-medium underline">Add a supplier</Link> first.
          </Note>
        )}

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">What arrived</legend>
          {fields.length === 0 && <p className="text-sm text-muted">Nothing left to receive on this PO.</p>}
          {fields.map((fld, i) => {
            const lv = lineView[i];
            const line = v.lines[i];
            const needNote = lv?.over || lv?.priceDiff;
            return (
              <div key={fld.id} className="rounded-lg border border-line p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {mode === "po" ? (
                      <p className="text-sm font-medium">
                        {line?.label}
                        <span className="ml-2 font-normal text-muted tabular">
                          {line?.remaining} still due · PO price {money(line?.po_cost)}
                        </span>
                      </p>
                    ) : (
                      <SelectField label="Item" error={e.lines?.[i]?.stock_item_id?.message} {...register(`lines.${i}.stock_item_id`, { required: "Choose an item." })}>
                        <option value="">Choose a material…</option>
                        {materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {`${m.sku} · ${m.name}`}
                          </option>
                        ))}
                      </SelectField>
                    )}
                  </div>
                  {mode !== "po" && fields.length > 1 && (
                    <button type="button" onClick={() => remove(i)} className="mt-7 rounded-lg p-2 text-muted hover:bg-line/60 hover:text-ink" aria-label={`Remove line ${i + 1}`}>
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3">
                  <TextField
                    label="Received"
                    inputMode="numeric"
                    error={e.lines?.[i]?.received_qty?.message}
                    {...register(`lines.${i}.received_qty`, {
                      validate: (x) => (mode === "po" ? isInt(x) || x.trim() === "" : isInt(x) && Number(x) > 0) || (mode === "po" ? "Whole number (0 to skip)." : "Whole number above 0."),
                    })}
                  />
                  <TextField
                    label="Accepted"
                    inputMode="numeric"
                    placeholder={lv ? String(lv.rec) : ""}
                    error={e.lines?.[i]?.accepted_qty?.message}
                    {...register(`lines.${i}.accepted_qty`, {
                      validate: (x, all) => {
                        if (x.trim() === "") return true;
                        if (!isInt(x)) return "Whole number.";
                        const rec = Number(all.lines[i]?.received_qty || 0);
                        return Number(x) <= rec || "Can't exceed received.";
                      },
                    })}
                  />
                  <MoneyField
                    label="Unit cost"
                    error={e.lines?.[i]?.unit_cost?.message}
                    {...register(`lines.${i}.unit_cost`, { validate: (x) => Number.isFinite(toPaise(x || "")) || "Enter a cost." })}
                  />
                </div>
                {lv && lv.rejected > 0 && (
                  <p className="mt-2 text-[13px] text-warn tabular">
                    {lv.rejected} rejected → quarantine, not billed.
                  </p>
                )}
                {needNote && (
                  <div className="mt-3">
                    <TextField
                      label="Variance note"
                      hint={
                        lv.over && lv.priceDiff
                          ? "More than is still due and a different price: explain both."
                          : lv.over
                            ? `More than the ${line?.remaining} still due: explain the extra (e.g. supplier sent spares).`
                            : "The price differs from the PO: explain why (e.g. new rate agreed)."
                      }
                      error={e.lines?.[i]?.variance_note?.message}
                      {...register(`lines.${i}.variance_note`, {
                        validate: (x, all) => {
                          const l = all.lines[i];
                          const rec = Number(l?.received_qty || 0);
                          const need = rec > l.remaining || toPaise(l.unit_cost || "") !== l.po_cost;
                          return !need || x.trim().length >= 3 || "Required (at least 3 characters).";
                        },
                      })}
                    />
                  </div>
                )}
              </div>
            );
          })}
          {mode !== "po" && (
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => append(blankLine())}>
              Add line
            </Button>
          )}
          {mode !== "po" && !materials.length && !items.isLoading && (
            <p className="text-[13px] text-muted">
              No materials yet. Add blanks or packaging in <Link to="/app/inventory" className="underline">Inventory</Link> first.
            </p>
          )}
        </fieldset>

        <Note tone={anyRejected ? "warn" : "info"}>
          Accepted units go into stock at the unit cost. Rejected units (received − accepted) go to quarantine at zero value and aren't billed.
        </Note>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Supplier invoice no." optional {...register("supplier_reference")} />
          {mode !== "quick" && <TextField label="Bill due on" type="date" optional {...register("due_date")} />}
          {mode === "quick" && (
            <AccountSelect error={e.paid_from_account_id?.message} {...register("paid_from_account_id", { required: "Choose the account you paid from." })} />
          )}
        </div>

        {mode !== "po" && (
          <>
            <SpendingLimitNote amount={total} hasProposal={Boolean(v.proposal_id)} />
            <ProposalSelect {...register("proposal_id")} />
          </>
        )}
        <TextareaField label="Notes" optional {...register("notes")} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
