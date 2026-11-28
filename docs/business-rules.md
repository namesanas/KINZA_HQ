# Business rules as implemented

Internal management records only. **Not** proof of incorporation, statutory equity, GST registration or tax compliance. The founders' final signed agreement and actual policies take precedence.

## Open decisions are configuration, not code
Every unresolved item from the handoff (§15) is a value in `business_settings`, editable in the app.

| Decision | Setting | Default | How it changes |
|---|---|---|---|
| Reinvestment start date | `reinvestment_start` | **not set** (the dashboard flags it) | policy proposal |
| Reinvestment length | `reinvestment_months` | 6 | policy proposal |
| Ordinary decision threshold | `ordinary_approvals_required` | 3 (of active founders) | policy proposal |
| Major decision threshold | `major_approvals_required` | 4 | policy proposal |
| Which proposal types are "major" | `major_proposal_types` | ownership, capital, major_commitment, policy, team | policy proposal |
| Can a vote be changed while open | `vote_change_allowed` | yes | policy proposal |
| Default voting window | `default_vote_days` | 7 | policy proposal |
| Spending approval limit | `spending_approval_threshold_paise` | **not set** (not enforced; the dashboard flags it) | policy proposal |
| Inventory cost method | `inventory_cost_method` | weighted average | policy proposal (confirm with an accountant) |
| When revenue is recognised | `revenue_recognition` | on dispatch (or on delivery) | policy proposal |
| Printing wastage cost | `production_wastage_policy` | absorb into good units (or expense) | policy proposal |
| Order number prefix | `order_ref_prefix` | `KN-` | settings.manage |
| Stock hold expiry | `reservation_expiry_hours` | none | settings.manage |
| Low-stock default | `low_stock_default` | 5 | settings.manage |
| Operations coordinator | `operations_coordinator_*` | none | settings.manage |
| Capabilities per founder | `memberships.capabilities` | handoff §6 baseline | team proposal |
| Ownership split | `founders.ownership_bps` | 25% each (must total 100%) | ownership proposal |
| Capital commitment | `founders.committed_capital_paise` | ₹3,000 each | capital proposal |

Policy proposals carry the exact new values (`payload`). They are frozen when voting opens and applied only after passing (`apply_proposal`). Not yet decided and left out of the app: legal structure and GST, return/shipping/payment providers, data-retention period, and the deadlock procedure (deadlocks simply stay unresolved, as the handoff says).

## Capital
- Commitments (₹3,000 × 4 = ₹12,000) are recorded on founders. **No cash exists until "Record capital received"** posts Dr money account / Cr that founder's capital account.
- Additional capital never changes ownership. Ownership changes only through an ownership proposal, and the active total must stay exactly 100% (checked at commit).

## Voting
- One vote per eligible founder per proposal version (unique constraint). Missing votes and expiry are never approval.
- The rule, threshold and eligible founders are frozen when voting opens. A material change means `revise_proposal`: the old version is withdrawn and the new version starts with zero votes.
- A proposal is rejected as soon as it can no longer reach the threshold (e.g. two rejections under 3-of-4).
- Approval is authorisation, not execution. Applying is a separate audited step. Spending commands check for a passed proposal whose approved amount covers the spend (`approval_uses` prevents reuse beyond the amount).

## Stock
- States: **stock** (usable), **wip** (at printing), **quarantine** (returned/rejected/damaged). Available = stock − active reservations. Incoming PO quantities are never available.
- Every change is a movement with a type, a reason and an actor. Balances can't go negative or below reserved quantities.
- Reservation on order confirmation, removal at dispatch, release on cancellation. Returned goods go to quarantine and become sellable only after inspection. Damaged units are written off (expensed).
- Valuation: weighted average per item, location and state. The last unit out takes the remaining value, so balances never drift.

## Production (print runs)
Issue blanks: stock → WIP (Dr WIP / Cr Inventory). Printing charges add to WIP. Completion sends unused blanks back to stock and puts good units into finished stock at job cost; rejects go to quarantine at zero value. The cost split follows `production_wastage_policy`. If good + rejected ≠ consumed blanks, the job can't complete without a written explanation.

## Orders and money
- Three independent states: order (draft/confirmed/cancelled/closed), payment (unpaid…refunded) and fulfilment (unallocated…returned). COD can be delivered and still unpaid.
- Prices are snapshotted on order lines, and cost is snapshotted at dispatch (`cost_total_paise`, exact).
- Revenue and COGS are posted once, on dispatch or on delivery (setting). Delivery mode parks cost in "Goods dispatched, not delivered".
- Payments before revenue go to customer advances; payments after revenue reduce receivables. Refunds need a transaction reference as evidence and can never exceed the net amount paid.
- Shipments are whole-order in this release; partial shipments are blocked, not silently mis-recorded.
- Tax amounts are refused until an accountant-approved tax account exists. No GST is implied.

## Ledger
- Balanced double entry. Unbalanced entries are rejected with no partial writes.
- Cash, bank and UPI accounts can't be spent below zero (always a data-entry error).
- Transfers between the business's own accounts are never income or expense.
- Corrections are reversals: the original stays and the reversal offsets it, and an entry can be reversed only once.
- The chart of accounts is a starting point for an accountant to review.

## Reconciliation (Finance → Overview)
These are checked live and never auto-fixed:
- movements match balances
- stock value matches the Inventory account
- WIP matches the WIP account
- reservations belong to open orders
- dispatched units match movements
- order payments match payment records
- the ledger is balanced
- open bills match payables
