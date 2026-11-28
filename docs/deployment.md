# Deployment

Ask all four founders before creating paid accounts or entering production credentials. Everything below can start on free plans. Check the current free-tier terms (pausing, backups, limits) when you sign up, because they change.

## 1. Accounts (company-owned, shared)
- Create a shared company email (e.g. kinzanoir.hq@gmail.com), with two founders holding recovery access.
- Use it to create the **Supabase** project (region: Mumbai `ap-south-1`) and a **GitHub** organisation or repository.
- Frontend hosting: any static host that allows commercial use (Cloudflare Pages, Netlify, Vercel). Connect it to the repository.

## 2. Database
1. Install the Supabase CLI and run `supabase link --project-ref <ref>`.
2. `supabase db push` applies `supabase/migrations/*` in order.
3. In Supabase → Authentication → Providers → Email: **turn off "Allow new users to sign up"** (HQ is invitation-only). Set Site URL / Redirect URLs to your app URL (`https://hq.example.com/app`, `…/reset-password`).
4. Optional but recommended: enable MFA (TOTP) in Auth settings.
5. Replace the placeholder emails in `supabase/seed/founders.json` with the founders' real sign-in emails, then run `node scripts/make-setup-sql.mjs`. Paste `supabase/setup.generated.sql` into the SQL editor and run it **once**. This creates the business, the four founders (25%, ₹3,000 committed, no cash), the chart of accounts and the invitations.
6. Authentication → Users → **Invite user** for each of the four emails. On first sign-in the app claims the matching invitation.

## 3. Frontend
Environment variables (hosting dashboard, not the repository):
```
VITE_DATA_MODE=supabase
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
```
Build command `npm run build`, output folder `dist`. Add a SPA fallback so every path serves `index.html`: Netlify `_redirects` `/* /index.html 200`; Cloudflare Pages does this automatically.

Security headers (host config), as a starting point:
```
Content-Security-Policy: default-src 'self'; connect-src 'self' https://<ref>.supabase.co wss://<ref>.supabase.co; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(self), geolocation=()
```

## 4. Release pipeline
local → `npm test` and `npx tsc -b` → push a branch (CI runs typecheck, DB tests, build, secret scan) → back up production (see backup-restore.md) → `supabase db push` → deploy the frontend → smoke test (sign in, open Home, Orders, Finance → Reconciliation all green) → write release notes.

Database changes go **forward only**: fix with a new migration. Never edit an applied migration. The frontend can be rolled back on its own when it's compatible.

## Before production use (release gate from the handoff)
- [ ] All four founders can sign in on their own phones and computers.
- [ ] Record a real purchase → print → order → payment, and confirm Reconciliation is all green.
- [ ] Run a **parallel** oversell test against the real database: two browsers confirm orders for the last unit at the same moment, and exactly one succeeds.
- [ ] RLS spot check with a non-member account: it sees nothing.
- [ ] Do a backup and a test restore (backup-restore.md).
- [ ] Review the permission matrix (permissions.md) together.
- [ ] Production contains no sample data (the sandbox seed never runs against Supabase).
