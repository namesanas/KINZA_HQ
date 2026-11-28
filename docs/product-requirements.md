# KINZA HQ
## Product requirements, technical architecture and implementation handoff

**Version:** 1.0 — proposed implementation baseline  
**Project:** KINZA NOIR internal business management platform  
**Audience:** Founders, software developers and coding agents (including Codex)  
**Status:** Planning handoff; implementation not yet verified or deployed  
**Classification:** Internal / confidential

---

## 1. Executive summary

KINZA HQ is a private, mobile-first business operating system for KINZA NOIR, an early-stage clothing brand. The business buys blank garments and other materials, develops original trend-related designs, prints or outsources printing, and sells finished products through direct and marketplace channels.

All four founders should be able to open the same application from their phones and computers, see a consistent view of the business, and perform their assigned work without relying on disconnected spreadsheets or chat messages. HQ must provide a single source of truth for what comes into the business, what goes out, who did what, what is in stock, what is owed, what has sold and what needs attention.

The primary design objective is **comprehensive functionality without visual clutter**. The app should feel like a premium, organised workspace, not a traditional, densely packed ERP. Use progressive disclosure, clear navigation, fast search, focused detail screens and shared operational records.

The project must be inexpensive to start, practical for four users and capable of growing with the business. Prioritise correctness, usability and data ownership over expensive integrations or AI features. Do not delay the first clothing sales to finish every optional module.

### Core outcomes

- Replace fragmented operational records with one auditable system.
- Track every physical stock movement, order, expense, payment and founder contribution.
- Coordinate product development, content, sales and shared fulfilment.
- Provide equal visibility to the four founders while enforcing accountable editing and approvals.
- Automate routine data propagation: an order, stock movement or financial event should update related records without duplicate entry.
- Support a future customer storefront and marketplace integrations through a stable backend.

## 2. Business context and confirmed founding terms

| Founder | Designation | Primary responsibility |
|---|---|---|
| Muzammil Parvez | Co-Founder & Chief Executive Officer (CEO) | Business, finance, budgets, commercial planning and vendor negotiations |
| Anas Khan | Co-Founder & Chief Product and Technology Officer (CPTO) | Product design, design assets, product development, web development and technology |
| Rehan Rana | Co-Founder & Chief Marketing Officer (CMO) | Marketing, sales, campaigns, channels and customer relationships |
| Mohd Ayan | Co-Founder & Head of Content and Creative Media | Reels, photography, editing, content and publishing plans |

Operations are shared: sourcing, printing, inspection, inventory, packing, dispatch and major business decisions. The application should support assignment of a rotating operations coordinator without changing founder ownership.

| Business term | Agreed baseline |
|---|---|
| Founders | Four |
| Initial committed contribution | INR 3,000 each |
| Total committed capital | INR 12,000 |
| Agreed ownership interest | 25% each |
| Profit and loss sharing | Equal, 25% each |
| Profit reinvestment | 100% during the first six months |
| Voting | One vote per founder |
| Legal structure | Initially informal; formal registration to be decided |

The previously drafted agreement proposed three of four approvals for ordinary collective decisions and unanimous approval for major commitments. Treat these as the initial configurable voting rules pending confirmation of the final signed agreement. Do not hard-code spending thresholds or assume authority to pay funds. Track committed capital separately from money actually received. The six-month period must start on a founder-confirmed date, not an arbitrary system date. Reinvestment means retaining distributable profit, not treating all revenue or cash as profit. These records are internal management records, not proof of legal incorporation, statutory equity or tax compliance.

## 3. Product boundaries

### In scope

Private founder accounts; business dashboards; stock and movement ledgers; purchasing and vendors; product catalogues and variants; printing and production; orders and shipping; returns and refunds; cash and accounting records; product costing; customer records; marketing and content workspaces; tasks; proposals and votes; document storage; reports; notifications; exports; audit and administrative tools.

### Outside the initial release

Public shopping site, payment gateway processing, direct bank transfers, automated marketplace onboarding, statutory GST filing, payroll, native mobile apps, fully offline concurrent writes, custom model training, AI-generated business decisions and autonomous purchasing. Future integrations are permitted but must not be prerequisites for core workflows.

## 4. UX and information architecture

### Visual design system

