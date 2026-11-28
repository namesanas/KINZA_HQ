import { describe, expect, it } from "vitest";
import { makeWorld, USERS, expectCode } from "../helpers";
import { rpc } from "../../src/lib/data/local-db";

describe("setup, invitations and access", () => {
  it("creates the business, four founders at 25% and ₹3,000 commitments, and no cash", async () => {
    const w = await makeWorld();
    const founders = await w.read("anas", "v_founder_capital", { order: [{ column: "full_name" }] });
    expect(founders).toHaveLength(4);
    expect(founders.map((f: any) => f.ownership_bps)).toEqual([2500, 2500, 2500, 2500]);
    expect(founders.reduce((s: number, f: any) => s + Number(f.committed_capital_paise), 0)).toBe(1_200_000);
    expect(founders.every((f: any) => Number(f.received_paise) === 0)).toBe(true);
    const journal = await w.read("anas", "v_journal");
    expect(journal).toHaveLength(0);
    const settings = await w.read<any>("anas", "business_settings");
    expect(settings[0].reinvestment_start).toBeNull();
    expect(settings[0].spending_approval_threshold_paise).toBeNull();
    expect(settings[0].ordinary_approvals_required).toBe(3);
    expect(settings[0].major_approvals_required).toBe(4);
  });

  it("is invitation-only and hides everything from non-members", async () => {
    const w = await makeWorld();
    await expectCode(rpc(w.db, USERS.outsider, "accept_invitation"), "no_invitation");
    expect(await w.read("outsider", "orders")).toHaveLength(0);
    expect(await w.read("outsider", "founders")).toHaveLength(0);
    await expectCode(w.call("outsider", "save_task", { p: { title: "sneaky" } }), "not_member");
  });

  it("blocks direct table writes even for members", async () => {
    const w = await makeWorld();
    await expectCode(
      (async () => {
        const { asUser } = await import("../../src/lib/data/local-db");
        await asUser(w.db, USERS.muzammil, "insert into public.journal_entries (business_id, ref, effective_date, source_type) values ($1, 'X', now(), 'manual')", [w.business]);
      })(),
      "forbidden",
    );
  });

  it("records the authenticated actor, not a client-supplied one", async () => {
    const w = await makeWorld();
    await w.call("rehan", "save_task", { p: { title: "Shoot lookbook", created_by: USERS.muzammil.sub } });
    const [t] = await w.read<any>("rehan", "tasks");
    expect(t.created_by).toBe(USERS.rehan.sub);
    const [a] = await w.read<any>("rehan", "audit_events", { filters: [["action", "eq", "task.create"]] });
    expect(a.actor_user_id).toBe(USERS.rehan.sub);
  });
});
