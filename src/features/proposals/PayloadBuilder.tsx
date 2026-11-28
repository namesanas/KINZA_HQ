/**
 * Builds the exact `payload` a policy / team / ownership / capital proposal
 * applies once it passes. The draft holds only what the founder changed;
 * everything else defaults to the current record.
 */
import { useId, type ReactNode } from "react";
import { Checkbox, Field, Input, Select, SelectField, TextField, cx } from "@/components/ui/ui";
import { isoDate, money, percent, rupeesInput, toPaise } from "@/lib/format";
import {
  CAPABILITIES,
  GOV_FIELDS,
  PROPOSAL_TYPES,
  TYPE_LABEL,
  formatSetting,
  govField,
  memberName,
  type BusinessSettings,
  type Founder,
  type GovField,
  type Member,
  type ProposalType,
} from "./model";

export interface PayloadDraft {
  fields: string[];
  values: Record<string, unknown>;
  membership_id: string;
  capabilities?: string[];
  active?: boolean;
  shares: Record<string, string>;
  capital: Record<string, string>;
}

export const emptyDraft = (): PayloadDraft => ({ fields: [], values: {}, membership_id: "", shares: {}, capital: {} });

function rawFromValue(f: GovField, v: unknown): unknown {
  if (f.kind === "money") return v === null || v === undefined ? "" : rupeesInput(Number(v));
  if (f.kind === "int") return v === null || v === undefined ? "" : String(v);
  if (f.kind === "date") return v ? isoDate(v as string | Date) : "";
  if (f.kind === "bool") return Boolean(v);
  if (f.kind === "types") return Array.isArray(v) ? [...v] : [];
  return v ?? "";
}

/** A draft that reproduces an existing payload (used when revising). */
export function draftFromPayload(type: string, payload: Record<string, any>): PayloadDraft {
  const d = emptyDraft();
  if (type === "policy") {
    d.fields = Object.keys(payload).filter((k) => govField(k));
    for (const k of d.fields) d.values[k] = rawFromValue(govField(k)!, payload[k]);
  } else if (type === "team") {
    d.membership_id = String(payload.membership_id ?? "");
    if (Array.isArray(payload.capabilities)) d.capabilities = [...payload.capabilities];
    if (typeof payload.active === "boolean") d.active = payload.active;
  } else if (type === "ownership") {
    for (const [k, v] of Object.entries(payload)) d.shares[k] = (Number(v) / 100).toString();
  } else if (type === "capital") {
    for (const [k, v] of Object.entries(payload)) d.capital[k] = rupeesInput(Number(v));
  }
  return d;
}

