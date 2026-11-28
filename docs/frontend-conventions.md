# Frontend conventions (read before writing a screen)

KINZA HQ is a private, mobile-first PWA for four founders. Goal: **full functionality without visual clutter**. Summaries first, detail on demand, actions in sheets, no walls of tiles.

## Data: the only two ways to touch the database
- **Read** with `useList(view, { filters, order, limit })`, `useOne(view, id)` or `useCall(fn, args)` from `@/lib/queries`.
  `business_id` is added automatically. Prefer the `v_*` views (see `supabase/migrations/*0700_views_reports.sql`).
- **Write** only with `useCommand(fn, { success })`. `p_business` is added automatically. Never compute totals or stock on the client and send them as truth: the database computes them.
- Every command that changes stock or money takes an idempotency key. Use `const idem = useIdempotencyKey()`, pass `idem.key`, and call `idem.reset()` after success, so a retried submit can't double-post.
- The command signatures are the SQL functions in `supabase/migrations/`. Argument names must match exactly (`p_order`, `p`, `p_idempotency_key`…). JSON arguments (`p`) are plain JS objects.
- Money is **integer paise** everywhere. Show it with `money(paise)`. Parse input with `toPaise("1,199.50")`, which returns `NaN` if invalid. Use `MoneyField` for inputs.
- Dates: `date()`, `dateTime()`, `relative()`, `todayIST()`, `isoDate()` from `@/lib/format` (Asia/Kolkata).
- Errors: `useCommand` already shows a friendly toast (`errorMessage`). If you also show an error inside a form, use `errorMessage(e)` from `@/lib/errors`.

## Permissions
- `const { can } = useSession(); can("finance.post")`. Capabilities: operations, expense.submit, proposals, finance.post, purchasing.manage, catalog.manage, sales.manage, content.manage, settings.manage.
- Everyone can **see** everything. If the founder lacks a capability, hide the action or show it disabled with a short reason (e.g. "Only founders with finance permission can post"). The database enforces it anyway.

## UI kit (`@/components/ui/ui`, `sheet`, `data-list`, `toast`)
- Page: `PageHeader {title, subtitle, actions, back}`, then content in `Card`s.
- Lists: `DataList {rows, columns, href, isLoading, error, retry, empty, rowKey, exportName}`. It renders a table on desktop and cards on phones, plus CSV export. Mark one column `primary`. Use `hideOnMobile` for minor columns.
- Filters: `Tabs` (with counts where cheap) and `SearchInput`. Keep filter state in the URL via `useSearchParams` so links are shareable (`?view=to_ship`).
- Actions/forms: `Sheet {open, onClose, title, description, footer}` holding a `react-hook-form` form. Fields: `TextField`, `MoneyField`, `SelectField`, `TextareaField`, `Checkbox`, `Field`. Put the submit `Button variant="primary" loading={…}` in the footer (`form="id"` attribute) or the form.
- Status: `StatusBadge status=…`. Order rows show three separate badges: order / payment / fulfilment, never merged.
- Details: `Details items={[[label, value], …]}`. Numbers use the `tabular` class.
- States: `LoadingRows`, `EmptyState` (helpful copy + next action), `ErrorState`.
- Buttons: `primary` (one per view), `secondary`, `ghost`, `danger`. Touch targets are at least 44px (the defaults already are).
- Icons: `lucide-react`, `aria-hidden` when decorative.

## Rules
- No mock or hard-coded business numbers. Every figure comes from a query. Empty states are honest.
- No buttons that don't work. If something isn't built yet, say so in plain text and don't render a button for it.
- Mobile first: check at 390px wide. No horizontal page scrolling; wide content scrolls inside its own box.
- Accessible: real `<button>`/`<a>`, labels on every input, `aria-label` on icon-only buttons, visible focus, and status shown as text, never colour alone.
- Copy is plain and calm. Say what will happen ("This removes 2 units from stock and posts the sale").
- Don't edit shared files (`src/lib`, `src/components`, `src/app`, `supabase/`). If you need a change there, describe it in your report.
- Keep domain logic out of components where reasonable; small helpers live next to the feature (`features/x/…`).

## Checking your work
- Typecheck: `npx tsc -b` (fix every error in your files).
- See it: the sandbox dev server runs at http://localhost:5199 (sample data, in-browser DB, hot reload).
  `node scripts/look.mjs <outDir> 1440x900 <user#> /app/orders /app/orders/new` signs in (1 Muzammil, 2 Anas, 3 Rehan, 4 Ayan) and saves full-page screenshots, then prints console errors. Also check `390x844`. `path!click=Button name` clicks a button before the screenshot.
