# Permissions

All active founders **read** the same shared records (RLS: `app.is_member`). Writes are gated by **capabilities** on each membership, independent of job titles. Every command checks them in the database, so hiding a button is only a convenience.

| Capability | Lets you | Default holder(s) |
|---|---|---|
| `operations` | stock corrections, moves, write-offs, packing, dispatch, delivery, print runs, returns handling, tasks | all four |
| `expense.submit` | submit expense / reimbursement requests | all four |
| `proposals` | create proposals, vote, apply passed proposals | all four |
| `finance.post` | post and reconcile finance: capital received, transfers, approve expenses, pay bills, refunds, manual entries, reversals, printing costs | Muzammil (CEO) |
| `purchasing.manage` | suppliers, purchase orders, direct receipts | Muzammil |
| `catalog.manage` | products, variants, materials | Anas (CPTO) |
| `settings.manage` | operational (non-governance) settings | Anas |
| `sales.manage` | customers, orders (create/confirm/cancel), customer payments | Rehan (CMO) |
| `content.manage` | content workspace (Phase 3) | Ayan |

Proposed defaults from the handoff §6. Changing someone's capabilities needs a passed **team** proposal (major by default, so 4/4). Removing a founder's access (`active=false`) keeps every historical record and doesn't change their ownership record.

Not delegable through the app:
- **Governance settings** change only by a passed policy proposal.
- **Infrastructure owners** (whoever holds the Supabase project's owner login) can technically reach the database directly. Mitigate with shared company-owned accounts, two founders able to recover, regular exports, and the audit log for application changes. The app doesn't claim this is impossible.
- **The service-role key** is used only for the one-time setup SQL and must never be in the browser or the repository.
