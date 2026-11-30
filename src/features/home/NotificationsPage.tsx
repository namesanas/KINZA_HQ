import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BellOff, Check, ChevronRight, Clock, Settings2 } from "lucide-react";
import { useSession, type Capability } from "@/lib/session";
import { useCommand, useList } from "@/lib/queries";
import { errorMessage } from "@/lib/errors";
import { dateTime, relative } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader, Tabs, cx } from "@/components/ui/ui";

interface Notification {
  id: number;
  kind: string;
  title: string;
  href: string;
  created_at: string;
  read_at: string | null;
  snoozed_until: string | null;
  resolved_at: string | null;
}

/** Every kind the database can raise, with plain copy for the settings sheet. */
const KINDS: { kind: string; label: string; body: string; needs?: Capability; needsNote?: string }[] = [
  { kind: "vote_needed", label: "Vote needed", body: "An open proposal is waiting for your vote." },
  { kind: "task_due", label: "Task due", body: "One of your tasks is due within a day, or is overdue." },
  { kind: "task_assigned", label: "Task assigned", body: "Another founder gave you a task in the last 14 days." },
  { kind: "dispatch_due", label: "Ready to ship", body: "A confirmed order is allocated or packed and waiting to go out.", needs: "operations", needsNote: "Needs operations permission" },
  { kind: "web_order", label: "New website order", body: "Someone ordered or sent a print request on kinzanoir.live.", needs: "sales.manage", needsNote: "Needs sales permission" },
  { kind: "low_stock", label: "Low stock", body: "A finished item has dropped to its reorder level." },
  { kind: "payment_overdue", label: "Payment overdue", body: "COD delivered more than 7 days ago and not remitted, or a supplier bill past its due date (bills need finance permission)." },
  { kind: "return_inspection", label: "Return to inspect", body: "A return has arrived and is waiting for inspection.", needs: "operations", needsNote: "Needs operations permission" },
  { kind: "expense_review", label: "Expense to review", body: "An expense request is waiting to be posted or rejected.", needs: "finance.post", needsNote: "Needs finance permission" },
  { kind: "decision_open", label: "Founder decision open", body: "A business setting the founders still have to decide, such as the spending approval limit." },
];
const kindLabel = (k: string) => KINDS.find((x) => x.kind === k)?.label ?? k.replace(/_/g, " ");

type Tab = "unread" | "open" | "snoozed";
const TABS: Tab[] = ["unread", "open", "snoozed"];

const SNOOZE = [
  { days: 1, label: "1 day" },
  { days: 3, label: "3 days" },
  { days: 7, label: "1 week" },
];

const isSnoozed = (n: Notification, now: number) => Boolean(n.snoozed_until && new Date(n.snoozed_until).getTime() > now);

