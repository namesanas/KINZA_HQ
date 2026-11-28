# Backup and restore

Proposed startup targets: lose at most **one day** of committed data, and restore within **one business day**. Check these against what your Supabase plan actually provides (free plans may not include automated backups).

## Daily export (any plan)
Run from a founder's computer with the Supabase CLI and the database connection string (kept in a password manager, never in the repository):
```
supabase db dump --db-url "$DB_URL" -f backups/schema-$(date +%F).sql
supabase db dump --db-url "$DB_URL" --data-only -f backups/data-$(date +%F).sql
```
Encrypt the files (e.g. a 7-Zip AES archive with a shared passphrase) and store them in a company-controlled drive. Keep 30 daily and 12 monthly copies. File storage isn't used yet; when the document vault is added, also sync the storage bucket.

Also export from the app weekly: every list has **Export CSV** (orders, stock, journal, P&L), which is useful even without technical help.

## Restore test (do it before going live, then quarterly)
1. Create a separate, temporary Supabase project.
2. `psql "$TEST_DB_URL" -f schema.sql` then `-f data.sql`.
3. Point a local build at it (`.env` with the test URL and key) and sign in.
4. Finance → Overview → Reconciliation must be all green. Compare cash balance, stock value and order counts with production.
5. Write the date and result in `docs/decisions/` (or a shared note), then delete the test project.

## Who
One founder runs the backups; a second founder knows how to restore (has done the restore test). No single personal account should be the only way to reach company data.
