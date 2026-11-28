import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { date, money, percent } from "@/lib/format";
import { Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { RecordCapitalSheet } from "./actions";
import { Dot, EntryBadges, n, PermissionNote, useFounderCapital, type FounderCapital, type JournalRow } from "./shared";

export default function CapitalPage() {
  const { can } = useSession();
  const canPost = can("finance.post");
  const [sheet, setSheet] = useState<{ founderId?: string } | null>(null);
  const founders = useFounderCapital();
  const history = useList<JournalRow>("v_journal", {
    filters: [["source_type", "eq", "capital"]],
    order: [{ column: "effective_date", ascending: false }, { column: "posted_at", ascending: false }],
  });

  const nameOf = useMemo(() => new Map((founders.data ?? []).map((f) => [f.founder_id, f.full_name])), [founders.data]);
  const rows = founders.data?.filter((f) => f.status === "active" || n(f.received_paise) !== 0) ?? [];
  const totals = rows.reduce(
    (t, f) => ({ own: t.own + n(f.ownership_bps), committed: t.committed + n(f.committed_capital_paise), received: t.received + n(f.received_paise) }),
    { own: 0, committed: 0, received: 0 },
  );

  const columns: Column<JournalRow>[] = [
    { key: "date", header: "Date", cell: (r) => date(r.effective_date), csv: (r) => r.effective_date },
    { key: "founder", header: "Founder", primary: true, cell: (r) => nameOf.get(r.source_id ?? "") ?? "Unknown founder" },
    { key: "amount", header: "Amount", align: "right", cell: (r) => money(r.amount_paise), csv: (r) => (n(r.amount_paise) / 100).toFixed(2) },
    { key: "ref", header: "Entry", cell: (r) => r.ref },
    { key: "memo", header: "Reference", hideOnMobile: true, cell: (r) => r.memo.replace(/^Capital received( · )?/, "") || "—" },
    { key: "by", header: "Recorded by", hideOnMobile: true, cell: (r) => r.posted_by },
    { key: "status", header: "Status", cell: (r) => <EntryBadges row={r} />, csv: (r) => (r.reversed_by ? "reversed" : "posted") },
  ];

  return (
    <>
      <PageHeader
        title="Capital"
        subtitle="What each founder committed, and what has actually arrived."
        back="/app/finance"
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!canPost} onClick={() => setSheet({})}>
            Record capital received
          </Button>
        }
      />
      {!canPost && <PermissionNote />}

      <Card title="Founders" padded={false}>
        {founders.isLoading ? (
          <LoadingRows rows={4} />
        ) : founders.error ? (
          <ErrorState error={founders.error} retry={() => void founders.refetch()} />
        ) : rows.length ? (
          <>
            <ul className="divide-y divide-line">
              {rows.map((f) => (
                <FounderRow key={f.founder_id} f={f} canPost={canPost} onRecord={() => setSheet({ founderId: f.founder_id })} />
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-3 border-t border-line bg-ivory/60 px-5 py-3 text-sm sm:grid-cols-4">
              <Total label="Ownership" value={percent(totals.own)} />
              <Total label="Committed" value={money(totals.committed)} />
              <Total label="Received" value={money(totals.received)} />
              <Total label="Still to come" value={money(Math.max(totals.committed - totals.received, 0))} />
            </div>
          </>
        ) : (
          <EmptyState title="No founders set up" />
        )}
      </Card>

      <div className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
        {[
          ["A commitment isn't cash", "Committed capital is a promise. It only counts as money once it's received and recorded here."],
          ["Extra money doesn't change ownership", "If a founder puts in more than committed, ownership stays the same unless the founders agree otherwise."],
          ["Changes go through proposals", "Changing ownership percentages or commitments needs a founder vote on a proposal."],
        ].map(([t, b]) => (
          <div key={t} className="rounded-[var(--radius-card)] border border-line bg-paper p-4">
            <p className="font-medium">{t}</p>
            <p className="mt-1 text-[13px] text-muted">{b}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-muted">
        <Link to="/app/proposals?action=new" className="text-info underline">
          Start a proposal
        </Link>{" "}
        to change ownership or commitments.
      </p>

      <h2 className="mb-3 mt-8 text-[15px] font-semibold">Contributions received</h2>
      <Card padded={false}>
        <DataList
          rows={history.data}
          columns={columns}
          rowKey={(r) => r.id}
          href={(r) => `/app/finance/transactions?id=${r.id}`}
          isLoading={history.isLoading}
          error={history.error}
          retry={() => void history.refetch()}
          exportName="kinza-capital-contributions"
          empty={<EmptyState title="No capital recorded yet" body="When a founder's money arrives in a business account, record it here." />}
        />
      </Card>

      <RecordCapitalSheet open={Boolean(sheet)} onClose={() => setSheet(null)} founderId={sheet?.founderId} />
    </>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[12px] text-muted">{label}</p>
      <p className="font-semibold tabular">{value}</p>
    </div>
  );
}

function FounderRow({ f, canPost, onRecord }: { f: FounderCapital; canPost: boolean; onRecord: () => void }) {
  const committed = n(f.committed_capital_paise);
  const received = n(f.received_paise);
  const outstanding = Math.max(committed - received, 0);
  const pct = committed > 0 ? Math.min(100, Math.round((received / committed) * 100)) : received > 0 ? 100 : 0;
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{f.full_name}</p>
          <p className="text-[13px] text-muted">
            {f.designation} · owns {percent(n(f.ownership_bps))}
            {f.status !== "active" && " · departed"}
          </p>
        </div>
        {outstanding > 0 && f.status === "active" && (
          <Button size="sm" disabled={!canPost} onClick={onRecord}>
            Record for {f.full_name.split(" ")[0]}
          </Button>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-[12px] text-muted">Committed</dt>
          <dd className="tabular">{money(committed)}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-muted">Received</dt>
          <dd className="tabular">{money(received)}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-muted">Still to come</dt>
          <dd className="tabular">{money(outstanding)}</dd>
        </div>
      </dl>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${f.full_name}: ${pct}% of commitment received`}>
          <div className={`h-full rounded-full ${outstanding === 0 ? "bg-good" : "bg-champagne"}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
          <Dot tone={outstanding === 0 ? "good" : "warn"} />
          {outstanding === 0 ? "Received in full" : `${pct}% received`}
        </span>
      </div>
      {received > committed && <p className="mt-2 text-[12px] text-muted">Received more than committed. Ownership hasn't changed.</p>}
    </li>
  );
}
