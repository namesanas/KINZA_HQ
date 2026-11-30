/**
 * Website orders inbox: only the website server can submit; input is validated
 * and capped; repeats are no-ops; founders convert to a draft order (customer
 * reused by phone, listing matches remembered) or dismiss with a reason.
 */
import { describe, expect, it } from "vitest";
import { expectCode, makeWorld, rupees, stockBasics, type World } from "../helpers";

/** Calls receive_web_order the way the website Worker does: as service_role. */
async function submit(w: World, p: Record<string, unknown>, role = "service_role") {
  return w.db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role })]);
    await tx.exec(`set local role ${role}`);
    const r = await tx.query<{ r: any }>("select public.receive_web_order($1::uuid, $2::jsonb) as r", [w.business, JSON.stringify(p)]);
    return r.rows[0].r;
  });
}

const order = (over: Record<string, unknown> = {}) => ({
  external_ref: "KN-261201-4821",
  kind: "order",
  customer: { name: "Asha Rao", phone: "+91 98765 43210" },
  ship_to: { line1: "12 MG Road", city: "Pune", pincode: "411001" },
  payment_method: "UPI",
  lines: [{ listing_id: "night-signal-oversized-tee/Washed Noir/L", slug: "night-signal-oversized-tee", title: "Night Signal Oversized Tee", colour: "Washed Noir", size: "L", qty: 2, unit_price_paise: rupees(1299), print_text: "NIGHT SIGNAL" }],
  subtotal_paise: rupees(2598), shipping_paise: 0, total_paise: rupees(2598),
  note: "Gift wrap please",
  ...over,
});

describe("Website orders", () => {
  it("only the website server can submit; logins and the public cannot", async () => {
    const w = await makeWorld();
    await expect(submit(w, order(), "anon")).rejects.toThrow();            // no execute grant
    await expect(submit(w, order(), "authenticated")).rejects.toThrow();   // no execute grant
    await expectCode(w.call("rehan", "receive_web_order", { p: order() }), "forbidden"); // founder login
    const r = await submit(w, order());
    expect(r.duplicate).toBe(false);
  });

  it("validates input, normalises it and ignores repeats", async () => {
    const w = await makeWorld();
    await expect(submit(w, order({ external_ref: "HACK-1" }))).rejects.toMatchObject({ message: "invalid_input", detail: expect.stringMatching(/reference/) });
    await expect(submit(w, order({ customer: { name: "", phone: "9876543210" } }))).rejects.toMatchObject({ message: "invalid_input", detail: expect.stringMatching(/Name/) });
    await expect(submit(w, order({ customer: { name: "A", phone: "123" } }))).rejects.toMatchObject({ message: "invalid_input", detail: expect.stringMatching(/phone/) });
    await expect(submit(w, order({ lines: [] }))).rejects.toMatchObject({ message: "invalid_input", detail: expect.stringMatching(/1 to 50/) });
    await expect(submit(w, order({ lines: [{ title: "x", qty: 0 }] }))).rejects.toMatchObject({ message: "invalid_quantity" });
    // artwork outside this business's web-orders folder is dropped
    const first = await submit(w, order({ artwork: [{ path: `${w.business}/web-orders/a.png`, name: "a.png", mime: "image/png", size: 1200 }, { path: "other/x.png", size: 5 }] }));
    const again = await submit(w, order());
    expect(again).toMatchObject({ id: first.id, duplicate: true });
    // same reference from a different customer is refused, not swallowed
    await expect(submit(w, order({ customer: { name: "Someone Else", phone: "9123456780" } }))).rejects.toMatchObject({ message: "ref_taken" });
    const [row] = await w.read<any>("rehan", "v_web_orders");
    expect(row.status).toBe("new");
    expect(row.payment_method).toBe("upi");
    expect(row.customer.phone).toBe("+919876543210");
    expect(row.ship_to).toMatchObject({ line1: "12 MG Road", pincode: "411001", name: "Asha Rao" });
    expect(row.artwork).toHaveLength(1);
    expect(row.item_count).toBe(2);
  });

  it("limits floods from one phone number", async () => {
    const w = await makeWorld();
    for (let i = 0; i < 8; i++) await submit(w, order({ external_ref: `KN-261201-10${i}0` }));
    await expect(submit(w, order({ external_ref: "KN-261201-9999" }))).rejects.toMatchObject({ message: "rate_limited", detail: expect.stringMatching(/Too many/) });
  });

  it("founders get a notification and convert it into a draft website order", async () => {
    const w = await makeWorld();
    const ids = await stockBasics(w);
    const { id } = await submit(w, order());

    await w.call("rehan", "refresh_my_notifications");
    const notes = await w.read<any>("rehan", "notifications", { filters: [["kind", "eq", "web_order"]] });
    expect(notes[0].title).toMatch(/KN-261201-4821/);

    const lines = [{ variant_id: ids.variant, qty: 2, unit_price_paise: rupees(1299), listing_id: "night-signal-oversized-tee/Washed Noir/L" }];
    await expectCode(w.call("ayan", "convert_web_order", { p_web_order: id, p_lines: lines }), "forbidden"); // no sales.manage
    const res = await w.call<any>("rehan", "convert_web_order", { p_web_order: id, p_lines: lines, p_shipping_paise: rupees(79) });

    const [o] = await w.read<any>("rehan", "v_orders", { filters: [["id", "eq", res.order_id]] });
    expect(o).toMatchObject({ channel_code: "website", external_ref: "KN-261201-4821", order_status: "draft", payment_method: "upi" });
    expect(Number(o.total_paise)).toBe(rupees(2598 + 79));
    expect(o.notes).toMatch(/Gift wrap please/);
    expect(o.notes).toMatch(/print: NIGHT SIGNAL/);

    const [wo] = await w.read<any>("rehan", "v_web_orders", { filters: [["id", "eq", id]] });
    expect(wo).toMatchObject({ status: "converted", order_ref: o.ref });
    // the listing match is remembered for next time
    const listings = await w.read<any>("rehan", "channel_listings", { filters: [["external_listing_id", "eq", "night-signal-oversized-tee/Washed Noir/L"]] });
    expect(listings).toHaveLength(1);
    // notification clears once handled; can't convert twice
    await w.call("rehan", "refresh_my_notifications");
    expect(await w.read<any>("rehan", "notifications", { filters: [["kind", "eq", "web_order"], ["resolved_at", "is", null]] })).toHaveLength(0);
    await expectCode(w.call("rehan", "convert_web_order", { p_web_order: id, p_lines: lines }), "invalid_state");

    // a second order from the same phone reuses the customer
    const second = await submit(w, order({ external_ref: "KN-261202-1111" }));
    await w.call("rehan", "convert_web_order", { p_web_order: second.id, p_lines: [{ variant_id: ids.variant, qty: 1 }] });
    expect(await w.read<any>("rehan", "customers")).toHaveLength(1);
  });

  it("dismiss needs a reason and closes the request", async () => {
    const w = await makeWorld();
    const { id } = await submit(w, order());
    await expectCode(w.call("rehan", "dismiss_web_order", { p_web_order: id, p_reason: " " }), "reason_required");
    await w.call("rehan", "dismiss_web_order", { p_web_order: id, p_reason: "Spam" });
    const [wo] = await w.read<any>("rehan", "web_orders");
    expect(wo).toMatchObject({ status: "dismissed", dismissed_reason: "Spam" });
  });
});
