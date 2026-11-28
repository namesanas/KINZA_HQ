import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Pencil, Plus } from "lucide-react";
import { useCommand, useList, useOne } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, label, relative, todayIST } from "@/lib/format";
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorState, Field, LoadingRows, PageHeader, Select, SelectField, StatusBadge, Textarea, TextField, cx } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import type { Founder, Member, Proposal } from "@/features/proposals/model";
import { BOARD_STATUSES, isOverdue } from "@/features/tasks/model";
import { LinkedFiles, PRIVACY_NOTE } from "@/features/documents/vault";
import { actionItemFilters, isOpenTask, type ActionItem, type Decision, type Meeting } from "./model";

const NO_OPS = "Only founders with the operations permission can change meetings.";

export default function MeetingDetailPage() {
  const { id } = useParams();
  const { can } = useSession();
  const canEdit = can("operations");
  const q = useOne<Meeting>("meetings", id);
  const founders = useList<Founder>("founders", { order: [{ column: "created_at" }] });
  const [editing, setEditing] = useState(false);
  const m = q.data;

  if (q.isLoading) return <LoadingRows />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!m || !id)
    return (
      <>
        <PageHeader title="Meeting not found" back="/app/meetings" />
        <EmptyState title="That meeting could not be found" body="The link may be wrong." action={<ButtonLink to="/app/meetings">All meetings</ButtonLink>} />
      </>
    );

  const names = m.attendees.map((a) => founders.data?.find((f) => f.id === a)?.full_name ?? "Former founder");

  return (
    <>
      <PageHeader
        title={m.title}
        back="/app/meetings"
        subtitle={`${date(m.meeting_date)} · ${names.length ? names.join(", ") : "No attendees listed"}`}
        actions={
          canEdit ? (
            <Button icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(true)}>
              Edit details
            </Button>
          ) : undefined
        }
      />
      {!canEdit && <p className="-mt-3 mb-4 text-[13px] text-muted">{NO_OPS}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-4">
          <NotesCard meeting={m} canEdit={canEdit} />
          <DecisionsCard meetingId={m.id} canEdit={canEdit} />
        </div>
        <div className="min-w-0 space-y-4">
          <ActionItemsCard meetingId={m.id} founders={founders.data ?? []} canEdit={canEdit} />
          <Card title="Attachments">
            <LinkedFiles
              linkedType="meeting"
              linkedId={m.id}
              category="minutes"
              attachLabel="Attach minutes or a file"
              titleFor={(f) => `${m.title} · ${f.name}`}
              emptyText="No files yet. Attach minutes, slides or photos of the whiteboard."
            />
            <p className="mt-3 text-[12px] text-subtle">{PRIVACY_NOTE}</p>
          </Card>
        </div>
      </div>
      <EditMeetingSheet open={editing} meeting={m} founders={founders.data ?? []} onClose={() => setEditing(false)} />
    </>
  );
}

// ── Agenda & notes ──────────────────────────────────────────────────────────
type Draft = { agenda: string; notes: string };

function NotesCard({ meeting: m, canEdit }: { meeting: Meeting; canEdit: boolean }) {
  const save = useCommand<{ p: Record<string, unknown> }>("save_meeting", { success: "Notes saved" });
  const base = useRef<Draft>({ agenda: m.agenda, notes: m.notes });
  const [draft, setDraft] = useState<Draft>({ agenda: m.agenda, notes: m.notes });
  const dirty = draft.agenda !== base.current.agenda || draft.notes !== base.current.notes;

  // When the saved meeting changes (our save, or another founder's), adopt it unless there are unsaved edits.
  useEffect(() => {
    const server = { agenda: m.agenda, notes: m.notes };
    setDraft((d) => (d.agenda === base.current.agenda && d.notes === base.current.notes ? server : d));
    base.current = server;
  }, [m.id, m.updated_at, m.agenda, m.notes]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("You have unsaved notes. Leave without saving?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const submit = async () => {
    try {
      await save.mutateAsync({ p: { id: m.id, agenda: draft.agenda, notes: draft.notes } });
      base.current = { ...draft };
      setDraft({ ...draft });
    } catch {
      /* toast shown */
    }
  };

  return (
    <Card
      title="Agenda and notes"
      actions={
        <span className={cx("self-center text-[13px]", dirty ? "font-medium text-warn" : "text-muted")} role="status" aria-live="polite">
          {dirty ? "Unsaved changes" : `Saved ${relative(m.updated_at)}`}
        </span>
      }
    >
      <div className="space-y-4">
        <Field label="Agenda" htmlFor="m-agenda">
          <Textarea id="m-agenda" value={draft.agenda} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, agenda: e.target.value })} placeholder="What's on the table" />
        </Field>
        <Field label="Notes" htmlFor="m-notes">
          <Textarea id="m-notes" value={draft.notes} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} className="min-h-[180px]" placeholder="What was discussed" />
        </Field>
        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2">
            {dirty && (
              <Button variant="ghost" onClick={() => setDraft({ ...base.current })}>
                Discard changes
              </Button>
            )}
            <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => void submit()}>
              Save notes
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

