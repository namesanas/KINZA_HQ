import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { date, money, rupeesInput, toPaise, todayIST } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Input, PageHeader, SelectField, TextField } from "@/components/ui/ui";
import { DataList } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";

interface Settlement { id: string; ref: string; channel_name: string; account_name: string; payout_date: string; reference: string; gross_paise: number; fees_paise: number; net_paise: number; discrepancies: { order_ref: string; expected_paise: number; gross_paise: number }[]; order_count: number }

export default function SettlementsPage() {
  const { can } = useSession();
  const canPost = can("finance.post");
  const q = useList<Settlement>("v_settlements", { order: [{ column: "payout_date", ascending: false }] });
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Settlements"
        subtitle="Marketplace and COD-partner payouts: what each order paid, what fees were taken, and anything that doesn't match."
        actions={<Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setOpen(true)}>Record payout</Button>}
      />
      {!canPost && <p className="mb-4 text-[13px] text-muted">Only founders with finance permission can record payouts.</p>}
      <Card padded={false}>
        <DataList rows={q.data} isLoading={q.isLoading} error={q.error} retry={() => void q.refetch()} rowKey={(r) => r.id} exportName="settlements"
          empty={<EmptyState title="No payouts recorded" body="When a marketplace pays you for a batch of orders, record it here so each order shows as paid and fees are expensed." />}
          columns={[
            { key: "ref", header: "Payout", primary: true, cell: (r) => r.ref },
            { key: "d", header: "Date", cell: (r) => date(r.payout_date), csv: (r) => r.payout_date.slice(0, 10) },
            { key: "c", header: "Channel", cell: (r) => r.channel_name },
            { key: "o", header: "Orders", align: "right", cell: (r) => r.order_count },
            { key: "g", header: "Gross", align: "right", cell: (r) => money(r.gross_paise), csv: (r) => r.gross_paise },
            { key: "f", header: "Fees", align: "right", cell: (r) => money(r.fees_paise), csv: (r) => r.fees_paise },
            { key: "n", header: "Received", align: "right", cell: (r) => money(r.net_paise), csv: (r) => r.net_paise },
            { key: "x", header: "Matches?", cell: (r) => r.discrepancies?.length ? <Badge tone="warn">{r.discrepancies.length} short/over</Badge> : <Badge tone="good">Matches</Badge>,
              csv: (r) => r.discrepancies?.map((d) => `${d.order_ref}: expected ${d.expected_paise / 100}, got ${d.gross_paise / 100}`).join("; ") ?? "" },
          ]} />
      </Card>
      {open && <RecordPayout onClose={() => setOpen(false)} />}
    </>
  );
}

function RecordPayout({ onClose }: { onClose: () => void }) {
  const idem = useIdempotencyKey("settle");
  const record = useCommand("record_settlement", { success: (r: any) => `Recorded ${r.ref}${r.discrepancies?.length ? ` · ${r.discrepancies.length} order(s) didn't match` : ""}` });
  const channels = (useList<{ code: string; name: string; active: boolean }>("channels", { order: [{ column: "name" }] }).data ?? []).filter((c) => c.active);
  const accounts = useList<{ id: string; name: string }>("v_account_balances", { filters: [["is_money", "eq", true]] }).data ?? [];
  const [channel, setChannel] = useState("marketplace");
  const [account, setAccount] = useState("");
  const [payoutDate, setPayoutDate] = useState(todayIST());
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<Record<string, { on: boolean; gross: string; fee: string }>>({});
  const [err, setErr] = useState("");
  const orders = useList<any>("v_orders", { filters: [["channel_code", "eq", channel], ["order_status", "eq", "confirmed"]], order: [{ column: "created_at" }] });
  const due = useMemo(() => (orders.data ?? []).filter((o) => Number(o.balance_due_paise) > 0), [orders.data]);

  const picked = due.filter((o) => lines[o.id]?.on);
  const totals = picked.reduce((t, o) => { const g = toPaise(lines[o.id].gross || "0"); const f = toPaise(lines[o.id].fee || "0"); return { gross: t.gross + (g || 0), fee: t.fee + (f || 0) }; }, { gross: 0, fee: 0 });

  async function submit() {
    setErr("");
    if (!account) return setErr("Choose the account the money landed in.");
    if (!picked.length) return setErr("Tick the orders this payout covers.");
    const payload = picked.map((o) => ({ order_id: o.id, gross_paise: toPaise(lines[o.id].gross), fee_paise: lines[o.id].fee ? toPaise(lines[o.id].fee) : 0 }));
    if (payload.some((l) => !Number.isFinite(l.gross_paise) || !Number.isFinite(l.fee_paise))) return setErr("Check the amounts.");
    await record.mutateAsync({ p: { channel_code: channel, account_id: account, payout_date: payoutDate, reference, lines: payload }, p_idempotency_key: idem.key });
    idem.reset();
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title="Record a payout" wide description="Gross = what the customer paid for the order. Fees = commission, shipping and payment fees the platform kept."
      footer={<><span className="mr-auto self-center text-sm tabular">Gross {money(totals.gross)} − fees {money(totals.fee)} = received {money(totals.gross - totals.fee)}</span>
        <Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={record.isPending} onClick={() => void submit()}>Record</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Channel" value={channel} onChange={(e) => { setChannel(e.target.value); setLines({}); }}>{channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>
        <SelectField label="Money landed in" value={account} onChange={(e) => setAccount(e.target.value)}><option value="">Choose…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>
        <TextField label="Payout date" type="date" value={payoutDate} onChange={(e) => setPayoutDate(e.target.value)} />
        <TextField label="Payout reference" optional value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <h3 className="mb-2 mt-6 text-sm font-semibold">Orders with money still due on this channel</h3>
      {due.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {due.map((o) => {
            const l = lines[o.id] ?? { on: false, gross: rupeesInput(Number(o.balance_due_paise)), fee: "" };
            const set = (patch: Partial<typeof l>) => setLines((x) => ({ ...x, [o.id]: { ...l, ...patch } }));
            return (
              <li key={o.id} className="grid grid-cols-[auto_1fr] items-center gap-3 px-4 py-3 sm:grid-cols-[auto_1fr_8rem_8rem]">
                <input type="checkbox" aria-label={`Include ${o.ref}`} className="size-[18px] accent-obsidian" checked={l.on} onChange={(e) => set({ on: e.target.checked })} />
                <div className="text-sm"><Link to={`/app/orders/${o.id}`} className="font-medium hover:underline">{o.ref}</Link> <span className="text-muted">{o.external_ref ?? ""} · due {money(o.balance_due_paise)}</span></div>
                <Input aria-label={`Gross for ${o.ref}`} inputMode="decimal" value={l.gross} disabled={!l.on} onChange={(e) => set({ gross: e.target.value })} className="h-10 tabular" />
                <Input aria-label={`Fees for ${o.ref}`} inputMode="decimal" placeholder="fees" value={l.fee} disabled={!l.on} onChange={(e) => set({ fee: e.target.value })} className="h-10 tabular" />
              </li>
            );
          })}
        </ul>
      ) : <EmptyState title="No orders waiting for payment on this channel" />}
      {err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
    </Sheet>
  );
}
