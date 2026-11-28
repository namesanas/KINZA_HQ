import { useList } from "@/lib/queries";
import type { BusinessSettings, Founder, Member } from "./model";

/** Current settings, founders and members: the "from" side of every proposal. */
export function useGovernanceData() {
  const settings = useList<BusinessSettings>("business_settings", { limit: 1 });
  const founders = useList<Founder>("founders", { order: [{ column: "created_at" }] });
  const members = useList<Member>("v_members", { order: [{ column: "created_at" }] });
  return {
    settings: settings.data?.[0],
    founders: founders.data ?? [],
    members: members.data ?? [],
    isLoading: settings.isLoading || founders.isLoading || members.isLoading,
    error: settings.error ?? founders.error ?? members.error,
    retry: () => {
      void settings.refetch();
      void founders.refetch();
      void members.refetch();
    },
  };
}
