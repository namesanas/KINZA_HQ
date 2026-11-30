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

/**
 * The approved KINZA NOIR Through-Needle logo (from the logo kit's Vector/Original.svg, unchanged)
 * with a small "HQ" tag after NOIR. It scales with the font size of `className` (logo height = 2.6em).
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex leading-none", className)} role="img" aria-label="KINZA NOIR HQ">
      <svg viewBox="0 0 170 83" className="h-[2.6em] w-auto shrink-0" aria-hidden="true" focusable="false">
        <g fill="#29251f">
          <path d="M26 14h5v13.3L45.5 14h7.1L37 28.4 53.4 45h-7.1L32.7 31.4 31 33v12h-5z" />
          <path d="M74 14h4.9l17.3 22.8V14h4.8v31h-4.7L78.8 21.8V45H74z" />
          <path d="M108 14h24v3.6L114.4 40.4h17.8V45H107v-3.6l17.7-22.8H108z" />
          <path fillRule="evenodd" d="M148.6 14h5.2l13 31h-5.5l-3.1-7.8h-14.4l-3.2 7.8h-5.1zm2.5 5.4-5.5 13.4h10.9z" />
          <path d="M2 50h4.2l16.6 22V50h4.1v30h-4.2L6.1 57.9V80H2z" />
          <path fillRule="evenodd" d="M45.1 49.5c9 0 15.1 6.5 15.1 15.5s-6.1 15.5-15.1 15.5S30 74 30 65s6.1-15.5 15.1-15.5zm0 4.1c-6.4 0-10.7 4.7-10.7 11.4s4.3 11.4 10.7 11.4S55.8 71.7 55.8 65s-4.3-11.4-10.7-11.4z" />
          <path fillRule="evenodd" d="M74 50h12.7c7.1 0 11.4 3.6 11.4 9.6 0 4.8-2.8 8.1-7.7 9.2L99.7 80h-5.4l-8.8-10.8h-7.1V80H74zm4.4 4v11.2h8.2c4.6 0 7.1-2 7.1-5.6S91.2 54 86.6 54z" />
        </g>
        <path fill="#632435" fillRule="evenodd" d="M65.2 12.8c-2.1 0-3.4 1.7-3.3 4l.9 26.1 2.4 37.5 2.4-37.5.9-26.1c.1-2.3-1.2-4-3.3-4zm0 2c.7 0 1.1.8 1.1 2.2v2.9c0 1.5-.4 2.2-1.1 2.2s-1.1-.7-1.1-2.2V17c0-1.4.4-2.2 1.1-2.2z" />
        <path d="M65.2 18C65.8 7.8 75.5 2 85.2 3.3c3.2.4 5.4 1.3 7.9 2.5" fill="none" stroke="#9b7547" strokeWidth="1.8" strokeLinecap="round" />
        {/* "HQ" sits in the empty space after NOIR, on NOIR's baseline; not part of the approved artwork */}
        <text x="112" y="80" fill="#632435" fontSize="18" fontWeight="600" letterSpacing="4" fontFamily="inherit">HQ</text>
      </svg>
    </span>
  );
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
    <div className="min-h-dvh lg:pl-64 print:pl-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-obsidian focus:px-3 focus:py-2 focus:text-ivory">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-paper lg:flex print:hidden" aria-label="Main navigation">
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
        <div className="flex h-14 items-center gap-2 px-4 lg:h-16 lg:px-8">
          <Link to="/app" className="text-[14px] text-obsidian lg:hidden">
            <Wordmark />
          </Link>
          <button
            onClick={() => setPaletteOpen(true)}
            className="ml-auto flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-paper px-3 text-sm text-muted hover:border-ink lg:ml-0 lg:w-80"
            aria-label="Search and quick actions"
          >
            <Search className="size-4" aria-hidden />
            <span className="hidden lg:inline">Search orders, SKUs, people…</span>
            <kbd className="ml-auto hidden rounded border border-line px-1.5 text-[11px] lg:inline">Ctrl K</kbd>
          </button>
          <Link to="/app/notifications" className="relative rounded-lg p-2.5 text-ink hover:bg-line/60 lg:ml-auto" aria-label={`Notifications: ${alertCount} unread`}>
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
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 lg:hidden" aria-label={`${area.label} sections`}>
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

      <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-6 lg:px-8 lg:pb-12">
        <Suspense fallback={<LoadingRows />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Phone bottom tabs */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden" aria-label="Main navigation">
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
