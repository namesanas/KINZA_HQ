# KINZA HQ

Private, mobile-first business workspace for the four KINZA NOIR founders. It covers orders, stock, purchasing, printing, finance, capital, proposals and votes, and tasks: one auditable source of truth instead of spreadsheets and chat messages.

Built from `docs/product-requirements.md` (the developer handoff). Internal management records only: **not** proof of incorporation, equity, GST registration or tax compliance.

- **New to this? Start with [docs/how-to-make-changes.md](docs/how-to-make-changes.md)**: the beginner routine for changing and deploying HQ and the website.

## Quick start (no accounts needed)
```bash
npm install
npm run dev:sandbox        # http://localhost:5173 (practice DB in your browser, sample data)
```
Pick a founder to act as. The sandbox runs the **real** database migrations inside the browser (PGlite). Everything you do follows the same rules as production, and nothing leaves your device. "Reset sandbox data" is on the sign-in screen.

## Commands
| Command | What it does |
|---|---|
| `npm run dev:sandbox` | App + in-browser practice database with labelled sample data |
| `npm run dev` | App against Supabase (needs `.env`, see below) |
| `npm test` | Applies every migration to a fresh Postgres (PGlite) and runs the business-invariant tests (handoff §13) |
| `npx tsc -b` | Typecheck |
| `npm run build` | Production build → `dist/` |
| `node scripts/make-setup-sql.mjs` | One-time production setup SQL from `supabase/seed/founders.json` |
| `node scripts/look.mjs out 390x844 2 /app/orders` | Screenshot pages in the sandbox as founder #2 (Playwright + installed Edge) |

## Setup for real use (Supabase)
Full steps are in **docs/deployment.md**. In short:
1. Create a company-owned Supabase project. Run `supabase link` and `supabase db push`. Turn **off** public sign-ups.
2. Put the founders' real emails in `supabase/seed/founders.json`, run `node scripts/make-setup-sql.mjs`, and run the generated SQL once in the Supabase SQL editor. This creates the business, the founders (25% each, ₹3,000 **committed**, no cash), invitations, chart of accounts and channels.
3. Invite the four emails from Supabase → Authentication → Users. On first sign-in each founder is linked to their founder record automatically (**invitation-only**; there is no public sign-up).
4. Copy `.env.example` to `.env` (or set the variables on your host): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. **Never** put the service-role key in the app.
5. Deploy `dist/` to a static host with an SPA fallback. Install the app from the browser menu ("Add to Home screen").

## Open decisions are editable, not hard-coded
Reinvestment start date, voting thresholds, the spending approval limit, revenue recognition, wastage policy, capabilities, ownership and commitments are all settings (**Workspace → Settings → Business**). Governance settings change only through a passed founder **proposal**, which applies the exact values that were voted on. Unset decisions (e.g. reinvestment start, spending limit) are flagged on the Home screen. See `docs/business-rules.md`.

## Implementation status
| Module | Status |
|---|---|
| Auth (invite-only), founders, capabilities, RLS, audit log | implemented, tested |
| Home dashboard, needs-attention, global search, activity log | implemented, browser-checked |
| Catalogue (products, variants, SKUs) | implemented, browser-checked |
| Inventory ledger, reservations, corrections, transfers, quarantine, write-offs | implemented, tested |
| Suppliers, purchase orders, goods receipt, supplier bills & payments, quick purchase | implemented, tested |
| Printing / production (issue, costs, QC completion) | implemented, tested |
| Orders (all channels, manual), fulfilment, payments, refunds, cancellations | implemented, tested |
| Returns (quarantine → inspection → restock / write-off) | implemented, tested |
| Finance ledger, capital, transfers, expenses & reimbursements, reversals, manual entries | implemented, tested |
| Reports: P&L, trial balance, stock valuation, reconciliation, CSV exports | implemented |
| Proposals & votes (frozen rules, versions, apply), spending approval gate | implemented, tested |
| Tasks with comments | implemented, browser-checked |
| Design pipeline (stages, rights check, frozen artwork versions, launch performance) | implemented, tested |
| Product costing calculator with saved scenarios | implemented, tested |
| Meeting notes, permanent decisions, action items | implemented, tested |
| Document vault (private, versioned, never deleted; receipts/invoices/artwork attachments) | implemented, tested |
| Notification centre (per founder, dedupe, snooze, mute) | implemented, tested |
| Weekly business review (printable) | implemented, tested |
| Channels, listing IDs, CSV order import (preview, no duplicates, row report) | implemented, tested |
| Marketplace settlements with fees and discrepancy flags | implemented, tested |
| Marketing: campaigns with sourced metrics, discount codes, influencers, follow-ups | implemented, tested |
| Content studio: pipeline, calendar, approval gate, sourced engagement | implemented, tested |
| PWA install, offline banner, update prompt | implemented |
| **Deployed to Supabase / hosting** | **not yet**: needs company accounts (docs/deployment.md) |
| Live marketplace / courier / payment / social API connections (need eligibility + API terms checked first); barcode scanning, forecasting, AI (Phase 4); push/email alerts, recurring tasks | **not started** |

"Tested" means covered by `npm test` (database level, PGlite). "Browser-checked" means the flows were clicked through in the sandbox at desktop and phone widths. True concurrent-transaction tests and a backup/restore drill must run against the real Supabase project before production (release gate in docs/deployment.md).

## Docs
- `docs/architecture.md`: how it fits together and why
- `docs/business-rules.md`: every rule and default, and where each decision lives
- `docs/permissions.md`: capabilities and who holds them
- `docs/deployment.md`: setup, security headers, release pipeline, go-live checklist
- `docs/backup-restore.md`: daily export and restore drill
- `docs/frontend-conventions.md`: how screens are built
- `docs/decisions/`: architecture decision records

## Known limitations
- Shipments are whole-order (partial shipments are blocked, not mis-recorded).
- Tax/GST fields are refused until an accountant-approved tax setup exists.
- Uploaded files that fail to register stay as orphan bytes in storage (rare; harmless, private).
- No push or email notifications yet; the in-app notification centre refreshes every 2 minutes.
- Lists refresh on focus and after every change (no realtime subscriptions yet).
- The chart of accounts and accounting defaults (docs/decisions/0002) need an accountant's review.
