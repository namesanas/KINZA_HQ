import { lazy } from "react";
import { Navigate, type RouteObject } from "react-router-dom";
import AppShell from "./AppShell";
import { RequireSession } from "./auth/RequireSession";
import LoginPage from "./auth/LoginPage";
import ResetPasswordPage from "./auth/ResetPasswordPage";

const p = <T extends { default: React.ComponentType }>(f: () => Promise<T>) => lazy(f);

const HomePage = p(() => import("@/features/home/HomePage"));
const NotificationsPage = p(() => import("@/features/home/NotificationsPage"));
const ActivityPage = p(() => import("@/features/activity/ActivityPage"));
const WeeklyReviewPage = p(() => import("@/features/review/WeeklyReviewPage"));
const CostingPage = p(() => import("@/features/costing/CostingPage"));
const DesignsPage = p(() => import("@/features/designs/DesignsPage"));
const DesignDetailPage = p(() => import("@/features/designs/DesignDetailPage"));
const MeetingsPage = p(() => import("@/features/meetings/MeetingsPage"));
const MeetingDetailPage = p(() => import("@/features/meetings/MeetingDetailPage"));
const DocumentsPage = p(() => import("@/features/documents/DocumentsPage"));
const MarketingPage = p(() => import("@/features/marketing/MarketingPage"));
const ContentPage = p(() => import("@/features/content/ContentPage"));
const ChannelsPage = p(() => import("@/features/channels/ChannelsPage"));
const SettlementsPage = p(() => import("@/features/finance/SettlementsPage"));

const OrdersPage = p(() => import("@/features/orders/OrdersPage"));
const WebOrdersPage = p(() => import("@/features/web-orders/WebOrdersPage"));
const OrderEditPage = p(() => import("@/features/orders/OrderEditPage"));
const OrderDetailPage = p(() => import("@/features/orders/OrderDetailPage"));
const ReturnsPage = p(() => import("@/features/returns/ReturnsPage"));
const CustomersPage = p(() => import("@/features/customers/CustomersPage"));
const ProductsPage = p(() => import("@/features/products/ProductsPage"));
const ProductNewPage = p(() => import("@/features/products/ProductNewPage"));
const ProductDetailPage = p(() => import("@/features/products/ProductDetailPage"));

const InventoryPage = p(() => import("@/features/inventory/InventoryPage"));
const StockItemPage = p(() => import("@/features/inventory/StockItemPage"));
const PurchasesPage = p(() => import("@/features/purchasing/PurchasesPage"));
const PurchaseOrderPage = p(() => import("@/features/purchasing/PurchaseOrderPage"));
const SuppliersPage = p(() => import("@/features/purchasing/SuppliersPage"));
const ProductionPage = p(() => import("@/features/production/ProductionPage"));
const ProductionJobPage = p(() => import("@/features/production/ProductionJobPage"));

const FinanceOverviewPage = p(() => import("@/features/finance/FinanceOverviewPage"));
const TransactionsPage = p(() => import("@/features/finance/TransactionsPage"));
const ExpensesPage = p(() => import("@/features/finance/ExpensesPage"));
const CapitalPage = p(() => import("@/features/finance/CapitalPage"));
const ReportsPage = p(() => import("@/features/finance/ReportsPage"));

const WorkspacePage = p(() => import("@/features/workspace/WorkspacePage"));
const TasksPage = p(() => import("@/features/tasks/TasksPage"));
const ProposalsPage = p(() => import("@/features/proposals/ProposalsPage"));
const ProposalDetailPage = p(() => import("@/features/proposals/ProposalDetailPage"));

const ProfileSettingsPage = p(() => import("@/features/settings/ProfileSettingsPage"));
const BusinessSettingsPage = p(() => import("@/features/settings/BusinessSettingsPage"));
const TeamSettingsPage = p(() => import("@/features/settings/TeamSettingsPage"));
const IntegrationsSettingsPage = p(() => import("@/features/settings/IntegrationsSettingsPage"));

export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/app" replace /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  {
    path: "/app",
    element: (
      <RequireSession>
        <AppShell />
      </RequireSession>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: "notifications", element: <NotificationsPage /> },
      { path: "activity", element: <ActivityPage /> },
      { path: "review", element: <WeeklyReviewPage /> },
      { path: "costing", element: <CostingPage /> },
      { path: "designs", element: <DesignsPage /> },
      { path: "designs/:id", element: <DesignDetailPage /> },
      { path: "meetings", element: <MeetingsPage /> },
      { path: "meetings/:id", element: <MeetingDetailPage /> },
      { path: "documents", element: <DocumentsPage /> },
      { path: "marketing", element: <MarketingPage /> },
      { path: "content", element: <ContentPage /> },
      { path: "channels", element: <ChannelsPage /> },
      { path: "finance/settlements", element: <SettlementsPage /> },

      { path: "orders", element: <OrdersPage /> },
      { path: "web-orders", element: <WebOrdersPage /> },
      { path: "orders/new", element: <OrderEditPage /> },
      { path: "orders/:id/edit", element: <OrderEditPage /> },
      { path: "orders/:id", element: <OrderDetailPage /> },
      { path: "returns", element: <ReturnsPage /> },
      { path: "customers", element: <CustomersPage /> },
      { path: "products", element: <ProductsPage /> },
      { path: "products/new", element: <ProductNewPage /> },
      { path: "products/:id", element: <ProductDetailPage /> },

      { path: "inventory", element: <InventoryPage /> },
      { path: "inventory/:id", element: <StockItemPage /> },
      { path: "purchases", element: <PurchasesPage /> },
      { path: "purchases/:id", element: <PurchaseOrderPage /> },
      { path: "suppliers", element: <SuppliersPage /> },
      { path: "production", element: <ProductionPage /> },
      { path: "production/:id", element: <ProductionJobPage /> },

      { path: "finance", element: <FinanceOverviewPage /> },
      { path: "finance/transactions", element: <TransactionsPage /> },
      { path: "finance/expenses", element: <ExpensesPage /> },
      { path: "finance/capital", element: <CapitalPage /> },
      { path: "finance/reports", element: <ReportsPage /> },

      { path: "workspace", element: <WorkspacePage /> },
      { path: "tasks", element: <TasksPage /> },
      { path: "proposals", element: <ProposalsPage /> },
      { path: "proposals/:id", element: <ProposalDetailPage /> },

      { path: "settings", element: <Navigate to="/app/settings/business" replace /> },
      { path: "settings/profile", element: <ProfileSettingsPage /> },
      { path: "settings/business", element: <BusinessSettingsPage /> },
      { path: "settings/team", element: <TeamSettingsPage /> },
      { path: "settings/integrations", element: <IntegrationsSettingsPage /> },
      { path: "settings/audit", element: <Navigate to="/app/activity" replace /> },
      { path: "*", element: <Navigate to="/app" replace /> },
    ],
  },
  { path: "*", element: <Navigate to="/app" replace /> },
];
