/**
 * SAMPLE DATA for the browser sandbox only. Never used with Supabase.
 * Everything is created through the real command functions, so the sandbox
 * obeys the same rules as production.
 */
import type { PGlite } from "@electric-sql/pglite";
import { rpc } from "./local-db";

type U = { id: string; email: string };

export async function seedSandbox(db: PGlite, business: string, users: U[]) {
  const [muzammil, anas, rehan, ayan] = users.map((u) => ({ sub: u.id, email: u.email }));
  let n = 0;
  const k = () => `sandbox-seed-${++n}-${business.slice(0, 8)}`;
  const call = <T = any>(who: typeof muzammil, fn: string, args: Record<string, unknown> = {}) => rpc<T>(db, who, fn, { p_business: business, ...args });
  const q = async <T = any>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
  const acct = async (key: string) => (await q<{ id: string }>("select id from accounts where business_id = $1 and system_key = $2", [business, key]))[0].id;
  const founder = async (u: typeof muzammil) =>
    (await q<{ founder_id: string }>("select founder_id from memberships where business_id = $1 and user_id = $2", [business, u.sub]))[0].founder_id;

  const bank = await acct("bank");
  const cash = await acct("cash");

  // capital: three received, one still outstanding
  for (const u of [muzammil, anas, rehan]) {
    await call(muzammil, "record_capital_contribution", {
      p_founder: await founder(u), p_amount_paise: 300000, p_account: bank, p_date: null, p_reference: "Sample UPI transfer", p_idempotency_key: k(),
    });
  }
  await call(muzammil, "transfer_funds", { p_from: bank, p_to: cash, p_amount_paise: 100000, p_date: null, p_memo: "Petty cash", p_idempotency_key: k() });

  // suppliers + materials
  const blanksCo = await call<string>(muzammil, "save_supplier", { p: { name: "Sample Blanks Co (fake)", kind: "garments", lead_time_days: 5, payment_terms: "UPI on delivery" } });
  const printer = await call<string>(muzammil, "save_supplier", { p: { name: "Sample DTF Printers (fake)", kind: "printing", lead_time_days: 3 } });
  const blkL = await call<string>(anas, "create_stock_item", { p: { sku: "BLK-TEE-OS-BLK-L", name: "Blank oversized tee · Black · L", kind: "blank", reorder_point: 10 } });
  const blkM = await call<string>(anas, "create_stock_item", { p: { sku: "BLK-TEE-OS-BLK-M", name: "Blank oversized tee · Black · M", kind: "blank", reorder_point: 10 } });
  const mailer = await call<string>(anas, "create_stock_item", { p: { sku: "PKG-MAILER-M", name: "Mailer bag · Medium", kind: "packaging", reorder_point: 20 } });

  // products
  const p1 = await call<string>(anas, "create_product", {
    p: { title: "Through-Needle Tee", collection: "Drop 01", category: "signature", sku_prefix: "KN-D001", price_paise: 119900, gsm: 240,
         fabric: "100% cotton", sizes: ["M", "L"], colours: [{ name: "Black", code: "BLK" }], status: "active", design_ref: "D001" },
  });
  await call<string>(anas, "create_product", {
    p: { title: "Running Stitch Tee", collection: "Drop 01", category: "trend_drop", sku_prefix: "KN-D002", price_paise: 99900, gsm: 220,
         sizes: ["M", "L"], colours: [{ name: "Black", code: "BLK" }], status: "draft", design_ref: "D002" },
  });
  const v = await q<{ id: string; sku: string; item: string }>(
    "select v.id, v.sku, si.id as item from variants v join stock_items si on si.variant_id = v.id where v.product_id = $1 order by v.sku", [p1]);
  const varL = v.find((x) => x.sku.endsWith("-L"))!;
  const varM = v.find((x) => x.sku.endsWith("-M"))!;

  // purchase blanks (paid) and mailers (bill left open)
  await call(muzammil, "quick_purchase", {
    p: { supplier_id: blanksCo, paid_from_account_id: bank, supplier_reference: "SAMPLE-INV-1",
         lines: [{ stock_item_id: blkL, received_qty: 12, accepted_qty: 12, unit_cost_paise: 18000 },
                 { stock_item_id: blkM, received_qty: 8, accepted_qty: 8, unit_cost_paise: 18000 }], idempotency_key: k() },
  });
  await call(muzammil, "receive_purchase", {
    p: { supplier_id: blanksCo, lines: [{ stock_item_id: mailer, received_qty: 50, accepted_qty: 50, unit_cost_paise: 600 }], idempotency_key: k() },
  });

  // print run: 10 L → 9 good + 1 rejected; 6 M → all good
  for (const [blank, variantItem, qty, good] of [[blkL, varL.item, 10, 9], [blkM, varM.item, 6, 6]] as const) {
    const job = await call<string>(anas, "create_production_job", {
      p: { title: `Drop 01 print · ${qty} pcs`, output_item_id: variantItem, planned_qty: qty, method: "dtf", vendor_supplier_id: printer },
    });
    await call(anas, "issue_production", { p_job: job, p: { items: [{ stock_item_id: blank, qty }] }, p_idempotency_key: k() });
    await call(muzammil, "add_production_cost", { p_job: job, p: { description: "DTF printing (sample)", amount_paise: qty * 9000, paid_from_account_id: bank }, p_idempotency_key: k() });
    await call(anas, "complete_production", { p_job: job, p: { good_qty: good, rejected_qty: qty - good, qc_checklist: { alignment: true, durability: true } }, p_idempotency_key: k() });
  }

  // orders in different states
  const order = async (lines: { variant_id: string; qty: number }[], extra: Record<string, unknown>) =>
    call<{ order_id: string }>(rehan, "save_order", { p: { lines, shipping_paise: 7900, ...extra } });
  const ship = { name: "Sample Customer", line1: "12 Sample Street", city: "Mumbai", state: "Maharashtra", pincode: "400001" };

  const o1 = await order([{ variant_id: varL.id, qty: 1 }], { channel_code: "instagram", customer: { name: "Aarav (sample)", phone: "9000000001", instagram: "@aarav.sample" }, ship_to: ship, payment_method: "upi" });
  await call(rehan, "confirm_order", { p_order: o1.order_id, p_idempotency_key: k() });
  await call(rehan, "record_order_payment", { p_order: o1.order_id, p: { amount_paise: 127800, account_id: bank, reference: "UPI sample" }, p_idempotency_key: k() });
  await call(ayan, "pack_order", { p_order: o1.order_id, p_checklist: { items: true, label: true } });
  await call(ayan, "dispatch_order", { p_order: o1.order_id, p: { courier: "Delhivery", awb: "SAMPLE123456", tracking_url: "" }, p_idempotency_key: k() });
  await call(ayan, "mark_delivered", { p_order: o1.order_id });

  const o2 = await order([{ variant_id: varM.id, qty: 1 }], { channel_code: "whatsapp", customer: { name: "Zoya (sample)", phone: "9000000002" }, ship_to: ship, payment_method: "cod" });
  await call(rehan, "confirm_order", { p_order: o2.order_id, p_idempotency_key: k() });
  await call(ayan, "dispatch_order", { p_order: o2.order_id, p: { courier: "Shiprocket", awb: "SAMPLE654321" }, p_idempotency_key: k() });
  await call(ayan, "mark_delivered", { p_order: o2.order_id });

  const o3 = await order([{ variant_id: varL.id, qty: 2 }], { channel_code: "instagram", customer: { name: "Kabir (sample)", phone: "9000000003" }, ship_to: ship, payment_method: "upi" });
  await call(rehan, "confirm_order", { p_order: o3.order_id, p_idempotency_key: k() });

  await order([{ variant_id: varM.id, qty: 1 }], { channel_code: "offline", customer: { name: "Walk-in (sample)" }, payment_method: "cash" });

  // expenses: one posted, one waiting for review
  await call(muzammil, "approve_expense", {
    p_expense: await call<string>(rehan, "submit_expense", {
      p: { amount_paise: 50000, category_account_id: await acct("advertising"), description: "Instagram boost (sample)", paid_by: "business", paid_from_account_id: bank },
    }),
  });
  await call<string>(ayan, "submit_expense", {
    p: { amount_paise: 25000, category_account_id: await acct("other_expense"), description: "Props for product shoot (sample)", paid_by: "founder" },
  });

  // tasks and an open proposal
  const f = { m: await founder(muzammil), a: await founder(anas), r: await founder(rehan), y: await founder(ayan) };
  const today = new Date();
  const day = (d: number) => new Date(today.getTime() + d * 86400000).toISOString().slice(0, 10);
  await call(anas, "save_task", { p: { title: "Approve D002 sample print", owner_founder_id: f.a, priority: "high", due_date: day(2) } });
  await call(ayan, "save_task", { p: { title: "Shoot reels for Drop 01", owner_founder_id: f.y, due_date: day(4) } });
  await call(rehan, "save_task", { p: { title: "List Drop 01 on WhatsApp catalogue", owner_founder_id: f.r, status: "in_progress", due_date: day(1) } });
  await call(muzammil, "save_task", { p: { title: "Collect Ayan's capital contribution", owner_founder_id: f.m, due_date: day(-1) } });

  const pol = await call<string>(muzammil, "create_proposal", {
    p: { type: "policy", title: "Set the spending approval limit to ₹2,000", description: "Anything above ₹2,000 would need a founder vote.",
         payload: { spending_approval_threshold_paise: 200000 } },
  });
  await call(muzammil, "open_proposal", { p_proposal: pol });
  await call(muzammil, "cast_vote", { p_proposal: pol, p_choice: "approve" });
  await call(rehan, "cast_vote", { p_proposal: pol, p_choice: "approve" });

  // Phase 2: a launched design and one in sample review
  const d1 = await call<string>(anas, "create_design", {
    p: { code: "D001", title: "Through-Needle (sample)", category: "signature", owner_founder_id: f.a, target_audience: "18–28, streetwear" },
  });
  await call(anas, "set_design_rights", { p_design: d1, p_status: "clear", p_note: "Sample: drawn in-house, no third-party marks" });
  for (const st of ["researching", "designing", "sample_requested", "sample_review"]) await call(anas, "move_design_stage", { p_design: d1, p_stage: st });
  const v1 = await call<string>(anas, "add_design_version", { p_design: d1, p: { artwork_ref: "sample-artwork-d001-v1 (no file in sandbox)", notes: "Final print file" } });
  await call(anas, "approve_design_version", { p_version: v1 });
  await call(anas, "link_design_product", { p_design: d1, p_product: p1 });
  for (const st of ["approved", "ready_to_launch", "launched"]) await call(anas, "move_design_stage", { p_design: d1, p_stage: st });

  const d2 = await call<string>(anas, "create_design", { p: { code: "D002", title: "Running Stitch (sample)", owner_founder_id: f.a, proposed_launch: day(21) } });
  for (const st of ["researching", "designing", "sample_requested", "sample_review"]) await call(anas, "move_design_stage", { p_design: d2, p_stage: st });
  await call(anas, "add_design_version", { p_design: d2, p: { artwork_ref: "sample-artwork-d002-v1", test_result: "Wash test pending" } });
  await call(rehan, "add_design_note", { p_design: d2, p_body: "Customers on Instagram liked the dashed outline (sample note)" });

  // a meeting with a decision and an action item
  const mt = await call<string>(muzammil, "save_meeting", {
    p: { title: "Weekly sync (sample)", meeting_date: day(-2), attendees: [f.m, f.a, f.r, f.y], agenda: "Drop 01 launch, capital", notes: "Sample notes." },
  });
  await call(muzammil, "add_meeting_decision", { p_meeting: mt, p_body: "Launch Drop 01 on Instagram first (sample decision)" });
  await call(muzammil, "save_task", { p: { title: "Draft launch caption", owner_founder_id: f.r, entity_type: "meeting", entity_id: mt, due_date: day(3) } });

  // Phase 3: a campaign with numbers, a code, a collab, content in the pipeline, a listing
  const camp = await call<string>(rehan, "save_campaign", {
    p: { name: "Drop 01 launch (sample)", channel: "instagram", objective: "launch", status: "active", owner_founder_id: f.r, start_date: day(-5), end_date: day(10), budget_paise: 300000 },
  });
  await call(rehan, "add_campaign_metrics", { p: { campaign_id: camp, period_start: day(-5), period_end: day(-1), spend_paise: 50000, reach: 4200, clicks: 180, orders: 2, revenue_paise: 255600 } });
  await call(rehan, "save_promotion", { p: { code: "DROP01", description: "Launch week 10% off (sample)", kind: "percent", value: 1000, max_discount_paise: 15000, campaign_id: camp, ends_on: day(10) } });
  await call(rehan, "save_influencer", { p: { name: "Sample Creator", handle: "@sample.creator", followers: 12000, status: "agreed", gifted_items: "1 × Through-Needle Tee", deliverables: "1 reel, 2 stories", campaign_id: camp } });
  await call(rehan, "save_follow_up", { p: { lead_name: "Sample boutique, Bandra", contact: "@sample.boutique", reason: "Asked about wholesale for Drop 01", owner_founder_id: f.r, due_date: day(2) } });
  await call(rehan, "save_channel_listing", { p: { channel_code: "marketplace", variant_id: varL.id, external_listing_id: "SAMPLE-LIST-001" } });
  const c1 = await call<string>(ayan, "save_content_item", { p: { title: "Drop 01 teaser reel (sample)", format: "reel", stage: "edit", owner_founder_id: f.y, campaign_id: camp, product_id: p1, planned_date: day(1), shot_list: "Needle close-up, thread pull, model walk" } });
  const c2 = await call<string>(ayan, "save_content_item", { p: { title: "Packing orders BTS (sample)", format: "story", stage: "idea", owner_founder_id: f.y, planned_date: day(5) } });
  const c3 = await call<string>(ayan, "save_content_item", { p: { title: "Launch post (sample)", format: "carousel", stage: "approved", owner_founder_id: f.y, campaign_id: camp, planned_date: day(-3) } });
  await call(ayan, "save_content_item", { p: { id: c3, stage: "published", published_url: "https://www.instagram.com/" } });
  await call(ayan, "save_content_item", { p: { id: c3, metrics: { views: 3100, likes: 240, saves: 31 }, metrics_source: "Instagram Insights (sample numbers)" } });
  void c1; void c2;

  // Website orders inbox: what kinzanoir.live sends (normally via the website server's key)
  await call(rehan, "save_channel_listing", { p: { channel_code: "website", variant_id: varL.id, external_listing_id: "through-needle-tee/Black/L" } });
  const receive = (p: Record<string, unknown>) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
      await tx.query("select public.receive_web_order($1::uuid, $2::jsonb)", [business, JSON.stringify(p)]);
    });
  await receive({
    external_ref: "KN-261130-4821", kind: "order", payment_method: "UPI",
    customer: { name: "Sample Customer (fake)", phone: "+91 90000 00001" },
    ship_to: { line1: "12 Sample Street", city: "Pune", pincode: "411001" },
    lines: [{ listing_id: "through-needle-tee/Black/L", slug: "through-needle-tee", title: "Through-Needle Tee", colour: "Black", size: "L", qty: 1, unit_price_paise: 129900 }],
    subtotal_paise: 129900, shipping_paise: 0, total_paise: 129900, note: "Please pack it as a gift (sample)",
  });
  await receive({
    external_ref: "KN-261130-7310", kind: "custom", payment_method: "Cash on delivery",
    customer: { name: "Sample Studio Client (fake)", phone: "+91 90000 00002", instagram: "@sample.client" },
    ship_to: { line1: "4 Sample Lane", city: "Delhi", pincode: "110001" },
    lines: [{ slug: "studio-hoodie", title: "Custom hoodie (print studio)", colour: "Oxblood", size: "M", qty: 3, unit_price_paise: 189900,
      custom: { garment: "Hoodie", areas: ["Front", "Back"], layers: 3, method: "DTF" } }],
    subtotal_paise: 569700, shipping_paise: 7900, total_paise: 577600, note: "Team hoodies for our college fest (sample)",
  });
}