import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, isoDate, label, relative } from "@/lib/format";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader, Select, SelectField, StatusBadge, Tabs, TextField, Textarea, TextareaField, cx } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import type { Founder, Member } from "@/features/proposals/model";
import { BOARD_STATUSES, isOverdue, type Task } from "./model";

interface Comment {
  id: number;
  task_id: string;
  author: string;
  body: string;
  created_at: string;
}

const ALL_STATUSES = [...BOARD_STATUSES, "cancelled"];
const PRIORITIES = ["low", "normal", "high", "urgent"];
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };


type View = "mine" | "all" | "board";

function sortTasks(a: Task, b: Task) {
  const done = (t: Task) => (["done", "cancelled"].includes(t.status) ? 1 : 0);
  return done(a) - done(b) || (isoDate(a.due_date) || "9999").localeCompare(isoDate(b.due_date) || "9999") || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
}

export default function TasksPage() {
  const [params, setParams] = useSearchParams();
  const { can, membership } = useSession();
  const view = (["mine", "all", "board"].includes(params.get("view") ?? "") ? params.get("view") : "mine") as View;
  const owner = params.get("owner") ?? "";
  const showDone = params.get("done") === "1";
  const q = useList<Task>("v_tasks", { order: [{ column: "due_date" }] });
  const founders = useList<Founder>("founders", { order: [{ column: "created_at" }] });
  const save = useCommand<{ p: Record<string, unknown> }>("save_task", { success: "Task updated" });
  const canEdit = can("operations");

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null || v === "" ? next.delete(k) : next.set(k, v));
    setParams(next, { replace: true });
  };

  const all = useMemo(() => [...(q.data ?? [])].sort(sortTasks), [q.data]);
  const mine = all.filter((t) => t.owner_founder_id === membership?.founder_id && !["done", "cancelled"].includes(t.status));
  const listed = view === "mine" ? mine : all.filter((t) => (!owner || t.owner_founder_id === owner) && (showDone || !["done", "cancelled"].includes(t.status)));
  const boardRows = all.filter((t) => (!owner || t.owner_founder_id === owner) && t.status !== "cancelled");

  const sheetId = params.get("id");
  const creating = params.get("action") === "new";
  const current = sheetId ? all.find((t) => t.id === sheetId) : undefined;

  const quickStatus = (t: Task, status: string) => save.mutate({ p: { id: t.id, status } });

  return (
    <>
      <PageHeader
        title="Tasks"
        subtitle="Who is doing what, and by when."
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setParam({ action: "new", id: null })}>
              New task
            </Button>
          ) : (
            <p className="text-sm text-muted">Only founders with the operations permission can add tasks.</p>
          )
        }
      />
      <Tabs
        value={view}
        onChange={(v) => setParam({ view: v === "mine" ? null : v })}
        items={[
          { value: "mine", label: "My tasks", count: q.data ? mine.length : undefined },
          { value: "all", label: "All" },
          { value: "board", label: "Board" },
        ]}
      />
      {view !== "mine" && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="w-full max-w-xs">
          <Select aria-label="Filter by owner" value={owner} onChange={(e) => setParam({ owner: e.target.value })} className="h-10">
            <option value="">Everyone</option>
            {founders.data?.map((f) => (
              <option key={f.id} value={f.id}>
                {f.full_name}
              </option>
            ))}
          </Select>
          </div>
          {view === "all" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-[18px] accent-obsidian" checked={showDone} onChange={(e) => setParam({ done: e.target.checked ? "1" : null })} />
              Show done and cancelled
            </label>
          )}
        </div>
      )}

      {q.isLoading ? (
        <LoadingRows />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : view === "board" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0" role="region" aria-label="Task board" tabIndex={0}>
          <div className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3">
            {BOARD_STATUSES.map((s) => {
              const col = boardRows.filter((t) => t.status === s);
              return (
                <section key={s} className="flex min-w-0 flex-col rounded-[var(--radius-card)] border border-line bg-paper">
                  <h2 className="flex items-center justify-between border-b border-line px-4 py-2.5 text-sm font-semibold">
                    {label(s)} <span className="tabular text-[12px] font-normal text-muted">{col.length}</span>
                  </h2>
                  {col.length ? (
                    <ul className="space-y-2 p-2">
                      {col.map((t) => (
                        <li key={t.id}>
                          <TaskCard task={t} onOpen={() => setParam({ id: t.id, action: null })} onStatus={canEdit ? (st) => quickStatus(t, st) : undefined} compact />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-6 text-center text-[13px] text-subtle">Nothing {label(s).toLowerCase()}</p>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <Card padded={false}>
          {listed.length ? (
            <ul className="divide-y divide-line">
              {listed.map((t) => (
                <li key={t.id}>
                  <TaskCard task={t} onOpen={() => setParam({ id: t.id, action: null })} onStatus={canEdit ? (st) => quickStatus(t, st) : undefined} />
                </li>
              ))}
            </ul>
          ) : view === "mine" ? (
            <EmptyState
              title="No open tasks assigned to you"
              body={membership?.founder_id ? "Tasks you own appear here until they're done." : "Your login isn't linked to a founder record, so no tasks can be assigned to you."}
              action={canEdit ? <Button onClick={() => setParam({ action: "new" })}>Add a task</Button> : undefined}
            />
          ) : (
            <EmptyState title="No tasks match" body={showDone ? "Try another owner." : "Tick “Show done and cancelled” to see finished tasks."} />
          )}
        </Card>
      )}

      <TaskSheet
        open={creating || Boolean(sheetId)}
        task={current}
        missing={Boolean(sheetId) && !current && !q.isLoading}
        founders={founders.data ?? []}
        canEdit={canEdit}
        onClose={() => setParam({ id: null, action: null })}
        onCreated={(id) => setParam({ action: null, id })}
      />
    </>
  );
}

function TaskCard({ task: t, onOpen, onStatus, compact }: { task: Task; onOpen: () => void; onStatus?: (s: string) => void; compact?: boolean }) {
  const overdue = isOverdue(t);
  return (
    <div className={cx("flex gap-3", compact ? "flex-col rounded-lg border border-line bg-ivory/40 p-3" : "flex-col px-5 py-3 sm:flex-row sm:items-center")}>
      <div className="min-w-0 flex-1">
        <button onClick={onOpen} className="text-left text-[15px] font-medium hover:underline">
          {t.title}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          <span>{t.owner_name ?? "Unassigned"}</span>
          {t.due_date && (
            <span className={overdue ? "font-medium text-bad" : undefined}>
              {overdue ? `Overdue · was due ${date(t.due_date)}` : `Due ${date(t.due_date)}`}
            </span>
          )}
          {(t.priority === "high" || t.priority === "urgent") && <Badge tone={t.priority === "urgent" ? "bad" : "warn"}>{label(t.priority)} priority</Badge>}
        </div>
      </div>
      {onStatus ? (
        <Select
          aria-label={`Status of ${t.title}`}
          value={t.status}
          onChange={(e) => onStatus(e.target.value)}
          className={cx("h-10 shrink-0", compact ? "w-full" : "w-full sm:w-40")}
        >
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </Select>
      ) : (
        <StatusBadge status={t.status} />
      )}
    </div>
  );
}

interface TaskForm {
  title: string;
  notes: string;
  owner_founder_id: string;
  priority: string;
  due_date: string;
  status: string;
}

function TaskSheet({ open, task, missing, founders, canEdit, onClose, onCreated }: {
  open: boolean;
  task?: Task;
  missing: boolean;
  founders: Founder[];
  canEdit: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { membership } = useSession();
  const save = useCommand<{ p: Record<string, unknown> }, string>("save_task", { success: task ? "Task saved" : "Task added" });
  const { register, handleSubmit, reset, formState } = useForm<TaskForm>();

  useEffect(() => {
    if (!open) return;
    reset(
      task
        ? { title: task.title, notes: task.notes, owner_founder_id: task.owner_founder_id ?? "", priority: task.priority, due_date: isoDate(task.due_date), status: task.status }
        : { title: "", notes: "", owner_founder_id: membership?.founder_id ?? "", priority: "normal", due_date: "", status: "open" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id, task?.updated_at, reset, membership?.founder_id]);

  const submit = handleSubmit(async (v) => {
    const p: Record<string, unknown> = { ...v, title: v.title.trim(), owner_founder_id: v.owner_founder_id || null, due_date: v.due_date || null };
    if (task) p.id = task.id;
    try {
      const id = await save.mutateAsync({ p });
      if (task) onClose();
      else onCreated(id);
    } catch {
      /* toast shown */
    }
  });

  const editable = canEdit;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={missing ? "Task not found" : task ? "Task" : "New task"}
      description={task ? `Added by ${task.created_by_name ?? "a founder"} ${relative(task.created_at)}${task.completed_at ? ` · done ${date(task.completed_at)}` : ""}` : undefined}
      footer={
        missing ? undefined : editable ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="task-form" loading={save.isPending}>
              {task ? "Save changes" : "Add task"}
            </Button>
          </>
        ) : undefined
      }
    >
      {missing ? (
        <EmptyState title="That task could not be found" body="It may have been removed, or the link is wrong." />
      ) : (
        <>
          {task && isOverdue(task) && (
            <p className="mb-4 rounded-lg bg-bad-bg px-3 py-2 text-sm font-medium text-bad">Overdue: it was due {date(task.due_date)}.</p>
          )}
          <form id="task-form" onSubmit={submit} className="space-y-4" noValidate>
            <fieldset disabled={!editable} className="space-y-4">
              <TextField label="Title" {...register("title", { validate: (s) => s.trim().length > 0 || "Give the task a title." })} error={formState.errors.title?.message} />
              <TextareaField label="Notes" optional {...register("notes")} />
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField label="Owner" {...register("owner_founder_id")}>
                  <option value="">Unassigned</option>
                  {founders
                    .filter((f) => f.status === "active" || f.id === task?.owner_founder_id)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.full_name}
                      </option>
                    ))}
                </SelectField>
                <TextField label="Due date" optional type="date" {...register("due_date")} />
                <SelectField label="Priority" {...register("priority")}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {label(p)}
                    </option>
                  ))}
                </SelectField>
                <SelectField label="Status" {...register("status")}>
                  {ALL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ))}
                </SelectField>
              </div>
            </fieldset>
            {!editable && <p className="text-sm text-muted">Only founders with the operations permission can change tasks.</p>}
          </form>
          {task && <Comments taskId={task.id} canComment={editable} />}
        </>
      )}
    </Sheet>
  );
}

