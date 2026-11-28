import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useFieldArray, useForm } from "react-hook-form";
import { Plus, Trash2, Undo2 } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useIdempotencyKey, useList, useOne } from "@/lib/queries";
import { date, dateTime, money, toPaise, todayIST } from "@/lib/format";
import type { Filter } from "@/lib/data/backend";
import { Button, Card, Details, EmptyState, ErrorState, Input, LoadingRows, PageHeader, SearchInput, Select, TextareaField, TextField } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { EntryBadges, n, NO_FINANCE_REASON, PermissionNote, SOURCE_TYPES, sourceLabel, TYPE_LABELS, useAccounts, type AccountBalance, type JournalRow } from "./shared";

const LIMIT = 500;

export default function TransactionsPage() {
  const { can } = useSession();
  const canPost = can("finance.post");
  const [params, setParams] = useSearchParams();
  const source = params.get("source") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const search = params.get("q") ?? "";
  const openId = params.get("id") ?? undefined;
  const [manual, setManual] = useState(params.get("action") === "manual");

  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: k !== "id" },
    );

  const filters: Filter[] = [];
  if (source) filters.push(["source_type", "eq", source]);
  if (from) filters.push(["effective_date", "gte", from]);
  if (to) filters.push(["effective_date", "lte", to]);
  const q = useList<JournalRow>("v_journal", {
    filters,
    order: [{ column: "effective_date", ascending: false }, { column: "posted_at", ascending: false }],
    limit: LIMIT,
  });

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return q.data;
    return q.data?.filter((r) => [r.ref, r.memo, r.posted_by, sourceLabel(r.source_type)].some((x) => x?.toLowerCase().includes(s)));
  }, [q.data, search]);

  const hrefFor = (r: JournalRow) => {
    const p = new URLSearchParams(params);
    p.set("id", r.id);
    return `/app/finance/transactions?${p.toString()}`;
  };

  const columns: Column<JournalRow>[] = [
    { key: "ref", header: "Ref", cell: (r) => r.ref, csv: (r) => r.ref, className: "whitespace-nowrap" },
    { key: "date", header: "Date", cell: (r) => date(r.effective_date), csv: (r) => r.effective_date, className: "whitespace-nowrap" },
    { key: "memo", header: "What happened", primary: true, cell: (r) => r.memo || sourceLabel(r.source_type), csv: (r) => r.memo, className: "max-w-[22rem]" },
    { key: "source", header: "Source", cell: (r) => sourceLabel(r.source_type), csv: (r) => r.source_type },
    { key: "amount", header: "Amount", align: "right", cell: (r) => money(r.amount_paise), csv: (r) => (n(r.amount_paise) / 100).toFixed(2) },
    { key: "by", header: "Posted by", hideOnMobile: true, cell: (r) => r.posted_by, csv: (r) => r.posted_by },
    {
      key: "status",
      header: "Status",
      cell: (r) => <EntryBadges row={r} />,
      csv: (r) => (r.reversed_by ? "reversed" : r.reversal_of ? "reversal" : "posted"),
    },
  ];

  const filtered = Boolean(source || from || to || search);

  return (
    <>
      <PageHeader
        title="Transactions"
        subtitle="Every posted entry in the ledger. Posted entries never change; mistakes are corrected with a reversal."
        back="/app/finance"
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setManual(true)}>
            Manual entry
          </Button>
        }
      />
      {!canPost && <PermissionNote />}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <label className="col-span-2 flex flex-col gap-1 text-[13px] text-muted sm:w-56">
          Source
          <Select value={source} onChange={(e) => set("source", e.target.value)} className="h-10">
            <option value="">All sources</option>
            {SOURCE_TYPES.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          From
          <Input type="date" value={from} max={to || undefined} onChange={(e) => set("from", e.target.value)} className="h-10" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          To
          <Input type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} className="h-10" />
        </label>
        <div className="col-span-2 sm:w-64">
          <SearchInput value={search} onChange={(v) => set("q", v)} placeholder="Search ref, memo or person" />
        </div>
        {filtered && (
          <Button variant="ghost" size="sm" className="col-span-2 justify-self-start" onClick={() => setParams({}, { replace: true })}>
            Clear filters
          </Button>
        )}
      </div>

      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          href={hrefFor}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName="kinza-transactions"
          empty={
            <EmptyState
              title={filtered ? "No entries match these filters" : "No entries posted yet"}
              body={filtered ? "Try a wider date range or another source." : "Entries appear when capital, sales, purchases or expenses are recorded."}
            />
          }
        />
      </Card>
      {q.data?.length === LIMIT && <p className="mt-3 text-[13px] text-muted">Showing the latest {LIMIT} entries. Narrow the date range to see older ones.</p>}

      <EntrySheet id={openId} onClose={() => set("id", "")} onOpen={(id) => set("id", id)} canPost={canPost} />
      <Sheet open={manual} onClose={() => setManual(false)} title="Manual entry" description="For corrections or opening balances. Every debit needs an equal credit." wide>
        <ManualEntryForm onDone={() => setManual(false)} />
      </Sheet>
    </>
  );
}

