import type { Task } from "@/features/tasks/model";

export interface Meeting {
  id: string;
  title: string;
  meeting_date: string;
  attendees: string[];
  agenda: string;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Decision {
  id: string;
  meeting_id: string;
  body: string;
  proposal_id: string | null;
  created_by: string | null;
  created_at: string;
}

/** Action items are ordinary tasks linked to the meeting. */
export type ActionItem = Task & { entity_type: string | null; entity_id: string | null };

export const isOpenTask = (t: Pick<Task, "status">) => !["done", "cancelled"].includes(t.status);

export const actionItemFilters = (meetingId?: string) =>
  [["entity_type", "eq", "meeting"] as const, ...(meetingId ? [["entity_id", "eq", meetingId] as const] : [])] as [string, "eq", string][];
