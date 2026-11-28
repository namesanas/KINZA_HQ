/**
 * Phase 2 gates: sample-to-launch is traceable, approved artwork is frozen,
 * files are versioned and private, notifications are per founder and
 * deduplicated, the weekly review is derived from records.
 */
import { describe, expect, it } from "vitest";
import { asUser, rpc } from "../../src/lib/data/local-db";
import { expectCode, key, makeWorld, printTees, rupees, stockBasics, USERS } from "../helpers";

describe("Phase 2", () => {
  it("design pipeline: gates on rights + approved artwork + linked active product; approved artwork is frozen", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 3 });
    const d = await w.call<string>("anas", "create_design", { p: { title: "Through-Needle", category: "signature" } });
    const [design] = await w.read<any>("anas", "v_designs");
    expect(design.code).toBe("D001");
    await expectCode(w.call("rehan", "move_design_stage", { p_design: d, p_stage: "designing" }), "forbidden");
    await w.call("rehan", "add_design_note", { p_design: d, p_body: "Love it, try a gold thread" }); // anyone can review

    for (const st of ["researching", "designing", "sample_requested", "sample_review"]) {
      await w.call("anas", "move_design_stage", { p_design: d, p_stage: st });
    }
    await expectCode(w.call("anas", "move_design_stage", { p_design: d, p_stage: "approved" }), "approval_required");
    const v1 = await w.call<string>("anas", "add_design_version", { p_design: d, p: { artwork_ref: "artwork-v1.ai", notes: "first" } });
    await expectCode(w.call("anas", "approve_design_version", { p_version: v1 }), "rights_not_clear");
    await expectCode(w.call("anas", "set_design_rights", { p_design: d, p_status: "clear", p_note: "" }), "reason_required");
    await w.call("anas", "set_design_rights", { p_design: d, p_status: "clear", p_note: "Drawn in-house, no third-party marks" });
    await w.call("anas", "approve_design_version", { p_version: v1 });
    await expectCode(w.call("anas", "update_design_version", { p_version: v1, p: { artwork_ref: "sneaky-swap.ai" } }), "invalid_state");
    // even a direct database edit (as the owner) is blocked by the trigger
    await expect(w.db.query("update design_versions set artwork_ref = 'x' where id = $1", [v1])).rejects.toThrow("immutable_record");

    // v2 approval supersedes v1
    const v2 = await w.call<string>("anas", "add_design_version", { p_design: d, p: { artwork_ref: "artwork-v2.ai" } });
    await w.call("anas", "approve_design_version", { p_version: v2 });
    const versions = await w.read<any>("anas", "design_versions", { order: [{ column: "version_no" }] });
    expect(versions.map((v) => v.status)).toEqual(["superseded", "approved"]);

    await w.call("anas", "move_design_stage", { p_design: d, p_stage: "approved" });
    await expectCode(w.call("anas", "move_design_stage", { p_design: d, p_stage: "ready_to_launch" }), "invalid_state"); // no product yet
    await w.call("anas", "link_design_product", { p_design: d, p_product: ids.product });
    await w.call("anas", "move_design_stage", { p_design: d, p_stage: "ready_to_launch" });

    // print run traceable to the approved version; draft versions refused
    const v3 = await w.call<string>("anas", "add_design_version", { p_design: d, p: { artwork_ref: "v3-draft.ai" } });
    await expectCode(w.call("anas", "create_production_job", { p: { title: "x", output_item_id: ids.finished, planned_qty: 1, design_version_id: v3 } }), "invalid_input");
    const job = await w.call<string>("anas", "create_production_job", { p: { title: "Launch run", output_item_id: ids.finished, planned_qty: 3, design_version_id: v2 } });
    await w.call("anas", "issue_production", { p_job: job, p: { items: [{ stock_item_id: ids.blank, qty: 3 }] }, p_idempotency_key: key() });
    await w.call("anas", "complete_production", { p_job: job, p: { good_qty: 3, rejected_qty: 0 }, p_idempotency_key: key() });

    await w.call("anas", "move_design_stage", { p_design: d, p_stage: "launched" });
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 2 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: {}, p_idempotency_key: key() });
    const [perf] = await w.read<any>("anas", "v_designs");
    expect([perf.stage, Number(perf.units_sold), Number(perf.revenue_paise)]).toEqual(["launched", 2, rupees(2398)]);
  });

  it("automatic design codes skip codes typed by hand", async () => {
    const w = await makeWorld();
    await w.call("anas", "create_design", { p: { code: "D001", title: "Manual one" } });
    await w.call("anas", "create_design", { p: { code: "D002", title: "Manual two" } });
    await w.call("anas", "create_design", { p: { title: "Auto" } });
    const codes = (await w.read<any>("anas", "designs", { order: [{ column: "code" }] })).map((d) => d.code);
    expect(codes).toEqual(["D001", "D002", "D003"]);
    await expectCode(w.call("anas", "create_design", { p: { code: "D003", title: "dup" } }), "duplicate_code");
  });

  it("costing estimate: contribution and margin from the handoff formula", async () => {
    const w = await makeWorld();
    const r = await w.call<any>("anas", "estimate_contribution", {
      p_business: undefined,
      p: { selling_price: rupees(1199), garment_cost: rupees(180), printing: rupees(90), packaging: rupees(15), shipping: rupees(70),
           channel_fee_bps: 200, marketing: rupees(50), return_allowance_bps: 500 },
    });
    // 1199 − 180 − 90 − 15 − 70 − 50 − 23.98 fees − 59.95 returns = 710.07
    expect(Number(r.contribution)).toBe(71007);
    expect(Number(r.margin_bps)).toBe(5922);
    const id = await w.call<string>("anas", "save_cost_estimate", { p: { name: "Drop 01 tee", inputs: { selling_price: rupees(1199), garment_cost: rupees(180) } } });
    expect(id).toBeTruthy();
    await expectCode(w.call("ayan", "save_cost_estimate", { p: { name: "x", inputs: {} } }), "forbidden");
  });

  it("meeting decisions are permanent records; action items are tasks", async () => {
    const w = await makeWorld();
    const m = await w.call<string>("rehan", "save_meeting", { p: { title: "Weekly sync", meeting_date: "2026-11-30", attendees: [await w.founder("rehan")] } });
    await w.call("rehan", "add_meeting_decision", { p_meeting: m, p_body: "Launch Drop 01 on 5 Dec" });
    await w.call("rehan", "save_task", { p: { title: "Shoot launch reel", entity_type: "meeting", entity_id: m } });
    await expect(w.db.query("delete from meeting_decisions")).rejects.toThrow("immutable_record");
    expect(await w.read("anas", "meeting_decisions")).toHaveLength(1);
  });

  it("vault: files live in the business folder, safe types only, versioned, never deleted", async () => {
    const w = await makeWorld();
    const path = `${w.business}/abc-founders-agreement.pdf`;
    const f1 = await w.call<string>("muzammil", "register_file", {
      p: { storage_path: path, file_name: "Founders agreement.pdf", mime_type: "application/pdf", size_bytes: 93330, title: "Founders' agreement", category: "agreement" },
    });
    await expectCode(
      w.call("muzammil", "register_file", { p: { storage_path: `00000000-0000-0000-0000-000000000000/x.pdf`, file_name: "x.pdf", mime_type: "application/pdf", size_bytes: 10, category: "other" } }),
      "invalid_input",
    );
    await expectCode(
      w.call("muzammil", "register_file", { p: { storage_path: `${w.business}/x.svg`, file_name: "x.svg", mime_type: "image/svg+xml", size_bytes: 10, category: "other" } }),
      "file_type_not_allowed",
    );
    const [first] = await w.read<any>("muzammil", "files", { filters: [["id", "eq", f1]] });
    await w.call("muzammil", "register_file", {
      p: { storage_path: `${w.business}/def-founders-agreement-v2.pdf`, file_name: "v2.pdf", mime_type: "application/pdf", size_bytes: 94000, title: "Founders' agreement", category: "agreement", group_id: first.group_id },
    });
    const all = await w.read<any>("muzammil", "v_files", { order: [{ column: "version_no" }] });
    expect(all.map((f) => [f.version_no, f.is_latest])).toEqual([[1, false], [2, true]]);
    await w.call("muzammil", "update_file", { p_file: f1, p: { archived: true } });
    await expectCode(asUser(w.db, USERS.muzammil, "delete from files"), "forbidden");
  });

  it("notifications: per founder, deduplicated, resolved when the condition clears, mutable", async () => {
    const w = await makeWorld();
    const p = await w.call<string>("rehan", "create_proposal", { p: { type: "budget", title: "Ads budget" } });
    await w.call("rehan", "open_proposal", { p_proposal: p });
    const first = await w.call<any>("anas", "refresh_my_notifications");
    const again = await w.call<any>("anas", "refresh_my_notifications");
    expect(Number(again.new)).toBe(0); // deduplicated
    const mine = await w.read<any>("anas", "notifications", { filters: [["resolved_at", "is", null]] });
    expect(mine.some((n) => n.kind === "vote_needed")).toBe(true);
    expect(mine.some((n) => n.kind === "decision_open")).toBe(true);
    expect(Number(first.unread)).toBe(mine.length);
    // Muzammil can't see Anas's notifications
    expect((await w.read<any>("muzammil", "notifications")).length).toBe(0);
    // voting clears it
    await w.call("anas", "cast_vote", { p_proposal: p, p_choice: "approve" });
    await w.call("anas", "refresh_my_notifications");
    const open = await w.read<any>("anas", "notifications", { filters: [["resolved_at", "is", null]] });
    expect(open.some((n) => n.kind === "vote_needed")).toBe(false);
    // mute decisions
    await w.call("anas", "set_notification_muted", { p_kind: "decision_open", p_muted: true });
    await w.call("anas", "refresh_my_notifications");
    const afterMute = await w.read<any>("anas", "notifications", { filters: [["resolved_at", "is", null]] });
    expect(afterMute.some((n) => n.kind === "decision_open")).toBe(false);
    await w.call("anas", "mark_notifications_read", { p_ids: null });
  });

  it("weekly review is generated from actual records", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 2 });
    await printTees(w, ids, 2);
    const o = await w.call<any>("rehan", "save_order", { p: { channel_code: "instagram", lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: {}, p_idempotency_key: key() });
    const [{ today }] = await w.sql<{ today: string }>("select (current_date - extract(isodow from current_date)::int + 1)::text as today");
    const r = await rpc<any>(w.db, USERS.anas, "report_weekly_review", { p_business: w.business, p_week_start: today });
    expect(Number(r.orders.dispatched)).toBe(1);
    expect(r.sales_by_channel[0].channel).toBe("Instagram");
    expect(Number(r.production.good)).toBe(2);
    expect(r.reconciliation.all_ok).toBe(true);
  });
});
