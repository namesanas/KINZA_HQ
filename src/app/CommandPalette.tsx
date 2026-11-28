import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Plus, PackagePlus, Receipt, Shirt, IndianRupee, ListTodo, Vote, Factory } from "lucide-react";
import { useSession } from "@/lib/session";
import { useQuery } from "@tanstack/react-query";
import { cx } from "@/components/ui/ui";

type Result = { type: string; id: string; title: string; subtitle: string; href: string };

/**
 * Global search + quick actions (Ctrl/⌘ K). Quick actions only navigate to the
 * form; nothing changes stock or money from here.
 */
const ACTIONS = [
  { label: "Create order", href: "/app/orders/new", icon: Plus },
  { label: "Receive stock", href: "/app/purchases?action=receive", icon: PackagePlus },
  { label: "Add expense", href: "/app/finance/expenses?action=new", icon: Receipt },
  { label: "Create product", href: "/app/products/new", icon: Shirt },
  { label: "Record payment", href: "/app/orders?view=unpaid", icon: IndianRupee },
  { label: "Start print run", href: "/app/production?action=new", icon: Factory },
  { label: "Assign task", href: "/app/tasks?action=new", icon: ListTodo },
  { label: "Create proposal", href: "/app/proposals?action=new", icon: Vote },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const { backend, businessId } = useSession();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQ("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
    if (!open && d.open) d.close();
  }, [open]);

  const search = useQuery({
    queryKey: ["search", businessId, debounced],
    queryFn: () => backend!.rpc<Result[]>("global_search", { p_business: businessId, p_q: debounced }),
    enabled: open && debounced.length >= 2 && Boolean(backend),
  });

  const items = useMemo(() => {
    const actions = ACTIONS.filter((a) => !q || a.label.toLowerCase().includes(q.toLowerCase())).map((a) => ({ kind: "action" as const, ...a }));
    const results = (search.data ?? []).map((r) => ({ kind: "result" as const, ...r }));
    return [...results, ...actions];
  }, [q, search.data]);

  const go = (href: string) => {
    onClose();
    nav(href);
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 mx-auto mt-16 w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-line bg-paper p-0 text-ink shadow-2xl backdrop:bg-obsidian/40"
      aria-label="Search and quick actions"
    >
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Search className="size-4 text-muted" aria-hidden />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && items[active]) {
              e.preventDefault();
              go(items[active].href);
            }
          }}
          placeholder="Order ID, customer, SKU, supplier, task…"
          className="h-14 flex-1 bg-transparent text-[15px] outline-none"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `pal-${active}` : undefined}
        />
      </div>
      <ul id="palette-list" role="listbox" className="max-h-[60vh] overflow-y-auto p-2">
        {debounced.length >= 2 && search.isFetching && <li className="px-3 py-2 text-sm text-muted">Searching…</li>}
        {debounced.length >= 2 && !search.isFetching && !search.data?.length && <li className="px-3 py-2 text-sm text-muted">No records match “{debounced}”.</li>}
        {items.map((it, i) => (
          <li key={`${it.kind}-${it.href}-${i}`} id={`pal-${i}`} role="option" aria-selected={i === active}>
            <button
              onMouseEnter={() => setActive(i)}
              onClick={() => go(it.href)}
              className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm", i === active && "bg-line/60")}
            >
              {it.kind === "action" ? (
                <>
                  <it.icon className="size-4 text-muted" aria-hidden />
                  <span>{it.label}</span>
                  <span className="ml-auto text-[12px] text-subtle">Quick action</span>
                </>
              ) : (
                <>
                  <span className="w-20 shrink-0 text-[12px] uppercase tracking-wide text-subtle">{it.type}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{it.title}</span>
                  <span className="truncate text-[12px] text-muted">{it.subtitle}</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
