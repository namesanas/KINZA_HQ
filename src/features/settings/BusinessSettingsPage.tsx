import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime, isoDate, money, percent } from "@/lib/format";
import { Badge, Button, ButtonLink, Card, Details, ErrorState, LoadingRows, PageHeader, SelectField, StatusBadge, TextField, TextareaField } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { GOV_FIELDS, formatSetting, type BusinessSettings, type Founder, type Proposal } from "@/features/proposals/model";
import { useGovernanceData } from "@/features/proposals/data";
import { SettingsNav } from "./SettingsNav";

export default function BusinessSettingsPage() {
  const { businessName } = useSession();
  const gov = useGovernanceData();
  const pending = useList<Proposal>("v_proposals", { filters: [["type", "eq", "policy"], ["status", "in", ["draft", "open", "passed"]]] });
  const s = gov.settings;

  return (
    <>
      <PageHeader title="Settings" subtitle={businessName} />
      <SettingsNav />
      {gov.isLoading ? (
        <LoadingRows rows={8} />
      ) : gov.error ? (
        <ErrorState error={gov.error} retry={gov.retry} />
      ) : !s ? (
        <ErrorState error={new Error("Business settings are missing. The business setup may not have finished.")} />
      ) : (
        <div className="space-y-6">
          <Card title="Founder decisions" padded={false}>
            <p className="border-b border-line px-5 py-3 text-sm text-muted">
              These change only through a passed policy proposal, so every founder has a say. Propose a change and it's applied exactly as voted.
            </p>
            <ul className="divide-y divide-line">
              {GOV_FIELDS.map((f) => {
                const v = s[f.key];
                const undecided = v === null || v === undefined;
                const inFlight = (pending.data ?? []).filter(
                  (p) => p.payload && f.key in p.payload && (p.effective_status === "open" || p.effective_status === "draft" || (p.effective_status === "passed" && !p.applied_at)),
                );
                return (
                  <li key={f.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{f.label}</p>
                      <p className="mt-0.5 text-[15px]">
                        {undecided ? <Badge tone="warn">Not decided yet</Badge> : <span className="tabular">{formatSetting(f.key, v)}</span>}
                      </p>
                      <p className="mt-1 text-[13px] text-muted">{f.explain}</p>
                      {inFlight.map((p) => (
                        <Link key={p.id} to={`/app/proposals/${p.id}`} className="mt-1 block text-[13px] underline">
                          {p.ref} proposes {formatSetting(f.key, p.payload[f.key])} ({p.effective_status === "passed" ? "passed, not applied yet" : p.effective_status})
                        </Link>
                      ))}
                    </div>
                    <ButtonLink size="sm" to={`/app/proposals?action=new&type=policy&field=${f.key}`} className="self-start sm:self-center">
                      Propose a change
                    </ButtonLink>
                  </li>
                );
              })}
            </ul>
          </Card>

          <OperationalCard settings={s} founders={gov.founders} />

          <Card
            title="Founders"
            padded={false}
            actions={
              <span className="hidden gap-2 sm:flex">
                <ButtonLink size="sm" variant="ghost" to="/app/proposals?action=new&type=ownership">Propose ownership change</ButtonLink>
                <ButtonLink size="sm" variant="ghost" to="/app/proposals?action=new&type=capital">Propose commitment change</ButtonLink>
              </span>
            }
          >
            <FoundersTable founders={gov.founders} />
            <div className="border-t border-line px-5 py-3 text-[13px] text-muted">
              <p>Ownership and committed capital change only through ownership or capital proposals. Ownership must always total 100%.</p>
              <div className="mt-2 flex flex-wrap gap-2 sm:hidden">
                <ButtonLink size="sm" to="/app/proposals?action=new&type=ownership">Propose ownership change</ButtonLink>
                <ButtonLink size="sm" to="/app/proposals?action=new&type=capital">Propose commitment change</ButtonLink>
              </div>
            </div>
          </Card>
          <p className="text-[12px] text-subtle">Settings last changed {dateTime(s.updated_at)}.</p>
        </div>
      )}
    </>
  );
}

function FoundersTable({ founders }: { founders: Founder[] }) {
  const columns: Column<Founder>[] = [
    { key: "name", header: "Name", primary: true, cell: (f) => f.full_name },
    { key: "designation", header: "Designation", cell: (f) => f.designation },
    { key: "own", header: "Ownership", align: "right", cell: (f) => `${percent(f.ownership_bps)} ownership`, csv: (f) => f.ownership_bps / 100 },
    { key: "cap", header: "Committed capital", align: "right", cell: (f) => `${money(f.committed_capital_paise)} committed`, csv: (f) => Number(f.committed_capital_paise) / 100 },
    { key: "status", header: "Status", cell: (f) => <StatusBadge status={f.status} /> },
  ];
  return <DataList rows={founders} columns={columns} rowKey={(f) => f.id} />;
}

interface OpForm {
  order_ref_prefix: string;
  reservation_expiry_hours: string;
  low_stock_default: string;
  sku_format_note: string;
  operations_coordinator_founder_id: string;
  operations_coordinator_from: string;
  operations_coordinator_to: string;
}

const toForm = (s: BusinessSettings): OpForm => ({
  order_ref_prefix: s.order_ref_prefix,
  reservation_expiry_hours: s.reservation_expiry_hours === null ? "" : String(s.reservation_expiry_hours),
  low_stock_default: String(s.low_stock_default),
  sku_format_note: s.sku_format_note,
  operations_coordinator_founder_id: s.operations_coordinator_founder_id ?? "",
  operations_coordinator_from: isoDate(s.operations_coordinator_from),
  operations_coordinator_to: isoDate(s.operations_coordinator_to),
});

function OperationalCard({ settings: s, founders }: { settings: BusinessSettings; founders: Founder[] }) {
  const { can } = useSession();
  const canEdit = can("settings.manage");
  const save = useCommand<{ p_changes: Record<string, unknown> }>("update_operational_settings", { success: "Operational settings saved" });
  const { register, handleSubmit, reset, watch, formState } = useForm<OpForm>({ defaultValues: toForm(s) });
  useEffect(() => reset(toForm(s)), [s, reset]);
  const coordinator = founders.find((f) => f.id === s.operations_coordinator_founder_id);

  if (!canEdit) {
    return (
      <Card title="Operational settings">
        <p className="mb-4 text-sm text-muted">Day-to-day defaults. Only founders with the settings permission can change these.</p>
        <Details
          items={[
            ["Order reference prefix", s.order_ref_prefix],
            ["Stock hold expiry", s.reservation_expiry_hours ? `${s.reservation_expiry_hours} hours` : "Holds don't expire"],
            ["Default low-stock level", `${s.low_stock_default} units`],
            ["SKU format", s.sku_format_note],
            [
              "Operations coordinator",
              coordinator
                ? `${coordinator.full_name}${s.operations_coordinator_from ? ` from ${date(s.operations_coordinator_from)}` : ""}${s.operations_coordinator_to ? ` to ${date(s.operations_coordinator_to)}` : ""}`
                : "Not set",
            ],
          ]}
        />
      </Card>
    );
  }

  const submit = handleSubmit((v) => {
    const p_changes = {
      order_ref_prefix: v.order_ref_prefix.trim(),
      reservation_expiry_hours: v.reservation_expiry_hours ? Number(v.reservation_expiry_hours) : null,
      low_stock_default: Number(v.low_stock_default),
      sku_format_note: v.sku_format_note.trim(),
      operations_coordinator_founder_id: v.operations_coordinator_founder_id || null,
      operations_coordinator_from: v.operations_coordinator_founder_id && v.operations_coordinator_from ? v.operations_coordinator_from : null,
      operations_coordinator_to: v.operations_coordinator_founder_id && v.operations_coordinator_to ? v.operations_coordinator_to : null,
    };
    save.mutate({ p_changes });
  });
  const hasCoordinator = Boolean(watch("operations_coordinator_founder_id"));
  const e = formState.errors;

  return (
    <Card title="Operational settings">
      <p className="mb-4 text-sm text-muted">Day-to-day defaults you can change directly. Changes are recorded in the activity log.</p>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Order reference prefix"
            hint="Starts every new order number, e.g. KN-000123. Up to 8 characters."
            maxLength={8}
            {...register("order_ref_prefix", { validate: (x) => (x.trim().length >= 1 && x.trim().length <= 8) || "Use 1 to 8 characters." })}
            error={e.order_ref_prefix?.message}
          />
          <TextField
            label="Stock hold expiry (hours)"
            optional
            type="number"
            inputMode="numeric"
            min={1}
            hint="How long confirmed-order stock holds last. Empty means holds don't expire."
            {...register("reservation_expiry_hours", { validate: (x) => !x || (/^\d+$/.test(x) && Number(x) > 0) || "Enter a whole number of hours above 0." })}
            error={e.reservation_expiry_hours?.message}
          />
          <TextField
            label="Default low-stock level"
            type="number"
            inputMode="numeric"
            min={0}
            hint="Used for new stock items without their own reorder point."
            {...register("low_stock_default", { validate: (x) => /^\d+$/.test(x) || "Enter a whole number, 0 or more." })}
            error={e.low_stock_default?.message}
          />
          <SelectField label="Operations coordinator" optional hint="The founder coordinating day-to-day operations." {...register("operations_coordinator_founder_id")}>
            <option value="">Not set</option>
            {founders
              .filter((f) => f.status === "active")
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.full_name}
                </option>
              ))}
          </SelectField>
          {hasCoordinator && (
            <>
              <TextField label="Coordinator from" optional type="date" {...register("operations_coordinator_from")} />
              <TextField
                label="Coordinator until"
                optional
                type="date"
                {...register("operations_coordinator_to", {
                  validate: (x, all) => !x || !all.operations_coordinator_from || x >= all.operations_coordinator_from || "End date must be after the start date.",
                })}
                error={e.operations_coordinator_to?.message}
              />
            </>
          )}
        </div>
        <TextareaField label="SKU format note" hint="A reminder of how SKUs are written." {...register("sku_format_note")} />
        <div className="flex justify-end gap-2">
          {formState.isDirty && (
            <Button variant="ghost" onClick={() => reset(toForm(s))}>
              Discard changes
            </Button>
          )}
          <Button variant="primary" type="submit" loading={save.isPending} disabled={!formState.isDirty}>
            Save operational settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
