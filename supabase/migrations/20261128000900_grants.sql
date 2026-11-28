-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0900 · Grants (deny by default)
-- • anon: nothing.
-- • authenticated: SELECT on tables/views (RLS still filters rows);
--   EXECUTE on public command functions (each checks membership + capability).
-- • Nobody gets INSERT/UPDATE/DELETE on tables: writes only via commands.
-- • app.* helpers are internal (setup_business is service-role only).
-- Re-run this file's statements after adding new tables or functions.
-- ════════════════════════════════════════════════════════════════════════════

revoke all on all tables in schema public from anon, authenticated, public;
grant select on all tables in schema public to authenticated;
revoke select on public.idempotency_keys, public.ref_counters from authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

revoke all on all functions in schema app from public, anon, authenticated;
grant usage on schema app to authenticated;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.uid() to authenticated;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