// ── Entry detail + reverse ──────────────────────────────────────────────────
function EntrySheet({ id, onClose, onOpen, canPost }: { id?: string; onClose: () => void; onOpen: (id: string) => void; canPost: boolean }) {
  const q = useOne<JournalRow>("v_journal", id);
  const e = q.data;
  const [reversing, setReversing] = useState(false);
  const lines = e?.lines ?? [];
  const dr = lines.reduce((s, l) => s + n(l.debit), 0);
  const cr = lines.reduce((s, l) => s + n(l.credit), 0);
  const close = () => {
    setReversing(false);
    onClose();
  };
  const reverseBlocked = !canPost ? NO_FINANCE_REASON : e?.reversal_of ? "A reversal can't itself be reversed. Post a new entry instead." : e?.reversed_by ? "This entry was already reversed." : null;

  return (
    <Sheet open={Boolean(id)} onClose={close} title={e ? `Entry ${e.ref}` : "Entry"} description={e ? sourceLabel(e.source_type) : undefined} wide>
      {q.isLoading ? (
        <LoadingRows rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : !e ? (
        <EmptyState title="Entry not found" body="It may belong to another business, or the link is wrong." />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <EntryBadges row={e} />
          </div>
          <Details
            items={[
              ["Date", date(e.effective_date)],
              ["Amount", <span className="tabular">{money(e.amount_paise)}</span>],
              ["What happened", e.memo || "—"],
              ["Posted by", `${e.posted_by} · ${dateTime(e.posted_at)}`],
            ]}
          />
          {(e.reversal_of || e.reversed_by) && (
            <p className="text-sm">
              {e.reversal_of && (
                <button className="text-info underline" onClick={() => onOpen(e.reversal_of!)}>
                  Open the original entry
                </button>
              )}
              {e.reversed_by && (
                <button className="text-info underline" onClick={() => onOpen(e.reversed_by!)}>
                  Open the reversing entry
                </button>
              )}
            </p>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold">Lines</h3>
            <p className="mb-2 text-[12px] text-subtle">Debit = money or value going into an account (or a cost). Credit = where it came from.</p>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[13px] text-muted">
                    <th scope="col" className="px-3 py-2 font-medium">Account</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Debit</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="px-3 py-2">
                        <span className="text-subtle tabular">{l.code}</span> {l.account}
                        {l.description && <span className="block text-[12px] text-subtle">{l.description}</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular">{n(l.debit) ? money(l.debit) : ""}</td>
                      <td className="px-3 py-2 text-right tabular">{n(l.credit) ? money(l.credit) : ""}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line font-medium">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-right tabular">{money(dr)}</td>
                    <td className="px-3 py-2 text-right tabular">{money(cr)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {reversing ? (
            <ReverseForm entry={e} onDone={() => setReversing(false)} />
          ) : (
            <div className="border-t border-line pt-4">
              <Button variant="danger" icon={<Undo2 className="size-4" aria-hidden />} disabled={Boolean(reverseBlocked)} onClick={() => setReversing(true)} aria-describedby={reverseBlocked ? "reverse-why" : undefined}>
                Reverse this entry
              </Button>
              {reverseBlocked && (
                <p id="reverse-why" className="mt-2 text-[13px] text-muted">
                  {reverseBlocked}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function ReverseForm({ entry, onDone }: { entry: JournalRow; onDone: () => void }) {
  const cmd = useCommand("reverse_journal_entry", { success: `${entry.ref} reversed` });
  const { register, handleSubmit, formState } = useForm<{ reason: string; date: string }>({ defaultValues: { reason: "", date: todayIST() } });
  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_entry: entry.id, p_reason: v.reason.trim(), p_date: v.date || null });
      onDone();
    } catch {
      /* toast shown */
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-bad/30 bg-bad-bg/40 p-4" noValidate>
      <p className="text-sm">
        This posts a new entry with every line flipped, cancelling {entry.ref} ({money(entry.amount_paise)}). The original stays in the history.
      </p>
      <TextareaField
        label="Why is this being reversed?"
        {...register("reason", { validate: (v) => v.trim().length >= 3 || "Say why (at least a few words)" })}
        error={formState.errors.reason?.message}
      />
      <TextField label="Reversal date" type="date" {...register("date")} hint="Usually today." />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" loading={cmd.isPending}>
          Post reversal
        </Button>
      </div>
    </form>
  );
}

// ── Manual entry builder ────────────────────────────────────────────────────
type ManualLine = { account_id: string; debit: string; credit: string; description: string };
type ManualForm = { date: string; memo: string; lines: ManualLine[] };
const blank: ManualLine = { account_id: "", debit: "", credit: "", description: "" };
const amt = (s: string) => (s.trim() === "" ? 0 : toPaise(s));

function AccountOptions({ accounts }: { accounts: AccountBalance[] }) {
  return (
    <>
      {(Object.keys(TYPE_LABELS) as AccountBalance["type"][]).map((t) => (
        <optgroup key={t} label={TYPE_LABELS[t]}>
          {accounts
            .filter((a) => a.type === t && a.active)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

function ManualEntryForm({ onDone }: { onDone: () => void }) {
  const accounts = useAccounts();
  const idem = useIdempotencyKey("manual");
  const cmd = useCommand("post_manual_journal", { success: "Manual entry posted" });
  const { register, control, handleSubmit, watch, formState } = useForm<ManualForm>({
    defaultValues: { date: todayIST(), memo: "", lines: [{ ...blank }, { ...blank }] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const lines = watch("lines");

  const lineProblems = lines.map((l) => {
    const d = amt(l.debit);
    const c = amt(l.credit);
    if (Number.isNaN(d) || Number.isNaN(c)) return "Check the amount";
    if (d > 0 && c > 0) return "Use either debit or credit, not both";
    if ((d > 0 || c > 0) && !l.account_id) return "Choose an account";
    return null;
  });
  const used = lines.filter((l) => amt(l.debit) > 0 || amt(l.credit) > 0);
  const totalDr = lines.reduce((s, l) => s + (amt(l.debit) || 0), 0);
  const totalCr = lines.reduce((s, l) => s + (amt(l.credit) || 0), 0);
  const diff = totalDr - totalCr;
  const ready = diff === 0 && totalDr > 0 && used.length >= 2 && lineProblems.every((p) => !p);

  const submit = handleSubmit(async (v) => {
    if (!ready) return;
    try {
      await cmd.mutateAsync({
        p_date: v.date || null,
        p_memo: v.memo.trim(),
        p_lines: v.lines
          .filter((l) => amt(l.debit) > 0 || amt(l.credit) > 0)
          .map((l) => ({ account_id: l.account_id, debit: amt(l.debit), credit: amt(l.credit), description: l.description.trim() })),
        p_idempotency_key: idem.key,
      });
      idem.reset();
      onDone();
    } catch {
      /* toast shown */
    }
  });

  if (accounts.isLoading) return <LoadingRows rows={4} />;
  if (accounts.error) return <ErrorState error={accounts.error} retry={() => void accounts.refetch()} />;

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <TextField label="Date" type="date" {...register("date", { required: "Pick the date" })} error={formState.errors.date?.message} />
        <TextField
          label="What is this entry for?"
          placeholder="e.g. Opening balance of cash in hand"
          {...register("memo", { validate: (v) => v.trim().length >= 3 || "Describe this entry" })}
          error={formState.errors.memo?.message}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium">Lines</legend>
        {fields.map((f, i) => (
          <div key={f.id} className="rounded-lg border border-line p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem_8rem_auto] sm:items-end">
              <label className="flex flex-col gap-1 text-[13px] text-muted">
                Account
                <Select {...register(`lines.${i}.account_id`)} className="text-[15px]">
                  <option value="">Choose account…</option>
                  <AccountOptions accounts={accounts.data ?? []} />
                </Select>
              </label>
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 sm:contents">
                <label className="flex flex-col gap-1 text-[13px] text-muted">
                  Debit ₹
                  <Input inputMode="decimal" autoComplete="off" placeholder="0.00" className="tabular" {...register(`lines.${i}.debit`)} />
                </label>
                <label className="flex flex-col gap-1 text-[13px] text-muted">
                  Credit ₹
                  <Input inputMode="decimal" autoComplete="off" placeholder="0.00" className="tabular" {...register(`lines.${i}.credit`)} />
                </label>
              <Button variant="ghost" aria-label={`Remove line ${i + 1}`} disabled={fields.length <= 2} onClick={() => remove(i)} className="w-11 px-0">
                <Trash2 className="size-4" aria-hidden />
              </Button>
              </div>
            </div>
            <Input placeholder="Line note (optional)" aria-label={`Line ${i + 1} note`} className="mt-3 h-10" {...register(`lines.${i}.description`)} />
            {lineProblems[i] && (
              <p className="mt-2 text-[13px] text-bad" role="alert">
                {lineProblems[i]}
              </p>
            )}
          </div>
        ))}
        <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => append({ ...blank })}>
          Add line
        </Button>
      </fieldset>

      <div className="rounded-lg bg-ivory/70 px-4 py-3 text-sm" aria-live="polite">
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 tabular">
          <span>Debits {money(totalDr)}</span>
          <span>Credits {money(totalCr)}</span>
          <span className={diff === 0 && totalDr > 0 ? "font-semibold text-good" : "font-semibold text-bad"}>
            Difference (debit − credit): {money(diff)}
            {diff === 0 && totalDr > 0 ? " · balanced" : " · not balanced"}
          </span>
        </div>
      </div>
      <p className="text-[13px] text-muted">
        Use the friendly forms (capital, expense, transfer) where one fits; they post the right lines for you. Manual entries are for things they don't cover. Money accounts can't go below zero.
      </p>

      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={cmd.isPending} disabled={!ready}>
          Post entry
        </Button>
      </div>
      {!ready && <p className="text-right text-[13px] text-muted">Posting unlocks when debits equal credits, there are at least two lines, and every line has an account.</p>}
    </form>
  );
}
