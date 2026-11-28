import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Check, ExternalLink } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList, useOne } from "@/lib/queries";
import { date, dateTime, label, money, relative } from "@/lib/format";
import { Badge, Button, ButtonLink, Card, Details, EmptyState, ErrorState, LoadingRows, PageHeader, StatusBadge, TextareaField, cx } from "@/components/ui/ui";
import { FormError, Note, PermissionNote } from "@/features/inventory/form-bits";
import { CATEGORIES } from "@/features/products/types";
import { FileRef, useVaultFiles } from "./FileRef";
import { ApproveVersionSheet, DesignFormSheet, LinkProductSheet, MoveStageSheet, RejectVersionSheet, RightsSheet, RightsSummary, VersionSheet } from "./design-sheets";
import {
  CLOSED,
  PIPELINE,
  RIGHTS_LABEL,
  RIGHTS_TONE,
  gateProblems,
  isUrl,
  stageIndex,
  stageLabel,
  useMemberNames,
  type Design,
  type DesignNote,
  type DesignVersion,
  type Stage,
} from "./designs";

interface Job {
  id: string;
  ref: string;
  title: string;
  status: string;
  planned_qty: number;
  good_qty: number | null;
  design_version_id: string;
  created_at: string;
}

const n = (v: unknown) => Number(v ?? 0);

