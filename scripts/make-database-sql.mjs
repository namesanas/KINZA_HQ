// Turns migrations into ONE file you paste into Supabase → SQL Editor → Run.
// usage:
//   node scripts/make-database-sql.mjs                   → ALL migrations (only for a new, EMPTY project)
//   node scripts/make-database-sql.mjs --after <version> → only migrations newer than <version>
// The version already applied to the live database is written in supabase/APPLIED.txt.
// Each migration is recorded in supabase_migrations.schema_migrations, like `supabase db push` does.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const i = process.argv.indexOf("--after");
const after = i >= 0 ? process.argv[i + 1] : null;
const dir = new URL("../supabase/migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
  .filter((f) => !after || f.split("_")[0] > after);
if (!files.length) { console.error(`No migrations newer than ${after}. Nothing to apply.`); process.exit(1); }
const last = files.at(-1).split("_")[0];
let sql = `-- KINZA HQ database update (generated ${new Date().toISOString()})
-- Contains ${files.length} migration(s): ${files.join(", ")}
-- ${after ? `Only changes newer than ${after}.` : "FULL database: run only on a new, EMPTY project."}
-- Paste the WHOLE file into Supabase → SQL Editor → Run, once. All or nothing: if anything fails, nothing changes.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
`;
for (const f of files) {
  const [version, ...rest] = f.replace(/\.sql$/, "").split("_");
  sql += `\n-- ===== ${f} =====\n${readFileSync(new URL(f, dir), "utf8")}\n`;
  sql += `insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${rest.join("_")}') on conflict do nothing;\n`;
}
sql += `\ncommit;\nselect 'KINZA HQ database updated to ${last} (${files.length} migration(s))' as result;\n`;
writeFileSync(new URL("../supabase/database.generated.sql", import.meta.url), sql);
console.log(`Wrote supabase/database.generated.sql with: ${files.join(", ")}`);
console.log(`After it runs successfully in Supabase, put ${last} into supabase/APPLIED.txt and push.`);
