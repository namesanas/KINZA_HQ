import { isoDate, todayIST } from "@/lib/format";

export interface Task {
  id: string;
  title: string;
  notes: string;
  owner_founder_id: string | null;
  owner_name: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}
export const BOARD_STATUSES = ["open", "in_progress", "blocked", "review", "done"] as const;

/** Past its due date and not finished. Shown with text, not just colour. */
export const isOverdue = (t: Pick<Task, "due_date" | "status">) => Boolean(t.due_date && isoDate(t.due_date) < todayIST() && !["done", "cancelled"].includes(t.status));
