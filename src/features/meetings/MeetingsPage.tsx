import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, todayIST } from "@/lib/format";
import { Button, Card, EmptyState, PageHeader, SearchInput, TextField, TextareaField } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import type { Founder } from "@/features/proposals/model";
import { actionItemFilters, isOpenTask, type ActionItem, type Decision, type Meeting } from "./model";

export default function MeetingsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const creating = params.get("action") === "new";
  const [search, setSearch] = useState("");
  const canEdit = can("operations");

  const q = useList<Meeting>("meetings", { order: [{ column: "meeting_date", ascending: false }, { column: "created_at", ascending: false }] });
  const decisions = useList<Decision>("meeting_decisions", { columns: "id,meeting_id" });
  const tasks = useList<ActionItem>("v_tasks", { filters: actionItemFilters() });
  const founders = useList<Founder>("founders", { order: [{ column: "created_at" }] });

  const nameOf = useMemo(() => new Map((founders.data ?? []).map((f) => [f.id, f.full_name.split(" ")[0]])), [founders.data]);
  const decisionCount = useMemo(() => {
    const m = new Map<string, number>();
    decisions.data?.forEach((d) => m.set(d.meeting_id, (m.get(d.meeting_id) ?? 0) + 1));
    return m;
  }, [decisions.data]);
  const openCount = useMemo(() => {
    const m = new Map<string, number>();
    tasks.data?.filter(isOpenTask).forEach((t) => t.entity_id && m.set(t.entity_id, (m.get(t.entity_id) ?? 0) + 1));
    return m;
  }, [tasks.data]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return q.data?.filter((m) => !s || [m.title, m.agenda, m.notes].some((x) => x?.toLowerCase().includes(s)));
  }, [q.data, search]);

  const attendees = (m: Meeting) => (m.attendees?.length ? m.attendees.map((id) => nameOf.get(id) ?? "Former founder").join(", ") : "No attendees listed");
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  const columns: Column<Meeting>[] = [
    { key: "date", header: "Date", cell: (m) => date(m.meeting_date), csv: (m) => m.meeting_date, className: "whitespace-nowrap" },
    { key: "title", header: "Meeting", primary: true, cell: (m) => m.title },
    { key: "who", header: "Attendees", cell: attendees },
    { key: "dec", header: "Decisions", cell: (m) => plural(decisionCount.get(m.id) ?? 0, "decision"), csv: (m) => decisionCount.get(m.id) ?? 0 },
    {
      key: "open",
      header: "Open action items",
      cell: (m) => {
        const n = openCount.get(m.id) ?? 0;
        return n ? <span className="font-medium text-warn">{plural(n, "open action item")}</span> : "No open action items";
      },
      csv: (m) => openCount.get(m.id) ?? 0,
    },
  ];

  const setAction = (v: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v) next.set("action", v);
      else next.delete("action");
      return next;
    });

  return (
    <>
      <PageHeader
        title="Meetings"
        subtitle="Agenda, notes, decisions and the action items that came out of them."
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setAction("new")}>
              New meeting
            </Button>
          ) : (
            <p className="text-sm text-muted">Only founders with the operations permission can add meetings.</p>
          )
        }
      />
      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search meetings" />
      </div>
      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(m) => m.id}
          href={(m) => `/app/meetings/${m.id}`}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName="kinza-meetings"
          empty={
            <EmptyState
              title={search ? "No meetings match" : "No meetings yet"}
              body={search ? undefined : "Record each founder meeting: what was discussed, what was decided and who does what next."}
              action={canEdit && !search ? <Button onClick={() => setAction("new")}>New meeting</Button> : undefined}
            />
          }
        />
      </Card>
      <NewMeetingSheet open={creating && canEdit} founders={founders.data ?? []} onClose={() => setAction(null)} />
    </>
  );
}

type MeetingForm = { title: string; meeting_date: string; attendees: string[]; agenda: string };

function NewMeetingSheet({ open, founders, onClose }: { open: boolean; founders: Founder[]; onClose: () => void }) {
  const nav = useNavigate();
  const save = useCommand<{ p: Record<string, unknown> }, string>("save_meeting", { success: "Meeting added" });
  const active = founders.filter((f) => f.status === "active");
  const { register, handleSubmit, reset, formState } = useForm<MeetingForm>();

  useEffect(() => {
    if (open) reset({ title: "", meeting_date: todayIST(), attendees: active.map((f) => f.id), agenda: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, founders.length]);

  const submit = handleSubmit(async (v) => {
    try {
      const id = await save.mutateAsync({ p: { title: v.title.trim(), meeting_date: v.meeting_date, attendees: v.attendees || [], agenda: v.agenda.trim(), notes: "" } });
      nav(`/app/meetings/${id}`);
    } catch {
      /* toast shown */
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New meeting"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="meeting-form" loading={save.isPending}>
            Add meeting
          </Button>
        </>
      }
    >
      <form id="meeting-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" placeholder="e.g. Weekly sync" {...register("title", { validate: (s) => s.trim().length > 0 || "Give the meeting a title." })} error={formState.errors.title?.message} />
        <TextField label="Date" type="date" {...register("meeting_date", { required: "Pick the date" })} error={formState.errors.meeting_date?.message} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Attendees</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {active.map((f) => (
              <label key={f.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-line-strong px-3 text-sm">
                <input type="checkbox" value={f.id} {...register("attendees")} className="size-[18px] accent-obsidian" />
                {f.full_name}
              </label>
            ))}
          </div>
        </fieldset>
        <TextareaField label="Agenda" optional placeholder="One topic per line" {...register("agenda")} />
        <p className="text-[13px] text-muted">You can add notes, decisions, action items and files on the next screen.</p>
      </form>
    </Sheet>
  );
}