function StageSteps({ stage }: { stage: Stage }) {
  const idx = stageIndex(stage);
  const box = useRef<HTMLDivElement>(null);
  // on narrow screens, keep the current stage in view
  useEffect(() => {
    const el = box.current;
    const cur = el?.querySelectorAll("li")[idx] as HTMLElement | undefined;
    if (el && cur) el.scrollLeft = Math.max(0, cur.offsetLeft - el.offsetLeft - 48);
  }, [idx]);
  return (
    <div ref={box} className="-mx-1 overflow-x-auto px-1 pb-1" tabIndex={0} role="region" aria-label="Design stages">
      <ol className="flex min-w-max items-center gap-2">
        {PIPELINE.map((s, i) => {
          const done = i < idx || (stage === "launched" && i === idx);
          const current = i === idx && stage !== "launched";
          return (
            <li key={s.key} className="relative flex items-center gap-2" aria-current={current ? "step" : undefined}>
              <span
                className={cx(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold",
                  done ? "border-obsidian bg-obsidian text-ivory" : current ? "border-obsidian text-ink ring-2 ring-ink/15" : "border-line-strong text-subtle",
                )}
              >
                {done ? <Check className="size-4" aria-hidden /> : i + 1}
              </span>
              <span className={cx("text-[13px] leading-tight whitespace-nowrap", current || done ? "font-medium text-ink" : "text-muted")}>
                {s.label}
                <span className="sr-only">{done ? " (done)" : current ? " (current stage)" : " (to do)"}</span>
              </span>
              {i < PIPELINE.length - 1 && <span className="h-px w-4 bg-line-strong" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const NEXT_HINT: Partial<Record<Stage, string>> = {
  idea: "Next: research the idea (audience, references, similar products).",
  researching: "Next: start designing and add artwork versions.",
  designing: "Next: request a sample print of the latest version.",
  sample_requested: "Next: review the sample when it arrives and record test results on the version.",
  sample_review: "Next: approve the artwork version (needs the rights check clear), then move to approved.",
  approved: "Next: link the sellable product, then move to ready to launch.",
  ready_to_launch: "Next: set the linked product to active, then launch.",
  launched: "Results below come from dispatched orders of the linked product.",
};

function NotesThread({ design, canAdd }: { design: Design; canAdd: boolean }) {
  const notes = useList<DesignNote>("design_notes", { filters: [["design_id", "eq", design.id]], order: [{ column: "created_at" }] });
  const name = useMemberNames();
  const add = useCommand<{ p_design: string; p_body: string }>("add_design_note", { success: "Note added" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, reset, formState } = useForm<{ body: string }>({ defaultValues: { body: "" } });
  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await add.mutateAsync({ p_design: design.id, p_body: f.body.trim() });
      reset({ body: "" });
    } catch (x) {
      setErr(x);
    }
  });
  return (
    <Card title="Review notes">
      {notes.isLoading ? (
        <LoadingRows rows={2} />
      ) : notes.error ? (
        <ErrorState error={notes.error} retry={() => void notes.refetch()} />
      ) : (notes.data ?? []).length ? (
        <ol className="space-y-4">
          {(notes.data ?? []).map((x) => (
            <li key={x.id} className="text-sm">
              <p className="text-[13px] text-muted">
                <span className="font-medium text-ink">{name(x.author)}</span> · <time dateTime={x.created_at} title={dateTime(x.created_at)}>{relative(x.created_at)}</time>
              </p>
              <p className="mt-0.5 whitespace-pre-line break-words">{x.body}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">No notes yet. Feedback from founders, customers and sample reviews goes here.</p>
      )}
      {canAdd ? (
        <form onSubmit={submit} className="mt-5 space-y-3 border-t border-line pt-4" noValidate>
          <TextareaField label="Add a note" error={formState.errors.body?.message} {...register("body", { validate: (v) => v.trim().length > 0 || "Write something first." })} />
          <FormError error={err} />
          <div className="flex justify-end">
            <Button type="submit" loading={add.isPending}>
              Add note
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4">
          <PermissionNote>Adding notes needs operations permission.</PermissionNote>
        </div>
      )}
    </Card>
  );
}

type SheetName = "edit" | "rights" | "version" | "product" | null;

export default function DesignDetailPage() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const canEdit = can("catalog.manage");
  const q = useOne<Design>("v_designs", id);
  const versions = useList<DesignVersion>("design_versions", { filters: [["design_id", "eq", id]], order: [{ column: "version_no", ascending: false }] }, { enabled: Boolean(id) });
  const versionIds = (versions.data ?? []).map((v) => v.id);
  const jobs = useList<Job>(
    "v_production_jobs",
    { filters: [["design_version_id", "in", versionIds]], order: [{ column: "created_at", ascending: false }], columns: "id,ref,title,status,planned_qty,good_qty,design_version_id,created_at" },
    { enabled: versionIds.length > 0 },
  );
  const files = useVaultFiles((versions.data ?? []).flatMap((v) => [v.artwork_ref, v.mockup_ref]));
  const name = useMemberNames();
  const [sheet, setSheet] = useState<SheetName>(null);
  const [moveTo, setMoveTo] = useState<Stage | null>(null);
  const [editVersion, setEditVersion] = useState<DesignVersion | null>(null);
  const [approving, setApproving] = useState<DesignVersion | null>(null);
  const [rejecting, setRejecting] = useState<DesignVersion | null>(null);
  const close = () => setSheet(null);

  if (q.isLoading) return <LoadingRows rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  if (!d) {
    return (
      <>
        <PageHeader title="Design not found" back="/app/designs" />
        <Card>
          <EmptyState title="This design doesn't exist" body="It may be in another business, or the link is wrong." action={<ButtonLink to="/app/designs">All designs</ButtonLink>} />
        </Card>
      </>
    );
  }

  const isClosed = CLOSED.includes(d.stage);
  const idx = stageIndex(d.stage);
  const next = !isClosed && idx >= 0 && idx < PIPELINE.length - 1 ? PIPELINE[idx + 1].key : null;
  const prev = !isClosed && idx > 0 ? PIPELINE[idx - 1].key : null;
  const vs = versions.data ?? [];
  const approved = vs.find((v) => v.status === "approved");
  const nextProblems = next ? gateProblems(d, next, Boolean(approved)) : [];
  const versionNo = new Map(vs.map((v) => [v.id, v.version_no]));
  const launched = d.stage === "launched" || (d.stage === "archived" && n(d.units_sold) > 0);
  const revenue = n(d.revenue_paise);
  const gross = revenue - n(d.cost_paise);
  const links = d.inspiration_links ?? [];
  const category = CATEGORIES.find(([v]) => v === d.category)?.[1] ?? label(d.category);

  return (
    <>
      <PageHeader
        back="/app/designs"
        title={d.title}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="tabular">{d.code}</span>
            <Badge tone={isClosed ? "neutral" : d.stage === "launched" ? "good" : "info"}>{stageLabel(d.stage)}</Badge>
            <Badge tone={RIGHTS_TONE[d.rights_status]}>{RIGHTS_LABEL[d.rights_status]}</Badge>
          </span>
        }
        actions={
          canEdit ? (
            <>
              {next && (
                <Button variant="primary" onClick={() => setMoveTo(next)}>
                  Move to {stageLabel(next).toLowerCase()}
                </Button>
              )}
              {prev && <Button onClick={() => setMoveTo(prev)}>Back to {stageLabel(prev).toLowerCase()}</Button>}
              {!isClosed && <Button onClick={() => setSheet("edit")}>Edit details</Button>}
            </>
          ) : undefined
        }
      />
      {!canEdit && (
        <div className="-mt-3 mb-5">
          <PermissionNote>You can view this design and add review notes. Changing it needs catalogue permission.</PermissionNote>
        </div>
      )}

      <div className="space-y-6">
        <Card>
          {isClosed ? (
            <Note tone="warn">This design is {stageLabel(d.stage).toLowerCase()}. It stays in history; start a new design to restart the idea. The reason is in the review notes.</Note>
          ) : (
            <>
              <StageSteps stage={d.stage} />
              <p className="mt-4 text-sm text-muted">
                Stage {idx + 1} of {PIPELINE.length}: <span className="font-medium text-ink">{stageLabel(d.stage)}</span>. {NEXT_HINT[d.stage]}
              </p>
              {next && nextProblems.length > 0 && (
                <div className="mt-3">
                  <Note tone="warn">
                    <p className="font-medium">To move to {stageLabel(next).toLowerCase()}:</p>
                    <ul className="mt-1 list-disc pl-4">
                      {nextProblems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </Note>
                </div>
              )}
              {canEdit && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  <span className="mr-1 self-center text-[13px] text-muted">Close this design:</span>
                  {d.stage === "launched" ? (
                    <Button size="sm" variant="danger" onClick={() => setMoveTo("archived")}>
                      Archive
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="danger" onClick={() => setMoveTo("rejected")}>
                        Reject
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => setMoveTo("cancelled")}>
                        Cancel
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => setMoveTo("archived")}>
                        Archive early
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="Originality and rights"
            actions={
              canEdit ? (
                <Button size="sm" onClick={() => setSheet("rights")}>
                  Change
                </Button>
              ) : undefined
            }
          >
            <RightsSummary design={d} name={name} />
            <p className="mt-4 text-[13px] text-muted">Clear means no unauthorised copyrighted artwork, logos or characters. Artwork can't be approved until this is clear.</p>
          </Card>

          <Card
            title="Linked product"
            actions={
              canEdit ? (
                <Button size="sm" onClick={() => setSheet("product")}>
                  {d.product_id ? "Change" : "Link product"}
                </Button>
              ) : undefined
            }
          >
            {d.product_id ? (
              <div className="space-y-3">
                <p className="flex flex-wrap items-center gap-2">
                  <Link to={`/app/products/${d.product_id}`} className="font-medium underline hover:text-ink">
                    {d.product_title}
                  </Link>
                  <StatusBadge status={d.product_status} />
                </p>
                {d.product_status !== "active" && <p className="text-[13px] text-muted">The product must be active before launch.</p>}
                <ButtonLink size="sm" to={`/app/costing?product=${d.product_id}&design=${d.id}`}>
                  Plan costs
                </ButtonLink>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted">No product linked yet. Link the sellable product before moving to ready to launch.</p>
                <ButtonLink size="sm" to={`/app/costing?design=${d.id}`}>
                  Plan costs
                </ButtonLink>
              </div>
            )}
          </Card>
        </div>

        <Card
          title="Artwork versions"
          actions={
            canEdit && !isClosed ? (
              <Button size="sm" onClick={() => setSheet("version")}>
                Add version
              </Button>
            ) : undefined
          }
          padded={false}
        >
          <p className="border-b border-line px-5 py-3 text-[13px] text-muted">Approved files are frozen and can't be replaced. To change approved artwork, add a new version and approve it; the old one becomes superseded.</p>
          {versions.isLoading ? (
            <LoadingRows rows={2} />
          ) : versions.error ? (
            <ErrorState error={versions.error} retry={() => void versions.refetch()} />
          ) : !vs.length ? (
            <EmptyState title="No artwork yet" body="Add the first version: upload the print file or paste a link to it." />
          ) : (
            <ul className="divide-y divide-line">
              {vs.map((v) => (
                <li key={v.id} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold tabular">v{v.version_no}</span>
                    <StatusBadge status={v.status} />
                    <span className="text-[13px] text-muted">
                      added {date(v.created_at)}
                      {v.approved_at ? ` · approved ${date(v.approved_at)} by ${name(v.approved_by)}` : ""}
                    </span>
                  </div>
                  <Details
                    items={[
                      ["Artwork", <FileRef value={v.artwork_ref} files={files} />],
                      ["Mockup", <FileRef value={v.mockup_ref} files={files} />],
                      ...(v.notes ? ([["Notes", <span className="whitespace-pre-line">{v.notes}</span>]] as [string, ReactNode][]) : []),
                      ...(v.test_result ? ([["Test result", <span className="whitespace-pre-line">{v.test_result}</span>]] as [string, ReactNode][]) : []),
                    ]}
                  />
                  {canEdit && v.status === "draft" && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" onClick={() => setApproving(v)}>
                        Approve
                      </Button>
                      <Button size="sm" onClick={() => setEditVersion(v)}>
                        Edit draft
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => setRejecting(v)}>
                        Reject
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Print runs" padded={false}>
          {!approved && !(jobs.data ?? []).length ? (
            <p className="px-5 py-4 text-sm text-muted">Print runs can only use an approved artwork version. Once a version is approved, choose it when you start a print run in Production.</p>
          ) : jobs.isLoading ? (
            <LoadingRows rows={2} />
          ) : jobs.error ? (
            <ErrorState error={jobs.error} retry={() => void jobs.refetch()} />
          ) : !(jobs.data ?? []).length ? (
            <EmptyState title="No print runs use this design yet" body={approved ? `Start one in Production and pick ${d.code} v${approved.version_no}.` : undefined} action={<ButtonLink size="sm" to="/app/production">Production</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-line">
              {(jobs.data ?? []).map((j) => (
                <li key={j.id}>
                  <Link to={`/app/production/${j.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-ivory/60">
                    <span className="min-w-0">
                      <span className="font-medium tabular">{j.ref}</span> · {j.title}
                      <span className="block text-[13px] text-muted">
                        v{versionNo.get(j.design_version_id) ?? "?"} · {n(j.planned_qty)} planned{j.good_qty !== null ? ` · ${n(j.good_qty)} good` : ""} · {date(j.created_at)}
                      </span>
                    </span>
                    <StatusBadge status={j.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {launched && (
          <Card title="After launch">
            <Details
              items={[
                ["Units sold", <span className="tabular">{n(d.units_sold)}</span>],
                ["Revenue", <span className="tabular">{money(revenue)}</span>],
                ["Cost of goods", <span className="tabular">{money(d.cost_paise)}</span>],
                ["Gross margin", <span className="tabular">{money(gross)}{revenue > 0 ? ` (${((gross / revenue) * 100).toFixed(1)}%)` : ""}</span>],
                ["Units returned", <span className="tabular">{n(d.units_returned)}{n(d.units_sold) > 0 ? ` (${((n(d.units_returned) / n(d.units_sold)) * 100).toFixed(1)}%)` : ""}</span>],
              ]}
            />
            <p className="mt-4 text-[13px] text-muted">From dispatched order lines of {d.product_title ?? "the linked product"} (cancelled orders excluded). Revenue is before discounts and shipping; see Reports for posted results.</p>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="Brief"
            actions={
              canEdit && !isClosed ? (
                <Button size="sm" onClick={() => setSheet("edit")}>
                  Edit
                </Button>
              ) : undefined
            }
          >
            <Details
              items={[
                ["Category", category],
                ["Owner", d.owner_name ?? "No owner"],
                ["Proposed launch", date(d.proposed_launch)],
                ["Target audience", d.target_audience || "—"],
                ["Notes", d.notes ? <span className="whitespace-pre-line">{d.notes}</span> : "—"],
                ["Created", date(d.created_at)],
              ]}
            />
            <div className="mt-4">
              <p className="text-[13px] text-muted">Inspiration</p>
              {links.length ? (
                <ul className="mt-1 space-y-1 text-sm">
                  {links.map((l, i) => (
                    <li key={i} className="min-w-0">
                      {isUrl(l) ? (
                        <a href={l} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 underline hover:text-ink">
                          <span className="truncate">{l.replace(/^https?:\/\//, "")}</span>
                          <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      ) : (
                        <span className="break-words">{l}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-0.5 text-[15px]">—</p>
              )}
            </div>
          </Card>
          <NotesThread design={d} canAdd={can("operations")} />
        </div>
      </div>

      {canEdit && (
        <>
          <DesignFormSheet open={sheet === "edit"} onClose={close} design={d} />
          <RightsSheet open={sheet === "rights"} onClose={close} design={d} />
          <VersionSheet open={sheet === "version"} onClose={close} design={d} />
          <VersionSheet open={Boolean(editVersion)} onClose={() => setEditVersion(null)} design={d} version={editVersion ?? undefined} />
          <LinkProductSheet open={sheet === "product"} onClose={close} design={d} />
          <MoveStageSheet design={d} target={moveTo} hasApproved={Boolean(approved)} onClose={() => setMoveTo(null)} />
          <ApproveVersionSheet design={d} version={approving} previous={approved} onClose={() => setApproving(null)} />
          <RejectVersionSheet version={rejecting} onClose={() => setRejecting(null)} />
        </>
      )}
    </>
  );
}
