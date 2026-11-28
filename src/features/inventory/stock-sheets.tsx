/** Stock command sheets: correction, move/quarantine, write-off, add material, add location. */
import { useState } from "react";
import { useCommand, useIdempotencyKey, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { money, toPaise } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Button, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { FormError, Note } from "./form-bits";
import {
  STATES,
  defaultLocationId,
  intRule,
  n,
  stateLabel,
  useSettings,
  useSheetForm,
  type StockBalance,
  type StockLocation,
  type StockRow,
  type StockState,
} from "./stock";

interface Base {
  open: boolean;
  onClose: () => void;
  items: StockRow[];
  locations: StockLocation[];
  /** prefill (and lock) the item */
  itemId?: string;
}

/** Item picker; when the sheet is opened for one item it shows that item as text instead. */
function ItemPicker({ items, lockedId, error, field }: { items: StockRow[]; lockedId?: string; error?: string; field: React.ComponentProps<"select"> }) {
  if (lockedId) {
    const it = items.find((i) => i.id === lockedId);
    return (
      <div>
        <p className="text-sm font-medium">Item</p>
        <p className="mt-1 text-[15px]">
          {it ? `${it.sku} · ${it.name}` : "—"}
        </p>
      </div>
    );
  }
  return (
    <SelectField label="Item" error={error} {...field}>
      <option value="">Choose an item…</option>
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {`${i.sku} · ${i.name}`}
        </option>
      ))}
    </SelectField>
  );
}

export function LocationOptions({ locations }: { locations: StockLocation[] }) {
  return (
    <>
      {locations
        .filter((l) => l.active)
        .map((l) => (
          <option key={l.id} value={l.id}>
            {`${l.name}${l.is_default ? " (default)" : ""}`}
          </option>
        ))}
    </>
  );
}

/** "12 in stock at Studio" for the chosen item/location/state, straight from stock_balances. */
function useBalance(itemId: string, locationId: string, state: string) {
  const q = useList<StockBalance>("stock_balances", { filters: [["item_id", "eq", itemId]] }, { enabled: Boolean(itemId) });
  const row = q.data?.find((b) => b.location_id === locationId && b.state === state);
  return { loaded: Boolean(itemId) && !q.isLoading, qty: n(row?.on_hand), value: n(row?.value_paise) };
}

function BalanceHint({ itemId, locationId, state, locations }: { itemId: string; locationId: string; state: string; locations: StockLocation[] }) {
  const b = useBalance(itemId, locationId, state);
  if (!itemId || !locationId || !b.loaded) return null;
  const loc = locations.find((l) => l.id === locationId)?.name ?? "this location";
  return (
    <p className="text-[13px] text-muted tabular" aria-live="polite">
      Currently {b.qty} {stateLabel(state).toLowerCase()} at {loc}
      {b.qty > 0 ? ` (value ${money(b.value)})` : ""}.
    </p>
  );
}

// ── Stock count / correction ───────────────────────────────────────────────
type AdjustForm = { item_id: string; location_id: string; state: StockState; qty: string; unit_cost: string; kind: "adjustment" | "opening_balance"; reason: string };