function Comments({ taskId, canComment }: { taskId: string; canComment: boolean }) {
  const q = useList<Comment>("task_comments", { filters: [["task_id", "eq", taskId]], order: [{ column: "created_at" }] });
  const members = useList<Member>("v_members");
  const add = useCommand<{ p_task: string; p_body: string }>("add_task_comment", { success: "Comment added" });
  const [body, setBody] = useState("");
  const who = (uid: string) => {
    const m = members.data?.find((x) => x.user_id === uid);
    return m?.full_name ?? m?.display_name ?? "A member";
  };
  return (
    <section className="mt-6 border-t border-line pt-5" aria-labelledby="comments-h">
      <h3 id="comments-h" className="text-[15px] font-semibold">
        Comments
      </h3>
      {q.isLoading ? (
        <LoadingRows rows={2} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : q.data?.length ? (
        <ul className="mt-3 space-y-3">
          {q.data.map((c) => (
            <li key={c.id} className="text-sm">
              <span className="font-medium">{who(c.author)}</span> <span className="text-[12px] text-subtle" title={dateTime(c.created_at)}>{relative(c.created_at)}</span>
              <p className="mt-0.5 whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">No comments yet.</p>
      )}
      {canComment && (
        <form
          className="mt-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            add.mutate({ p_task: taskId, p_body: body.trim() }, { onSuccess: () => setBody("") });
          }}
        >
          <label htmlFor="new-comment" className="sr-only">
            Add a comment
          </label>
          <Textarea id="new-comment" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a comment" className="min-h-[64px]" />
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={add.isPending} disabled={!body.trim()}>
              Post comment
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
