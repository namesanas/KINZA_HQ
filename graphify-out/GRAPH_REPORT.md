# Graph Report - kinza-hq  (2026-11-28)

## Corpus Check
- 126 files · ~134,225 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1023 nodes · 1694 edges · 64 communities (55 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 34 edges (avg confidence: 0.75)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0be1e615`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- helpers.ts
- OrderDetailPage.tsx
- KINZA HQ
- stock-sheets.tsx
- proposals/model.ts
- purchasing/shared.tsx
- dependencies
- ui.tsx
- routes.tsx
- compilerOptions
- ProductionJobPage.tsx
- finance/shared.tsx
- devDependencies
- compilerOptions
- ExpensesPage.tsx
- ProductsPage.tsx
- ReturnsPage.tsx
- BusinessSettingsPage.tsx
- TasksPage.tsx
- ReportsPage.tsx
- format.ts
- FinanceOverviewPage.tsx
- AppShell.tsx
- main.tsx
- Business rules as implemented
- ActivityPage.tsx
- actions.tsx
- HomePage.tsx
- n
- Architecture
- Deployment
- Frontend conventions (read before writing a screen)
- CustomersPage.tsx
- Backup and restore
- make-setup-sql.mjs
- Wordmark
- ADR 0001: Architecture baseline
- ADR 0002: Accounting and inventory defaults (pending accountant review)
- look.mjs
- csv.ts
- tsconfig.json
- permissions.md
- make-icons.mjs
- CostingPage.tsx
- DocumentsPage.tsx
- backend.ts
- helpers.ts
- WeeklyReviewPage.tsx
- NotificationsPage.tsx
- queries.ts
- files.ts
- supabase-backend.ts
- KINZA HQ
- scripts
- package.json
- WorkspacePage
- lucide-react
- @tanstack/react-query
- @types/react
- @types/react-dom

## God Nodes (most connected - your core abstractions)
1. `p()` - 21 edges
2. `n()` - 20 edges
3. `compilerOptions` - 20 edges
4. `KINZA HQ` - 19 edges
5. `Business rules as implemented` - 15 edges
6. `5. Functional requirements` - 15 edges
7. `compilerOptions` - 14 edges
8. `ProposalSheet()` - 12 edges
9. `useAccounts()` - 11 edges
10. `rpc()` - 11 edges

## Surprising Connections (you probably didn't know these)
- `WorkspacePage()` --indirect_call--> `key()`  [INFERRED]
  src/features/workspace/WorkspacePage.tsx → tests/helpers.ts
- `seedSandbox()` --indirect_call--> `key()`  [INFERRED]
  src/lib/data/sandbox-seed.ts → tests/helpers.ts
- `makeWorld()` --calls--> `createLocalDb()`  [EXTRACTED]
  tests/helpers.ts → src/lib/data/local-db.ts
- `makeWorld()` --calls--> `rpc()`  [EXTRACTED]
  tests/helpers.ts → src/lib/data/local-db.ts
- `World` --references--> `SelectOptions`  [EXTRACTED]
  tests/helpers.ts → src/lib/data/local-db.ts

## Import Cycles
- None detected.

## Communities (64 total, 9 thin omitted)

### Community 0 - "helpers.ts"
Cohesion: 0.17
Nodes (18): asUser(), Claims, createLocalDb(), encode(), Migration, rpc(), select(), toDbError() (+10 more)

### Community 1 - "OrderDetailPage.tsx"
Cohesion: 0.07
Nodes (45): Action, Activity, lineStockNote(), OrderDetailPage(), Payment, ReturnRow, Shipment, ShipTo() (+37 more)

### Community 2 - "KINZA HQ"
Cohesion: 0.04
Nodes (48): 10. Security, data integrity and operational reliability, 11. Suggested repository layout, 12. Implementation roadmap and release gates, 13. Test plan and definition of done, 14. Deployment, operating costs and maintenance, 15. Open decisions / assumptions to confirm, 16. Instructions for the implementing developer / coding agent, 17. Long-term product vision (+40 more)

### Community 3 - "stock-sheets.tsx"
Cohesion: 0.10
Nodes (41): FormError(), Note(), PermissionNote(), InventoryPage(), SheetName, View, VIEWS, BusinessSettings (+33 more)

### Community 4 - "proposals/model.ts"
Cohesion: 0.11
Nodes (38): useGovernanceData(), AMOUNT_TYPES, BusinessSettings, CAPABILITIES, capLabel(), Change, deadlineFromDate(), DECIDED (+30 more)

### Community 5 - "purchasing/shared.tsx"
Cohesion: 0.09
Nodes (36): SheetName, Action, Tab, blankLine(), Form, isInt(), Line, ReceiveSheet() (+28 more)

### Community 6 - "dependencies"
Cohesion: 0.11
Nodes (19): @electric-sql/pglite, @hookform/resolvers, dependencies, @electric-sql/pglite, @hookform/resolvers, react, react-dom, react-hook-form (+11 more)

### Community 7 - "ui.tsx"
Cohesion: 0.08
Nodes (29): Column, DataList(), plain(), Badge(), btnSizes, BtnVariant, btnVariants, Button (+21 more)

### Community 8 - "routes.tsx"
Cohesion: 0.05
Nodes (38): ActivityPage, BusinessSettingsPage, CapitalPage, CostingPage, CustomersPage, DesignDetailPage, DesignsPage, DocumentsPage (+30 more)

### Community 9 - "compilerOptions"
Cohesion: 0.07
Nodes (27): DOM, DOM.Iterable, ES2022, src, vite/client, vite-plugin-pwa/client, compilerOptions, allowImportingTsExtensions (+19 more)

### Community 10 - "ProductionJobPage.tsx"
Cohesion: 0.13
Nodes (23): CompleteForm, CompleteSheet(), CostForm, CostSheet(), isInt(), IssueForm, IssueSheet(), ACTIVE_STATUSES (+15 more)

### Community 11 - "finance/shared.tsx"
Cohesion: 0.13
Nodes (18): BusinessSettings, Dot(), EntryBadges(), FounderCapital, JournalLine, JournalRow, PermissionNote(), SOURCE_LABELS (+10 more)

### Community 12 - "devDependencies"
Cohesion: 0.11
Nodes (19): devDependencies, @playwright/test, tailwindcss, @tailwindcss/vite, @types/node, typescript, vite, vite-plugin-pwa (+11 more)

### Community 13 - "compilerOptions"
Cohesion: 0.09
Nodes (21): ES2023, node, scripts, tests, vite.config.ts, vitest.config.ts, compilerOptions, allowImportingTsExtensions (+13 more)

### Community 14 - "ExpensesPage.tsx"
Cohesion: 0.14
Nodes (16): TransferFormBody(), AddExpenseForm(), AddForm, Evidence(), Expense, ExpenseSheet(), ExpensesPage(), isUrl() (+8 more)

### Community 15 - "ProductsPage.tsx"
Cohesion: 0.15
Nodes (11): Variant, FormValues, ProductNewPage(), columns, Row, View, VIEWS, CATEGORIES (+3 more)

### Community 16 - "ReturnsPage.tsx"
Cohesion: 0.12
Nodes (10): columns, KIND, Location, Mode, ReceiveForm(), ReturnLine, ReturnRow, units() (+2 more)

### Community 17 - "BusinessSettingsPage.tsx"
Cohesion: 0.15
Nodes (7): OperationalCard(), OpForm, toForm(), Channel, LINKS, SettingsNav(), Invitation

### Community 18 - "TasksPage.tsx"
Cohesion: 0.17
Nodes (13): BOARD_STATUSES, isOverdue(), Task, ALL_STATUSES, Comment, PRIORITIES, PRIORITY_RANK, sortTasks() (+5 more)

### Community 19 - "ReportsPage.tsx"
Cohesion: 0.17
Nodes (11): ProfitLossCard(), Range, RANGES, ReportsPage(), rupees(), StockRow, StockValueCard(), TrialBalanceCard() (+3 more)

### Community 20 - "format.ts"
Cohesion: 0.14
Nodes (6): date(), dateFmt, dateTimeFmt, inr, inrWhole, relative()

### Community 21 - "FinanceOverviewPage.tsx"
Cohesion: 0.23
Nodes (9): MonthCard(), Reconciliation, ReinvestmentCard(), addMonthsISO(), daysBetween(), lastDayOfMonth(), monthRange(), pad() (+1 more)

### Community 22 - "AppShell.tsx"
Cohesion: 0.18
Nodes (11): AppShell(), useOnline(), Wordmark(), RequireSession(), ResetPasswordPage(), ACTIONS, CommandPalette(), Result (+3 more)

### Community 23 - "main.tsx"
Cohesion: 0.22
Nodes (7): routes, UpdatePrompt(), Ctx, Toast, ToastProvider(), queryClient, router

### Community 24 - "Business rules as implemented"
Cohesion: 0.12
Nodes (15): Business rules as implemented, Capital, Costing, Designs (Phase 2), Document vault, Ledger, Meetings, Notifications (+7 more)

### Community 25 - "ActivityPage.tsx"
Cohesion: 0.12
Nodes (20): p(), Activity, ActivityPage(), endOfDay(), ENTITY_TYPES, recordHref(), startOfDay(), describeActivity() (+12 more)

### Community 26 - "actions.tsx"
Cohesion: 0.22
Nodes (6): AddMoneyAccountSheet(), amountRules, CapitalForm, RecordCapitalSheet(), TransferForm, TransferSheet()

### Community 27 - "HomePage.tsx"
Cohesion: 0.38
Nodes (6): Dashboard, greeting(), HomePage(), Range, RANGE_LABEL, rangeDates()

### Community 28 - "n"
Cohesion: 0.32
Nodes (8): RecordCapitalForm(), CapitalPage(), FounderRow(), ApproveForm(), CapitalCard(), MoneyCard(), n(), useFounderCapital()

### Community 29 - "Architecture"
Cohesion: 0.29
Nodes (6): Architecture, Concurrency, Domains (migration → feature folders), Offline behaviour, Principles, Two runtime modes (same migrations)

### Community 30 - "Deployment"
Cohesion: 0.29
Nodes (6): 1. Accounts (company-owned, shared), 2. Database, 3. Frontend, 4. Release pipeline, Before production use (release gate from the handoff), Deployment

### Community 31 - "Frontend conventions (read before writing a screen)"
Cohesion: 0.29
Nodes (6): Checking your work, Data: the only two ways to touch the database, Frontend conventions (read before writing a screen), Permissions, Rules, UI kit (`@/components/ui/ui`, `sheet`, `data-list`, `toast`)

### Community 32 - "CustomersPage.tsx"
Cohesion: 0.33
Nodes (3): columns, Customer, maskPhone()

### Community 33 - "Backup and restore"
Cohesion: 0.40
Nodes (4): Backup and restore, Daily export (any plan), Restore test (do it before going live, then quarterly), Who

### Community 34 - "make-setup-sql.mjs"
Cohesion: 0.40
Nodes (4): json, placeholder, setup, total

### Community 35 - "Wordmark"
Cohesion: 0.09
Nodes (46): ApproveVersionSheet(), DesignForm, DesignFormSheet(), LinkProductSheet(), MoveStageSheet(), ProductOption, Proposal, RefMode (+38 more)

### Community 37 - "ADR 0001: Architecture baseline"
Cohesion: 0.50
Nodes (3): ADR 0001: Architecture baseline, Consequences, Decision

### Community 38 - "ADR 0002: Accounting and inventory defaults (pending accountant review)"
Cohesion: 0.50
Nodes (3): ADR 0002: Accounting and inventory defaults (pending accountant review), Decision, Why

### Community 39 - "look.mjs"
Cohesion: 0.50
Nodes (3): logs, [outDir, size = "1440x900", user = "2", ...paths], [width, height]

### Community 47 - "CostingPage.tsx"
Cohesion: 0.13
Nodes (22): bpsInput(), CostEstimate, CostForm, CostingDefaults, CostInputs, CostResult, EMPTY_FORM, estimate() (+14 more)

### Community 48 - "DocumentsPage.tsx"
Cohesion: 0.16
Nodes (22): ArchiveControl(), DocumentSheet(), DocumentsPage(), EditForm(), NewVersionForm(), UploadForm, UploadSheet(), useGroupUpdate() (+14 more)

### Community 49 - "backend.ts"
Cohesion: 0.17
Nodes (11): AuthUser, Backend, getBackend(), Mode, Filter, Capability, Ctx, Membership (+3 more)

### Community 50 - "helpers.ts"
Cohesion: 0.30
Nodes (13): balance(), expectCode(), fund(), key(), loadMigrations(), makeWorld(), MIGRATIONS_DIR, printTees() (+5 more)

### Community 51 - "WeeklyReviewPage.tsx"
Cohesion: 0.25
Nodes (10): addDays(), fromUTC(), groupMoves(), int(), mondayOf(), num(), toUTC(), validDate() (+2 more)

### Community 52 - "NotificationsPage.tsx"
Cohesion: 0.23
Nodes (11): isSnoozed(), kindLabel(), KINDS, Notification, NotificationRow(), NotificationsPage(), SettingsSheet(), SNOOZE (+3 more)

### Community 53 - "queries.ts"
Cohesion: 0.26
Nodes (10): SelectOptions, errorMessage(), MESSAGES, newKey(), useCall(), useCommand(), useIdempotencyKey(), useList() (+2 more)

### Community 54 - "files.ts"
Cohesion: 0.31
Nodes (9): ALLOWED_TYPES, checkFile(), fileUrl(), idb(), idbGet(), idbPut(), mimeFor(), openFile() (+1 more)

### Community 55 - "supabase-backend.ts"
Cohesion: 0.29
Nodes (8): DbError, createSupabaseBackend(), sendMagicLink(), sendPasswordReset(), signInWithPassword(), signOutEverywhere(), supabase(), updatePassword()

### Community 56 - "KINZA HQ"
Cohesion: 0.22
Nodes (8): Commands, Docs, Implementation status, KINZA HQ, Known limitations, Open decisions are editable, not hard-coded, Quick start (no accounts needed), Setup for real use (Supabase)

### Community 57 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dev, dev:sandbox, preview, test, test:watch, typecheck

### Community 58 - "package.json"
Cohesion: 0.40
Nodes (4): name, private, type, version

## Knowledge Gaps
- **366 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+361 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `p()` connect `ActivityPage.tsx` to `OrderDetailPage.tsx`, `Wordmark`, `proposals/model.ts`, `purchasing/shared.tsx`, `routes.tsx`, `finance/shared.tsx`, `ExpensesPage.tsx`, `ProductsPage.tsx`, `DocumentsPage.tsx`, `TasksPage.tsx`, `ReportsPage.tsx`, `NotificationsPage.tsx`, `WeeklyReviewPage.tsx`?**
  _High betweenness centrality (0.292) - this node is a cross-community bridge._
- **Why does `ProposalSheet()` connect `proposals/model.ts` to `ActivityPage.tsx`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Why does `DesignFormSheet()` connect `Wordmark` to `ActivityPage.tsx`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Are the 20 inferred relationships involving `p()` (e.g. with `describeActivity()` and `DesignFormSheet()`) actually correct?**
  _`p()` has 20 INFERRED edges - model-reasoned connections that need verification._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _366 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `OrderDetailPage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06516290726817042 - nodes in this community are weakly interconnected._
- **Should `KINZA HQ` be split into smaller, more focused modules?**
  _Cohesion score 0.04081632653061224 - nodes in this community are weakly interconnected._