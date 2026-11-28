import { NavLink } from "react-router-dom";
import { cx } from "@/components/ui/ui";

const LINKS = [
  { to: "/app/settings/business", label: "Business" },
  { to: "/app/settings/team", label: "Team" },
  { to: "/app/settings/profile", label: "Profile" },
  { to: "/app/settings/integrations", label: "Integrations" },
  { to: "/app/activity", label: "Audit log" },
];

/** Sub-navigation shared by the settings pages. */
export function SettingsNav() {
  return (
    <nav aria-label="Settings sections" className="-mx-1 mb-6 flex gap-1 overflow-x-auto pb-1">
      {LINKS.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          className={({ isActive }) =>
            cx("flex h-9 shrink-0 items-center rounded-full px-3.5 text-sm transition-colors", isActive ? "bg-obsidian text-ivory" : "text-muted hover:bg-line/60 hover:text-ink")
          }
        >
          {l.label}
        </NavLink>
      ))}
    </nav>
  );
}
