# Architecture

```
Phone / desktop browser (installable PWA)
        │  HTTPS
React + TypeScript SPA (Vite, Tailwind, TanStack Query, react-hook-form)
        │  supabase-js: reads = SELECT on views (RLS), writes = RPC to command functions
Supabase Auth ── PostgreSQL
                   ├─ public tables (RLS: members read; nobody writes directly)
                   ├─ public command functions (SECURITY DEFINER, one transaction each)
                   ├─ public v_* views (security_invoker → the reader's RLS applies)
                   ├─ app.* internal helpers (not exposed over the API)
                   └─ append-only ledgers: stock_movements, journal_*, audit_events, vote_events
```

## Principles
- **Modular monolith.** One database and one app. Domains are separated by migration file and by `src/features/*`.
- **The database is the source of truth and the referee.** Every rule that protects money, stock or governance is enforced in SQL, not in the UI: balances never go negative, stock is never oversold, ledgers balance, votes are counted from frozen rules, and approvals are checked before spending.
- **Commands, not table writes.** The browser can only `SELECT` (filtered by RLS) and call named command functions. Each command:
  1. checks the authenticated membership and capability (`app.require`),
  2. takes an idempotency key where money/stock move (`app.idem_begin/finish`: an identical retry returns the first result, and a changed payload is rejected),
  3. locks rows in a deterministic order (`select … for update`) so concurrent founders can't oversell,
  4. validates state transitions and amounts,
  5. writes movements, journal entries and audit events,
  6. commits or rolls back as one unit.
- **Derived numbers.** Dashboard, reports and reconciliation are computed from posted records every time, with no manually kept totals.
- **Corrections are new records.** Journal entries, stock movements, audit events and vote events reject UPDATE/DELETE (`app.forbid_mutation`). Use reversals and adjustments.

## Domains (migration → feature folders)
| Migration | Domain | Screens |
|---|---|---|
| 0100 foundation | businesses, settings (open decisions), founders, memberships, audit, idempotency, refs | Settings |
| 0200 finance_ledger | accounts, journal, capital, transfers, reversals | Finance |
| 0250 governance_tasks | proposals, votes, tasks | Proposals, Tasks |
| 0300 catalog_inventory | suppliers, products, variants, stock items, locations, movements, balances, reservations | Products, Inventory, Suppliers |
| 0400 purchasing_expenses | POs, goods receipts, supplier bills/payments, expenses, spending approvals | Purchases, Expenses |
| 0500 orders_returns | channels, customers, orders, shipments, payments, returns | Orders, Customers, Returns |
| 0600 production | print jobs, inputs, costs | Production |
| 0700 views_reports | read models, dashboard, P&L, reconciliation, search, invitations, setup | Home, Reports |
| 0900 grants | deny-by-default privileges | — |

## Two runtime modes (same migrations)
- **supabase** (`npm run dev`, production): Supabase Postgres + Auth.
- **sandbox** (`npm run dev:sandbox`): PGlite (Postgres compiled to WebAssembly) inside the browser, persisted to IndexedDB, with clearly labelled sample data created through the real commands. Used for practice, demos and UI development. A small shim provides `auth.uid()` and `auth.jwt()` and the `authenticated` role, so RLS and permissions behave the same.

The automated tests use the same PGlite path in Node (`tests/`).

## Offline behaviour
The PWA caches only the app shell (JS/CSS/HTML/icons). It never caches API responses or customer data. With no connection:
- the app opens and shows an offline banner,
- commands refuse to run ("You're offline… nothing was saved") before any request is made,
- nothing is ever shown as posted unless the database committed it.

Offline drafts are not implemented (optional in the handoff).

## Concurrency
Stock allocation locks the relevant `stock_balances` rows (`FOR UPDATE`, ordered by item) before checking availability, so two founders confirming orders for the last unit at the same moment serialise and the second gets `insufficient_stock`. The automated tests check this sequentially on PGlite (single connection). A true parallel test needs a real Postgres (see `docs/deployment.md` → "Before production").
