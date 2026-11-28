/**
 * Acceptance scenarios from the handoff (§13). Each test states the scenario
 * and asserts the required business invariant, not a screenshot.
 */
import { describe, expect, it } from "vitest";
import { balance, expectCode, fund, key, makeWorld, printTees, rupees, stockBasics, stockOf } from "../helpers";

describe("§13 acceptance scenarios", () => {
  it("all four contributions received → cash and founder capital +₹12,000, sales stay zero", async () => {
    const w = await makeWorld();
    const bank = await w.account("bank");
    for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) {
      await w.call("muzammil", "record_capital_contribution", {
        p_founder: await w.founder(who), p_amount_paise: rupees(3000), p_account: bank, p_date: "2026-11-28",
        p_reference: `UPI from ${who}`, p_idempotency_key: key(),
      });
    }
    expect(await balance(w, "bank")).toBe(rupees(12000));
    const caps = await w.read<any>("anas", "v_founder_capital");
    expect(caps.every((c) => Number(c.received_paise) === rupees(3000))).toBe(true);
    const pl = await w.call<any>("anas", "report_profit_loss", { p_from: "2026-01-01", p_to: "2026-12-31" });
    expect(Number(pl.net_sales_paise)).toBe(0);
    expect(Number(pl.net_profit_paise)).toBe(0);
  });

  it("purchase 10 blank tees → +10 physical stock; bill and payment recorded once each", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w);
    const k = key();
    const payload = {
      p: { supplier_id: ids.supplier, lines: [{ stock_item_id: ids.blank, received_qty: 10, accepted_qty: 10, unit_cost_paise: rupees(180) }], idempotency_key: k },
    };
    const first = await w.call<any>("muzammil", "receive_purchase", payload);
    const retry = await w.call<any>("muzammil", "receive_purchase", payload); // network retry, same key
    expect(retry.receipt_id).toBe(first.receipt_id);
    expect(retry.replayed).toBe(true);
    expect((await stockOf(w, ids.blank)).on_hand).toBe(10);
    expect(await balance(w, "inventory")).toBe(rupees(1800));
    expect(await balance(w, "payables")).toBe(rupees(1800));
    const bills = await w.read<any>("muzammil", "supplier_bills");
    expect(bills).toHaveLength(1);
    // pay it, twice with the same key → one payment
    const cash = await w.account("cash");
    const pk = key();
    await w.call("muzammil", "record_capital_contribution", { p_founder: await w.founder("muzammil"), p_amount_paise: rupees(3000), p_account: cash, p_date: null, p_reference: "", p_idempotency_key: key() });
    await w.call("muzammil", "pay_supplier_bill", { p_bill: bills[0].id, p_account: cash, p_amount_paise: rupees(1800), p_date: null, p_reference: "UPI", p_idempotency_key: pk });
    await w.call("muzammil", "pay_supplier_bill", { p_bill: bills[0].id, p_account: cash, p_amount_paise: rupees(1800), p_date: null, p_reference: "UPI", p_idempotency_key: pk });
    expect(await balance(w, "payables")).toBe(0);
    expect(await balance(w, "cash")).toBe(rupees(1200));
    // a changed payload with the same key is rejected
    await expectCode(
      w.call("muzammil", "pay_supplier_bill", { p_bill: bills[0].id, p_account: cash, p_amount_paise: rupees(1), p_date: null, p_reference: "UPI", p_idempotency_key: pk }),
      "idempotency_conflict",
    );
  });

  it("print 10, QC 9 good / 1 rejected → inputs and outputs reconcile, no phantom stock", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 10, blankCost: 180 });
    const job = await w.call<string>("anas", "create_production_job", { p: { title: "D001 run", output_item_id: ids.finished, planned_qty: 10 } });
    await w.call("anas", "issue_production", { p_job: job, p: { items: [{ stock_item_id: ids.blank, qty: 10 }] }, p_idempotency_key: key() });
    expect((await stockOf(w, ids.blank)).on_hand).toBe(0);
    expect((await stockOf(w, ids.blank)).in_production).toBe(10);
    const cash = await w.account("cash");
    await expectCode(
      w.call("muzammil", "add_production_cost", { p_job: job, p: { description: "DTF print", amount_paise: rupees(900), paid_from_account_id: cash }, p_idempotency_key: key() }),
      "insufficient_funds",
    );
    await fund(w, rupees(900));
    await w.call("muzammil", "add_production_cost", { p_job: job, p: { description: "DTF print", amount_paise: rupees(900), paid_from_account_id: cash }, p_idempotency_key: key() });

    // claiming 10 good + 1 rejected from 10 blanks needs an explanation
    await expectCode(
      w.call("anas", "complete_production", { p_job: job, p: { good_qty: 10, rejected_qty: 1 }, p_idempotency_key: key() }),
      "output_not_reconciled",
    );
    const res = await w.call<any>("anas", "complete_production", { p_job: job, p: { good_qty: 9, rejected_qty: 1 }, p_idempotency_key: key() });
    const fin = await stockOf(w, ids.finished);
    expect(fin.on_hand).toBe(9);
    expect(fin.quarantined).toBe(1);
    expect((await stockOf(w, ids.blank)).in_production).toBe(0);
    // absorb policy: all ₹1,800 materials + ₹900 printing sit on the 9 good tees
    expect(Number(res.good_value_paise)).toBe(rupees(2700));
    expect(await balance(w, "wip")).toBe(0);
    expect(await balance(w, "inventory")).toBe(rupees(2700));
    const rec = await w.call<any>("anas", "report_reconciliation");
    expect(rec.all_ok, JSON.stringify(rec.checks)).toBe(true);
  });

  it("two founders try to sell the last unit → only one allocation succeeds", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 1 });
    await printTees(w, ids, 1);
    const a = await w.call<any>("rehan", "save_order", { p: { channel_code: "instagram", lines: [{ variant_id: ids.variant, qty: 1 }] } });
    const b = await w.call<any>("rehan", "save_order", { p: { channel_code: "whatsapp", lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await w.call("rehan", "confirm_order", { p_order: a.order_id, p_idempotency_key: key() });
    const err = await expectCode(w.call("rehan", "confirm_order", { p_order: b.order_id, p_idempotency_key: key() }), "insufficient_stock");
    expect(err.detail).toMatch(/0 available/);
    const s = await stockOf(w, ids.finished);
    expect([s.on_hand, s.reserved, s.available]).toEqual([1, 1, 0]);
  });

  it("confirm then cancel before dispatch → reservation released, physical stock unchanged", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 3 });
    await printTees(w, ids, 3);
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 2 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    expect((await stockOf(w, ids.finished)).available).toBe(1);
    await w.call("rehan", "cancel_order", { p_order: o.order_id, p_reason: "Customer changed mind" });
    const s = await stockOf(w, ids.finished);
    expect([s.on_hand, s.reserved, s.available]).toEqual([3, 0, 3]);
  });

  it("dispatch an allocated order → on-hand reduced once, reservation consumed, revenue + COGS posted", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 2, blankCost: 200 });
    await fund(w, rupees(100));
    await printTees(w, ids, 2, rupees(100)); // ₹500 total → ₹250 per tee
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }], shipping_paise: rupees(79), payment_method: "upi" } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    const dk = key();
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: { courier: "Delhivery", awb: "AWB123" }, p_idempotency_key: dk });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: { courier: "Delhivery", awb: "AWB123" }, p_idempotency_key: dk }); // retry
    const s = await stockOf(w, ids.finished);
    expect([s.on_hand, s.reserved]).toEqual([1, 0]);
    expect(await balance(w, "cogs")).toBe(rupees(250));
    expect(await balance(w, "sales")).toBe(rupees(1199));
    expect(await balance(w, "shipping_income")).toBe(rupees(79));
    expect(await balance(w, "receivables")).toBe(rupees(1278));
    const [res] = await w.read<any>("rehan", "reservations");
    expect(res.state).toBe("consumed");
    // cannot cancel once shipped
    await expectCode(w.call("rehan", "cancel_order", { p_order: o.order_id, p_reason: "too late" }), "already_dispatched");
  });

  it("COD delivered but remittance pending → delivery recorded, payment not marked settled", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 1 });
    await printTees(w, ids, 1);
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }], payment_method: "cod" } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: { courier: "Shiprocket" }, p_idempotency_key: key() });
    await w.call("ayan", "mark_delivered", { p_order: o.order_id });
    const [ord] = await w.read<any>("rehan", "v_orders");
    expect(ord.fulfilment_status).toBe("delivered");
    expect(ord.payment_status).toBe("unpaid");
    expect(await balance(w, "receivables")).toBe(rupees(1199));
    const dash = await w.call<any>("rehan", "dashboard", { p_from: "2026-01-01", p_to: "2026-12-31" });
    expect(dash.attention.some((a: any) => a.kind === "cod")).toBe(true);
    // remittance arrives
    const bank = await w.account("bank");
    await w.call("rehan", "record_order_payment", { p_order: o.order_id, p: { amount_paise: rupees(1199), account_id: bank, reference: "COD remit" }, p_idempotency_key: key() });
    expect(await balance(w, "receivables")).toBe(0);
    const [paid] = await w.read<any>("rehan", "v_orders");
    expect(paid.payment_status).toBe("paid");
  });

  it("returned damaged garment → quarantine first; never sellable without inspection; write-off audited", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 2 });
    await printTees(w, ids, 2);
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 2 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: {}, p_idempotency_key: key() });
    const [line] = await w.read<any>("rehan", "order_lines");
    await expectCode(
      w.call("rehan", "create_return", { p_order: o.order_id, p: { reason: "x", lines: [{ order_line_id: line.id, qty: 3 }] } }),
      "return_exceeds_dispatched",
    );
    const ret = await w.call<string>("rehan", "create_return", { p_order: o.order_id, p: { reason: "Print cracked", lines: [{ order_line_id: line.id, qty: 2 }] } });
    await w.call("ayan", "receive_return", { p_return: ret, p_location: null, p_idempotency_key: key() });
    let s = await stockOf(w, ids.finished);
    expect([s.on_hand, s.available, s.quarantined]).toEqual([0, 0, 2]);
    const [rl] = await w.read<any>("ayan", "return_lines");
    await w.call("ayan", "inspect_return", { p_return: ret, p: { lines: [{ return_line_id: rl.id, restock_qty: 1, write_off_qty: 1 }] }, p_idempotency_key: key() });
    s = await stockOf(w, ids.finished);
    expect([s.on_hand, s.quarantined]).toEqual([1, 0]);
    expect(await balance(w, "write_offs")).toBeGreaterThan(0);
    const audit = await w.read<any>("ayan", "audit_events", { filters: [["action", "eq", "return.inspect"]] });
    expect(audit).toHaveLength(1);
    const rec = await w.call<any>("ayan", "report_reconciliation");
    expect(rec.all_ok, JSON.stringify(rec.checks)).toBe(true);
  });

  it("refunds can never exceed the net amount paid; a retried refund is not duplicated", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 1 });
    await printTees(w, ids, 1);
    const bank = await w.account("bank");
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("rehan", "record_order_payment", { p_order: o.order_id, p: { amount_paise: rupees(1199), account_id: bank, reference: "UPI" }, p_idempotency_key: key() });
    expect(await balance(w, "customer_advances")).toBe(rupees(1199)); // paid before revenue recognised
    const rk = key();
    await w.call("muzammil", "record_refund", { p_order: o.order_id, p: { amount_paise: rupees(500), account_id: bank, reference: "UPI-REF-1" }, p_idempotency_key: rk });
    await w.call("muzammil", "record_refund", { p_order: o.order_id, p: { amount_paise: rupees(500), account_id: bank, reference: "UPI-REF-1" }, p_idempotency_key: rk });
    const [ord] = await w.read<any>("rehan", "orders");
    expect(Number(ord.refunded_paise)).toBe(rupees(500));
    expect(ord.payment_status).toBe("partially_refunded");
    await expectCode(
      w.call("muzammil", "record_refund", { p_order: o.order_id, p: { amount_paise: rupees(700), account_id: bank, reference: "UPI-REF-2" }, p_idempotency_key: key() }),
      "refund_exceeds_paid",
    );
    await expectCode(
      w.call("muzammil", "record_refund", { p_order: o.order_id, p: { amount_paise: rupees(10), account_id: bank, reference: "" }, p_idempotency_key: key() }),
      "evidence_required",
    );
  });

  it("an unbalanced ledger entry is rejected with no partial writes", async () => {
    const w = await makeWorld();
    const cash = await w.account("cash");
    const other = await w.account("other_expense");
    const before = (await w.read("muzammil", "journal_lines")).length;
    await expectCode(
      w.call("muzammil", "post_manual_journal", {
        p_date: "2026-11-28", p_memo: "Bad entry",
        p_lines: [{ account_id: other, debit: 1000 }, { account_id: cash, credit: 999 }], p_idempotency_key: key(),
      }),
      "unbalanced_entry",
    );
    expect((await w.read("muzammil", "journal_lines")).length).toBe(before);
    expect((await w.read("muzammil", "journal_entries")).length).toBe(0);
  });

  it("reversing a posted expense keeps the original and offsets it", async () => {
    const w = await makeWorld();
    const cash = await w.account("cash");
    const ads = await w.account("advertising");
    await w.call("muzammil", "record_capital_contribution", { p_founder: await w.founder("muzammil"), p_amount_paise: rupees(3000), p_account: cash, p_date: null, p_reference: "", p_idempotency_key: key() });
    const exp = await w.call<string>("rehan", "submit_expense", { p: { amount_paise: rupees(400), category_account_id: ads, description: "Instagram boost", paid_by: "business", paid_from_account_id: cash } });
    await expectCode(w.call("rehan", "approve_expense", { p_expense: exp }), "forbidden"); // only finance can post
    const posted = await w.call<any>("muzammil", "approve_expense", { p_expense: exp });
    expect(await balance(w, "advertising")).toBe(rupees(400));
    await w.call("muzammil", "reverse_journal_entry", { p_entry: posted.journal_entry_id, p_reason: "Boost was refunded" });
    expect(await balance(w, "advertising")).toBe(0);
    expect(await balance(w, "cash")).toBe(rupees(3000));
    const entries = await w.read<any>("muzammil", "v_journal", { filters: [["source_type", "in", ["expense", "reversal"]]] });
    expect(entries).toHaveLength(2);
    await expectCode(w.call("muzammil", "reverse_journal_entry", { p_entry: posted.journal_entry_id, p_reason: "again" }), "already_reversed");
  });

  it("transfers between wallets never change revenue or profit", async () => {
    const w = await makeWorld();
    const cash = await w.account("cash");
    const bank = await w.account("bank");
    await w.call("muzammil", "record_capital_contribution", { p_founder: await w.founder("anas"), p_amount_paise: rupees(3000), p_account: cash, p_date: null, p_reference: "", p_idempotency_key: key() });
    await w.call("muzammil", "transfer_funds", { p_from: cash, p_to: bank, p_amount_paise: rupees(2000), p_date: null, p_memo: "Deposit", p_idempotency_key: key() });
    expect([await balance(w, "cash"), await balance(w, "bank")]).toEqual([rupees(1000), rupees(2000)]);
    const pl = await w.call<any>("muzammil", "report_profit_loss", { p_from: "2026-01-01", p_to: "2026-12-31" });
    expect([Number(pl.net_sales_paise), Number(pl.net_profit_paise)]).toEqual([0, 0]);
  });

  it("ordinary 3/4 approval: three distinct approvals required, no duplicate votes, two rejections fail it", async () => {
    const w = await makeWorld();
    const p1 = await w.call<string>("rehan", "create_proposal", { p: { type: "budget", title: "₹2,000 for Instagram ads", amount_paise: rupees(2000) } });
    await w.call("rehan", "open_proposal", { p_proposal: p1 });
    await w.call("rehan", "cast_vote", { p_proposal: p1, p_choice: "approve" });
    await w.call("rehan", "cast_vote", { p_proposal: p1, p_choice: "approve" }); // changing/repeating your own vote never adds a vote
    await w.call("anas", "cast_vote", { p_proposal: p1, p_choice: "approve" });
    let [pr] = await w.read<any>("rehan", "v_proposals", { filters: [["id", "eq", p1]] });
    expect([pr.status, Number(pr.approvals)]).toEqual(["open", 2]);
    const r = await w.call<any>("ayan", "cast_vote", { p_proposal: p1, p_choice: "approve" });
    expect(r.status).toBe("passed");
    await expectCode(w.call("muzammil", "cast_vote", { p_proposal: p1, p_choice: "reject" }), "voting_closed");

    const p2 = await w.call<string>("rehan", "create_proposal", { p: { type: "budget", title: "Pop-up stall" } });
    await w.call("rehan", "open_proposal", { p_proposal: p2 });
    await w.call("anas", "cast_vote", { p_proposal: p2, p_choice: "reject" });
    const r2 = await w.call<any>("ayan", "cast_vote", { p_proposal: p2, p_choice: "reject" });
    expect(r2.status).toBe("rejected");
  });

  it("expiry is never approval", async () => {
    const w = await makeWorld();
    const p = await w.call<string>("rehan", "create_proposal", { p: { type: "other", title: "Old idea", deadline: "2020-01-01T00:00:00Z" } });
    await w.call("rehan", "open_proposal", { p_proposal: p });
    await expectCode(w.call("anas", "cast_vote", { p_proposal: p, p_choice: "approve" }), "voting_closed");
    const [pr] = await w.read<any>("rehan", "v_proposals", { filters: [["id", "eq", p]] });
    expect(pr.effective_status).toBe("expired");
    await expectCode(w.call("rehan", "apply_proposal", { p_proposal: p }), "approval_required");
  });

  it("major 4/4: three votes are not enough; revising a proposal needs fresh votes", async () => {
    const w = await makeWorld();
    const pol = await w.call<string>("anas", "create_proposal", {
      p: { type: "policy", title: "Confirm reinvestment start + ₹1,500 spending limit", payload: { reinvestment_start: "2026-12-01", spending_approval_threshold_paise: rupees(1500) } },
    });
    const opened = await w.call<any>("anas", "open_proposal", { p_proposal: pol });
    expect([opened.rule, opened.required_approvals]).toEqual(["major", 4]);
    for (const who of ["anas", "rehan", "ayan"] as const) await w.call(who, "cast_vote", { p_proposal: pol, p_choice: "approve" });
    await expectCode(w.call("anas", "apply_proposal", { p_proposal: pol }), "approval_required");
    // material change → new version, old votes don't carry over
    const v2 = await w.call<string>("anas", "revise_proposal", { p_proposal: pol, p: { payload: { reinvestment_start: "2026-12-01", spending_approval_threshold_paise: rupees(2000) } } });
    await w.call("anas", "open_proposal", { p_proposal: v2 });
    let [pr] = await w.read<any>("anas", "v_proposals", { filters: [["id", "eq", v2]] });
    expect(Number(pr.approvals)).toBe(0);
    for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) await w.call(who, "cast_vote", { p_proposal: v2, p_choice: "approve" });
    await w.call("anas", "apply_proposal", { p_proposal: v2 });
    const [s] = await w.read<any>("anas", "business_settings");
    expect(new Date(s.reinvestment_start).toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(Number(s.spending_approval_threshold_paise)).toBe(rupees(2000));
    // governance settings can't be edited directly
    await expectCode(w.call("anas", "update_operational_settings", { p_changes: { spending_approval_threshold_paise: 0 } }), "governance_setting");
  });

  it("spending above the agreed limit needs a passed proposal covering the amount", async () => {
    const w = await makeWorld();
    const pol = await w.call<string>("anas", "create_proposal", { p: { type: "policy", title: "Limit ₹1,000", payload: { spending_approval_threshold_paise: rupees(1000) } } });
    await w.call("anas", "open_proposal", { p_proposal: pol });
    for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) await w.call(who, "cast_vote", { p_proposal: pol, p_choice: "approve" });
    await w.call("anas", "apply_proposal", { p_proposal: pol });

    const ids = await stockBasics(w);
    const big = { supplier_id: ids.supplier, lines: [{ stock_item_id: ids.blank, received_qty: 10, accepted_qty: 10, unit_cost_paise: rupees(180) }] };
    await expectCode(w.call("muzammil", "receive_purchase", { p: { ...big, idempotency_key: key() } }), "approval_required");
    const buy = await w.call<string>("muzammil", "create_proposal", { p: { type: "purchase", title: "First 10 blanks", amount_paise: rupees(1800) } });
    await w.call("muzammil", "open_proposal", { p_proposal: buy });
    for (const who of ["muzammil", "anas", "rehan"] as const) await w.call(who, "cast_vote", { p_proposal: buy, p_choice: "approve" });
    await w.call("muzammil", "receive_purchase", { p: { ...big, proposal_id: buy, idempotency_key: key() } });
    expect((await stockOf(w, ids.blank)).on_hand).toBe(10);
    // the same approval cannot be reused beyond its amount
    await expectCode(w.call("muzammil", "receive_purchase", { p: { ...big, proposal_id: buy, idempotency_key: key() } }), "approval_exceeded");
  });

  it("unauthorised finance mutations are rejected at the database, whatever the client sends", async () => {
    const w = await makeWorld();
    const cash = await w.account("cash");
    await expectCode(
      w.call("ayan", "record_capital_contribution", { p_founder: await w.founder("ayan"), p_amount_paise: 100, p_account: cash, p_date: null, p_reference: "", p_idempotency_key: key() }),
      "forbidden",
    );
    await expectCode(w.call("rehan", "transfer_funds", { p_from: cash, p_to: await w.account("bank"), p_amount_paise: 1, p_date: null, p_memo: "", p_idempotency_key: key() }), "forbidden");
    await expectCode(w.call("anas", "post_manual_journal", { p_date: null, p_memo: "test entry", p_lines: [], p_idempotency_key: key() }), "forbidden");
  });

  it("cross-tenant: a founder of one business sees nothing of another", async () => {
    const w = await makeWorld();
    const other = await w.db.query<{ id: string }>("select app.setup_business($1::jsonb) as id", [
      JSON.stringify({ name: "Other Co", founders: [{ full_name: "X", designation: "Owner", ownership_bps: 10000, email: "x@other.com" }] }),
    ]);
    const otherId = other.rows[0].id;
    const peek = await w.read<any>("muzammil", "founders", { filters: [["business_id", "eq", otherId]] });
    expect(peek).toHaveLength(0);
    const { rpc } = await import("../../src/lib/data/local-db");
    const { USERS } = await import("../helpers");
    await expectCode(rpc(w.db, USERS.muzammil, "save_task", { p_business: otherId, p: { title: "x" } }), "not_member");
  });

  it("a duplicate channel import creates one order only", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w);
    await w.call("rehan", "save_order", { p: { channel_code: "marketplace", external_ref: "MKT-1001", lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await expectCode(
      w.call("rehan", "save_order", { p: { channel_code: "marketplace", external_ref: "MKT-1001", lines: [{ variant_id: ids.variant, qty: 1 }] } }),
      "duplicate_order",
    );
    expect(await w.read("rehan", "orders")).toHaveLength(1);
  });

  it("receipts flag over-receipt and price differences instead of silently accepting them", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w);
    const po = await w.call<string>("muzammil", "create_purchase_order", { p: { supplier_id: ids.supplier, lines: [{ stock_item_id: ids.blank, qty: 10, unit_cost_paise: rupees(180) }] } });
    await w.call("muzammil", "submit_purchase_order", { p_po: po });
    expect((await stockOf(w, ids.blank)).on_hand).toBe(0); // a PO is not stock
    const [pol] = await w.read<any>("muzammil", "purchase_order_lines");
    const line = { po_line_id: pol.id, stock_item_id: ids.blank, received_qty: 12, accepted_qty: 12, unit_cost_paise: rupees(180) };
    await expectCode(w.call("muzammil", "receive_purchase", { p: { purchase_order_id: po, lines: [line], idempotency_key: key() } }), "over_receipt");
    await expectCode(
      w.call("muzammil", "receive_purchase", { p: { purchase_order_id: po, lines: [{ ...line, received_qty: 10, accepted_qty: 9, unit_cost_paise: rupees(190) }], idempotency_key: key() } }),
      "price_variance",
    );
    await w.call("muzammil", "receive_purchase", {
      p: { purchase_order_id: po, lines: [{ ...line, received_qty: 10, accepted_qty: 9, unit_cost_paise: rupees(190), variance_note: "Supplier raised price; agreed on call" }], idempotency_key: key() },
    });
    const s = await stockOf(w, ids.blank);
    expect([s.on_hand, s.quarantined]).toEqual([9, 1]);
    expect(await balance(w, "payables")).toBe(rupees(1710)); // billed for accepted units only
    const [poRow] = await w.read<any>("muzammil", "purchase_orders");
    expect(poRow.status).toBe("received");
  });

  it("stock can never go negative or below what is reserved", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w, { blanks: 2 });
    await printTees(w, ids, 2);
    await expectCode(w.call("ayan", "adjust_stock", { p: { item_id: ids.finished, qty: -3, reason: "count", idempotency_key: key() } }), "insufficient_stock");
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 2 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await expectCode(w.call("ayan", "adjust_stock", { p: { item_id: ids.finished, qty: -1, reason: "lost one", idempotency_key: key() } }), "stock_reserved");
    await expectCode(w.call("ayan", "adjust_stock", { p: { item_id: ids.finished, qty: -1, reason: "", idempotency_key: key() } }), "reason_required");
  });

  it("revenue on delivery: dispatch parks cost in goods-in-transit until delivered", async () => {
    const w = await makeWorld();
    const pol = await w.call<string>("anas", "create_proposal", { p: { type: "policy", title: "Recognise on delivery", payload: { revenue_recognition: "delivery" } } });
    await w.call("anas", "open_proposal", { p_proposal: pol });
    for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) await w.call(who, "cast_vote", { p_proposal: pol, p_choice: "approve" });
    await w.call("anas", "apply_proposal", { p_proposal: pol });
    const ids = await stockBasics(w, { blanks: 1, blankCost: 300 });
    await printTees(w, ids, 1);
    const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }] } });
    await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
    await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: {}, p_idempotency_key: key() });
    expect([await balance(w, "sales"), await balance(w, "goods_in_transit")]).toEqual([0, rupees(300)]);
    await w.call("ayan", "mark_delivered", { p_order: o.order_id });
    expect([await balance(w, "sales"), await balance(w, "goods_in_transit"), await balance(w, "cogs")]).toEqual([rupees(1199), 0, rupees(300)]);
  });

  it("full purchase → print → sell → pay cycle reconciles", async () => {
    const w = await makeWorld();
    const bank = await w.account("bank");
    for (const who of ["muzammil", "anas", "rehan", "ayan"] as const) {
      await w.call("muzammil", "record_capital_contribution", { p_founder: await w.founder(who), p_amount_paise: rupees(3000), p_account: bank, p_date: null, p_reference: "", p_idempotency_key: key() });
    }
    const ids = await stockBasics(w, { blanks: 10, blankCost: 180 });
    const [bill] = await w.read<any>("muzammil", "supplier_bills");
    await w.call("muzammil", "pay_supplier_bill", { p_bill: bill.id, p_account: bank, p_amount_paise: rupees(1800), p_date: null, p_reference: "UPI", p_idempotency_key: key() });
    await printTees(w, ids, 10, rupees(900), "bank");
    for (let i = 0; i < 3; i++) {
      const o = await w.call<any>("rehan", "save_order", { p: { lines: [{ variant_id: ids.variant, qty: 1 }] } });
      await w.call("rehan", "confirm_order", { p_order: o.order_id, p_idempotency_key: key() });
      await w.call("rehan", "record_order_payment", { p_order: o.order_id, p: { amount_paise: rupees(1199), account_id: bank, reference: "UPI" }, p_idempotency_key: key() });
      await w.call("ayan", "dispatch_order", { p_order: o.order_id, p: { courier: "Delhivery" }, p_idempotency_key: key() });
    }
    const rec = await w.call<any>("muzammil", "report_reconciliation");
    expect(rec.all_ok, JSON.stringify(rec.checks)).toBe(true);
    const pl = await w.call<any>("muzammil", "report_profit_loss", { p_from: "2000-01-01", p_to: "2100-01-01" });
    expect(Number(pl.net_sales_paise)).toBe(rupees(3597));
    expect(Number(pl.cogs_paise)).toBe(rupees(810)); // 3 × (₹180 + ₹90)
    expect(await balance(w, "customer_advances")).toBe(0);
    expect(await balance(w, "bank")).toBe(rupees(12000 - 1800 - 900 + 3597));
  });
});
