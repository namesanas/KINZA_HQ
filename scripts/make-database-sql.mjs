// Combines every migration into one file you can paste into Supabase → SQL Editor
// (an alternative to `supabase db push` that needs no CLI login or DB password).
// usage: node scripts/make-database-sql.mjs  → writes supabase/database.generated.sql (git-ignored)
// It records each migration in supabase_migrations.schema_migrations, so a later
// `supabase db push` only applies migrations added after this.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const dir = new URL("../supabase/migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
let sql = `-- KINZA HQ database (generated ${new Date().toISOString()}, ${files.length} migrations)
-- Paste the WHOLE file into Supabase → SQL Editor → Run, on an EMPTY project, once.
-- Everything runs in one transaction: if anything fails, nothing is created.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
`;
for (const f of files) {
  const [version, ...rest] = f.replace(/\.sql$/, "").split("_");
  sql += `\n-- ===== ${f} =====\n${readFileSync(new URL(f, dir), "utf8")}\n`;
  sql += `insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${rest.join("_")}') on conflict do nothing;\n`;
}
sql += `\ncommit;\nselect 'KINZA HQ database ready: ${files.length} migrations applied' as result;\n`;
writeFileSync(new URL("../supabase/database.generated.sql", import.meta.url), sql);
console.log(`Wrote supabase/database.generated.sql (${files.length} migrations, ${Math.round(sql.length / 1024)} KB)`);
