import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { date, dateTime, money, toPaise, todayIST } from "@/lib/format";
import { Button, Card, Details, EmptyState, LoadingRows, MoneyField, PageHeader, SearchInput, SelectField, StatusBadge, Tabs, TextareaField, TextField } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { n, NO_FINANCE_REASON, useAccounts, useMoneyAccounts, useSettings } from "./shared";

type Status = "pending" | "posted" | "rejected" | "reimbursed";
const STATUSES: { value: Status; label: string }[] = [
  { value: "pending", label: "Waiting for review" },
  { value: "posted", label: "Posted" },
  { value: "rejected", label: "Rejected" },
  { value: "reimbursed", label: "Reimbursed" },
];

export interface Expense {
  id: string;
  ref: string;
  expense_date: string;
  amount_paise: number;
  category_account_id: string;
  category_name: string;
  description: string;
  paid_by: "business" | "founder";
  paid_from_account_id: string | null;
  paid_from_name: string | null;
  evidence_ref: string;
  status: Status;
  proposal_id: string | null;
  journal_entry_id: string | null;
  reimbursement_entry_id: string | null;
  decided_at: string | null;
  decision_note: string;
  requester_name: string | null;
  created_at: string;
}

type Proposal = { id: string; ref: string; title: string; type: string; amount_paise: number | null; status: string };

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

function Evidence({ value }: { value: string }) {
  if (!value) return <span className="text-subtle">None added</span>;
  return isUrl(value) ? (
    <a href={value} target="_blank" rel="noopener noreferrer" className="break-all text-info underline">
      {value}
    </a>
  ) : (
    <span className="break-words">{value}</span>
  );
}

const paidByText = (e: Expense) => (e.paid_by === "business" ? `Business · ${e.paid_from_name ?? "account"}` : `${e.requester_name ?? "Founder"} personally`);

export default function ExpensesPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") as Status) || "pending";
  const openId = params.get("id") ?? undefined;
  const adding = params.get("action") === "new";
  const [search, setSearch] = useState("");

  const setParam = (k: string, v: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v) next.set(k, v);
      else next.delete(k);
      return next;
    });

  const q = useList<Expense>("v_expenses", { order: [{ column: "expense_date", ascending: false }, { column: "created_at", ascending: false }] });
  const settings = useSettings();
  const limit = settings.data?.spending_approval_threshold_paise;

  const counts = useMemo(() => {
    const c: Record<Status, number> = { pending: 0, posted: 0, rejected: 0, reimbursed: 0 };
    q.data?.forEach((e) => (c[e.status] += 1));
    return c;
  }, [q.data]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return q.data?.filter((e) => e.status === view && (!s || [e.ref, e.description, e.category_name, e.requester_name].some((x) => x?.toLowerCase().includes(s))));
  }, [q.data, view, search]);

  const hrefFor = (e: Expense) => {
    const p = new URLSearchParams(params);
    p.set("id", e.id);
    p.delete("action");
    return `/app/finance/expenses?${p.toString()}`;
  };

  const columns: Column<Expense>[] = [
    { key: "ref", header: "Ref", cell: (e) => e.ref, className: "whitespace-nowrap" },
    { key: "date", header: "Date", cell: (e) => date(e.expense_date), csv: (e) => e.expense_date, className: "whitespace-nowrap" },
    { key: "desc", header: "Description", primary: true, cell: (e) => e.description, className: "max-w-[20rem]" },
    { key: "cat", header: "Category", cell: (e) => e.category_name },
    { key: "amount", header: "Amount", align: "right", cell: (e) => money(e.amount_paise), csv: (e) => (n(e.amount_paise) / 100).toFixed(2), className: "whitespace-nowrap" },
    { key: "paid", header: "Paid by", hideOnMobile: true, cell: paidByText },
    { key: "who", header: "Submitted by", hideOnMobile: true, cell: (e) => e.requester_name ?? "—" },
    { key: "status", header: "Status", hideOnMobile: true, className: "whitespace-nowrap", cell: (e) => <StatusBadge status={e.status} />, csv: (e) => e.status },
  ];

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Anyone can submit a cost. A founder with finance permission reviews and posts it."
        back="/app/finance"
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!can("expense.submit")} onClick={() => setParam("action", "new")}>
            Add expense
          </Button>
        }
      />
      {!can("expense.submit") && <p className="mb-4 text-[13px] text-muted">You don't have permission to submit expenses.</p>}

      <p className="mb-4 text-[13px] text-muted">
        {settings.isLoading
          ? "Loading the spending limit…"
          : limit === null || limit === undefined
            ? "No spending limit agreed yet, so expenses can be posted without a proposal. The founders can agree one through a policy proposal."
            : `Spending limit: ${money(limit)}. Expenses above it need a passed founder proposal before they can be posted.`}
      </p>

      <Tabs items={STATUSES.map((s) => ({ ...s, count: q.data ? counts[s.value] : undefined }))} value={view} onChange={(v) => setParam("view", v)} />
      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search expenses" />
      </div>
      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(e) => e.id}
          href={hrefFor}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName={`kinza-expenses-${view}`}
          empty={
            <EmptyState
              title={search ? "No expenses match" : view === "pending" ? "Nothing waiting for review" : `No ${view} expenses`}
              body={view === "pending" ? "Submitted expenses wait here until a founder with finance permission posts or rejects them." : undefined}
            />
          }
        />
      </Card>

      <Sheet open={adding} onClose={() => setParam("action", null)} title="Add expense" description="Record a business cost. It's posted to the books once reviewed.">
        <AddExpenseForm onDone={(id) => setParams(id ? { view: "pending", id } : { view }, { replace: true })} onCancel={() => setParam("action", null)} />
      </Sheet>
      <ExpenseSheet id={openId} expense={q.data?.find((e) => e.id === openId)} loading={q.isLoading} limit={limit ?? null} onClose={() => setParam("id", null)} />
    </>
  );
}