// ── Decisions ───────────────────────────────────────────────────────────────
function DecisionsCard({ meetingId, canEdit }: { meetingId: string; canEdit: boolean }) {
  const q = useList<Decision>("meeting_decisions", { filters: [["meeting_id", "eq", meetingId]], order: [{ column: "created_at" }] });
  const proposals = useList<Proposal>("v_proposals", { order: [{ column: "created_at", ascending: false }], limit: 100 });
  const members = useList<Member>("v_members");
  const add = useCommand<{ p_meeting: string; p_body: string; p_proposal: string | null }>("add_meeting_decision", { success: "Decision recorded" });
  const [body, setBody] = useState("");
  const [proposal, setProposal] = useState("");
  const [error, setError] = useState<string | null>(null);

  const who = (uid: string | null) => {
    const mm = members.data?.find((x) => x.user_id === uid);
    return mm?.full_name ?? mm?.display_name ?? "A founder";
  };
  const propById = useMemo(() => new Map((proposals.data ?? []).map((p) => [p.id, p])), [proposals.data]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return setError("Write down what was decided.");
    add.mutate(
      { p_meeting: meetingId, p_body: body.trim(), p_proposal: proposal || null },
      {
        onSuccess: () => {
          setBody("");
          setProposal("");
          setError(null);
        },
      },
    );
  };

  return (
    <Card title="Decisions">
      <p className="mb-4 text-[13px] text-muted">
        Decisions are a permanent record: once recorded they can't be edited or deleted. Anything formal (spending above the limit, ownership, policy or
        hiring) needs a founder proposal and vote;{" "}
        <Link to="/app/proposals?action=new" className="text-info underline">
          create a proposal
        </Link>{" "}
        and link it here.
      </p>
      {q.isLoading ? (
        <LoadingRows rows={2} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : q.data?.length ? (
        <ol className="space-y-3">
          {q.data.map((d, i) => {
            const p = d.proposal_id ? propById.get(d.proposal_id) : undefined;
            return (
              <li key={d.id} className="rounded-lg border border-line px-3 py-2.5">
                <p className="whitespace-pre-wrap text-[15px]">
                  <span className="mr-2 text-muted tabular">{i + 1}.</span>
                  {d.body}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                  <span title={dateTime(d.created_at)}>
                    Recorded by {who(d.created_by)} {relative(d.created_at)}
                  </span>
                  {d.proposal_id && (
                    <Link to={`/app/proposals/${d.proposal_id}`} className="inline-flex items-center gap-1 text-info underline">
                      Proposal {p ? `${p.ref} · ${p.title}` : ""}
                      {p && <StatusBadge status={p.status} />}
                    </Link>
                  )}
                </p>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-muted">No decisions recorded yet.</p>
      )}
      {canEdit && (
        <form onSubmit={submit} className="mt-4 space-y-3 border-t border-line pt-4" noValidate>
          <Field label="New decision" htmlFor="new-decision" error={error ?? undefined}>
            <Textarea id="new-decision" value={body} onChange={(e) => setBody(e.target.value)} placeholder="e.g. Launch Drop 01 on Instagram first" aria-invalid={Boolean(error)} />
          </Field>
          <SelectField label="Linked proposal" optional value={proposal} onChange={(e) => setProposal(e.target.value)} hint={proposals.data && !proposals.data.length ? "No proposals yet." : undefined}>
            <option value="">None</option>
            {proposals.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ref} · {p.title} ({label(p.status)})
              </option>
            ))}
          </SelectField>
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" loading={add.isPending}>
              Record decision (permanent)
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ── Action items ────────────────────────────────────────────────────────────
const STATUSES = [...BOARD_STATUSES, "cancelled"];

function ActionItemsCard({ meetingId, founders, canEdit }: { meetingId: string; founders: Founder[]; canEdit: boolean }) {
  const q = useList<ActionItem>("v_tasks", { filters: actionItemFilters(meetingId), order: [{ column: "created_at" }] });
  const status = useCommand<{ p: Record<string, unknown> }>("save_task", { success: "Status updated" });
  const add = useCommand<{ p: Record<string, unknown> }, string>("save_task", { success: "Action item added" });
  const { membership } = useSession();
  const { register, handleSubmit, reset, formState } = useForm<{ title: string; owner: string; due: string }>({
    defaultValues: { title: "", owner: membership?.founder_id ?? "", due: "" },
  });
  const rows = q.data ?? [];
  const open = rows.filter(isOpenTask).length;

  const submit = handleSubmit(async (v) => {
    try {
      await add.mutateAsync({ p: { title: v.title.trim(), owner_founder_id: v.owner || null, due_date: v.due || null, entity_type: "meeting", entity_id: meetingId } });
      reset({ title: "", owner: v.owner, due: "" });
    } catch {
      /* toast shown */
    }
  });

  return (
    <Card title="Action items" actions={q.data ? <Badge tone={open ? "warn" : "neutral"}>{open} open</Badge> : undefined}>
      {q.isLoading ? (
        <LoadingRows rows={2} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((t) => {
            const overdue = isOverdue(t);
            return (
              <li key={t.id} className="flex flex-col gap-2 py-2.5 first:pt-0">
                <div className="min-w-0">
                  <Link to={`/app/tasks?id=${t.id}`} className="text-[15px] font-medium hover:underline">
                    {t.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-muted">
                    <span>{t.owner_name ?? "Unassigned"}</span>
                    {t.due_date && <span className={overdue ? "font-medium text-bad" : undefined}>{overdue ? `Overdue · was due ${date(t.due_date)}` : `Due ${date(t.due_date)}`}</span>}
                  </p>
                </div>
                {canEdit ? (
                  <Select aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => status.mutate({ p: { id: t.id, status: e.target.value } })} className="h-10">
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {label(s)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <StatusBadge status={t.status} />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">No action items yet.</p>
      )}
      {canEdit && (
        <form onSubmit={submit} className="mt-4 space-y-3 border-t border-line pt-4" noValidate>
          <TextField label="New action item" placeholder="e.g. Draft launch caption" {...register("title", { validate: (s) => s.trim().length > 0 || "Say what needs doing." })} error={formState.errors.title?.message} />
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Owner" {...register("owner")}>
              <option value="">Unassigned</option>
              {founders
                .filter((f) => f.status === "active")
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name}
                  </option>
                ))}
            </SelectField>
            <TextField label="Due" optional type="date" min={todayIST()} {...register("due")} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" icon={<Plus className="size-4" aria-hidden />} loading={add.isPending}>
              Add action item
            </Button>
          </div>
          <p className="text-[12px] text-subtle">Action items are tasks: they also appear on the Tasks board and in the owner's notifications.</p>
        </form>
      )}
    </Card>
  );
}

// ── Edit title / date / attendees ───────────────────────────────────────────
function EditMeetingSheet({ open, meeting: m, founders, onClose }: { open: boolean; meeting: Meeting; founders: Founder[]; onClose: () => void }) {
  const save = useCommand<{ p: Record<string, unknown> }>("save_meeting", { success: "Meeting updated" });
  const { register, handleSubmit, reset, formState } = useForm<{ title: string; meeting_date: string; attendees: string[] }>();
  useEffect(() => {
    if (open) reset({ title: m.title, meeting_date: m.meeting_date, attendees: m.attendees });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const submit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync({ p: { id: m.id, title: v.title.trim(), meeting_date: v.meeting_date, attendees: v.attendees || [] } });
      onClose();
    } catch {
      /* toast shown */
    }
  });
  const shown = founders.filter((f) => f.status === "active" || m.attendees.includes(f.id));
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit meeting"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="edit-meeting" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-meeting" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" {...register("title", { validate: (s) => s.trim().length > 0 || "Give the meeting a title." })} error={formState.errors.title?.message} />
        <TextField label="Date" type="date" {...register("meeting_date", { required: "Pick the date" })} error={formState.errors.meeting_date?.message} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Attendees</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {shown.map((f) => (
              <label key={f.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-line-strong px-3 text-sm">
                <input type="checkbox" value={f.id} {...register("attendees")} className="size-[18px] accent-obsidian" />
                {f.full_name}
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Sheet>
  );
}