const pctToBps = (s: string) => {
  const t = s.trim().replace(/%$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
};

/** Turns the draft into the payload, or explains what is missing. */
export function buildPayload(
  type: ProposalType,
  d: PayloadDraft,
  ctx: { settings?: BusinessSettings; founders: Founder[]; members: Member[] },
): { payload: Record<string, unknown> } | { error: string } {
  if (type === "policy") {
    if (!d.fields.length) return { error: "Choose at least one setting to change." };
    const payload: Record<string, unknown> = {};
    for (const k of d.fields) {
      const f = govField(k)!;
      const raw = d.values[k] ?? rawFromValue(f, ctx.settings?.[f.key]);
      if (f.kind === "money") {
        const p = toPaise(String(raw ?? ""));
        if (!Number.isFinite(p)) return { error: `${f.label}: enter an amount in rupees.` };
        payload[k] = p;
      } else if (f.kind === "int") {
        const n = Number(raw);
        if (!/^\d+$/.test(String(raw ?? "")) || n < (f.min ?? 0) || n > (f.max ?? 1e9)) return { error: `${f.label}: enter a whole number from ${f.min} to ${f.max}.` };
        payload[k] = n;
      } else if (f.kind === "date") {
        if (!raw) return { error: `${f.label}: choose a date.` };
        payload[k] = raw;
      } else if (f.kind === "types") {
        payload[k] = raw;
      } else {
        payload[k] = raw;
      }
      if (ctx.settings && JSON.stringify(normalise(payload[k])) === JSON.stringify(normalise(ctx.settings[f.key]))) {
        return { error: `${f.label} is already ${formatSetting(k, payload[k])}. Pick a different value or untick it.` };
      }
    }
    return { payload };
  }
  if (type === "team") {
    const m = ctx.members.find((x) => x.id === d.membership_id);
    if (!m) return { error: "Choose the member whose access changes." };
    const capabilities = d.capabilities ?? m.capabilities;
    const active = d.active ?? m.active;
    if (active && JSON.stringify([...capabilities].sort()) === JSON.stringify([...m.capabilities].sort()) && active === m.active) {
      return { error: "Nothing changes yet. Tick or untick a permission, or remove access." };
    }
    return { payload: { membership_id: m.id, capabilities, active } };
  }
  if (type === "ownership") {
    const active = ctx.founders.filter((f) => f.status === "active");
    const payload: Record<string, number> = {};
    for (const f of active) {
      const bps = pctToBps(d.shares[f.id] ?? (f.ownership_bps / 100).toString());
      if (!Number.isFinite(bps) || bps > 10000) return { error: `${f.full_name}: enter a percentage like 25 or 12.5.` };
      payload[f.id] = bps;
    }
    const total = Object.values(payload).reduce((a, b) => a + b, 0);
    if (total !== 10000) return { error: `Ownership totals ${percent(total)}; it must be exactly 100%.` };
    if (active.every((f) => payload[f.id] === f.ownership_bps)) return { error: "Nothing changes yet. Edit at least one founder's share." };
    return { payload };
  }
  if (type === "capital") {
    const active = ctx.founders.filter((f) => f.status === "active");
    const payload: Record<string, number> = {};
    for (const f of active) {
      const p = toPaise(d.capital[f.id] ?? rupeesInput(f.committed_capital_paise));
      if (!Number.isFinite(p)) return { error: `${f.full_name}: enter an amount in rupees.` };
      payload[f.id] = p;
    }
    if (active.every((f) => payload[f.id] === Number(f.committed_capital_paise))) return { error: "Nothing changes yet. Edit at least one founder's commitment." };
    return { payload };
  }
  return { payload: {} };
}

function normalise(v: unknown) {
  if (Array.isArray(v)) return [...v].sort();
  if (v instanceof Date) return isoDate(v);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
  return v;
}

export function PayloadBuilder({ type, value, onChange, settings, founders, members, error }: {
  type: ProposalType;
  value: PayloadDraft;
  onChange: (d: PayloadDraft) => void;
  settings?: BusinessSettings;
  founders: Founder[];
  members: Member[];
  error?: string;
}) {
  const set = (patch: Partial<PayloadDraft>) => onChange({ ...value, ...patch });
  let body: ReactNode = null;

  if (type === "policy") {
    body = (
      <div className="space-y-3">
        <p className="text-sm text-muted">Tick each setting this proposal changes and give its new value. Once passed and applied, exactly these values are written.</p>
        {GOV_FIELDS.map((f) => {
          const on = value.fields.includes(f.key);
          const current = settings ? formatSetting(f.key, settings[f.key]) : "…";
          return (
            <div key={f.key} className={cx("rounded-lg border px-3 py-3", on ? "border-ink/40 bg-ivory/50" : "border-line")}>
              <Checkbox
                label={f.label}
                hint={`Now: ${current}`}
                checked={on}
                onChange={(e) => set({ fields: e.target.checked ? [...value.fields, f.key] : value.fields.filter((k) => k !== f.key) })}
              />
              {on && (
                <div className="mt-3 pl-7">
                  <SettingInput field={f} value={value.values[f.key] ?? rawFromValue(f, settings?.[f.key])} onChange={(v) => set({ values: { ...value.values, [f.key]: v } })} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  } else if (type === "team") {
    const m = members.find((x) => x.id === value.membership_id);
    const caps = value.capabilities ?? m?.capabilities ?? [];
    const active = value.active ?? m?.active ?? true;
    body = (
      <div className="space-y-4">
        <SelectField label="Member" value={value.membership_id} onChange={(e) => onChange({ ...value, membership_id: e.target.value, capabilities: undefined, active: undefined })}>
          <option value="">Choose a member…</option>
          {members.map((x) => (
            <option key={x.id} value={x.id}>
              {memberName(x)}
              {x.active ? "" : " (removed)"}
            </option>
          ))}
        </SelectField>
        {m && (
          <>
            <fieldset className="space-y-2.5">
              <legend className="mb-2 text-sm font-medium">Permissions after the change</legend>
              {CAPABILITIES.map((c) => (
                <Checkbox
                  key={c.value}
                  label={c.label + (m.capabilities.includes(c.value) !== caps.includes(c.value) ? (caps.includes(c.value) ? " (added)" : " (removed)") : "")}
                  hint={c.hint}
                  checked={caps.includes(c.value)}
                  onChange={(e) => set({ capabilities: e.target.checked ? [...caps, c.value] : caps.filter((x) => x !== c.value) })}
                />
              ))}
            </fieldset>
            <Checkbox
              label="Keep access to KINZA HQ"
              hint={active ? "Untick to remove this member's access entirely." : "This member will lose access to HQ."}
              checked={active}
              onChange={(e) => set({ active: e.target.checked })}
            />
          </>
        )}
      </div>
    );
  } else if (type === "ownership") {
    const active = founders.filter((f) => f.status === "active");
    const total = active.reduce((a, f) => a + (pctToBps(value.shares[f.id] ?? (f.ownership_bps / 100).toString()) || 0), 0);
    body = (
      <div className="space-y-3">
        <p className="text-sm text-muted">New ownership for each active founder, in percent. The total must be exactly 100%.</p>
        {active.map((f) => (
          <PercentRow key={f.id} founder={f} value={value.shares[f.id] ?? (f.ownership_bps / 100).toString()} onChange={(v) => set({ shares: { ...value.shares, [f.id]: v } })} />
        ))}
        <p className={cx("text-sm font-medium tabular", total === 10000 ? "text-good" : "text-bad")} aria-live="polite">
          Total {percent(total)} {total === 10000 ? "(adds up to 100%)" : `(must be 100%, ${total < 10000 ? `${percent(10000 - total)} short` : `${percent(total - 10000)} over`})`}
        </p>
      </div>
    );
  } else if (type === "capital") {
    const active = founders.filter((f) => f.status === "active");
    body = (
      <div className="space-y-3">
        <p className="text-sm text-muted">Capital each founder commits to put in, in rupees. This never changes ownership.</p>
        {active.map((f) => (
          <TextField
            key={f.id}
            label={f.full_name}
            hint={`Now committed: ${money(f.committed_capital_paise)}`}
            prefix="₹"
            inputMode="decimal"
            value={value.capital[f.id] ?? rupeesInput(f.committed_capital_paise)}
            onChange={(e) => set({ capital: { ...value.capital, [f.id]: e.target.value } })}
          />
        ))}
      </div>
    );
  }

  if (!body) return null;
  return (
    <fieldset className="space-y-3 border-t border-line pt-4">
      <legend className="sr-only">What changes if this passes</legend>
      <h3 className="text-[15px] font-semibold">What changes if this passes</h3>
      {body}
      {error && (
        <p className="text-[13px] text-bad" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function PercentRow({ founder, value, onChange }: { founder: Founder; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field label={founder.full_name} hint={`Now ${percent(founder.ownership_bps)}`} htmlFor={id}>
      <div className="relative max-w-[10rem]">
        <Input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="pr-8 tabular" />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">%</span>
      </div>
    </Field>
  );
}

function SettingInput({ field: f, value, onChange }: { field: GovField; value: unknown; onChange: (v: unknown) => void }) {
  const id = useId();
  const lbl = `New ${f.label.toLowerCase()}`;
  if (f.kind === "money")
    return <TextField label={lbl} prefix="₹" inputMode="decimal" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} hint="In rupees, e.g. 2,000" />;
  if (f.kind === "int")
    return <TextField label={lbl} type="number" inputMode="numeric" min={f.min} max={f.max} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className="max-w-[12rem]" />;
  if (f.kind === "date") return <TextField label={lbl} type="date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className="max-w-[14rem]" />;
  if (f.kind === "bool")
    return (
      <SelectField label={lbl} value={value ? "yes" : "no"} onChange={(e) => onChange(e.target.value === "yes")} className="max-w-[14rem]">
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </SelectField>
    );
  if (f.kind === "enum")
    return (
      <Field label={lbl} htmlFor={id}>
        <Select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {f.options!.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
    );
  const arr = (value as string[]) ?? [];
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-2 text-sm font-medium">Types that count as major</legend>
      {PROPOSAL_TYPES.map((t) => (
        <Checkbox
          key={t}
          label={TYPE_LABEL[t].replace(/ \(.*\)$/, "")}
          checked={arr.includes(t)}
          onChange={(e) => onChange(e.target.checked ? [...arr, t] : arr.filter((x) => x !== t))}
        />
      ))}
    </fieldset>
  );
}
