import { describe, expect, it } from "vitest";
import { createLocalDb, rpc } from "../../src/lib/data/local-db";
import { seedSandbox } from "../../src/lib/data/sandbox-seed";
import { loadMigrations, USERS } from "../helpers";
import setup from "../../supabase/seed/founders.json";

describe("sandbox sample data", () => {
  it("is created entirely through the real commands and reconciles", async () => {
    const db = await createLocalDb(loadMigrations());
    const business = (await db.query<{ id: string }>("select app.setup_business($1::jsonb) as id", [JSON.stringify(setup)])).rows[0].id;
    const users = [USERS.muzammil, USERS.anas, USERS.rehan, USERS.ayan].map((u) => ({ id: u.sub, email: u.email }));
    for (const u of [USERS.muzammil, USERS.anas, USERS.rehan, USERS.ayan]) await rpc(db, u, "accept_invitation");
    await seedSandbox(db, business, users);
    const rec = await rpc<any>(db, USERS.anas, "report_reconciliation", { p_business: business });
    expect(rec.all_ok, JSON.stringify(rec.checks)).toBe(true);
    const dash = await rpc<any>(db, USERS.anas, "dashboard", { p_business: business, p_from: "2000-01-01", p_to: "2100-01-01" });
    expect(Number(dash.net_sales_paise)).toBeGreaterThan(0);
    expect(dash.attention.length).toBeGreaterThan(0);
  });
});
