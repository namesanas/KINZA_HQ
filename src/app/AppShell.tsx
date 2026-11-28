import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Bell, Search, LogOut, Settings, WifiOff, FlaskConical } from "lucide-react";
import { AREAS, areaFor } from "./nav";
import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { useQuery } from "@tanstack/react-query";
import { cx, LoadingRows } from "@/components/ui/ui";
import { CommandPalette } from "./CommandPalette";


function useOnline() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export function Wordmark({ className }: { className?: string }) {
  return <span className={cx("font-serif tracking-[0.18em]", className)}>KINZA HQ</span>;
}

export default function AppShell() {
  const { pathname } = useLocation();
  const { displayName, businessName, signOut, backend, businessId, user } = useSession();
  const area = areaFor(pathname);
  const online = useOnline();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Sync this founder's notifications with the records on open and every 2 minutes.
  useQuery({
    queryKey: ["notifications-refresh", businessId],
    queryFn: () => backend!.rpc("refresh_my_notifications", { p_business: businessId }),
    enabled: Boolean(backend && businessId),
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
  const unread = useList<{ id: number; snoozed_until: string | null }>("notifications", {
    columns: "id,snoozed_until",
    filters: [["user_id", "eq", user?.id ?? ""], ["resolved_at", "is", null], ["read_at", "is", null]],
  }, { refetchInterval: 120_000 });
  const alertCount = (unread.data ?? []).filter((n) => !n.snoozed_until || new Date(n.snoozed_until) < new Date()).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="min-h-dvh md:pl-64 print:pl-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-obsidian focus:px-3 focus:py-2 focus:text-ivory">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-paper md:flex print:hidden" aria-label="Main navigation">
        <Link to="/app" className="flex h-16 items-center px-6 text-[15px] text-obsidian">
          <Wordmark />
        </Link>
        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          {AREAS.map((a) => (
            <div key={a.key} className="mt-4 first:mt-1">
              <p className="mb-1 flex items-center gap-2 px-3 text-[12px] font-medium uppercase tracking-wider text-subtle">
                <a.icon className="size-3.5" aria-hidden /> {a.label}
              </p>
              {a.links.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.to === "/app" || l.to === "/app/finance" || l.to === "/app/workspace"}
                  className={({ isActive }) =>
                    cx("block rounded-lg px-3 py-2 text-[14px] transition-colors", isActive ? "bg-obsidian text-ivory" : "text-ink hover:bg-line/60")
                  }
                >
                  {l.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-6 py-3 text-[12px] text-subtle">{businessName}</div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-ivory/90 backdrop-blur print:hidden">
        {backend?.mode === "sandbox" && (
          <div className="flex items-center justify-center gap-2 bg-champagne/25 px-3 py-1.5 text-[12px] text-champagne-ink">
            <FlaskConical className="size-3.5" aria-hidden /> Sandbox: practice data stored only in this browser. Nothing here is real.
          </div>
        )}
        {!online && (
          <div className="flex items-center justify-center gap-2 bg-warn-bg px-3 py-1.5 text-[13px] text-warn" role="status">
            <WifiOff className="size-4" aria-hidden /> You're offline. Data shown may be out of date and changes can't be saved.
          </div>
        )}
        <div className="flex h-14 items-center gap-2 px-4 md:h-16 md:px-8">
          <Link to="/app" className="text-[14px] text-obsidian md:hidden">
            <Wordmark />
          </Link>
          <button
            onClick={() => setPaletteOpen(true)}
            className="ml-auto flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-paper px-3 text-sm text-muted hover:border-ink md:ml-0 md:w-80"
            aria-label="Search and quick actions"
          >
            <Search className="size-4" aria-hidden />
            <span className="hidden md:inline">Search orders, SKUs, people…</span>
            <kbd className="ml-auto hidden rounded border border-line px-1.5 text-[11px] md:inline">Ctrl K</kbd>
          </button>
          <Link to="/app/notifications" className="relative rounded-lg p-2.5 text-ink hover:bg-line/60 md:ml-auto" aria-label={`Notifications: ${alertCount} unread`}>
            <Bell className="size-5" aria-hidden />
            {alertCount > 0 && (
              <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-bad text-[10px] font-semibold text-white">{alertCount}</span>
            )}
          </Link>
          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex size-9 items-center justify-center rounded-full bg-obsidian text-[13px] font-semibold text-ivory"
              aria-label="Account menu"
            >
              {displayName.slice(0, 1).toUpperCase()}
            </button>
            {menuOpen && (
              <div role="menu" className="absolute right-0 mt-2 w-60 rounded-xl border border-line bg-paper p-1.5 shadow-lg">
                <p className="truncate px-3 py-2 text-sm font-medium">{displayName}</p>
                <Link role="menuitem" to="/app/settings/profile" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-line/60">
                  <Settings className="size-4" aria-hidden /> Profile & settings
                </Link>
                <button role="menuitem" onClick={() => void signOut()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-line/60">
                  <LogOut className="size-4" aria-hidden /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
        {/* Area sub-navigation (phones) */}
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden" aria-label={`${area.label} sections`}>
          {area.links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === "/app" || l.to === "/app/finance" || l.to === "/app/workspace"}
              className={({ isActive }) => cx("shrink-0 rounded-full px-3 py-1.5 text-[13px]", isActive ? "bg-obsidian text-ivory" : "bg-paper text-ink")}
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-6 md:px-8 md:pb-12">
        <Suspense fallback={<LoadingRows />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Phone bottom tabs */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden print:hidden" aria-label="Main navigation">
        {AREAS.map((a) => {
          const active = a.key === area.key;
          return (
            <Link key={a.key} to={a.to} aria-current={active ? "page" : undefined} className={cx("flex h-16 flex-col items-center justify-center gap-1 text-[11px]", active ? "text-obsidian" : "text-subtle")}>
              <a.icon className={cx("size-5", active && "stroke-[2.25]")} aria-hidden />
              {a.label}
            </Link>
          );
        })}
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