- Premium, understated visual identity: obsidian (#141414), ivory (#F5F1E9), muted champagne (#B59B70), neutral greys. These are proposed brand tokens, not final requirements.
- Light mode by default for legible operational tables; optional dark mode using the same semantic tokens. Reserve red, amber and green for actual statuses, with text/icons as non-colour indicators.
- Use a restrained serif for wordmark/headlines only; readable sans-serif for all operational text. Avoid tiny text, gold-on-white low contrast and excessive decorative cards.
- Consistent spacing scale, typography, status labels, table patterns and forms; accessible contrast, keyboard support, clear focus states and comfortable touch targets.
- Desktop: collapsible left sidebar, top search, contextual toolbar, main workspace; use a right detail panel when appropriate. Mobile: five bottom tabs, full-screen detail pages and bottom-sheet quick actions. Preserve browser back behaviour, deep links and filters.
- Hide secondary controls behind contextual menus. Show summaries first; drill into detail on demand. No giant wall of tiles. Use skeletons, helpful empty states, loading/error feedback and clear save/unsaved indicators.

### Navigation and routes (proposed)

| Main area | Screen / route |
|---|---|
| Home | `/app`, `/app/notifications`, `/app/activity` |
| Commerce | `/app/orders`, `/app/orders/:id`, `/app/products`, `/app/customers`, `/app/returns` |
| Operations | `/app/inventory`, `/app/inventory/:id`, `/app/purchases`, `/app/suppliers`, `/app/production`, `/app/shipments` |
| Finance | `/app/finance`, `/app/finance/transactions`, `/app/finance/expenses`, `/app/finance/capital`, `/app/finance/reports` |
| Workspace | `/app/workspace`, `/app/designs`, `/app/marketing`, `/app/content`, `/app/tasks`, `/app/proposals`, `/app/documents` |
| Settings | `/app/settings/profile`, `/app/settings/team`, `/app/settings/business`, `/app/settings/integrations`, `/app/settings/audit` |

Routes may change to match the framework. Keep URLs stable and shareable. More complex lists should support filtering, sorting, pagination, saved views and export. On mobile, render compact cards or responsive tables rather than forcing wide horizontal layouts.

### Home screen

Show founder-specific greeting, cash balance, period revenue, pending orders, available stock and urgent exceptions. Provide an action queue (low stock, orders awaiting shipment, pending approvals, tasks due), a small sales trend and a short recent activity list. Each metric links to its underlying record list, with the date range and metric definition visible. Display zero/empty states honestly; never show mock data in production.

Suggested layout:

```text
KINZA HQ                   Search                 Alerts   Profile
-----------------------------------------------------------------
Overview                               Date range [This month v]
[ Cash balance ] [ Net sales ] [ Open orders ] [ Stock available ]

[ Sales performance chart         ] [ Needs attention           ]
[                                 ] [ 2 pending dispatches      ]
[                                 ] [ 1 low-stock SKU           ]

[ My tasks / approvals ]             [ Recent business activity ]
-----------------------------------------------------------------
Home       Commerce       Operations       Finance       Workspace
```

### Global search and quick actions

Search authorised records by order ID, customer, SKU, product, supplier, transaction reference, task title and document title. Group results by entity, allow keyboard navigation on desktop, and link directly to records. Search only metadata initially; full document-content search can come later. Respect server-side permissions and do not expose private files in search previews.

Quick actions: create order, receive stock, add expense, create product, record payment, assign task, scan code, create proposal. Use context-sensitive defaults and a common command palette on desktop. Never execute stock or financial changes from a search suggestion without a validated action and explicit submission.

## 5. Functional requirements

### 5.1 Authentication, users and access

- Invitation-only signup with four initial founder accounts; no public registration.
- Unique identity per founder. No shared credentials. Support sign-in, sign-out, password reset and session revocation; enable MFA where feasible.
- Shared read visibility into operational, financial and company records for active founders. Restrict edits and approval actions according to responsibility and agreed policy.
- Record author, updater, timestamps and actor on every critical mutation. Do not allow client-supplied actor IDs to override the authenticated identity.
- Founder departure/access revocation must preserve historical records. Distinguish authentication accounts from founder ownership records.
- Profiles show responsibilities, assigned tasks and personal dashboard preferences.

### 5.2 Product catalogue and design studio

Maintain separate concepts for blank garment SKU, sellable product, sellable variant and design asset. A product can have multiple sizes/colours; a blank SKU can supply multiple printed designs. Store SKU, collection, title, description, size, colour, fabric/GSM where known, care instructions, cost history, selling price, photos, design version and active/archive state.

Design pipeline: idea → researching → designing → sample requested → sample review → approved → ready to launch → launched → archived. Allow rejection, revision and cancellation. Record inspiration links, originality/licensing review, mockups, editable artwork references, test results, target audience, proposed launch, approvals and related product variants. New versions must not silently replace approved production files. Access to design assets is internal. Avoid unauthorised copyrighted artwork, logos and character designs.

Support essentials, limited trend drops and signature collections as optional product categories. Capture performance after launch using linked sales and contribution data. Basic product price and cost calculations belong in this module.

### 5.3 Suppliers, purchasing and goods receipt

Maintain vendor identity, contact details, item quotes, lead times, minimum order quantity, payment terms, notes and purchase history. Support blank garments, packaging, printing and other services.

Purchase order lifecycle: draft → awaiting approval (if required) → approved → ordered → partially received → received → closed; cancelled where appropriate. Purchase orders do not automatically reduce cash or increase available inventory. A goods receipt records what physically arrived, received quantities, rejected items, actual landed unit cost and batch/lot. Record supplier bills and payments separately; allow partial payment and reconciliation. Link supporting invoices or photos.

Handle direct small purchases without unnecessary paperwork through a quick purchase-and-receive workflow that creates the proper linked records atomically. Validate over-receipts and price variances rather than silently accepting them. Store printing services as production costs or expenses based on their purpose, not as physical stock by default.

### 5.4 Inventory and stock movements

Track physical items by SKU, type (blank garment, packaging, work-in-process, finished garment), location, unit of measure, size, colour and batch where needed. Keep quantities as integers for garments; allow suitable decimal precision for divisible materials if added later. Start with one default stock location, but allow additional locations and vendor-held stock.

Show on-hand, reserved, available, in-production, quarantined/damaged and incoming quantities as distinct concepts. Available = sellable on-hand − active reservations; incoming purchase quantities are not available stock. Physical stock shipped is removed at dispatch, not when an order is merely created. Stock state and financial recognition are separate concerns.

Movement types: opening balance, purchase receipt, production issue, production receipt, transfer, sale dispatch, return receipt, quarantine, damage/write-off, supplier return, and adjustment/reversal. For a transfer, write paired source/destination movements in one transaction. Keep an append-only movement ledger and derived balance table or view. Never expose arbitrary direct quantity edits. Stock corrections require reason, author and, when applicable, approval.

Stock reservation: allocate available finished variants on order confirmation; for make-to-order items, track demand and reserve relevant blanks separately. A reservation is not an outward movement. Release unused reservations on cancellation/expiry; consume reservations when goods ship or are issued to production. Block negative stock, duplicate reservation and overselling in the database, including concurrent orders from separate founders.

Add reorder thresholds, low-stock alerts, stock count/reconciliation, barcode/QR labels, camera scanner with manual fallback, movement history, filters and valuation. Use a consistent inventory cost method (proposed weighted average for MVP) and document treatment of returns, production and adjustments. Avoid changing historical COGS merely because the latest vendor price changed.

Example SKU convention: `BLK-TEE-OS-BLK-L` for blank oversized black large; `KN-D001-BLK-L` for finished design D001. IDs are immutable; SKU codes are unique within the business. Format is configurable and is not a substitute for database keys.

### 5.5 Production and printing

Production jobs link a design version, target product variants, planned quantities, source blanks, printing vendor/method, responsible founder, planned dates and cost estimate. Lifecycle: draft → approved → materials issued → printing → QC → completed; also cancelled/failed with reconciliation.

Production issue consumes or transfers the actual blank materials into WIP, not directly into available finished stock. Good units after QC enter finished inventory; damaged units enter quarantine or are written off according to policy; unused blanks return to stock. Record actual labour/printing costs, consumables, wastage and output quantities. For outsourced printing, track garments sent to and returned from the vendor. Ensure partial batches work without double-issuing inputs or duplicating finished outputs.

Example: issue 10 blank tees, receive 9 accepted finished tees and 1 rejected unit. Record all 10 units; allocate appropriate costs to output and wastage under the chosen costing policy. A completion event must not create more finished garments than supported by reconciled inputs unless explicitly authorised and explained. Quality checklist: fabric/fit, print alignment, print durability sample, defects and final packing approval. Start simple; detailed bill of materials and manufacturing planning can follow.

### 5.6 Order management and customer records

All channels share one order system. Manual entries for Instagram, WhatsApp, offline/direct and marketplace orders are the first priority. Future automated imports use adapters and external IDs. Generate unique internal IDs such as `KN-000001` atomically. For imported records enforce uniqueness of `(channel, external_order_id)`.

Order data: customer, channel, external reference, line items/variants, quantities, unit prices at sale, discount, shipping charge, tax fields where applicable, total, payment method, payment status, fulfilment status, delivery address, notes, creation source and audit history. Store price/cost snapshots rather than recomputing historical orders from current catalog prices. Customer records contain only necessary contact and delivery information; mask sensitive fields where appropriate and avoid unnecessary identity documents.

Separate state dimensions:

| Dimension | Suggested values |
|---|---|
| Order | draft, confirmed, cancelled, closed |
| Payment | unpaid, partial, paid, refund_pending, partially_refunded, refunded |
| Fulfilment | unallocated, allocated, awaiting_production, picking, QC, packed, dispatched, delivered, failed_delivery, returned |

An order can be packed and unpaid for COD; these states must not be conflated. Allow partial shipments, partial returns and exceptions as needed; if partial shipments are deferred in MVP, explicitly prevent them rather than silently producing wrong balances. Reserve stock on confirmation; remove it only at dispatch. Cancellation before dispatch releases reservations. Cancellation after dispatch requires return/refund workflow rather than deleting the original order.

Store order timeline, packing checklist, invoice/receipt reference, courier, AWB/tracking number, tracking link, shipping charges and timestamps. Initially update tracking manually. Do not promise real-time courier tracking without a supported integration. COD collection and remittance are separate from delivery status. Allow notes and customer follow-ups.

### 5.7 Returns, exchanges and refunds

Create return requests linked to original order lines and quantities. Track reason, approval, pickup, physical receipt, inspection, resolution and refund/replacement. Returned goods enter quarantine until inspection; only sellable goods are restocked. Damaged goods remain quarantined or are written off with an audit event. An exchange links a return and replacement order rather than rewriting history.

Refund amount must not exceed eligible paid amount after previous refunds, except separately authorised adjustments. Mark refunded only after actual refund evidence. Handle return-to-origin, lost shipments and customer disputes. Record shipping/return expenses independently. Keep order, stock and financial history reconcilable.

### 5.8 Finance and business accounting

This is an internal finance system, not a substitute for a qualified accountant. Implement a small balanced ledger from the start rather than relying only on an editable income/expense spreadsheet. Provide friendly transaction forms over the ledger so founders need not understand accounting jargon.

Core accounts: cash, bank/UPI settlement accounts, marketplace/COD receivables, inventory/WIP, supplier payables, customer advances, founder capital accounts, sales revenue, discounts/returns, COGS, printing/production clearing where appropriate, packaging, shipping, advertising, fees and other operating expenses. Final account structure and recognition policy require accounting review.

Supported records: founder contributions, additional funding, purchase/bill/payment, sales invoice/receipt, direct expense, reimbursement, refund, settlement, internal fund transfer and reversals. Track payment method, date, amount, linked source, receipt, status, approval and reference. A transfer between company wallets is not income or expense. A founder contribution is capital, not sales. Avoid double-counting purchase expense and COGS. Record incurred expense separately from payment when outstanding amounts exist.

Example accounting flow (illustrative; review before real use): received founder capital → debit cash / credit founder capital; inventory purchase received on credit → debit inventory / credit payable; supplier payment → debit payable / credit cash; sale recognised under approved policy → debit receivable or cash / credit revenue; matching COGS → debit COGS / credit inventory; settlement → debit cash and fee expense / credit receivable. Use reversing entries for corrections. Tax handling is configurable and must not imply GST registration or statutory compliance.

Record committed founder contributions at INR 3,000 each; create posted cash entries only when contributions are actually received. Track additional capital as separate events and never automatically change ownership percentages. Retain distributable profits during the agreed six-month reinvestment window. Distributions or withdrawals require recorded approval and appropriate accounting treatment.

Reports: cash balances by account, net sales, expenses, gross margin, operating profit/loss, cash flow, stock valuation, receivables/payables, founder capital, pending reimbursements, settlement discrepancies and retained/distributable profit. Define each metric and reporting period. Separate estimated contribution from posted profit. Export CSV and printable reports; PDF export can follow after core data integrity.

Product costing calculator: selling price − garment cost − printing − packaging − seller-paid shipping − channel/payment fees − attributable marketing − expected return allowance = estimated contribution per sale. Margin = contribution / selling price when positive selling price. Distinguish this planning estimate from actual ledger results and applicable taxes.

### 5.9 Marketing and sales workspace

Rehan's workspace: campaign list, channel, budget, spend, objective, dates, creative assets, linked products and outcome metrics; direct/manual lead and customer follow-up; marketplace listing checklist; influencer contacts and collaboration status; discount codes/promotions with dates and rules. Track visits, leads, conversions, revenue, acquisition cost and return on ad spend when reliable source data exists. Label manual versus imported metrics and their periods; do not present estimates as verified attribution.

Channel master includes Instagram, WhatsApp, website, offline and configurable marketplaces. Manual order import (CSV with preview, validation, duplicate detection and error report) before API integrations. Channel-specific listing IDs map to internal SKUs, not duplicated inventory.

### 5.10 Content studio

Ayan's workspace: content ideas, script/caption drafts, shot lists, photos/video references, editing checklist, owner, linked campaign/product, platform, planned publishing date, approval status and published URL. Pipeline: idea → script → shoot → edit → review → approved → scheduled → published → archived. Calendar and board views; media upload with type/size validation. Large raw videos should initially be linked from authorised storage rather than exhausting database object storage. Scheduling records are not automatic social posting. Manual engagement metrics first; automated publishing requires permitted platform API and account authorisation.

### 5.11 Tasks, team collaboration and meetings

All founders can create tasks, assign owners, set priorities/deadlines, add comments and link tasks to products, orders, purchases or campaigns. Views: my tasks, all tasks, board and calendar. States: open, in progress, blocked, review, done, cancelled. Support recurring templates later, including stock count and weekly review. Capture meeting notes, decisions and action items. Operations coordinator is a configurable assignment with start/end date and handover checklist; not an ownership change.

### 5.12 Proposals, voting and approvals

Separate everyday permissions from collective decisions. Define proposal types (purchase, budget, product launch, capital, policy, ownership, major commitment), description, supporting documents, linked record, amount if relevant, voting rule, eligible founders, deadline, status and outcome. Each eligible founder has one vote. Record approve/reject/abstain with timestamp; specify whether a vote may change before closure. Freeze proposal version and eligible voters when voting starts; material edits require a new version and fresh votes. Prevent duplicate voting through a unique database constraint.

Proposed initial rules: ordinary collective decisions require three distinct approvals out of four; major decisions require four approvals. Do not treat missing votes as approval. If a 3/4 proposal receives two rejections, it cannot pass under that rule. Ties/deadlocks stay unresolved and follow the agreed founders' process. Expiry is not approval. Keep complete proposal/vote history. Enforce required approval before posting controlled actions, not merely in the UI. Approval is authorisation, not actual payment or execution. Spending thresholds and major-decision categories must be configurable and confirmed by the founders.

### 5.13 Company vault and attachments

Private files: founders' agreement, invoices, receipts, supplier quotes, brand assets, artwork, meeting minutes, policies and templates. Metadata includes category, uploader, linked records, version, access policy and timestamps. Use private object storage and short-lived authorised downloads; no public receipt/customer document URLs. Version files rather than silently overwriting important documents. Restrict file size/type, sanitise filenames and prevent unsafe rendering. Back up both database metadata and objects.

### 5.14 Notifications, reporting and analytics

In-app notification centre for low stock, dispatch due, payment overdue, return awaiting inspection, task deadline, proposal pending and failed integration. Deduplicate repeated alerts; let users acknowledge, snooze or navigate to related records. Do not expose customer addresses or financial details in lock-screen push messages. Push/email optional after initial release.

Reports: daily/weekly/monthly sales by channel, top products and sizes, stock ageing, low stock, production yield, order turnaround, return rate, campaign spend and contribution, financial summaries and founder task workload. Provide date filters and drill-down; indicate denominator and missing data. Generate weekly management summary with links to original records. Reports should derive from authoritative posted events, not manually maintained duplicate totals.

## 6. Access-control baseline

| Capability | Muzammil | Anas | Rehan | Ayan |
|---|---|---|---|---|
| Shared dashboards and company reports | Read | Read | Read | Read |
| Create/assign shared tasks, stock and fulfilment actions | Yes | Yes | Yes | Yes |
| Create proposals and vote | Yes | Yes | Yes | Yes |
| Submit expense or reimbursement request | Yes | Yes | Yes | Yes |
| Post/reconcile finance within approved policy | Lead | Restricted | Restricted | Restricted |
| Design, catalogue and website configuration | Read/review | Lead | Read/review | Read/review |
| Sales, customer and campaign editing | Read/review | As authorised | Lead | As authorised |
| Content and media editing | Read/review | As authorised | As authorised | Lead |
| Supplier/purchase management | Lead | Shared operations | Shared operations | Shared operations |
| Sensitive settings / founder access changes | Collective approval | Collective approval | Collective approval | Collective approval |

This is a proposed default policy, not a unilateral grant of authority. All founders should see the same shared operational truth. Use permission capabilities independent of job titles, with explicit access checks at the backend. A technical administrator must not be able to use ordinary application privileges to bypass voting, audit history or finance controls. Infrastructure owners can ultimately access the underlying database; mitigate this with shared governance, restricted credentials, independent backups and documented administrative changes rather than claiming technical impossibility.

## 7. Technology and architecture

Recommended baseline: React + TypeScript + Vite, Tailwind CSS, shadcn/ui or equivalent accessible components, responsive PWA, Supabase managed PostgreSQL/Auth/Storage/Realtime, TanStack Query for server state, React Hook Form with Zod validation, a chart library such as Recharts, and IndexedDB only for non-sensitive local cache or carefully scoped offline drafts. Host static frontend on a provider permitted for commercial usage. Pin dependencies and verify supported versions and hosting terms at implementation time. No specific free-plan allowance is guaranteed.

```text
Android / iOS browser / desktop
              |
        HTTPS PWA frontend
              |
   Supabase Auth + authorised queries
              |
  PostgreSQL RLS + transactional RPCs
       |            |           |
   Business DB   Audit log   Outbox/events
       |                        |
   Private Storage        Optional workers/adapters
                                |
                         Store / channels / couriers
```

Use a modular monolith, not microservices. Separate domains in application code and database migrations. Query simple authorised read models directly; send critical writes through server-side transactional database functions or a trusted backend. Edge functions are appropriate for external integrations, secure signed URLs, scheduled reports and webhook handlers. Keep core order/stock/finance mutations within a single PostgreSQL transaction where possible. Supabase Realtime can invalidate and refetch authorised data, but is not a substitute for transactional consistency.

### Offline and synchronisation

Installable PWA with manifest, icons, service worker, responsive layouts and update handling. Cache app shell and non-sensitive assets. Show explicit offline status; do not show stale data as current. Initial version permits offline drafts of noncritical forms only if safe to store on device. Stock allocation, shipping, ledger posting, votes and approval actions require a successful online commit. Never mark an offline mutation as posted. Clear sensitive caches on sign-out; avoid service-worker caching of private API responses and customer information. Push notifications and background sync are platform dependent and optional.

### Integration design

Define adapters for manual, CSV and future API channels with canonical order, product, shipment and settlement structures. Use idempotency keys, external identifiers, verified webhook signatures, retries, error queues and manual reconciliation. Store API credentials only server-side. Marketplace support, cost, eligibility and permitted API capabilities must be verified before implementation. No scraping or bypassing access restrictions. Customer storefront should ultimately consume published catalogue and server-calculated availability through separate least-privilege endpoints, never directly access the internal workspace.

## 8. Proposed data model

Use UUID internal IDs, immutable human-readable reference codes where needed, business_id on tenant-owned records, UTC timestamps with Asia/Kolkata display, INR as initial currency and exact money representation (integer paise or fixed decimal consistently, not floating point). Use foreign keys, unique constraints, check constraints and explicit lifecycle states. Prefer archival to deleting referenced entities. The following is a logical schema, not executable SQL; implement and review migrations before using real data.

| Entity | Key fields / links |
|---|---|
| businesses | id, name, currency, timezone, reinvestment_start/end, settings |
| profiles, memberships | auth_user_id, business_id, founder_id, role, capabilities, active |
| founders | id, business_id, full_name, designation, ownership_bps, committed_capital, status |
| accounts | code, type, name, currency, founder_id optional, active |
| journal_entries | reference, effective_date, source_type/id, status, reversal_of, created_by, posted_at |
| journal_lines | entry_id, account_id, debit_paise, credit_paise, description |
| financial_documents | type, supplier/customer, amount, due_date, status, source_id |
| payments / allocations | amount, method, account_id, document_id, reference, settlement status |
| expense_requests | requester, amount, category, evidence, proposal/approval, journal_entry_id |
| suppliers | name, contact, terms, lead_time, active |
| purchase_orders / lines | supplier_id, status, SKU or service, qty, unit_cost, received_qty |
| goods_receipts / lines | purchase_order_id, batch_id, received_qty, accepted_qty, cost |
| designs / design_versions | title, stage, artwork_ref, rights_check, version_no, owner_id |
| products / variants | collection, design_version_id, title, SKU, colour, size, price, state |
| stock_items | SKU, kind, variant_id optional, unit, reorder_point, active |
| stock_locations / lots | name, location type, stock_item_id, cost, receipt date |
| stock_movements | stock_item_id, location_id, lot_id, signed_qty, type, source_id, reason, actor |
| stock_balances | item_id, location_id, stock_state, on_hand; derived/reconciled |
| reservations | order_line_id, item_id, location_id, quantity, state, expiry |
| production_jobs | job_ref, design_version_id, vendor_id, state, target, owner |
| production_inputs / outputs | job_id, stock_item_id, actual_qty, quality_status, unit_cost |
| customers / addresses | necessary contact, delivery address, notes, retention metadata |
| channels / channel_listings | channel_name, external_listing_id, variant_id, sync state |
| orders / order_lines | channel, external_id, customer_id, status dimensions, variant_id, price snapshots, quantities |
| shipments / shipment_lines | order_id, courier, AWB, quantity, tracking, dates, status |
| returns / return_lines | order_line_id, qty, reason, inspection, disposition, refund_id |
| campaigns / campaign_metrics | channel, owner, budget, spend, metric_date, source |
| content_items / content_assets | title, stage, platform, dates, owner, campaign_id, file_id |
| tasks / comments | title, owner, status, priority, due_date, entity_link, author |
| meetings / decisions | meeting_date, notes, linked tasks and proposals |
| proposals / votes | version, rule_snapshot, eligible_voters, status, deadline; voter_id, choice |
| files / file_versions | private storage path, MIME, category, uploader, linked entity, version |
| notifications | user_id, kind, entity_ref, dedupe_key, read_at |
| audit_events | actor_id, action, entity_type/id, redacted change summary, request_id, timestamp |
| idempotency_keys / outbox_events | business_id, operation, key, payload hash, result ref; event status and retries |

Important constraints: ownership basis points total 10,000 for current confirmed ownership configuration; amounts nonnegative except signed movement where applicable; balanced journal entries before posting; one vote per eligible founder/proposal version; unique SKU and channel external order ID per business; no duplicate processed idempotency keys; shipment quantities within ordered quantities; returns within eligible dispatched quantities. Apply composite tenant-aware foreign keys or equivalent checks to prevent cross-business links. Index tenant + status/date, SKU, external reference, foreign keys and search fields.

## 9. Critical transaction contracts

For critical writes, expose named command functions with typed inputs, explicit authorisation, idempotency key and predictable result/error codes. Do not allow clients to assemble a sequence of independent inserts that must succeed together.

| Command | Atomic responsibilities |
|---|---|
| `receive_purchase` | Validate approved purchase/quantity; record receipt, stock movement, cost, linked bill/ledger event per policy and audit. |
| `confirm_order` | Validate order and prices; lock relevant stock balances in deterministic order; allocate or mark backorder; update state and audit. |
| `issue_production` | Validate materials and job; consume reservation if applicable; move stock to WIP/vendor location and audit. |
| `complete_production` | Validate issued input and QC quantities; record good/rejected/unused output, valuation changes and status. |
| `dispatch_order` | Validate packed items, reservation and quantity; remove stock, consume reservation, store shipment and recognise COGS as configured. |
| `cancel_order` | Validate allowed state; release unconsumed reservations; create refund obligation if needed; never delete prior shipment. |
| `receive_return` | Verify return eligibility; receive into quarantine, update return state, record movement; inspection separately controls restock. |
| `post_journal` | Validate authority, source, period and balanced lines; post immutable entry and audit, deduplicated. |
| `record_payment` | Record actual receipt/payment and allocations; update related payment state and post balanced accounting event. |
| `cast_vote` | Check founder eligibility, proposal version/deadline; save one vote; derive outcome atomically and audit. |

Use row locks or appropriate serializable transaction/retry strategy. Compute totals on the server; validate client input and state transitions. Store idempotency key plus input hash; identical retry returns previous result, changed payload with same key rejects. Roll back all related changes on failure. Use an outbox for post-commit side effects, so a failed notification never causes duplicate inventory or ledger movements. Financial posting and related physical events may be separate when accounting policy requires it; keep explicit links and reconciliations.

## 10. Security, data integrity and operational reliability

- Enable RLS on every exposed tenant-owned table and storage bucket policy; deny by default. Test actual user tokens against read/write paths, including cross-tenant and revoked-user scenarios. Do not rely on hidden UI buttons.
- Restrict execution of privileged database functions, validate caller membership and capabilities within them, use safe fixed search paths for security-definer functions and explicit grants. Never expose the service-role key to the browser.
- Critical ledgers, votes and audit rows are not directly client-writable or deletable. Corrections are new reversals/adjustments. Record before/after summaries only as needed; avoid storing credentials, full addresses or payment details in audit logs.
- HTTPS, secure secret handling, dependency scanning, input validation, upload checks, CSP/security headers, sensible rate limiting and safe error messages. No card number/CVV collection or raw payment credentials.
- Maintain separate development/test/production environments and migration histories. Seed development with fake customer and business examples only. Production seed creates invited founders and configured commitments; no fabricated paid capital, orders or sales.
- Establish shared company-controlled hosting/repository ownership, recovery access, least-privilege admin accounts and access handover. Store configuration and recovery instructions securely; never commit secrets.
- Establish daily backup/export procedure for database and file storage, encrypted retention and a documented restore test. Proposed startup recovery objectives: lose at most one day of committed data under disaster, restore within one business day; verify against actual infrastructure capabilities and adjust if needed.
- Provide reconciliations: movement totals vs balances, reservations vs orders, shipped/returned quantities, unbalanced journal attempts, inventory valuation vs accounting balance, open payments vs settlements, missing files and failed integration events. Never silently fix a discrepancy; report and resolve through an audited action.
- Handle customer privacy, appropriate retention/deletion of personal data, secure backups and applicable Indian requirements. Obtain legal/accounting review before statutory documents or public sales integrations. Financial record retention and personal-data erasure may need different treatment; preserve required non-personal audit data.

## 11. Suggested repository layout

```text
kinza-hq/
  README.md
  .env.example
  docs/
    product-requirements.md
    architecture.md
    business-rules.md
    permissions.md
    deployment.md
    backup-restore.md
    decisions/
  src/
    app/                 # routes, shell, auth guards
    components/          # shared accessible UI
    features/
      dashboard/
      orders/
      products/
      inventory/
      purchasing/
      production/
      finance/
      customers/
      marketing/
      content/
      tasks/
      approvals/
      documents/
      notifications/
    lib/                 # API, validation, money, date, errors
    types/               # generated database + domain types
  supabase/
    migrations/
    functions/
    seed.sql             # safe local/test seed only
    tests/
  tests/
    unit/
    integration/
    e2e/
  public/                # manifest, icons, public assets only
  .github/workflows/     # CI
```

Use TypeScript strict mode, linting, formatting, typed database definitions, migration-driven schema, clear error types and small reusable components. Use a shared design system but keep domain logic outside components. A coding agent should inspect existing repository structure before creating a new one; do not overwrite unrelated work. Prefer established libraries over custom implementations where appropriate.

## 12. Implementation roadmap and release gates

### Phase 0 — foundation and validation

Confirm outstanding business policies, create wireframes, repository, CI, environments, base schema, permissions design, design tokens and app shell. Configure invited founder accounts and production seed safely. Verify a responsive app opens on all intended devices and authentication works. Document local setup, environment variables and migration workflow.

### Phase 1 — usable core / first real sales

Deliver home, founder login, catalogue/variants, supplier and simple purchase receipt, stock ledger/reservations, manual orders, dispatch and basic returns, cash/finance ledger, capital contributions, expense records, activity log, minimal reports/export and settings. Include basic approval gating for actions requiring founder consent; until advanced voting UI exists, capture agreed approval evidence safely. Critical logic and RLS precede polish. Support a complete purchase-to-sale-to-reconciliation scenario on a phone and desktop.

**Gate:** all four founders can operate the app, record a real purchase/order/payment with correct stock and finance, export records and recover from routine input errors. Run concurrency, permission and backup/restore tests before production use.

### Phase 2 — complete internal operations

Add structured printing/production jobs and QC, advanced purchasing, supplier payments, returns/exchanges, reimbursement workflow, product costing/design pipeline, tasks, meeting notes, proposals/votes, document vault, notification rules and enhanced search. If printing conversion is needed for the first real sales, bring the minimal production issue/receipt flow into Phase 1; never represent printing as unexplained stock adjustments.

**Gate:** sample-to-launch and production-to-fulfilment workflows are traceable; all approval rules enforced at the backend and audited; weekly business review generated from actual records.

### Phase 3 — commerce, marketing and content

Add channel listings, CSV imports, customer follow-up, campaigns, content boards/calendar and actual channel metrics. Connect public storefront and permitted marketplace/shipping adapters only when sales volume justifies them. Include settlement reconciliation, retry tools and channel stock synchronisation where supported.

**Gate:** repeated imports/webhooks never duplicate orders; inventory remains consistent across channels; marketing metrics disclose their source; integrations can fail without breaking core operations.

### Phase 4 — intelligence and scale

Add advanced barcode workflows, forecasting, automated weekly reports, receipt OCR with human review, natural-language analytics, assisted product descriptions and trend research. Potentially connect to an AI system through a narrow, authorised tool layer. AI is optional, read-only by default for business records and must cite underlying transactions; require explicit approval for any mutations, payments or publications. Do not train a model or buy AI subscriptions before useful demand is demonstrated.

**Gate:** AI outputs are grounded, uncertainty disclosed, sensitive data access limited and core app remains usable without AI or external integrations.

## 13. Test plan and definition of done

Use unit tests for money arithmetic, state transitions, permission policies and cost calculations; database/integration tests for transactions, constraints and RLS; end-to-end tests for founder workflows. Suggested tools: Vitest, Playwright, SQL/pgTAP or equivalent. Run CI on each pull request: lint, typecheck, unit tests, migration checks, integration/e2e for critical flows, build and secret scan. Tests must assert business invariants rather than only snapshots.

| Acceptance scenario | Required result |
|---|---|
| Four committed contributions | Total commitment 12,000 INR; no cash until actually posted. |
| All four contributions received | Cash and founder capital increase by exactly 12,000 INR; sales remain zero. |
| Purchase 10 blank tees | Receipt increases physical blank stock by 10; bill/payment recorded once, independently. |
| Print 10, QC 9 good/1 rejected | Blank/WIP and good/rejected outputs reconcile; no phantom stock. |
| Two founders try to sell last unit simultaneously | Only one allocation succeeds; other receives clear insufficient-stock outcome. |
| Confirm order then cancel pre-dispatch | Reservation released; physical balance unchanged; payment/refund handled separately. |
| Dispatch allocated item | On-hand reduced once; reservation consumed; shipment and financial links recorded. |
| COD delivered but remittance pending | Delivery recorded, payment/receivable not falsely marked settled. |
| Returned damaged garment | Quarantine/damage record; no sellable restock without QC. |
| Partial refund or repeat request | Refund cannot exceed eligible paid amount; idempotent retry does not duplicate it. |
| Post unbalanced ledger | Rejected with no partial writes. |
| Reverse posted expense | Original remains, reversal offsets it; audit available. |
| Transfer between wallets | No artificial revenue/profit increase. |
| Ordinary 3/4 approval | Three distinct eligible approvals required; no duplicate votes or expired approvals. |
| Major 4/4 approval | Three votes insufficient; changes to proposal invalidate prior version's applicability. |
| Unauthorised finance mutation | Rejected at API/database even if client is manipulated. |
| Cross-tenant read, file access or forged actor | Denied; audit uses authenticated identity. |
| Network failure after commit | Retry returns same record; no double stock or cash changes. |
| Duplicate import | One order only; actionable import report. |
| Offline financial action | Not posted; clear online requirement, no stale success display. |
| Mobile navigation | Five primary areas reachable; usable forms, search and back navigation without clipping. |
| Backup and restore | Database and linked files restored in test environment; totals reconcile. |

Release checklist: no unresolved critical security/data-loss bugs; migrations reproducible; production has no fake business data; test evidence recorded; permission matrix reviewed; backup verified; setup/rollback documented; founders can export and reconcile their own data. Do not mark a feature complete solely because a screen exists or a mock demo works.

## 14. Deployment, operating costs and maintenance

Start with managed infrastructure suitable for commercial use and a small number of users. The initial budget is only INR 12,000, intended primarily for the clothing business, so avoid paid software services unless approved. Free-tier eligibility, sleep/pausing, backup availability, storage limits, bandwidth and API quotas change; verify them before selecting providers. Maintain a cost register, set usage alerts where available and avoid surprise automatic upgrades. Large content media and image/video processing may drive costs before ordinary database use does.

Provide a documented deployment pipeline: local setup → test environment → migration dry run/backup → deploy backend and frontend → smoke test → release notes. Roll back frontend independently where compatible; use forward database fixes or tested recovery rather than destructive migration rollback. Keep production configuration separate. Document business continuity if hosting becomes unavailable, including regular export to a founder-approved secure location and manual reconciliation after downtime.

Routine maintenance: weekly review of outstanding orders, stock discrepancies, receivables, approvals, failed integrations and backups; monthly ledger and inventory reconciliation; periodic access and dependency review. A founder should be accountable for technical maintenance, and another founder should know the recovery procedure. No single personal account should be the only way to recover company data.

## 15. Open decisions / assumptions to confirm

| Topic | Proposed default or unresolved item |
|---|---|
| App name | KINZA HQ (working name) |
| Target device | Installable PWA, Android/iOS and desktop; confirm actual devices |
| Start date of reinvestment | Founder-confirmed date, currently unspecified |
| Capital receipt | Record commitments now; actual receipt dates/payment evidence still needed |
| Legal structure / GST / invoices | Initially informal; seek professional advice before statutory workflows |
| Voting thresholds | Proposed 3/4 ordinary, 4/4 major; confirm major categories, deadlock procedure, spend limits |
| Spending/finance authority | CEO lead, shared transparency; exact approval and posting powers require agreement |
| Inventory cost method | Weighted average proposed; confirm with accounting adviser |
| Initial inventory model | Blank garment procurement, printing outsourced or in-house as actually chosen; support make-to-order |
| Returns / shipping / payment terms | Policies and service providers not yet selected |
| Hosting and identity | Company-controlled accounts; verify current plan terms and four founder emails |
| Data retention / backup | Agree retention, recovery ownership and privacy policy |
| Channel integrations | Manual first; supported APIs and seller eligibility to be verified |
| UI themes | Proposed light-first premium design, optional dark mode |
| Accessibility and performance | Responsive/mobile-first; set and measure performance targets on actual founder devices |

These items should be configuration or documented decisions, not assumptions silently encoded in the application. The founders' final signed agreement and actual business policies take precedence over this handoff.

## 16. Instructions for the implementing developer / coding agent

Read this entire handoff before changing code. First inspect the repository, identify existing working components and report gaps. If no repository exists, scaffold the proposed modular PWA. Produce a brief implementation plan mapped to the release phases and identify any blockers. Do not attempt to implement every optional module at once. Start with the core data model, access controls, transaction functions, tested vertical workflows and navigation shell; build the interface around real data.

1. Establish an architecture decision record and track implementation status by module: not started, partial, implemented, tested, deployed. Separate demos from working features.
2. Implement database migrations, seed/test data and permission tests before exposing protected endpoints. Generated frontend types should follow the schema.
3. Deliver a vertical slice from purchase receipt to stock, order, dispatch and financial reconciliation. Implement minimum production conversion early if the initial sales model needs it.
4. Add the responsive app shell, dashboards, search, list/detail views, validated forms and role-specific home views. Avoid hard-coded dashboard totals or placeholder buttons presented as functional.
5. Run automated tests and real browser checks, including mobile widths and failure states. Fix critical issues before expanding scope. Record test commands and actual results; do not invent passing tests.
6. Provide local run instructions, `.env.example` without secrets, deployment/configuration instructions, schema documentation, backup/export procedure and known limitations. Supply a working branch/commit or project files, not only a description.
7. Ask for confirmation before real paid hosting, production credentials, live marketplace connections, destructive migrations or business-policy choices that affect money, ownership or customer data. Use safe local defaults for noncritical design choices and document them.
8. Preserve simple architecture and maintainability. Prefer a stable, working application to over-engineering, unnecessary microservices or an AI dependency.

### Initial deliverables checklist

- [ ] Git repository and reproducible local development setup
- [ ] Responsive PWA shell with working navigation and installation assets
- [ ] Authentication and founder roles with tested RLS
- [ ] Versioned schema and migrations, safe seeds
- [ ] Real dashboard and shared audit activity
- [ ] Catalogue, purchase receipt, stock ledger and reservations
- [ ] Orders, fulfilment, basic returns and minimum production flow when needed
- [ ] Capital, expense, payment and balanced ledger records
- [ ] Search, filters, CSV export and core notifications
- [ ] Approval enforcement and documented outstanding policy decisions
- [ ] Automated tests and verified deployment/backup instructions
- [ ] No secrets committed, no fake production records, no silent financial or stock mutations

---

## 17. Long-term product vision

KINZA HQ should remain the central private operating platform. KINZA Store can become the public storefront and KINZA Studio the creative workspace within HQ; both should share authorised product and business data through the same backend. Over time, the business can add employees, multiple stock locations, new channels, deeper manufacturing workflows and optional business intelligence without replacing its foundational records.

Success is not measured by the number of screens. Success is whether four founders can run their business confidently, find any record quickly, know exactly where their money and stock went, and trust that everyone is working from the same information.

**End of handoff.**
