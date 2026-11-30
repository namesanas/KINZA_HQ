import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Check, Minus, X } from "lucide-react";
import { useCommand, useList, useOne } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, label, money, relative } from "@/lib/format";
import { Badge, Button, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import { AMOUNT_TYPES, PAYLOAD_TYPES, TYPE_LABEL, VOTE_LABEL, describeChanges, type Change, type Proposal } from "./model";
import { useGovernanceData } from "./data";
import { ProposalSheet, ruleSentence } from "./ProposalSheet";

interface Vote {
  id: string;
  founder_id: string;
  founder_name: string;
  choice: "approve" | "reject" | "abstain";
  cast_at: string;
}
interface VoteEvent {
  id: number;
  founder_id: string;
  choice: string;
  cast_at: string;
}

export default function ProposalDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, membership } = useSession();
  const q = useOne<Proposal>("v_proposals", id);
  const pr = q.data;
  const gov = useGovernanceData();
  const votes = useList<Vote>("v_votes", { filters: [["proposal_id", "eq", id ?? ""]] }, { enabled: Boolean(id) });
  const events = useList<VoteEvent>("vote_events", { filters: [["proposal_id", "eq", id ?? ""]], order: [{ column: "cast_at", ascending: false }] }, { enabled: Boolean(id) });
  const prev = useOne<Proposal>("v_proposals", pr?.supersedes ?? undefined);
  const next = useList<Proposal>("v_proposals", { filters: [["supersedes", "eq", id ?? ""]] }, { enabled: Boolean(id) });

  const openCmd = useCommand<{ p_proposal: string }>("open_proposal", { success: "Voting is open" });
  const vote = useCommand<{ p_proposal: string; p_choice: string }, { status: string }>("cast_vote", {
    success: (r) => (r.status === "passed" ? "Vote recorded. The proposal has passed." : r.status === "rejected" ? "Vote recorded. The proposal can no longer pass." : "Vote recorded"),
  });
  const withdraw = useCommand<{ p_proposal: string }>("withdraw_proposal", { success: "Proposal withdrawn" });
  const apply = useCommand<{ p_proposal: string }>("apply_proposal", { success: "Applied. The change is now in effect." });
  const [sheet, setSheet] = useState<null | "revise" | "apply" | "withdraw">(null);

  if (q.isLoading) return <LoadingRows rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!pr)
    return (
      <>
        <PageHeader title="Proposal" back="/app/proposals" />
        <EmptyState title="Proposal not found" body="It may have been removed, or the link is wrong." />
      </>
    );

  const status = pr.effective_status;
  const eligible = pr.eligible_founders ?? gov.founders.filter((f) => f.status === "active").map((f) => f.id);
  const myFounder = membership?.founder_id ?? null;
  const iAmEligible = Boolean(myFounder && eligible.includes(myFounder));
  const voteChange = gov.settings?.vote_change_allowed ?? true;
  const changes = describeChanges(pr, gov);
  const name = (fid: string) => gov.founders.find((f) => f.id === fid)?.full_name ?? votes.data?.find((v) => v.founder_id === fid)?.founder_name ?? "Founder";
  const canAct = can("proposals");
  const needsPayload = PAYLOAD_TYPES.includes(pr.type);

  const run = (p: Promise<unknown>) => p.catch(() => {});

  return (
    <>
      <PageHeader
        back="/app/proposals"
        title={`${pr.ref} · ${pr.title}`}
        subtitle={`${TYPE_LABEL[pr.type] ?? label(pr.type)} · version ${pr.version} · created by ${pr.created_by_name ?? "a founder"} ${relative(pr.created_at)}`}
        actions={
          <span className="flex flex-wrap gap-1.5">
            <StatusBadge status={status} />
            {pr.applied_at && <Badge tone="dark">Applied</Badge>}
          </span>
        }
      />

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card title="Where this stands">
            <StatusExplainer pr={pr} eligibleCount={eligible.length} ruleHint={ruleSentence(pr.type, gov)} needsPayload={needsPayload} />
            {canAct ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {status === "draft" && (
                  <Button variant="primary" loading={openCmd.isPending} onClick={() => run(openCmd.mutateAsync({ p_proposal: pr.id }))}>
                    Open voting
                  </Button>
                )}
                {status === "passed" && !pr.applied_at && (
                  <Button variant="primary" onClick={() => setSheet("apply")}>
                    {needsPayload ? "Apply change" : "Mark as acted on"}
                  </Button>
                )}
                {["open", "rejected", "expired"].includes(pr.status) && !next.data?.length && (
                  <Button onClick={() => setSheet("revise")}>Revise</Button>
                )}
                {["draft", "open"].includes(status) && (
                  <Button variant="danger" onClick={() => setSheet("withdraw")}>
                    Withdraw
                  </Button>
                )}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Only founders with the proposals permission can open, vote, withdraw or apply proposals.</p>
            )}
          </Card>

          {status === "open" && (
            <Card title="Your vote">
              {!iAmEligible ? (
                <p className="text-sm text-muted">You're not an eligible voter on this proposal. Only founders active when voting opened can vote.</p>
              ) : !canAct ? (
                <p className="text-sm text-muted">Voting needs the proposals permission.</p>
              ) : (
                <>
                  <p className="text-sm">
                    {pr.my_vote ? (
                      <>
                        You voted <strong>{VOTE_LABEL[pr.my_vote].toLowerCase()}</strong>.{" "}
                        {voteChange ? "You can change your vote while voting is open." : "Votes can't be changed under the current rules."}
                      </>
                    ) : (
                      "You haven't voted yet. Not voting never counts as approval."
                    )}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Cast your vote">
                    {(["approve", "reject", "abstain"] as const).map((c) => {
                      const mine = pr.my_vote === c;
                      const Icon = c === "approve" ? Check : c === "reject" ? X : Minus;
                      return (
                        <Button
                          key={c}
                          variant={c === "approve" ? "primary" : c === "reject" ? "danger" : "secondary"}
                          icon={<Icon className="size-4" aria-hidden />}
                          disabled={mine || (Boolean(pr.my_vote) && !voteChange)}
                          aria-pressed={mine}
                          loading={vote.isPending && vote.variables?.p_choice === c}
                          onClick={() => run(vote.mutateAsync({ p_proposal: pr.id, p_choice: c }))}
                        >
                          {c === "approve" ? "Approve" : c === "reject" ? "Reject" : "Abstain"}
                          {mine ? " (your vote)" : ""}
                        </Button>
                      );
                    })}
                  </div>
                </>
              )}
            </Card>
          )}

          <Card title="The proposal">
            {pr.description ? <p className="mb-5 whitespace-pre-wrap text-[15px]">{pr.description}</p> : <p className="mb-5 text-sm text-muted">No description.</p>}
            <Details
              items={[
                ["Type", TYPE_LABEL[pr.type] ?? label(pr.type)],
                ...(AMOUNT_TYPES.includes(pr.type) || pr.amount_paise !== null ? ([["Amount", <span className="tabular">{money(pr.amount_paise)}</span>]] as [string, ReactNode][]) : []),
                ["Deadline", pr.deadline ? dateTime(pr.deadline) : "Set when voting opens (default period)"],
                ["Opened", pr.opened_at ? dateTime(pr.opened_at) : "Not yet"],
                ["Decided", pr.decided_at ? dateTime(pr.decided_at) : "Not yet"],
                ["Applied", pr.applied_at ? dateTime(pr.applied_at) : "Not yet"],
                ["Version", `${pr.version}`],
                [
                  "History",
                  <span className="flex flex-col gap-1">
                    {pr.supersedes ? (
                      <Link className="underline" to={`/app/proposals/${pr.supersedes}`}>
                        Replaces {prev.data?.ref ?? "the previous version"}
                      </Link>
                    ) : (
                      <span>First version</span>
                    )}
                    {next.data?.map((n) => (
                      <Link key={n.id} className="underline" to={`/app/proposals/${n.id}`}>
                        Replaced by {n.ref}
                      </Link>
                    ))}
                  </span>,
                ],
              ]}
            />
          </Card>

          {needsPayload && (
            <Card title={pr.applied_at ? "What it changed" : "What changes if applied"}>
              <ChangeList changes={changes} applied={Boolean(pr.applied_at)} />
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Votes" padded={false}>
            <div className="border-b border-line px-5 py-3 text-sm tabular">
              {pr.approvals} approve · {pr.rejections} reject · {pr.abstentions} abstain
              {pr.required_approvals ? <span className="text-muted"> · needs {pr.required_approvals}</span> : null}
            </div>
            {votes.isLoading ? (
              <LoadingRows rows={3} />
            ) : (
              <ul className="divide-y divide-line">
                {eligible.map((fid) => {
                  const v = votes.data?.find((x) => x.founder_id === fid);
                  return (
                    <li key={fid} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <span>
                        {name(fid)}
                        {fid === myFounder && <span className="text-muted"> (you)</span>}
                      </span>
                      {v ? (
                        <Badge tone={v.choice === "approve" ? "good" : v.choice === "reject" ? "bad" : "neutral"}>{VOTE_LABEL[v.choice]}</Badge>
                      ) : (
                        <span className="text-[13px] text-muted">{pr.status === "draft" ? "Voting not open" : "No vote"}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Vote history" padded={false}>
            {events.isLoading ? (
              <LoadingRows rows={3} />
            ) : events.data?.length ? (
              <ol className="divide-y divide-line">
                {events.data.map((e) => (
                  <li key={e.id} className="px-5 py-3 text-sm">
                    <span className="font-medium">{name(e.founder_id)}</span> <span className="text-muted">voted {e.choice}</span>
                    <span className="block text-[12px] text-subtle">
                      {relative(e.cast_at)} · {dateTime(e.cast_at)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-5 py-4 text-sm text-muted">No votes cast yet. Every vote, including changed votes, is kept here.</p>
            )}
          </Card>
        </div>
      </div>

      <ProposalSheet open={sheet === "revise"} onClose={() => setSheet(null)} revising={pr} onDone={(nid) => { setSheet(null); nav(`/app/proposals/${nid}`); }} />

      <Sheet
        open={sheet === "apply"}
        onClose={() => setSheet(null)}
        title={`Apply ${pr.ref}`}
        description="Applying is a separate, recorded step. It writes exactly what founders approved."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSheet(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={apply.isPending}
              onClick={() => run(apply.mutateAsync({ p_proposal: pr.id }).then(() => setSheet(null)))}
            >
              {needsPayload ? "Apply now" : "Mark as acted on"}
            </Button>
          </>
        }
      >
        {needsPayload ? (
          <>
            <p className="mb-3 text-sm">This will make these changes:</p>
            <ChangeList changes={changes} applied={false} />
          </>
        ) : (
          <p className="text-sm">
            Nothing changes automatically for a {TYPE_LABEL[pr.type]?.toLowerCase() ?? "proposal"} proposal. Applying records that the approved decision has been acted on. Records that need this approval (for example a purchase order) link to the passed proposal directly.
          </p>
        )}
      </Sheet>

      <Sheet
        open={sheet === "withdraw"}
        onClose={() => setSheet(null)}
        title={`Withdraw ${pr.ref}?`}
        description="Withdrawn proposals stay on record but can't be voted on or applied."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSheet(null)}>
              Keep it
            </Button>
            <Button variant="danger" loading={withdraw.isPending} onClick={() => run(withdraw.mutateAsync({ p_proposal: pr.id }).then(() => setSheet(null)))}>
              Withdraw proposal
            </Button>
          </>
        }
      >
        <p className="text-sm">{status === "open" ? "Voting stops now and any votes already cast are kept in the history." : "The draft is closed without a vote."}</p>
      </Sheet>
    </>
  );
}

function StatusExplainer({ pr, eligibleCount, ruleHint, needsPayload }: { pr: Proposal; eligibleCount: number; ruleHint: string; needsPayload: boolean }) {
  const s = pr.effective_status;
  const need = pr.required_approvals ?? 0;
  const ruleLine = pr.rule ? `${pr.rule === "major" ? "Major" : "Ordinary"} decision. Needs ${need} of ${eligibleCount} approvals. Missing votes never count as approval. Expiry is not approval.` : "";
  let lead = "";
  if (s === "draft") lead = `Draft. Nobody can vote until voting is opened. ${ruleHint}`;
  else if (s === "open") {
    const missing = Math.max(0, need - pr.approvals);
    lead = `Voting is open${pr.deadline ? ` until ${dateTime(pr.deadline)}` : ""}. ${pr.approvals} of ${need} approvals so far${missing ? `; ${missing} more needed` : ""}.`;
  } else if (s === "passed")
    lead = pr.applied_at
      ? `Passed with ${pr.approvals} approvals and applied ${date(pr.applied_at)}.`
      : `Passed with ${pr.approvals} approvals. ${needsPayload ? "It has not been applied yet: nothing changes until someone applies it." : "Approved; mark it as acted on when done."}`;
  else if (s === "rejected") lead = `Rejected: not enough founders can still approve for it to reach ${need}.`;
  else if (s === "expired") lead = `Expired: the deadline passed with ${pr.approvals} of ${need} approvals. Expiry is not approval. You can revise it to vote again.`;
  else if (s === "withdrawn") lead = "Withdrawn. It can't be voted on or applied.";
  return (
    <div className="space-y-2 text-[15px]">
      <p>{lead}</p>
      {ruleLine && <p className="text-sm text-muted">{ruleLine}</p>}
    </div>
  );
}

function ChangeList({ changes, applied }: { changes: Change[]; applied: boolean }) {
  if (!changes.length) return <p className="text-sm text-muted">This proposal has no recorded change.</p>;
  return (
    <ul className="space-y-3">
      {changes.map((c, i) => (
        <li key={i} className="text-sm">
          <span className="font-medium">{c.what}</span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-muted">
            {applied ? (
              <>Set to <span className="text-ink">{c.to}</span></>
            ) : (
              <>
                <span>from {c.from}</span>
                <ArrowRight className="size-4" aria-hidden />
                <span className="text-ink">to {c.to}</span>
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