export function AdjustStockSheet({ open, onClose, items, locations, itemId }: Base) {
  const { can } = useSession();
  const idem = useIdempotencyKey("adjust");
  const cmd = useCommand("adjust_stock", { success: "Stock corrected" });
  const [err, setErr] = useState<unknown>(null);
  const item = items.find((i) => i.id === itemId);
  const { register, handleSubmit, watch, formState } = useSheetForm<AdjustForm>(open, {
    item_id: itemId ?? "",
    location_id: defaultLocationId(locations),
    state: "stock",
    qty: "",
    unit_cost: item?.avg_unit_cost_paise ? String(n(item.avg_unit_cost_paise) / 100) : "",
    kind: "adjustment",
    reason: "",
  });
  const v = watch();
  const qty = Number(v.qty);
  const positive = /^-?\d+$/.test(String(v.qty).trim()) && qty > 0;
  const negative = /^-?\d+$/.test(String(v.qty).trim()) && qty < 0;
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({
        p: {
          item_id: f.item_id,
          location_id: f.location_id || null,
          state: f.state,
          qty: Number(f.qty),
          unit_cost_paise: Number(f.qty) > 0 ? toPaise(f.unit_cost || "0") : null,
          kind: f.kind,
          reason: f.reason.trim(),
          idempotency_key: idem.key,
        },
      });
      idem.reset();
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Stock count / correction"
      description="Records a signed movement with a reason. Stock is never edited directly."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="adjust-form" loading={cmd.isPending}>
            Record correction
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={submit} className="space-y-4" noValidate>
        <ItemPicker items={items} lockedId={itemId} error={e.item_id?.message} field={register("item_id", { required: "Choose an item." })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Location" {...register("location_id")}>
            <LocationOptions locations={locations} />
          </SelectField>
          <SelectField label="State" {...register("state")}>
            {STATES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </SelectField>
        </div>
        <BalanceHint itemId={v.item_id} locationId={v.location_id} state={v.state} locations={locations} />
        <TextField
          label="Quantity change"
          inputMode="numeric"
          hint="Use + for units found, − for units missing (e.g. -2)."
          error={e.qty?.message}
          {...register("qty", intRule({ signed: true }))}
        />
        {positive && (
          <MoneyField
            label="Unit cost"
            hint="Value of each unit added. Defaults to the current average cost."
            error={e.unit_cost?.message}
            {...register("unit_cost", { validate: (x) => !positive || Number.isFinite(toPaise(x || "0")) || "Enter an amount like 180 or 180.50." })}
          />
        )}
        {can("finance.post") && (
          <SelectField label="Type" hint="Opening balance is for stock you already had before using the app." {...register("kind")}>
            <option value="adjustment">Count correction</option>
            <option value="opening_balance">Opening balance</option>
          </SelectField>
        )}
        <TextareaField label="Reason" placeholder="e.g. Monthly count found 2 extra" error={e.reason?.message} {...register("reason", { validate: (x) => x.trim().length >= 3 || "Explain the correction (at least 3 characters)." })} />
        {positive && v.kind === "adjustment" && <Note>Adds the units at the unit cost and posts the value as a stock count gain.</Note>}
        {positive && v.kind === "opening_balance" && <Note>Adds the units as opening stock; the value is credited to retained earnings.</Note>}
        {negative && <Note>Removes {Math.abs(qty)} unit{Math.abs(qty) === 1 ? "" : "s"} at average cost and posts the value as a stock loss. Units reserved for confirmed orders can't be removed.</Note>}
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Move / quarantine ──────────────────────────────────────────────────────
type TransferForm = { item_id: string; qty: string; from_location_id: string; from_state: StockState; to_location_id: string; to_state: StockState; reason: string };

export function TransferStockSheet({ open, onClose, items, locations, itemId, initialFrom, initialTo }: Base & { initialFrom?: StockState; initialTo?: StockState }) {
  const idem = useIdempotencyKey("transfer");
  const cmd = useCommand("transfer_stock", { success: "Stock moved" });
  const [err, setErr] = useState<unknown>(null);
  const home = defaultLocationId(locations);
  const { register, handleSubmit, watch, formState } = useSheetForm<TransferForm>(open, {
    item_id: itemId ?? "",
    qty: "",
    from_location_id: home,
    from_state: initialFrom ?? "stock",
    to_location_id: home,
    to_state: initialTo ?? "quarantine",
    reason: "",
  });
  const v = watch();
  const e = formState.errors;
  const same = v.from_location_id === v.to_location_id && v.from_state === v.to_state;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({
        p: { item_id: f.item_id, qty: Number(f.qty), from_location_id: f.from_location_id, from_state: f.from_state, to_location_id: f.to_location_id, to_state: f.to_state, reason: f.reason.trim(), idempotency_key: idem.key },
      });
      idem.reset();
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  const stateOpts = STATES.map((s) => (
    <option key={s.value} value={s.value}>
      {s.label}
    </option>
  ));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Move / quarantine"
      description="Move units between locations or states. Their value moves with them."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="transfer-form" loading={cmd.isPending} disabled={same}>
            Move units
          </Button>
        </>
      }
    >
      <form id="transfer-form" onSubmit={submit} className="space-y-4" noValidate>
        <ItemPicker items={items} lockedId={itemId} error={e.item_id?.message} field={register("item_id", { required: "Choose an item." })} />
        <TextField label="Quantity" inputMode="numeric" error={e.qty?.message} {...register("qty", intRule())} />
        <fieldset className="space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium">From</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Location" {...register("from_location_id")}>
              <LocationOptions locations={locations} />
            </SelectField>
            <SelectField label="State" {...register("from_state")}>
              {stateOpts}
            </SelectField>
          </div>
          <BalanceHint itemId={v.item_id} locationId={v.from_location_id} state={v.from_state} locations={locations} />
        </fieldset>
        <fieldset className="space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium">To</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Location" {...register("to_location_id")}>
              <LocationOptions locations={locations} />
            </SelectField>
            <SelectField label="State" {...register("to_state")}>
              {stateOpts}
            </SelectField>
          </div>
        </fieldset>
        {same && <Note tone="warn">Choose a different destination location or state.</Note>}
        <TextareaField label="Reason" placeholder="e.g. Stitching fault found during packing" error={e.reason?.message} {...register("reason", { validate: (x) => x.trim().length >= 3 || "Explain the move (at least 3 characters)." })} />
        <Note>Quarantined units stay on the books but aren't available to sell. Release them back to stock or write them off later.</Note>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Write off ──────────────────────────────────────────────────────────────
type WriteOffForm = { item_id: string; location_id: string; state: StockState; qty: string; reason: string };

export function WriteOffSheet({ open, onClose, items, locations, itemId }: Base) {
  const idem = useIdempotencyKey("writeoff");
  const cmd = useCommand<Record<string, unknown>, { value_paise: number }>("write_off_stock", { success: (r) => `Written off (${money(r?.value_paise)} expensed)` });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, watch, formState } = useSheetForm<WriteOffForm>(open, {
    item_id: itemId ?? "",
    location_id: defaultLocationId(locations),
    state: "quarantine",
    qty: "",
    reason: "",
  });
  const v = watch();
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({ p: { item_id: f.item_id, location_id: f.location_id, state: f.state, qty: Number(f.qty), reason: f.reason.trim(), idempotency_key: idem.key } });
      idem.reset();
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Write off stock"
      description="For units that are damaged, lost or unsellable."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" type="submit" form="writeoff-form" loading={cmd.isPending}>
            Write off
          </Button>
        </>
      }
    >
      <form id="writeoff-form" onSubmit={submit} className="space-y-4" noValidate>
        <ItemPicker items={items} lockedId={itemId} error={e.item_id?.message} field={register("item_id", { required: "Choose an item." })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Location" {...register("location_id")}>
            <LocationOptions locations={locations} />
          </SelectField>
          <SelectField label="From state" {...register("state")}>
            {STATES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </SelectField>
        </div>
        <BalanceHint itemId={v.item_id} locationId={v.location_id} state={v.state} locations={locations} />
        <TextField label="Quantity" inputMode="numeric" error={e.qty?.message} {...register("qty", intRule())} />
        <TextareaField label="Reason" placeholder="e.g. Print peeled after wash test" error={e.reason?.message} {...register("reason", { validate: (x) => x.trim().length >= 3 || "Explain the write-off (at least 3 characters)." })} />
        <Note>This removes the units for good and expenses their carrying value (average cost) as a write-off.</Note>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Add material ───────────────────────────────────────────────────────────
type MaterialForm = { sku: string; name: string; kind: "blank" | "packaging" | "other"; unit: string; reorder_point: string };

export function AddMaterialSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const settings = useSettings();
  const cmd = useCommand<Record<string, unknown>, string>("create_stock_item", { success: "Material added" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useSheetForm<MaterialForm>(open, { sku: "", name: "", kind: "blank", unit: "pcs", reorder_point: "" });
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      const id = await cmd.mutateAsync({
        p: { sku: f.sku.trim().toUpperCase(), name: f.name.trim(), kind: f.kind, unit: f.unit.trim() || "pcs", reorder_point: f.reorder_point.trim() === "" ? null : Number(f.reorder_point) },
      });
      onClose();
      onCreated?.(id);
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add material"
      description="Blank tees, packaging and other materials you buy. Finished goods are created from products."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="material-form" loading={cmd.isPending}>
            Add material
          </Button>
        </>
      }
    >
      <form id="material-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField
          label="SKU"
          autoCapitalize="characters"
          hint={settings.data?.sku_format_note ? `Format: ${settings.data.sku_format_note}` : "Capital letters, numbers and dashes."}
          error={e.sku?.message}
          {...register("sku", { validate: (x) => /^[A-Z0-9][A-Z0-9-]{1,60}$/.test(x.trim().toUpperCase()) || "Use capital letters, numbers and dashes, e.g. BLK-TEE-OS-BLK-L." })}
        />
        <TextField label="Name" placeholder="Blank oversized tee · Black · L" error={e.name?.message} {...register("name", { validate: (x) => x.trim().length > 0 || "Name is required." })} />
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="Kind" {...register("kind")}>
            <option value="blank">Blank</option>
            <option value="packaging">Packaging</option>
            <option value="other">Other</option>
          </SelectField>
          <TextField label="Unit" {...register("unit")} />
          <TextField
            label="Reorder at"
            optional
            inputMode="numeric"
            hint={settings.data ? `Default ${settings.data.low_stock_default}` : undefined}
            error={e.reorder_point?.message}
            {...register("reorder_point", { validate: (x) => x.trim() === "" || /^\d+$/.test(x.trim()) || "Whole number." })}
          />
        </div>
        <Note>New materials start at zero. Stock arrives through a receipt or a stock correction.</Note>
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Add location ───────────────────────────────────────────────────────────
type LocationForm = { name: string; kind: "internal" | "vendor" | "transit"; supplier: string };

export function AddLocationSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const suppliers = useList<{ id: string; name: string; active: boolean }>("suppliers", { order: [{ column: "name" }] });
  const cmd = useCommand("save_location", { success: "Location added" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, watch, formState } = useSheetForm<LocationForm>(open, { name: "", kind: "internal", supplier: "" });
  const kind = watch("kind");
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({ p_name: f.name.trim(), p_kind: f.kind, p_supplier: f.kind === "vendor" && f.supplier ? f.supplier : null });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add stock location"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="location-form" loading={cmd.isPending}>
            Add location
          </Button>
        </>
      }
    >
      <form id="location-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Name" placeholder="e.g. DTF printer's workshop" error={e.name?.message} {...register("name", { validate: (x) => x.trim().length > 0 || "Name is required." })} />
        <SelectField label="Kind" {...register("kind")}>
          <option value="internal">Internal (studio, home, storage)</option>
          <option value="vendor">Vendor (stock held by a printer or supplier)</option>
          <option value="transit">Transit (on the way)</option>
        </SelectField>
        {kind === "vendor" && (
          <SelectField label="Vendor" optional {...register("supplier")}>
            <option value="">Not linked</option>
            {(suppliers.data ?? [])
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </SelectField>
        )}
        <FormError error={err} />
      </form>
    </Sheet>
  );
}