// ── Add expense ─────────────────────────────────────────────────────────────
type AddForm = { date: string; amount: number; category: string; description: string; paid_by: "business" | "founder"; account: string; evidence: string };

function AddExpenseForm({ onDone, onCancel }: { onDone: (id?: string) => void; onCancel: () => void }) {
  const accounts = useAccounts();
  const money_ = useMoneyAccounts();
  const cmd = useCommand<Record<string, unknown>, string>("submit_expense", { success: "Expense submitted for review" });
  const { register, handleSubmit, watch, formState } = useForm<AddForm>({
    defaultValues: { date: todayIST(), category: "", description: "", paid_by: "business", account: "", evidence: "" },
  });
  const paidBy = watch("paid_by");
  const categories = accounts.data?.filter((a) => a.is_expense_category && a.active) ?? [];

  const submit = handleSubmit(async (v) => {
    try {
      const id = await cmd.mutateAsync({
        p: {
          expense_date: v.date,
          amount_paise: v.amount,
          category_account_id: v.category,
          description: v.description.trim(),
          paid_by: v.paid_by,
          paid_from_account_id: v.paid_by === "business" ? v.account : null,
          evidence_ref: v.evidence.trim(),
        },
      });
      onDone(id);
    } catch {
      /* toast shown */
    }
  });

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Date" type="date" max={todayIST()} {...register("date", { required: "Pick the date" })} error={formState.errors.date?.message} />
        <MoneyField
          label="Amount"
          {...register("amount", { setValueAs: (s: string) => toPaise(s), validate: (v) => (Number.isFinite(v) && v > 0) || "Enter an amount above zero" })}
          error={formState.errors.amount?.message}
        />
      </div>
      <SelectField label="Category" {...register("category", { required: "Choose a category" })} error={formState.errors.category?.message}>
        <option value="">Choose…</option>
        {categories.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </SelectField>
      <TextareaField
        label="What was it for?"
        placeholder="e.g. Courier pickup for 6 orders"
        {...register("description", { validate: (v) => v.trim().length > 0 || "Describe the expense" })}
        error={formState.errors.description?.message}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Who paid?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["business", "The business paid", "From a business cash, bank or UPI account"],
              ["founder", "I paid myself (reimburse me)", "The business will owe you this amount"],
            ] as const
          ).map(([value, title, body]) => (
            <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${paidBy === value ? "border-ink" : "border-line-strong"}`}>
              <input type="radio" value={value} {...register("paid_by")} className="mt-1 size-[18px] accent-obsidian" />
              <span className="text-sm">
                <span className="font-medium">{title}</span>
                <span className="block text-[13px] text-muted">{body}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {paidBy === "business" && (
        <SelectField
          label="Paid from"
          {...register("account", { validate: (v, all) => all.paid_by !== "business" || Boolean(v) || "Choose the account it was paid from" })}
          error={formState.errors.account?.message}
        >
          <option value="">Choose account…</option>
          {money_.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({money(a.balance_paise)})
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Receipt link or reference"
        optional
        placeholder="Drive link, invoice no. or UPI transaction ID"
        {...register("evidence")}
        hint="Uploading receipt files isn't built yet. Paste a link to the receipt (e.g. Google Drive) or a reference number."
      />
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={cmd.isPending}>
          Submit expense
        </Button>
      </div>
    </form>
  );
}

// ── Review / post / reimburse ───────────────────────────────────────────────
function ExpenseSheet({ id, expense: e, loading, limit, onClose }: { id?: string; expense?: Expense; loading: boolean; limit: number | null; onClose: () => void }) {
  const { can } = useSession();
  const canPost = can("finance.post");
  const [mode, setMode] = useState<null | "approve" | "reject" | "reimburse">(null);
  const close = () => {
    setMode(null);
    onClose();
  };

  return (
    <Sheet open={Boolean(id)} onClose={close} title={e ? `Expense ${e.ref}` : "Expense"} description={e?.description}>
      {loading ? (
        <LoadingRows rows={4} />
      ) : !e ? (
        <EmptyState title="Expense not found" />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <StatusBadge status={e.status} />
            <span className="text-xl font-semibold tabular">{money(e.amount_paise)}</span>
          </div>
          <Details
            items={[
              ["Date", date(e.expense_date)],
              ["Category", e.category_name],
              ["Paid by", paidByText(e)],
              ["Submitted by", `${e.requester_name ?? "—"} · ${dateTime(e.created_at)}`],
              ["Receipt", <Evidence value={e.evidence_ref} />],
              ...(e.decided_at ? ([["Decision", `${dateTime(e.decided_at)}${e.decision_note ? ` · ${e.decision_note}` : ""}`]] as [string, string][]) : []),
            ]}
          />
          {(e.journal_entry_id || e.reimbursement_entry_id) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {e.journal_entry_id && (
                <Link to={`/app/finance/transactions?id=${e.journal_entry_id}`} className="text-info underline">
                  View posted entry
                </Link>
              )}
              {e.reimbursement_entry_id && (
                <Link to={`/app/finance/transactions?id=${e.reimbursement_entry_id}`} className="text-info underline">
                  View reimbursement entry
                </Link>
              )}
            </p>
          )}

          {mode === "approve" && <ApproveForm expense={e} limit={limit} onDone={close} onCancel={() => setMode(null)} />}
          {mode === "reject" && <RejectForm expense={e} onDone={close} onCancel={() => setMode(null)} />}
          {mode === "reimburse" && <ReimburseForm expense={e} onDone={close} onCancel={() => setMode(null)} />}

          {!mode && (e.status === "pending" || (e.status === "posted" && e.paid_by === "founder")) && (
            <div className="border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                {e.status === "pending" && (
                  <>
                    <Button variant="primary" disabled={!canPost} onClick={() => setMode("approve")}>
                      Approve & post
                    </Button>
                    <Button variant="danger" disabled={!canPost} onClick={() => setMode("reject")}>
                      Reject
                    </Button>
                  </>
                )}
                {e.status === "posted" && e.paid_by === "founder" && (
                  <Button variant="primary" disabled={!canPost} onClick={() => setMode("reimburse")}>
                    Reimburse {e.requester_name?.split(" ")[0] ?? "founder"}
                  </Button>
                )}
              </div>
              {!canPost && <p className="mt-2 text-[13px] text-muted">{NO_FINANCE_REASON}</p>}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function InlineForm({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit: (ev: FormEvent) => void }) {
  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-line bg-ivory/50 p-4" noValidate>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </form>
  );
}

function FormRow({ onCancel, loading, label, variant = "primary" }: { onCancel: () => void; loading: boolean; label: string; variant?: "primary" | "danger" }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" variant={variant} loading={loading}>
        {label}
      </Button>
    </div>
  );
}

function ApproveForm({ expense: e, limit, onDone, onCancel }: { expense: Expense; limit: number | null; onDone: () => void; onCancel: () => void }) {
  const proposals = useList<Proposal>("v_proposals", { filters: [["status", "eq", "passed"], ["type", "in", ["purchase", "budget", "expense", "major_commitment"]]], order: [{ column: "decided_at", ascending: false }] });
  const cmd = useCommand("approve_expense", { success: `${e.ref} posted to the books` });
  const needsProposal = limit !== null && n(e.amount_paise) > n(limit);
  const { register, handleSubmit, formState } = useForm<{ proposal: string; note: string }>({ defaultValues: { proposal: "", note: "" } });
  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_expense: e.id, p_proposal: v.proposal || null, p_note: v.note.trim() });
      onDone();
    } catch {
      /* toast shown */
    }
  });
  const credit = e.paid_by === "business" ? `taken from ${e.paid_from_name}` : `recorded as owed to ${e.requester_name ?? "the founder"}`;
  return (
    <InlineForm title="Approve & post" onSubmit={submit}>
      <p className="text-sm">
        This posts {money(e.amount_paise)} as a {e.category_name.toLowerCase()} cost, {credit}.
      </p>
      <p className="text-[13px] text-muted">
        {limit === null
          ? "No spending limit agreed, so a proposal is optional."
          : needsProposal
            ? `This is above the ${money(limit)} spending limit, so link the passed proposal that approved it.`
            : `Within the ${money(limit)} spending limit, so a proposal is optional.`}
      </p>
      <SelectField
        label="Approving proposal"
        optional={!needsProposal}
        {...register("proposal", { validate: (v) => !needsProposal || Boolean(v) || "Link a passed proposal" })}
        error={formState.errors.proposal?.message}
        hint={proposals.data && !proposals.data.length ? "No passed purchase, budget or expense proposals yet." : undefined}
      >
        <option value="">{needsProposal ? "Choose…" : "None"}</option>
        {proposals.data?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.ref} · {p.title}
            {p.amount_paise !== null ? ` (${money(p.amount_paise)})` : ""}
          </option>
        ))}
      </SelectField>
      <TextField label="Note" optional {...register("note")} />
      <FormRow onCancel={onCancel} loading={cmd.isPending} label="Approve & post" />
    </InlineForm>
  );
}

function RejectForm({ expense: e, onDone, onCancel }: { expense: Expense; onDone: () => void; onCancel: () => void }) {
  const cmd = useCommand("reject_expense", { success: `${e.ref} rejected` });
  const { register, handleSubmit, formState } = useForm<{ note: string }>({ defaultValues: { note: "" } });
  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_expense: e.id, p_note: v.note.trim() });
      onDone();
    } catch {
      /* toast shown */
    }
  });
  return (
    <InlineForm title="Reject expense" onSubmit={submit}>
      <p className="text-sm">Nothing is posted. The person who submitted it can see your reason.</p>
      <TextareaField label="Reason" {...register("note", { validate: (v) => v.trim().length >= 3 || "Give a short reason" })} error={formState.errors.note?.message} />
      <FormRow onCancel={onCancel} loading={cmd.isPending} label="Reject" variant="danger" />
    </InlineForm>
  );
}

function ReimburseForm({ expense: e, onDone, onCancel }: { expense: Expense; onDone: () => void; onCancel: () => void }) {
  const accounts = useMoneyAccounts();
  const idem = useIdempotencyKey("reimburse");
  const cmd = useCommand("reimburse_expense", { success: "Reimbursement recorded" });
  const { register, handleSubmit, formState } = useForm<{ account: string; date: string }>({ defaultValues: { account: "", date: todayIST() } });
  const submit = handleSubmit(async (v) => {
    try {
      await cmd.mutateAsync({ p_expense: e.id, p_account: v.account, p_date: v.date || null, p_idempotency_key: idem.key });
      idem.reset();
      onDone();
    } catch {
      /* toast shown */
    }
  });
  return (
    <InlineForm title={`Pay back ${e.requester_name ?? "the founder"}`} onSubmit={submit}>
      <p className="text-sm">Record that {money(e.amount_paise)} was paid to {e.requester_name ?? "the founder"}. This clears what the business owes them; it isn't a new expense.</p>
      <SelectField label="Paid from" {...register("account", { required: "Choose the account" })} error={formState.errors.account?.message}>
        <option value="">Choose account…</option>
        {accounts.data?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({money(a.balance_paise)})
          </option>
        ))}
      </SelectField>
      <TextField label="Date paid" type="date" max={todayIST()} {...register("date", { required: "Pick the date" })} error={formState.errors.date?.message} />
      <FormRow onCancel={onCancel} loading={cmd.isPending} label="Record reimbursement" />
    </InlineForm>
  );
}
