// Generates the one-time business setup SQL from supabase/seed/founders.json.
// usage: node scripts/make-setup-sql.mjs   → writes supabase/setup.generated.sql (git-ignored)
// Run the output ONCE in the Supabase SQL editor (it runs as the service role).
import { readFileSync, writeFileSync } from "node:fs";

const setup = JSON.parse(readFileSync(new URL("../supabase/seed/founders.json", import.meta.url), "utf8"));
delete setup._comment;
const placeholder = setup.founders.filter((f) => !f.email || f.email.endsWith("@example.com"));
if (placeholder.length) {
  console.error(`Refusing: replace placeholder emails for ${placeholder.map((f) => f.full_name).join(", ")} in supabase/seed/founders.json first.`);
  process.exit(1);
}
const total = setup.founders.reduce((s, f) => s + f.ownership_bps, 0);
if (total !== 10000) {
  console.error(`Refusing: ownership totals ${total} bps; it must be 10000.`);
  process.exit(1);
}
const json = JSON.stringify(setup).replace(/'/g, "''");
const sql = `-- KINZA HQ one-time production setup (generated ${new Date().toISOString()})
-- Creates the business, default settings (open decisions left unset), chart of accounts,
-- channels, default stock location, founders with their COMMITTED capital (no cash is
-- recorded until received) and an invitation per founder email.
-- Run once in Supabase → SQL editor. Running it twice creates a second business.
select app.setup_business('${json}'::jsonb) as business_id;
`;
writeFileSync(new URL("../supabase/setup.generated.sql", import.meta.url), sql);
console.log("Wrote supabase/setup.generated.sql");
