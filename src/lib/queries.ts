import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { useRef } from "react";
import type { SelectOptions } from "./data/backend";
import { errorMessage } from "./errors";
import { newKey } from "./format";
import { useSession } from "./session";
import { useToast } from "@/components/ui/toast";

/**
 * Read a view. Every list in the app reads from a `v_*` view or a table; RLS
 * decides what the signed-in founder can see.
 */
/** Pass `noBusiness: true` for tables without business_id (e.g. profiles). */
export function useList<T = any>(view: string, opts: SelectOptions & { noBusiness?: boolean } = {}, extra?: Partial<UseQueryOptions<T[]>>) {
  const { backend, businessId } = useSession();
  const { noBusiness, ...rest } = opts;
  const filters = noBusiness ? [...(rest.filters ?? [])] : [...(rest.filters ?? []), ["business_id", "eq", businessId] as const];
  return useQuery<T[]>({
    queryKey: ["list", view, businessId, opts],
    queryFn: () => backend!.select<T>(view, { ...rest, filters: filters as SelectOptions["filters"] }),
    enabled: Boolean(backend && businessId) && (extra?.enabled ?? true),
    ...extra,
  });
}

/** One row by id (or another column). */
export function useOne<T = any>(view: string, id: string | undefined, column = "id") {
  const q = useList<T>(view, { filters: [[column, "eq", id ?? ""]], limit: 1 }, { enabled: Boolean(id) });
  return { ...q, data: q.data?.[0] };
}

/** Read-only function (dashboard, reports, search). */
export function useCall<T = any>(fn: string, args: Record<string, unknown> = {}, extra?: Partial<UseQueryOptions<T>>) {
  const { backend, businessId } = useSession();
  return useQuery<T>({
    queryKey: ["call", fn, businessId, args],
    queryFn: () => backend!.rpc<T>(fn, { p_business: businessId, ...args }),
    enabled: Boolean(backend && businessId) && (extra?.enabled ?? true),
    ...extra,
  });
}

/**
 * Run a command. p_business is added automatically. On success every query
 * is refreshed (the app is small; correctness beats cleverness) and an
 * optional toast is shown. Errors become friendly toasts and are re-thrown.
 */
export function useCommand<A extends Record<string, unknown> = Record<string, unknown>, R = any>(
  fn: string,
  opts: { success?: string | ((r: R) => string); silent?: boolean; /** for commands without p_business (e.g. update_my_profile) */ noBusiness?: boolean } = {},
) {
  const { backend, businessId } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation<R, Error, A>({
    mutationFn: (args) => backend!.rpc<R>(fn, opts.noBusiness ? args : { p_business: businessId, ...args }),
    onSuccess: async (r) => {
      await qc.invalidateQueries();
      if (opts.success) toast.show({ tone: "good", text: typeof opts.success === "function" ? opts.success(r) : opts.success });
    },
    onError: (e) => {
      if (!opts.silent) toast.show({ tone: "bad", text: errorMessage(e) });
    },
  });
}

/**
 * An idempotency key that stays the same while a form is open, so a retried
 * submit (e.g. after a network drop) can never double-post. Call `reset()`
 * after a successful submit.
 */
export function useIdempotencyKey(prefix = "web") {
  const ref = useRef(newKey(prefix));
  return {
    get key() {
      return ref.current;
    },
    reset() {
      ref.current = newKey(prefix);
    },
  };
}
