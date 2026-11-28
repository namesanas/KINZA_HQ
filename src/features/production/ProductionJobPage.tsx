import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Check } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList, useOne } from "@/lib/queries";
import { dateTime, label, money } from "@/lib/format";
import { Badge, Button, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge, cx } from "@/components/ui/ui";
import { Note, PermissionNote } from "@/features/inventory/form-bits";
import { n, useStockItems } from "@/features/inventory/stock";
import { ReasonSheet } from "@/features/purchasing/sheets";
import { CompleteSheet, CostSheet, IssueSheet } from "./job-sheets";
import { QC_CHECKS, methodLabel, type Job } from "./jobs";

interface Cost {
  id: string;
  description: string;
  amount_paise: number;
  bill_id: string | null;
  created_at: string;
}
interface Movement {
  id: number;
  item_id: string;
  sku: string;
  state: string;
  qty: number;
  value_paise: number;
  movement_type: string;
}

const STEPS = [
  { key: "draft", label: "Draft" },
  { key: "materials_issued", label: "Materials issued" },
  { key: "completed", label: "Completed" },
];

function Steps({ status }: { status: Job["status"] }) {
  if (status === "cancelled") return <Note tone="warn">This print run was cancelled before any materials were issued.</Note>;
  const idx = status === "draft" ? 0 : status === "completed" ? 2 : 1;
  return (
    <ol className="flex items-center gap-2" aria-label="Progress">
      {STEPS.map((s, i) => {
        const done = i < idx || status === "completed";
        const current = i === idx && status !== "completed";
        return (
          <li key={s.key} className="flex min-w-0 flex-1 items-center gap-2" aria-current={current ? "step" : undefined}>
            <span
              className={cx(
                "flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold",
                done ? "border-obsidian bg-obsidian text-ivory" : current ? "border-obsidian text-ink" : "border-line-strong text-subtle",
              )}
            >
              {done ? <Check className="size-4" aria-hidden /> : i + 1}
            </span>
            <span className={cx("text-[13px] leading-tight", current || done ? "font-medium text-ink" : "text-muted")}>
              {s.label}
              <span className="sr-only">{done ? " (done)" : current ? " (current step)" : " (to do)"}</span>
            </span>
            {i < STEPS.length - 1 && <span className="hidden h-px min-w-3 flex-1 bg-line-strong sm:block" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

type SheetName = "issue" | "cost" | "complete" | "cancel" | null;

export default function ProductionJobPage() {
  const { id } = useParams();
  const { can } = useSession();
  const q = useOne<Job>("v_production_jobs", id);
  const costs = useList<Cost>("production_costs", { filters: [["job_id", "eq", id ?? ""]], order: [{ column: "created_at" }] }, { enabled: Boolean(id) });
  const moves = useList<Movement>("v_stock_movements", { filters: [["source_type", "eq", "production_job"], ["source_id", "eq", id ?? ""]] }, { enabled: Boolean(id) });
  // v_production_jobs predates design_version_id (its j.* was expanded at creation), so read the column from the table.
  const link = useOne<{ id: string; design_version_id: string | null }>("production_jobs", id);
  const dvId = q.data?.design_version_id ?? link.data?.design_version_id ?? undefined;
  const version = useOne<{ id: string; design_id: string; version_no: number; status: string }>("design_versions", dvId);
  const design = useOne<{ id: string; code: string; title: string }>("designs", version.data?.design_id);
  useStockItems(); // warm the cache for the sheets
  const cancel = useCommand("cancel_production_job", { success: "Print run cancelled" });
  const [sheet, setSheet] = useState<SheetName>(null);
  const close = () => setSheet(null);

  if (q.isLoading) return <LoadingRows rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const j = q.data;
  if (!j) return <EmptyState title="Print run not found" body="It may have been removed, or the link is wrong." />;

  const canOps = can("operations");
  const canPost = can("finance.post");
  const open = j.status === "draft" || j.status === "materials_issued" || j.status === "qc";
  const inputs = j.inputs ?? [];
  const finishedIn = (moves.data ?? []).filter((m) => m.item_id === j.output_item_id && m.state === "stock" && m.movement_type === "production_receipt" && n(m.qty) > 0);
  const finishedQty = finishedIn.reduce((s, m) => s + n(m.qty), 0);
  const finishedValue = finishedIn.reduce((s, m) => s + n(m.value_paise), 0);
  const returnedValue = (moves.data ?? [])
    .filter((m) => m.item_id !== j.output_item_id && m.state === "stock" && m.movement_type === "production_receipt" && n(m.qty) > 0)
    .reduce((s, m) => s + n(m.value_paise), 0);
  const runCost = n(j.materials_value_paise) - returnedValue + n(j.extra_costs_paise);
  const qc = j.qc_checklist && Object.keys(j.qc_checklist).length ? j.qc_checklist : null;

  return (
    <>
      <PageHeader
        back="/app/production"
        title={j.title}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="tabular">{j.ref}</span> <StatusBadge status={j.status} />
          </span>
        }
        actions={
          canOps || canPost ? (
            <>
              {canOps && j.status === "draft" && (
                <Button variant="primary" onClick={() => setSheet("issue")}>
                  Issue materials
                </Button>
              )}
              {canOps && (j.status === "materials_issued" || j.status === "qc") && (
                <Button variant="primary" onClick={() => setSheet("complete")}>
                  Complete with QC
                </Button>
              )}
              {canOps && (j.status === "materials_issued" || j.status === "qc") && <Button onClick={() => setSheet("issue")}>Issue more</Button>}
              {canPost && open && <Button onClick={() => setSheet("cost")}>Add printing cost</Button>}
              {canOps && j.status === "draft" && (
                <Button variant="danger" onClick={() => setSheet("cancel")}>
                  Cancel run
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {open && !canPost && (
        <div className="-mt-3 mb-4">
          <PermissionNote>Only founders with finance permission can add printing costs.</PermissionNote>
        </div>
      )}

      <div className="space-y-6">
        <Card>
          <Steps status={j.status} />
          {j.status === "draft" && <p className="mt-4 text-sm text-muted">Next: issue the blanks and packaging you're sending to print.</p>}
          {(j.status === "materials_issued" || j.status === "qc") && <p className="mt-4 text-sm text-muted">Next: when the pieces are back, check them and complete the run. Add printing costs before completing so they're included in the unit cost.</p>}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Run">
            <Details
              items={[
                ["Output", <Link to={`/app/inventory/${j.output_item_id}`} className="underline hover:text-ink">{`${j.output_sku} · ${j.output_name}`}</Link>],
                ["Planned", <span className="tabular">{n(j.planned_qty)} pieces</span>],
                ["Method", methodLabel(j.method)],
                ["Vendor", j.vendor_name ?? "In-house"],
                ["Work in progress at", j.wip_location_name],
                ["Owner", j.owner_name ?? "—"],
                ...(dvId
                  ? ([
                      [
                        "Artwork",
                        version.data && design.data ? (
                          <Link to={`/app/designs/${design.data.id}`} className="underline hover:text-ink">{`${design.data.code} · ${design.data.title} · version ${version.data.version_no}`}</Link>
                        ) : version.error || design.error ? (
                          "Couldn't load the linked artwork"
                        ) : (
                          "Loading…"
                        ),
                      ],
                    ] as [string, React.ReactNode][])
                  : []),
                ["Design reference", j.design_ref || "—"],
                ["Started", dateTime(j.created_at)],
                ...(j.notes ? ([["Notes", <span className="whitespace-pre-line">{j.notes}</span>]] as [string, React.ReactNode][]) : []),
              ]}
            />
          </Card>

          <Card title="Cost">
            <Details
              items={[
                ["Materials issued", <span className="tabular">{money(j.materials_value_paise)}</span>],
                ["Printing and other costs", <span className="tabular">{money(j.extra_costs_paise)}</span>],
                ...(returnedValue > 0 ? ([["Unused materials returned", <span className="tabular">−{money(returnedValue)}</span>]] as [string, React.ReactNode][]) : []),
                ["Run cost", <strong className="tabular">{money(runCost)}</strong>],
              ]}
            />
            {(costs.data ?? []).length > 0 && (
              <ul className="mt-4 divide-y divide-line rounded-lg border border-line text-sm">
                {(costs.data ?? []).map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>
                      {c.description} <span className="text-muted">· {dateTime(c.created_at)}</span>
                    </span>
                    <span className="inline-flex items-center gap-2 tabular">
                      {money(c.amount_paise)} <Badge tone={c.bill_id ? "warn" : "good"}>{c.bill_id ? "Supplier bill" : "Paid"}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Materials" padded={false}>
          {inputs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[13px] text-muted">
                    <th scope="col" className="px-4 py-2.5 font-medium">Item</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Issued</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Returned</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Used</th>
                  </tr>
                </thead>
                <tbody>
                  {inputs.map((i) => (
                    <tr key={i.stock_item_id} className="border-b border-line last:border-0">
                      <td className="px-4 py-3">
                        <Link to={`/app/inventory/${i.stock_item_id}`} className="hover:underline">
                          {i.sku}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-right tabular">{n(i.issued)}</td>
                      <td className="px-4 py-3 text-right tabular">{n(i.returned)}</td>
                      <td className="px-4 py-3 text-right tabular">{j.status === "completed" ? n(i.consumed) : <span className="text-muted">at completion</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No materials issued yet" body={j.status === "draft" ? "Issue blanks and packaging to start the run." : undefined} />
          )}
        </Card>

        {j.status === "completed" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Output">
              <Details
                items={[
                  ["Good pieces", <span className="tabular">{n(j.good_qty)} into stock</span>],
                  ["Rejected", <span className="tabular">{n(j.rejected_qty)} to quarantine</span>],
                  ["Finished value", <span className="tabular">{money(finishedValue)}</span>],
                  ["Unit cost", <strong className="tabular">{finishedQty > 0 ? money(Math.round(finishedValue / finishedQty)) : "—"}</strong>],
                  ["Completed", dateTime(j.completed_at)],
                  ...(j.completion_note ? ([["Note", j.completion_note]] as [string, React.ReactNode][]) : []),
                ]}
              />
              {n(j.rejected_qty) > 0 && (
                <p className="mt-4 text-[13px] text-muted">
                  Rejected pieces are in quarantine for {j.output_sku}.{" "}
                  <Link to={`/app/inventory/${j.output_item_id}`} className="underline">
                    Release or write them off
                  </Link>
                  .
                </p>
              )}
            </Card>
            <Card title="QC checklist">
              {qc ? (
                <ul className="space-y-2 text-sm">
                  {Object.entries(qc).map(([k, val]) => {
                    const known = QC_CHECKS.find((c) => c.key === k);
                    const text = known?.label ?? (k === "defects" ? "Defects" : label(k));
                    return (
                      <li key={k} className="flex items-start gap-2">
                        {typeof val === "boolean" ? (
                          <Badge tone={val ? "good" : "warn"}>{val ? "Yes" : "No"}</Badge>
                        ) : null}
                        <span>
                          {text}
                          {typeof val !== "boolean" && <span className="block text-muted">{String(val)}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">No checklist was recorded.</p>
              )}
            </Card>
          </div>
        )}
      </div>

      <IssueSheet job={j} open={sheet === "issue"} onClose={close} />
      <CostSheet job={j} open={sheet === "cost"} onClose={close} />
      <CompleteSheet job={j} open={sheet === "complete"} onClose={close} />
      <ReasonSheet
        open={sheet === "cancel"}
        onClose={close}
        title={`Cancel ${j.ref}?`}
        description="Only drafts can be cancelled; nothing has moved yet."
        confirm="Cancel run"
        pending={cancel.isPending}
        onConfirm={(reason) => cancel.mutateAsync({ p_job: j.id, p_reason: reason })}
      />
    </>
  );
}
