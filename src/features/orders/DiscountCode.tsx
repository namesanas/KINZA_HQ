import { useState } from "react";
import { useCommand } from "@/lib/queries";
import { money } from "@/lib/format";
import { Button, Input } from "@/components/ui/ui";

/** Apply or remove a discount code on a draft order. The database checks and computes it. */
export function DiscountCode({ orderId, current, discountPaise }: { orderId: string; current: string | null; discountPaise: number }) {
  const [code, setCode] = useState("");
  const apply = useCommand<{ p_order: string; p_code: string }>("apply_discount_code", { success: (r: any) => (r.code ? `${r.code} applied: ${money(r.discount_paise)} off` : "Code removed") });
  return (
    <div className="mt-3 border-t border-line pt-3">
      {current ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Code <span className="font-mono font-medium">{current}</span> · {money(discountPaise)} off</span>
          <Button size="sm" variant="ghost" loading={apply.isPending} onClick={() => apply.mutate({ p_order: orderId, p_code: "" })}>Remove</Button>
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) apply.mutate({ p_order: orderId, p_code: code.trim() }); }}>
          <Input aria-label="Discount code" placeholder="Discount code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="h-10 font-mono" />
          <Button size="sm" type="submit" loading={apply.isPending} disabled={!code.trim()}>Apply</Button>
        </form>
      )}
    </div>
  );
}