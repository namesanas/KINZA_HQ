import { useMemo } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, label, money } from "@/lib/format";
import { Badge, Button, Card, EmptyState, PageHeader, StatusBadge, Tabs } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { DECIDED, TYPE_LABEL, VOTE_LABEL, type Proposal, type ProposalType } from "./model";
import { ProposalSheet } from "./ProposalSheet";

type View = "open" | "drafts" | "decided";

export default function ProposalsPage() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const { can } = useSession();
  const view = (["open", "drafts", "decided"].includes(params.get("view") ?? "") ? params.get("view") : "open") as View;
  const q = useList<Proposal>("v_proposals", { order: [{ column: "created_at", ascending: false }] });

  const groups = useMemo(() => {
    const rows = q.data ?? [];
    return {
      open: rows.filter((r) => r.effective_status === "open"),
      drafts: rows.filter((r) => r.effective_status === "draft"),
      decided: rows.filter((r) => DECIDED.includes(r.effective_status)),
    };
  }, [q.data]);

  // links from search use ?id=
  const legacyId = params.get("id");
  if (legacyId) return <Navigate to={`/app/proposals/${legacyId}`} replace />;

  const creating = params.get("action") === "new";
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v));
    setParams(next, { replace: true });
  };
  const closeCreate = () => setParam({ action: null, type: null, field: null, member: null });

  const columns: Column<Proposal>[] = [
    {
      key: "title",
      header: "Proposal",
      primary: true,
      cell: (r) => (
        <span>
          <span className="text-muted tabular">{r.ref}</span> {r.title}
        </span>
      ),
      csv: (r) => `${r.ref} ${r.title}`,
    },
    { key: "type", header: "Type", cell: (r) => TYPE_LABEL[r.type]?.replace(/ \(.*\)$/, "") ?? label(r.type), csv: (r) => r.type },
    { key: "rule", header: "Rule", cell: (r) => (r.rule ? (r.rule === "major" ? "Major" : "Ordinary") : "Set when opened"), hideOnMobile: true },
    {
      key: "votes",
      header: "Approvals",
      cell: (r) => (r.required_approvals ? `${r.approvals} of ${r.required_approvals} approvals` : "No votes yet"),
      csv: (r) => (r.required_approvals ? `${r.approvals}/${r.required_approvals}` : ""),
    },
    { key: "amount", header: "Amount", align: "right", hideOnMobile: true, cell: (r) => (r.amount_paise !== null ? money(r.amount_paise) : "—"), csv: (r) => r.amount_paise },
    {
      key: "deadline",
      header: view === "decided" ? "Decided" : "Deadline",
      cell: (r) => (view === "decided" ? date(r.decided_at) : r.deadline ? `Closes ${date(r.deadline)}` : "Default period"),
      csv: (r) => (view === "decided" ? (r.decided_at ? dateTime(r.decided_at) : "") : r.deadline ? dateTime(r.deadline) : ""),
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <span className="inline-flex flex-wrap gap-1">
          <StatusBadge status={r.effective_status} />
          {r.applied_at && <Badge tone="dark">Applied</Badge>}
          {r.effective_status === "passed" && !r.applied_at && ["policy", "team", "ownership", "capital"].includes(r.type) && <Badge tone="warn">Not applied yet</Badge>}
        </span>
      ),
      csv: (r) => r.effective_status + (r.applied_at ? " (applied)" : ""),
    },
    {
      key: "my_vote",
      header: "My vote",
      cell: (r) => (r.my_vote ? `You: ${VOTE_LABEL[r.my_vote].toLowerCase()}` : r.effective_status === "open" ? "You haven't voted" : "—"),
      csv: (r) => r.my_vote ?? "",
    },
  ];

  const emptyCopy: Record<View, { title: string; body: string }> = {
    open: { title: "Nothing is open for voting", body: "Open proposals waiting for founder votes appear here." },
    drafts: { title: "No drafts", body: "Proposals saved without opening voting appear here." },
    decided: { title: "No decisions yet", body: "Passed, rejected, expired and withdrawn proposals are kept here for the record." },
  };

  return (
    <>
      <PageHeader
        title="Proposals"
        subtitle="Founder decisions. One equal vote each; missing votes and expiry never count as approval."
        actions={
          can("proposals") ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setParam({ action: "new" })}>
              New proposal
            </Button>
          ) : (
            <p className="text-sm text-muted">Only founders with the proposals permission can create proposals.</p>
          )
        }
      />
      <Tabs
        value={view}
        onChange={(v) => setParam({ view: v === "open" ? null : v })}
        items={[
          { value: "open", label: "Open", count: q.data ? groups.open.length : undefined },
          { value: "drafts", label: "Drafts", count: q.data ? groups.drafts.length : undefined },
          { value: "decided", label: "Decided", count: q.data ? groups.decided.length : undefined },
        ]}
      />
      <Card padded={false}>
        <DataList
          rows={groups[view]}
          columns={columns}
          rowKey={(r) => r.id}
          href={(r) => `/app/proposals/${r.id}`}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName={`proposals-${view}`}
          empty={<EmptyState title={emptyCopy[view].title} body={emptyCopy[view].body} />}
        />
      </Card>
      {can("proposals") && (
        <ProposalSheet
          open={creating}
          onClose={closeCreate}
          onDone={(id) => nav(`/app/proposals/${id}`)}
          initial={{ type: (params.get("type") as ProposalType) ?? undefined, field: params.get("field") ?? undefined, member: params.get("member") ?? undefined }}
        />
      )}
    </>
  );
}
