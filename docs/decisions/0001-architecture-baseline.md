# ADR 0001: Architecture baseline

**Status:** accepted · 2026-11-28

## Decision
- React + TypeScript + Vite SPA, Tailwind CSS, TanStack Query, react-hook-form, Recharts, installable PWA (vite-plugin-pwa). This is the handoff's recommended baseline.
- Supabase (Postgres, Auth). Every critical write is a Postgres `SECURITY DEFINER` command function, and reads are RLS-filtered views.
- Hand-written small UI kit (`src/components/ui`) instead of shadcn/ui. The handoff allows "shadcn/ui or equivalent accessible components". A handful of components covers the whole app without the generator, Radix dependencies or theming layer.
- Zod is installed for future form schemas. Validation that protects data lives in SQL, and forms do light client checks.
- PGlite for automated database tests and the in-browser sandbox, because Docker/Postgres weren't available locally and PGlite runs the exact migrations with RLS.

## Consequences
- The business logic is SQL. Developers need to be comfortable reading plpgsql. The tests in `tests/integration` document the invariants.
- Supabase Realtime isn't used yet. Lists refresh on focus and after every command, which is enough for four users and avoids stale-data surprises.
- True concurrent-transaction tests need a real Postgres (CI service container or the Supabase test project). See deployment.md.
