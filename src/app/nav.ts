import { Home, ShoppingBag, Boxes, Wallet, LayoutGrid, type LucideIcon } from "lucide-react";

export interface NavArea {
  key: string;
  label: string;
  icon: LucideIcon;
  to: string;
  links: { to: string; label: string }[];
}

/** Five primary areas (bottom tabs on phones, sidebar sections on desktop). */
export const AREAS: NavArea[] = [
  { key: "home", label: "Home", icon: Home, to: "/app", links: [{ to: "/app", label: "Overview" }, { to: "/app/notifications", label: "Notifications" }, { to: "/app/review", label: "Weekly review" }, { to: "/app/activity", label: "Activity" }] },
  {
    key: "commerce", label: "Commerce", icon: ShoppingBag, to: "/app/orders",
    links: [
      { to: "/app/orders", label: "Orders" },
      { to: "/app/web-orders", label: "Website orders" },
      { to: "/app/products", label: "Products" },
      { to: "/app/costing", label: "Costing" },
      { to: "/app/customers", label: "Customers" },
      { to: "/app/returns", label: "Returns" },
      { to: "/app/channels", label: "Channels & import" },
    ],
  },
  {
    key: "operations", label: "Operations", icon: Boxes, to: "/app/inventory",
    links: [
      { to: "/app/inventory", label: "Inventory" },
      { to: "/app/purchases", label: "Purchases" },
      { to: "/app/suppliers", label: "Suppliers" },
      { to: "/app/production", label: "Production" },
    ],
  },
  {
    key: "finance", label: "Finance", icon: Wallet, to: "/app/finance",
    links: [
      { to: "/app/finance", label: "Overview" },
      { to: "/app/finance/transactions", label: "Transactions" },
      { to: "/app/finance/expenses", label: "Expenses" },
      { to: "/app/finance/capital", label: "Capital" },
      { to: "/app/finance/settlements", label: "Settlements" },
      { to: "/app/finance/reports", label: "Reports" },
    ],
  },
  {
    key: "workspace", label: "Workspace", icon: LayoutGrid, to: "/app/workspace",
    links: [
      { to: "/app/workspace", label: "Overview" },
      { to: "/app/tasks", label: "Tasks" },
      { to: "/app/proposals", label: "Proposals" },
      { to: "/app/designs", label: "Designs" },
      { to: "/app/marketing", label: "Marketing" },
      { to: "/app/content", label: "Content" },
      { to: "/app/meetings", label: "Meetings" },
      { to: "/app/documents", label: "Documents" },
      { to: "/app/settings/business", label: "Settings" },
    ],
  },
];

export function areaFor(path: string): NavArea {
  if (path === "/app" || /^\/app\/(notifications|activity|review)/.test(path)) return AREAS[0];
  if (/^\/app\/(orders|web-orders|products|costing|customers|returns|channels)/.test(path)) return AREAS[1];
  if (/^\/app\/(inventory|purchases|suppliers|production)/.test(path)) return AREAS[2];
  if (path.startsWith("/app/finance")) return AREAS[3];
  return AREAS[4];
}