export default function NotificationsPage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get("tab") as Tab) ? params.get("tab") : "unread") as Tab;
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (t === "unread") next.delete("tab");
        else next.set("tab", t);
        return next;
      },
      { replace: true },
    );

  // Sync with the records when the page opens (adds new items, clears resolved ones).
  const refresh = useCommand("refresh_my_notifications", { silent: true });
  const refreshed = useRef(false);
  useEffect(() => {
    if (refreshed.current) return;
    refreshed.current = true;
    refresh.mutate({});
  }, [refresh]);

  const q = useList<Notification>(
    "notifications",
    {
      columns: "id,kind,title,href,created_at,read_at,snoozed_until,resolved_at",
      filters: [["user_id", "eq", user?.id ?? ""], ["resolved_at", "is", null]],
      order: [{ column: "created_at", ascending: false }],
    },
    { enabled: Boolean(user) },
  );

  const markRead = useCommand<{ p_ids: number[] | null }>("mark_notifications_read", { silent: true });
  const markAll = useCommand<{ p_ids: null }>("mark_notifications_read", { success: "All marked as read" });
  const [snoozing, setSnoozing] = useState<Notification | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const now = Date.now();
  const rows = q.data ?? [];
  const unread = rows.filter((n) => !n.read_at && !isSnoozed(n, now));
  const snoozed = rows.filter((n) => isSnoozed(n, now));
  const shown = tab === "unread" ? unread : tab === "snoozed" ? snoozed : rows;
  const anyUnread = rows.some((n) => !n.read_at);

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Worked out from current records. Items clear on their own once the thing they point to is dealt with."
        actions={
          <>
            <Button variant="ghost" icon={<Settings2 className="size-4" aria-hidden />} onClick={() => setSettingsOpen(true)}>
              Notification settings
            </Button>
            <Button icon={<Check className="size-4" aria-hidden />} disabled={!anyUnread} loading={markAll.isPending} onClick={() => markAll.mutate({ p_ids: null })}>
              Mark all read
            </Button>
          </>
        }
      />

      <Tabs
        items={[
          { value: "unread" as Tab, label: "Unread", count: q.data ? unread.length : undefined },
          { value: "open" as Tab, label: "All open", count: q.data ? rows.length : undefined },
          { value: "snoozed" as Tab, label: "Snoozed", count: q.data ? snoozed.length : undefined },
        ]}
        value={tab}
        onChange={setTab}
      />

      {refresh.isError && (
        <p className="mb-3 text-[13px] text-bad" role="alert">
          Couldn't check the records for new items: {errorMessage(refresh.error)}{" "}
          <button className="underline" onClick={() => refresh.mutate({})}>
            Try again
          </button>
        </p>
      )}

      <Card padded={false}>
        {q.isLoading ? (
          <LoadingRows />
        ) : q.error ? (
          <ErrorState error={q.error} retry={() => void q.refetch()} />
        ) : shown.length ? (
          <ul className="divide-y divide-line">
            {shown.map((n) => (
              <NotificationRow key={n.id} n={n} now={now} onRead={() => markRead.mutate({ p_ids: [n.id] })} onSnooze={() => setSnoozing(n)} reading={markRead.isPending && markRead.variables?.p_ids?.[0] === n.id} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title={tab === "snoozed" ? "Nothing snoozed" : tab === "unread" ? "You're all caught up" : "Nothing open"}
            body={
              tab === "snoozed"
                ? "Snoozed items come back to Unread when the snooze ends, if they still need attention."
                : refresh.isPending
                  ? "Checking the records…"
                  : "Nothing in the records needs your attention right now."
            }
            action={tab === "unread" && rows.length > 0 ? <Button onClick={() => setTab("open")}>See all open</Button> : undefined}
          />
        )}
      </Card>

      <p className="mt-4 text-[12px] text-subtle">
        Alerts show only inside KINZA HQ for now: there are no phone push or email alerts yet. When they arrive, lock-screen alerts will never show customer addresses or money details.
      </p>

      <SnoozeSheet n={snoozing} onClose={() => setSnoozing(null)} />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

function NotificationRow({ n, now, onRead, onSnooze, reading }: { n: Notification; now: number; onRead: () => void; onSnooze: () => void; reading: boolean }) {
  const nav = useNavigate();
  const snoozed = isSnoozed(n, now);
  const unread = !n.read_at && !snoozed;
  return (
    <li className={cx("px-5 py-4", unread && "bg-ivory/50")}>
      <div className="flex items-start gap-3">
        <span className={cx("mt-2 size-2 shrink-0 rounded-full", unread ? "bg-bad" : "bg-transparent")} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <Badge tone={n.kind === "decision_open" || n.kind === "vote_needed" ? "info" : n.kind === "payment_overdue" || n.kind === "low_stock" ? "warn" : "neutral"}>{kindLabel(n.kind)}</Badge>
            <time dateTime={n.created_at} title={dateTime(n.created_at)}>
              {relative(n.created_at)}
            </time>
            <span className="sr-only">{unread ? "Unread" : snoozed ? "Snoozed" : "Read"}</span>
            {snoozed && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden /> Snoozed until {dateTime(n.snoozed_until)}
              </span>
            )}
          </div>
          <Link
            to={n.href}
            onClick={(e) => {
              if (!n.read_at) {
                e.preventDefault();
                onRead();
                nav(n.href);
              }
            }}
            className={cx("mt-1 flex items-center gap-2 text-[15px] hover:underline", unread ? "font-medium text-ink" : "text-ink/80")}
          >
            <span className="min-w-0 flex-1 break-words">{n.title}</span>
            <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
          </Link>
          <div className="mt-2 flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" icon={<Clock className="size-4" aria-hidden />} onClick={onSnooze} aria-label={`Snooze: ${n.title}`}>
              Snooze
            </Button>
            {!n.read_at && (
              <Button size="sm" variant="ghost" icon={<Check className="size-4" aria-hidden />} onClick={onRead} loading={reading} aria-label={`Mark read: ${n.title}`}>
                Mark read
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function SnoozeSheet({ n, onClose }: { n: Notification | null; onClose: () => void }) {
  const cmd = useCommand<{ p_id: number; p_until: string }>("snooze_notification", { success: "Snoozed" });
  const [choice, setChoice] = useState<number | null>(null);
  const snooze = async (days: number) => {
    if (!n) return;
    setChoice(days);
    try {
      await cmd.mutateAsync({ p_id: n.id, p_until: new Date(Date.now() + days * 86_400_000).toISOString() });
      onClose();
    } catch {
      /* toast already shown */
    }
  };
  return (
    <Sheet open={Boolean(n)} onClose={onClose} title="Snooze" description={n ? `${n.title}. It comes back to Unread after the snooze if it still needs attention.` : undefined}>
      <div className="grid gap-2 sm:grid-cols-3">
        {SNOOZE.map((s) => (
          <Button key={s.days} onClick={() => void snooze(s.days)} loading={cmd.isPending && choice === s.days} disabled={cmd.isPending}>
            {s.label}
          </Button>
        ))}
      </div>
    </Sheet>
  );
}

function useMyMutedKinds() {
  const { backend, user } = useSession();
  // profiles has no business_id, so read it directly rather than through useList.
  return useQuery({
    queryKey: ["list", "profiles", "muted_kinds", user?.id],
    queryFn: async () => {
      const [p] = await backend!.select<{ preferences: { muted_kinds?: string[] } | null }>("profiles", { columns: "preferences", filters: [["user_id", "eq", user!.id]], limit: 1 });
      return p?.preferences?.muted_kinds ?? [];
    },
    enabled: Boolean(backend && user),
  });
}

function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useSession();
  const muted = useMyMutedKinds();
  const setMuted = useCommand<{ p_kind: string; p_muted: boolean }>("set_notification_muted", {
    success: "Notification settings saved",
  });
  const refresh = useCommand("refresh_my_notifications", { silent: true });
  const mutedSet = useMemo(() => new Set(muted.data ?? []), [muted.data]);

  const toggle = async (kind: string, mute: boolean) => {
    try {
      await setMuted.mutateAsync({ p_kind: kind, p_muted: mute });
      // turning a kind back on: pick up anything that's already waiting
      if (!mute) refresh.mutate({});
    } catch {
      /* toast already shown */
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Notification settings" description="Choose what shows up for you. This only affects your own list." footer={<Button onClick={onClose}>Done</Button>}>
      {muted.isLoading ? (
        <LoadingRows rows={4} />
      ) : muted.error ? (
        <ErrorState error={muted.error} retry={() => void muted.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {KINDS.map((k) => {
            const on = !mutedSet.has(k.kind);
            const busy = setMuted.isPending && setMuted.variables?.p_kind === k.kind;
            const id = `notif-${k.kind}`;
            return (
              <li key={k.kind} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p id={id} className="text-sm font-medium">
                    {k.label}
                  </p>
                  <p className="text-[13px] text-muted">{k.body}</p>
                  {k.needs && !can(k.needs) && <p className="text-[12px] text-subtle">{k.needsNote}: you won't get these at the moment.</p>}
                  {!on && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-subtle">
                      <BellOff className="size-3.5" aria-hidden /> Muted
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-labelledby={id}
                  disabled={setMuted.isPending}
                  onClick={() => void toggle(k.kind, on)}
                  className={cx(
                    "relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 disabled:opacity-60",
                    on ? "border-obsidian bg-obsidian" : "border-line-strong bg-line/60",
                    busy && "animate-pulse",
                  )}
                >
                  <span className={cx("inline-block size-5 rounded-full bg-paper shadow transition-transform", on ? "translate-x-6" : "translate-x-0.5")} aria-hidden />
                  <span className="sr-only">{on ? "On" : "Muted"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12px] text-subtle">Muting clears open items of that kind straight away. Turning it back on brings them back if they still apply.</p>
    </Sheet>
  );
}
