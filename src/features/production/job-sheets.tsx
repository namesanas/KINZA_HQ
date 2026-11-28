/** Print-run command sheets: issue materials, add a cost, complete with QC. */
import { useState } from "react";
import { useFieldArray } from "react-hook-form";
import { useCommand, useIdempotencyKey } from "@/lib/queries";
import { money, toPaise } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Button, Checkbox, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, Note } from "@/features/inventory/form-bits";
import { LocationOptions } from "@/features/inventory/stock-sheets";
import { defaultLocationId, intRule, n, useLocations, useSettings, useSheetForm, useStockItems } from "@/features/inventory/stock";
import { AccountSelect, ProposalSelect, SpendingLimitNote, useSuppliers } from "@/features/purchasing/shared";
import { QC_CHECKS, type Job } from "./jobs";

const isInt = (s: string) => /^\d+$/.test(String(s ?? "").trim());

// ── Issue materials ────────────────────────────────────────────────────────
type IssueForm = { from_location_id: string; qty: Record<string, string> };

export function IssueSheet({ job, open, onClose }: { job: Job; open: boolean; onClose: () => void }) {
  const items = useStockItems();
  const locations = useLocations();
  const idem = useIdempotencyKey("issue");
  const cmd = useCommand<Record<string, unknown>, { value_paise: number }>("issue_production", { success: (r) => `Materials issued (${money(r?.value_paise)} moved to work in progress)` });
  const [err, setErr] = useState<unknown>(null);
  const materials = (items.data ?? []).filter((i) => i.active && (i.kind === "blank" || i.kind === "packaging" || i.kind === "other"));
  const { register, handleSubmit, formState } = useSheetForm<IssueForm>(open, { from_location_id: defaultLocationId(locations.data), qty: {} });
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    const chosen = Object.entries(f.qty ?? {})
      .filter(([id, q]) => materials.some((m) => m.id === id) && isInt(q) && Number(q) > 0)
      .map(([id, q]) => ({ stock_item_id: id, qty: Number(q) }));
    if (!chosen.length) {
      setErr(new Error("Enter a quantity for at least one material."));
      return;
    }
    try {
      await cmd.mutateAsync({ p_job: job.id, p: { items: chosen, from_location_id: f.from_location_id || null }, p_idempotency_key: idem.key });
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
      title={`Issue materials to ${job.ref}`}
      description={`Moves blanks and packaging from stock into work in progress at ${job.wip_location_name}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="issue-form" loading={cmd.isPending}>
            Issue materials
          </Button>
        </>
      }
    >
      <form id="issue-form" onSubmit={submit} className="space-y-4" noValidate>
        <SelectField label="Take from" {...register("from_location_id")}>
          <LocationOptions locations={locations.data ?? []} />
        </SelectField>
        {items.isLoading ? (
          <p className="text-sm text-muted">Loading materials…</p>
        ) : materials.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {materials.map((m, i) => {
              return (
                <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`issue-${i}`} className="block text-sm font-medium">
                      {m.name}
                    </label>
                    <p className="text-[12px] text-muted tabular">
                      {m.sku} · {n(m.available)} available
                    </p>
                  </div>
                  <input
                    id={`issue-${i}`}
                    inputMode="numeric"
                    placeholder="0"
                    aria-invalid={Boolean(e.qty?.[m.id])}
                    className="h-11 w-20 rounded-lg border border-line-strong bg-paper px-3 text-right text-[15px] tabular focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 aria-[invalid=true]:border-bad"
                    {...register(`qty.${m.id}`, {
                      validate: (x) => x.trim() === "" || (isInt(x) && Number(x) <= Math.max(n(m.available), 0)) || `At most ${Math.max(n(m.available), 0)}.`,
                    })}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">No blanks or packaging yet. Receive some first.</p>
        )}
        {e.qty && <p className="text-[13px] text-bad" role="alert">Check the highlighted quantities: you can't issue more than is available.</p>}
        <Note>Planned: {n(job.planned_qty)} pieces. Issue the blanks you send to print; unused ones are returned when you complete the run.</Note>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Add printing cost ──────────────────────────────────────────────────────
type CostForm = { description: string; amount: string; via: "account" | "bill"; account: string; supplier: string; proposal_id: string };

export function CostSheet({ job, open, onClose }: { job: Job; open: boolean; onClose: () => void }) {
  const suppliers = useSuppliers();
  const idem = useIdempotencyKey("jobcost");
  const cmd = useCommand("add_production_cost", { success: "Cost added to the print run" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, watch, formState } = useSheetForm<CostForm>(open, {
    description: "Printing",
    amount: "",
    via: "account",
    account: "",
    supplier: job.vendor_supplier_id ?? "",
    proposal_id: "",
  });
  const v = watch();
  const e = formState.errors;
  const amount = toPaise(v.amount || "");

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({
        p_job: job.id,
        p: {
          description: f.description.trim() || "Printing",
          amount_paise: toPaise(f.amount),
          ...(f.via === "account" ? { paid_from_account_id: f.account } : { supplier_id: f.supplier }),
          ...(f.proposal_id ? { proposal_id: f.proposal_id } : {}),
        },
        p_idempotency_key: idem.key,
      });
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
      title="Add printing cost"
      description="Printing, labour or consumables for this run. It becomes part of the finished units' cost."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="cost-form" loading={cmd.isPending}>
            Add cost
          </Button>
        </>
      }
    >
      <form id="cost-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Description" {...register("description")} />
        <MoneyField label="Amount" error={e.amount?.message} {...register("amount", { validate: (x) => (Number.isFinite(toPaise(x)) && toPaise(x) > 0) || "Enter an amount above zero." })} />
        <SelectField label="How it's paid" {...register("via")}>
          <option value="account">Paid now from a money account</option>
          <option value="bill">Supplier bill (pay later)</option>
        </SelectField>
        {v.via === "account" ? (
          <AccountSelect error={e.account?.message} {...register("account", { validate: (x, all) => all.via !== "account" || Boolean(x) || "Choose the account you paid from." })} />
        ) : (
          <SelectField label="Supplier" error={e.supplier?.message} {...register("supplier", { validate: (x, all) => all.via !== "bill" || Boolean(x) || "Choose the supplier." })}>
            <option value="">Choose…</option>
            {(suppliers.data ?? [])
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </SelectField>
        )}
        <SpendingLimitNote amount={Number.isFinite(amount) ? amount : undefined} hasProposal={Boolean(v.proposal_id)} />
        <ProposalSelect {...register("proposal_id")} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Complete with QC ───────────────────────────────────────────────────────
type CompleteForm = {
  good_qty: string;
  rejected_qty: string;
  returns: { stock_item_id: string; qty: string }[];
  checks: Record<string, boolean>;
  defects: string;
  note: string;
  override_reason: string;
};

export function CompleteSheet({ job, open, onClose }: { job: Job; open: boolean; onClose: () => void }) {
  const items = useStockItems();
  const settings = useSettings();
  const idem = useIdempotencyKey("complete");
  const cmd = useCommand<Record<string, unknown>, { unit_cost_paise: number | null; wastage_paise: number }>("complete_production", {
    success: (r) => `Run completed${r?.unit_cost_paise ? ` · ${money(r.unit_cost_paise)} per finished piece` : ""}`,
  });
  const [err, setErr] = useState<unknown>(null);
  const inputs = job.inputs ?? [];
  const kindOf = (id: string) => items.data?.find((i) => i.id === id)?.kind;
  const inWip = (i: (typeof inputs)[number]) => n(i.issued) - n(i.returned) - n(i.consumed);

  const { register, handleSubmit, control, watch, formState } = useSheetForm<CompleteForm>(open, {
    good_qty: "",
    rejected_qty: "0",
    returns: inputs.map((i) => ({ stock_item_id: i.stock_item_id, qty: "0" })),
    checks: Object.fromEntries(QC_CHECKS.map((c) => [c.key, false])),
    defects: "",
    note: "",
    override_reason: "",
  });
  const { fields } = useFieldArray({ control, name: "returns" });
  const v = watch();
  const e = formState.errors;

  const good = isInt(v.good_qty) ? Number(v.good_qty) : 0;
  const rej = isInt(v.rejected_qty) ? Number(v.rejected_qty) : 0;
  const blankInputs = inputs.filter((i) => kindOf(i.stock_item_id) === "blank");
  const consumedBlanks = blankInputs.reduce((s, i) => {
    const r = v.returns?.find((x) => x.stock_item_id === i.stock_item_id)?.qty ?? "0";
    return s + inWip(i) - (isInt(r) ? Number(r) : 0);
  }, 0);
  const mismatch = blankInputs.length > 0 && good + rej !== consumedBlanks;
  const policy = settings.data?.production_wastage_policy;
  const unchecked = QC_CHECKS.filter((c) => !v.checks?.[c.key]);

  const submit = handleSubmit(async (f) => {
    setErr(null);
    const qc: Record<string, unknown> = { ...f.checks };
    if (f.defects.trim()) qc.defects = f.defects.trim();
    try {
      await cmd.mutateAsync({
        p_job: job.id,
        p: {
          good_qty: Number(f.good_qty),
          rejected_qty: Number(f.rejected_qty || 0),
          returns: f.returns.filter((r) => isInt(r.qty) && Number(r.qty) > 0).map((r) => ({ stock_item_id: r.stock_item_id, qty: Number(r.qty) })),
          qc_checklist: qc,
          ...(f.note.trim() ? { note: f.note.trim() } : {}),
          ...(mismatch && f.override_reason.trim() ? { override_reason: f.override_reason.trim() } : {}),
        },
        p_idempotency_key: idem.key,
      });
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
      title={`Complete ${job.ref} with QC`}
      description={`Good pieces go into stock as ${job.output_sku}; rejected pieces go to quarantine.`}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="complete-form" loading={cmd.isPending}>
            Complete run
          </Button>
        </>
      }
    >
      <form id="complete-form" onSubmit={submit} className="space-y-5" noValidate>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Quality check</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {QC_CHECKS.map((c) => (
              <Checkbox key={c.key} label={c.label} hint={c.hint} {...register(`checks.${c.key}` as const)} />
            ))}
          </div>
          <TextareaField label="Defects found" optional placeholder="e.g. 1 piece with a cracked print on the back" {...register("defects")} />
        </fieldset>

        <div className="grid grid-cols-2 gap-4">
          <TextField label="Good pieces" inputMode="numeric" error={e.good_qty?.message} {...register("good_qty", intRule({ allowZero: true }))} />
          <TextField label="Rejected pieces" inputMode="numeric" error={e.rejected_qty?.message} {...register("rejected_qty", intRule({ allowZero: true }))} />
        </div>

        {inputs.length > 0 && (
          <fieldset>
            <legend className="text-sm font-medium">Unused materials going back to stock</legend>
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
              {fields.map((fld, i) => {
                const inp = inputs.find((x) => x.stock_item_id === fld.stock_item_id)!;
                const max = inWip(inp);
                return (
                  <li key={fld.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <label htmlFor={`ret-${i}`} className="block text-sm font-medium">
                        {inp.sku}
                      </label>
                      <p className="text-[12px] text-muted tabular">
                        {max} in work in progress{kindOf(inp.stock_item_id) === "blank" ? " · blank" : ""}
                      </p>
                    </div>
                    <input
                      id={`ret-${i}`}
                      inputMode="numeric"
                      aria-invalid={Boolean(e.returns?.[i]?.qty)}
                      className="h-11 w-20 rounded-lg border border-line-strong bg-paper px-3 text-right text-[15px] tabular focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 aria-[invalid=true]:border-bad"
                      {...register(`returns.${i}.qty`, { validate: (x) => x.trim() === "" || (isInt(x) && Number(x) <= max) || `At most ${max}.` })}
                    />
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-[13px] text-muted">Everything not returned counts as used up in this run.</p>
            {e.returns && <p className="text-[13px] text-bad" role="alert">You can't return more than is in work in progress.</p>}
          </fieldset>
        )}

        {blankInputs.length > 0 && (
          <p className="text-sm tabular" aria-live="polite">
            Blanks used: <strong>{consumedBlanks}</strong> · reported: <strong>{good + rej}</strong> ({good} good + {rej} rejected)
          </p>
        )}
        {mismatch && (
          <TextareaField
            label="Why don't the numbers match?"
            hint="Good + rejected should equal the blanks used. Explain the difference (e.g. 1 blank lost at the printer)."
            error={e.override_reason?.message}
            {...register("override_reason", { validate: (x) => !mismatch || x.trim().length >= 5 || "Explain the difference (at least 5 characters)." })}
          />
        )}

        <Note>
          {policy === "expense" ? (
            <>Wastage policy: <strong>expense</strong>. The rejected pieces' share of the run cost is expensed as production wastage; good pieces carry only their own share.</>
          ) : policy === "absorb" ? (
            <>Wastage policy: <strong>absorb</strong>. Good pieces carry the full run cost (materials + printing), so rejects make each good piece cost a little more. Rejects enter quarantine at zero value.</>
          ) : (
            <>The run cost (materials used + printing) is divided over the good pieces according to your wastage policy.</>
          )}
        </Note>
        {unchecked.length > 0 && <Note tone="warn">Not ticked yet: {unchecked.map((c) => c.label.toLowerCase()).join(", ")}. You can still complete, and the checklist is saved as ticked.</Note>}
        <TextareaField label="Completion note" optional {...register("note")} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
