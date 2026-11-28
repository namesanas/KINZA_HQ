# ADR 0002: Accounting and inventory defaults (pending accountant review)

**Status:** proposed · 2026-11-28

## Decision
- **Weighted average cost** per item, location and state. The last unit out carries the remaining value, so stock value and the Inventory account always agree.
- **Revenue + COGS posted together**, on dispatch by default (configurable to delivery, which parks cost in "Goods dispatched, not delivered").
- Customer money received before revenue → *Customer advances*. After revenue → reduces *Receivables*. COD remittance is a payment, separate from delivery.
- Supplier billed only for accepted units on receipt. Rejected units sit in quarantine at zero value pending return to the supplier.
- Production rejects at zero value. Job cost is absorbed by good units (or partly expensed as wastage, a setting).
- Opening stock is credited to retained earnings by default (or a chosen account, e.g. a founder's capital for stock contributed in kind).
- Money accounts can't go negative.
- Tax is refused until a tax account and policy are approved. No GST is implied.

## Why
These are simple, conservative, explainable defaults that keep stock and ledger reconcilable from day one. Each is a setting or a documented rule an accountant can change.
