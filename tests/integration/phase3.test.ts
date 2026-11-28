/**
 * Phase 3 gates: repeated imports never duplicate orders; inventory stays one
 * pool across channels; settlements reconcile; marketing metrics disclose
 * their source; content can't publish without approval.
 */
import { describe, expect, it } from "vitest";
import { balance, expectCode, key, makeWorld, printTees, rupees, stockBasics } from "../helpers";

describe("Phase 3", () => {
  it("CSV import: preview, create, never duplicate, per-row errors don't block others", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 5 });
    await printTees(w, ids, 5);
    await w.call("rehan", "save_channel_listing", { p: { channel_code: "marketplace", variant_id: ids.variant, external_listing_id: "MKT-LIST-77" } });
    const rows = [
      { external_ref: "MO-1", listing_id: "MKT-LIST-77", qty: 1, unit_price_paise: rupees(1099), customer_name: "Asha", city: "Pune" },
      { external_ref: "MO-2", sku: "KN-D001-BLK-L", qty: 2, unit_price_paise: rupees(1099) },
      { external_ref: "MO-3", sku: "NOPE-SKU", qty: 1 },
      { external_ref: "", sku: "KN-D001-BLK-L", qty: 1 },
    ];
    const preview = await w.call<any>("rehan", "import_orders", { p_channel_code: "marketplace", p_rows: rows, p_dry_run: true });
    expect(preview.report.map((r: any) => r.status)).toEqual(["ready", "ready", "error", "error"]); // in file order
    expect(await w.read("rehan", "orders")).toHaveLength(0); // dry run wrote nothing

    const res = await w.call<any>("rehan", "import_orders", { p_channel_code: "marketplace", p_rows: rows, p_dry_run: false, p_confirm: true, p_file_name: "mkt.csv", p_idempotency_key: key() });
    expect([res.created, res.duplicates, res.errors]).toEqual([2, 0, 2]);
    expect(res.report.find((r: any) => r.external_ref === "MO-3").message).toMatch(/NOPE-SKU/);
    // same file again (new key): everything already imported → duplicates, no new orders
    const again = await w.call<any>("rehan", "import_orders", { p_channel_code: "marketplace", p_rows: rows, p_dry_run: false, p_confirm: true, p_idempotency_key: key() });
    expect([again.created, again.duplicates]).toEqual([0, 2]);
    expect(await w.read("rehan", "orders")).toHaveLength(2);
    // one inventory pool: 3 reserved across the imported orders
    const [s] = await w.read<any>("rehan", "v_stock_overview", { filters: [["id", "eq", ids.finished]] });
    expect([Number(s.reserved), Number(s.available)]).toEqual([3, 2]);
  });

  it("settlement: net + fees against gross, order payments and reconciliation stay consistent", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 2 });
    await printTees(w, ids, 2);
    const bank = await w.account("bank");
    const orders: string[] = [];
    for (const ref of ["MK-1", "MK-2"]) {
      const o = await w.call<any>("rehan", "save_order", { p: { channel_code: "marketplace", external_ref: ref, lines: [{ variant_id: ids.variant, qty: 1, unit_price_paise: rupees(1000) }] } });
      await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
      await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: {}, p_idempotency_key: key() });
      orders.push(o.order_id);
    }
    await expectCode(w.call("rehan", "record_settlement", { p: {}, p_idempotency_key: key() }), "forbidden");
    const r = await w.call<any>("muzammil", "record_settlement", {
      p: { channel_code: "marketplace", account_id: bank, reference: "PAYOUT-9", lines: [
        { order_id: orders[0], gross_paise: rupees(1000), fee_paise: rupees(150) },
        { order_id: orders[1], gross_paise: rupees(900), fee_paise: rupees(135) },  // short-paid → discrepancy
      ] }, p_idempotency_key: key(),
    });
    expect(Number(r.net_paise)).toBe(rupees(1615));
    expect(r.discrepancies).toHaveLength(1);
    expect(await balance(w, "bank")).toBe(rupees(1615));
    expect(await balance(w, "fees")).toBe(rupees(285));
    expect(await balance(w, "receivables")).toBe(rupees(100)); // the short-paid ₹100 is still owed
    const rec = await w.call<any>("muzammil", "report_reconciliation");
    expect(rec.all_ok, JSON.stringify(rec.checks)).toBe(true);
  });

  it("discount codes: server computes, limits and dates enforced", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w);
    await w.call("rehan", "save_promotion", { p: { code: "drop10", kind: "percent", value: 1000, max_discount_paise: rupees(150), usage_limit: 1 } });
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 2 }], shipping_paise: rupees(79) } });
    const r = await w.call<any>("rehan", "apply_discount_code", { p_order: o.order_id, p_code: "DROP10" });
    expect(Number(r.discount_paise)).toBe(rupees(150)); // 10% of 2398 = 239.80, capped at 150
    const [ord] = await w.read<any>("rehan", "orders");
    expect(Number(ord.total_paise)).toBe(rupees(2398 - 150 + 79));
    const o2 = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await expectCode(w.call("rehan", "apply_discount_code", { p_order: o2.order_id, p_code: "DROP10" }), "invalid_code"); // used up
    await expectCode(w.call("rehan", "apply_discount_code", { p_order: o2.order_id, p_code: "NOPE1" }), "invalid_code");
    // editing the draft's discount by hand detaches the code (attribution stays honest)
    await w.call("rehan", "save_order", { p: { id: o.order_id, lines: [{ variant_id: ids.variant, qty: 2 }], discount_paise: rupees(10) } });
    const [after] = await w.read<any>("rehan", "v_orders", { filters: [["id", "eq", o.order_id]] });
    expect([after.discount_code, Number(after.discount_paise)]).toEqual([null, rupees(10)]);
  });

  it("campaign metrics carry their source; imported numbers need a note", async () => {
    const w = await makeWorld();
    const c = await w.call<string>("rehan", "save_campaign", { p: { name: "Drop 01 launch", objective: "launch", budget_paise: rupees(3000), start_date: "2026-12-01" } });
    await w.call("rehan", "add_campaign_metrics", { p: { campaign_id: c, period_start: "2026-12-01", spend_paise: rupees(1000), orders: 4, revenue_paise: rupees(4400) } });
    await expectCode(w.call("rehan", "add_campaign_metrics", { p: { campaign_id: c, period_start: "2026-12-02", source: "platform_export", spend_paise: 1 } }), "reason_required");
    const [v] = await w.read<any>("rehan", "v_campaigns");
    expect([Number(v.spend_paise), Number(v.roas), v.sources]).toEqual([rupees(1000), 4.4, ["manual"]]);
    await expectCode(w.call("ayan", "save_campaign", { p: { name: "x" } }), "forbidden");
  });

  it("content can't be scheduled or published without approval; metrics need a source", async () => {
    const w = await makeWorld();
    const id = await w.call<string>("ayan", "save_content_item", { p: { title: "Drop 01 reel", format: "reel", stage: "idea" } });
    await expectCode(w.call("ayan", "save_content_item", { p: { id, stage: "published", published_url: "https://instagram.com/p/x" } }), "approval_required");
    await w.call("ayan", "save_content_item", { p: { id, stage: "approved" } });
    await w.call("ayan", "save_content_item", { p: { id, stage: "published", published_url: "https://instagram.com/p/x" } });
    await expectCode(w.call("ayan", "save_content_item", { p: { id, metrics: { views: 1200 } } }), "reason_required");
    await w.call("ayan", "save_content_item", { p: { id, metrics: { views: 1200, likes: 90 }, metrics_source: "Instagram Insights, 3 Dec" } });
    const [ci] = await w.read<any>("ayan", "v_content_items");
    expect([ci.stage, ci.metrics.views, Boolean(ci.approved_at), Boolean(ci.published_at)]).toEqual(["published", 1200, true, true]);
    await expectCode(w.call("rehan", "save_content_item", { p: { title: "x" } }), "forbidden");
  });

  it("follow-ups for customers or leads", async () => {
    const w = await makeWorld();
    await w.call("rehan", "save_follow_up", { p: { lead_name: "Store in Bandra", contact: "@bandrastore", reason: "Wholesale enquiry", due_date: "2026-12-05" } });
    await expectCode(w.call("rehan", "save_follow_up", { p: { reason: "nobody" } }), "database_error"); // needs a customer or a lead name
    const rows = await w.read<any>("rehan", "v_follow_ups");
    expect(rows).toHaveLength(1);
  });
});
