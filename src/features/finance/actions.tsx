/** Finance posting forms shared by Overview and Capital. Each opens in a Sheet. */
import { useForm } from "react-hook-form";
import { Sheet } from "@/components/ui/sheet";
import { Button, MoneyField, SelectField, TextField } from "@/components/ui/ui";
import { useCommand, useIdempotencyKey } from "@/lib/queries";
import { money, toPaise, todayIST } from "@/lib/format";
import { n, useFounderCapital, useMoneyAccounts } from "./shared";

const amountRules = {
  setValueAs: (v: string) => toPaise(v),
  validate: (v: number) => (Number.isFinite(v) && v > 0) || "Enter an amount above zero, like 3000 or 3,000.50",
};

function FormButtons({ formId, onClose, loading, submitLabel }: { formId: string; onClose: () => void; loading: boolean; submitLabel: string }) {
  return (
    <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" form={formId} variant="primary" loading={loading}>
        {submitLabel}
      </Button>
    </div>
  );
}

// ── Record capital received ─────────────────────────────────────────────────
type CapitalForm = { founder: string; amount: number; account: string; date: string; reference: string };

export function RecordCapitalSheet({ open, onClose, founderId }: { open: boolean; onClose: () => void; founderId?: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Record capital received" description="Use this when a founder's money has actually arrived in a business account.">
      <RecordCapitalForm onDone={onClose} founderId={founderId} />
    </Sheet>
  );
}

function RecordCapitalForm({ onDone, founderId }: { onDone: () => void; founderId?: string }) {
  const founders = useFounderCapital();
  const accounts = useMoneyAccounts();
  const idem = useIdempotencyKey("capital");
  const cmd = useCommand("record_capital_contribution", { success: "Capital recorded and posted to the ledger" });
  const { register, handleSubmit, watch, formState } = useForm<CapitalForm>({
    defaultValues: { founder: founderId ?? "", account: "", date: todayIST(), reference: "" },
  });
  const chosen = founders.data?.find((f) => f.founder_id === watch("founder"));
  const outstanding = chosen ? Math.max(n(chosen.committed_capital_paise) - n(chosen.received_paise), 0) : null;

  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({
      p_founder: v.founder,
      p_amount_paise: v.amount,
      p_account: v.account,
      p_date: v.date || null,
      p_reference: v.reference.trim(),
      p_idempotency_key: idem.key,
      });
      idem.reset();
      onDone();
    } catch {
      /* the toast already explains it; the form stays open with the same key */
    }
  });

  return (
    <form id="capital-form" onSubmit={submit} className="space-y-4" noValidate>
      <SelectField label="Founder" {...register("founder", { required: "Choose the founder who paid" })} error={formState.errors.founder?.message}>
        <option value="">Choose…</option>
        {founders.data
          ?.filter((f) => f.status === "active")
          .map((f) => (
            <option key={f.founder_id} value={f.founder_id}>
              {f.full_name}
            </option>
          ))}
      </SelectField>
      <MoneyField
        label="Amount received"
        {...register("amount", amountRules)}
        error={formState.errors.amount?.message}
        hint={chosen ? `Committed ${money(chosen.committed_capital_paise)} · received so far ${money(chosen.received_paise)} · still to come ${money(outstanding)}` : undefined}
      />
      <SelectField label="Received into" {...register("account", { required: "Choose where the money arrived" })} error={formState.errors.account?.message}>
        <option value="">Choose account…</option>
        {accounts.data?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({money(a.balance_paise)})
          </option>
        ))}
      </SelectField>
      <TextField label="Date received" type="date" max={todayIST()} {...register("date", { required: "Pick the date" })} error={formState.errors.date?.message} />
      <TextField label="Reference" optional placeholder="UPI / bank transaction ID" {...register("reference")} hint="Helps match this to the bank statement later." />
      <p className="text-[13px] text-muted">
        This adds the money to the chosen account and to the founder's capital. It does not change anyone's ownership percentage.
      </p>
      <FormButtons formId="capital-form" onClose={onDone} loading={cmd.isPending} submitLabel="Record capital" />
    </form>
  );
}

// ── Move money between accounts ─────────────────────────────────────────────
type TransferForm = { from: string; to: string; amount: number; date: string; memo: string };

export function TransferSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Move money between accounts" description="For example, withdrawing cash from the bank for petty cash.">
      <TransferFormBody onDone={onClose} />
    </Sheet>
  );
}

function TransferFormBody({ onDone }: { onDone: () => void }) {
  const accounts = useMoneyAccounts();
  const idem = useIdempotencyKey("transfer");
  const cmd = useCommand("transfer_funds", { success: "Transfer recorded" });
  const { register, handleSubmit, watch, formState } = useForm<TransferForm>({ defaultValues: { from: "", to: "", date: todayIST(), memo: "" } });
  const from = accounts.data?.find((a) => a.id === watch("from"));

  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_from: v.from, p_to: v.to, p_amount_paise: v.amount, p_date: v.date || null, p_memo: v.memo.trim(), p_idempotency_key: idem.key });
      idem.reset();
      onDone();
    } catch {
      /* toast shown */
    }
  });

  return (
    <form id="transfer-form" onSubmit={submit} className="space-y-4" noValidate>
      <SelectField label="From" {...register("from", { required: "Choose where the money leaves" })} error={formState.errors.from?.message} hint={from ? `Balance ${money(from.balance_paise)}` : undefined}>
        <option value="">Choose account…</option>
        {accounts.data?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="To"
        {...register("to", { required: "Choose where the money arrives", validate: (v, all) => v !== all.from || "Choose two different accounts" })}
        error={formState.errors.to?.message}
      >
        <option value="">Choose account…</option>
        {accounts.data?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </SelectField>
      <MoneyField label="Amount" {...register("amount", amountRules)} error={formState.errors.amount?.message} />
      <TextField label="Date" type="date" max={todayIST()} {...register("date", { required: "Pick the date" })} error={formState.errors.date?.message} />
      <TextField label="Note" optional placeholder="e.g. Petty cash for shoot" {...register("memo")} />
      <p className="rounded-lg bg-info-bg px-3 py-2 text-[13px] text-info">
        Moving money between your own accounts is not income or an expense. The total money stays the same; only where it sits changes.
      </p>
      <FormButtons formId="transfer-form" onClose={onDone} loading={cmd.isPending} submitLabel="Record transfer" />
    </form>
  );
}

// ── Add money account ───────────────────────────────────────────────────────
export function AddMoneyAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add money account" description="Another bank account, UPI wallet or cash box the business uses.">
      <AddAccountForm onDone={onClose} />
    </Sheet>
  );
}

function AddAccountForm({ onDone }: { onDone: () => void }) {
  const cmd = useCommand("create_money_account", { success: "Account added" });
  const { register, handleSubmit, formState } = useForm<{ name: string }>({ defaultValues: { name: "" } });
  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_name: v.name.trim() });
      onDone();
    } catch {
      /* toast shown */
    }
  });
  return (
    <form id="account-form" onSubmit={submit} className="space-y-4" noValidate>
      <TextField
        label="Account name"
        placeholder="e.g. HDFC current account, Paytm UPI"
        {...register("name", { validate: (v) => v.trim().length > 0 || "Name the account" })}
        error={formState.errors.name?.message}
      />
      <p className="text-[13px] text-muted">It starts at ₹0. Money gets into it by recording capital, a customer payment or a transfer.</p>
      <FormButtons formId="account-form" onClose={onDone} loading={cmd.isPending} submitLabel="Add account" />
    </form>
  );
}
