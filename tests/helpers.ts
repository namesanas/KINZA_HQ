import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { createLocalDb, rpc, select, type Claims, type Migration, type SelectOptions } from "../src/lib/data/local-db";
import setup from "../supabase/seed/founders.json";

const MIGRATIONS_DIR = join(__dirname, "..", "supabase", "migrations");

export function loadMigrations(): Migration[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => ({ name: f, sql: readFileSync(join(MIGRATIONS_DIR, f), "utf8") }));
}

export const USERS = {
  muzammil: { sub: "00000000-0000-4000-8000-000000000001", email: "muzammil@kinzanoir.live" },
  anas: { sub: "00000000-0000-4000-8000-000000000002", email: "anas@kinzanoir.live" },
  rehan: { sub: "00000000-0000-4000-8000-000000000003", email: "rehan@kinzanoir.live" },
  ayan: { sub: "00000000-0000-4000-8000-000000000004", email: "ayan@kinzanoir.live" },
  outsider: { sub: "00000000-0000-4000-8000-000000000099", email: "outsider@example.com" },
} satisfies Record<string, Claims>;

export type Who = keyof typeof USERS;

let keyCounter = 0;
export const key = () => `test-key-${Date.now()}-${++keyCounter}`;

export interface World {
  db: PGlite;
  business: string;
  call: <T = any>(who: Who, fn: string, args?: Record<string, unknown>) => Promise<T>;
  read: <T = any>(who: Who, view: string, opts?: SelectOptions) => Promise<T[]>;
  sql: <T = any>(q: string, params?: unknown[]) => Promise<T[]>;
  account: (systemKey: string) => Promise<string>;
  founder: (who: Who) => Promise<string>;
}

/** Fresh database with the four founders set up and signed in. */
export async function makeWorld(): Promise<World> {
  const db = await createLocalDb(loadMigrations());
  const res = await db.query<{ id: string }>("select app.setup_business($1::jsonb) as id", [JSON.stringify(setup)]);
  const business = res.rows[0].id;
  for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) {
    await rpc(db, USERS[who], "accept_invitation");
  }
  const sql = async <T>(q: string, params: unknown[] = []) => (await db.query<T>(q, params)).rows;
  const world: World = {
    db,
    business,
    call: (who, fn, args = {}) => rpc(db, USERS[who], fn, { p_business: business, ...args }),
    read: (who, view, opts) => select(db, USERS[who], view, opts),
    sql,
    account: async (k) => (await sql<{ id: string }>("select id from accounts where business_id = $1 and system_key = $2", [business, k]))[0].id,
    founder: async (who) =>
      (await sql<{ founder_id: string }>("select founder_id from memberships where business_id = $1 and user_id = $2", [business, USERS[who].sub]))[0]
        .founder_id,
  };
  return world;
}

export const rupees = (r: number) => Math.round(r * 100);

/** Creates one blank SKU, one finished product variant, and stocks blanks via a received purchase. */
export async function stockBasics(w: World, opts: { blanks?: number; blankCost?: number } = {}) {
  const supplier = await w.call<string>("muzammil", "save_supplier", { p: { name: "Tirupur Blanks Co", kind: "garments" } });
  const blank = await w.call<string>("anas", "create_stock_item", {
    p: { sku: "BLK-TEE-OS-BLK-L", name: "Blank oversized tee · Black · L", kind: "blank", reorder_point: 5 },
  });
  const product = await w.call<string>("anas", "create_product", {
    p: {
      title: "Through-Needle Tee",
      sku_prefix: "KN-D001",
      price_paise: rupees(1199),
      sizes: ["L"],
      colours: [{ name: "Black", code: "BLK" }],
      status: "active",
    },
  });
  const [variant] = await w.sql<{ id: string }>("select id from variants where product_id = $1", [product]);
  const [finished] = await w.sql<{ id: string }>("select id from stock_items where variant_id = $1", [variant.id]);
  if (opts.blanks) {
    await w.call("muzammil", "receive_purchase", {
      p: {
        supplier_id: supplier,
        lines: [{ stock_item_id: blank, received_qty: opts.blanks, accepted_qty: opts.blanks, unit_cost_paise: rupees(opts.blankCost ?? 180) }],
        idempotency_key: key(),
      },
    });
  }
  return { supplier, blank, product, variant: variant.id, finished: finished.id };
}

/** Prints `qty` finished tees from blanks (issue + complete, all good). */
/** Records founder money arriving in an account (so payments have funds). */
export async function fund(w: World, amountPaise: number, accountKey = "cash") {
  await w.call("muzammil", "record_capital_contribution", {
    p_founder: await w.founder("muzammil"), p_amount_paise: amountPaise, p_account: await w.account(accountKey), p_date: null, p_reference: "test funds", p_idempotency_key: key(),
  });
}

export async function printTees(w: World, ids: { blank: string; finished: string }, qty: number, printingCost = 0, payFrom = "cash") {
  const job = await w.call<string>("anas", "create_production_job", {
    p: { title: "Print run", output_item_id: ids.finished, planned_qty: qty, method: "dtf" },
  });
  await w.call("anas", "issue_production", { p_job: job, p: { items: [{ stock_item_id: ids.blank, qty }] }, p_idempotency_key: key() });
  if (printingCost) {
    const acc = await w.account(payFrom);
    await w.call("muzammil", "add_production_cost", {
      p_job: job, p: { description: "DTF printing", amount_paise: printingCost, paid_from_account_id: acc }, p_idempotency_key: key(),
    });
  }
  await w.call("anas", "complete_production", { p_job: job, p: { good_qty: qty, rejected_qty: 0 }, p_idempotency_key: key() });
  return job;
}

export async function stockOf(w: World, itemId: string) {
  const [row] = await w.read<any>("muzammil", "v_stock_overview", { filters: [["id", "eq", itemId]] });
  return row as { on_hand: number; reserved: number; available: number; in_production: number; quarantined: number; value_paise: number };
}

export async function balance(w: World, systemKey: string) {
  const [row] = await w.read<any>("muzammil", "v_account_balances", { filters: [["system_key", "eq", systemKey]] });
  return Number(row.balance_paise);
}

export async function expectCode(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    if (e.code === code) return e;
    throw new Error(`Expected error "${code}" but got "${e.code}": ${e.detail ?? e.message}`);
  }
  throw new Error(`Expected error "${code}" but the call succeeded`);
}
