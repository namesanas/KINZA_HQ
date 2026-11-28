/** Sheets for the design pipeline: create/edit, stage moves, rights, versions, product link. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCommand, useList } from "@/lib/queries";
import { dateTime, isoDate } from "@/lib/format";
import { Sheet } from "@/components/ui/sheet";
import { Button, Details, Field, Input, SelectField, TextField, TextareaField, cx } from "@/components/ui/ui";
import { FormError, Note } from "@/features/inventory/form-bits";
import { useSheetForm } from "@/features/inventory/stock";
import { useUpload } from "@/features/documents/useUpload";
import { CATEGORIES } from "@/features/products/types";
import { FileRef, useVaultFiles } from "./FileRef";
import {
  CLOSED,
  RIGHTS_LABEL,
  VAULT_PREFIX,
  gateProblems,
  isUrl,
  nextFreeCode,
  parseLinks,
  stageLabel,
  useFounders,
  type Design,
  type DesignVersion,
  type Rights,
  type Stage,
} from "./designs";

function Footer({ onClose, form, label, loading, danger, disabled }: { onClose: () => void; form: string; label: string; loading?: boolean; danger?: boolean; disabled?: boolean }) {
  return (
    <>
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button variant={danger ? "danger" : "primary"} type="submit" form={form} loading={loading} disabled={disabled}>
        {label}
      </Button>
    </>
  );
}

// ── Create / edit a design ─────────────────────────────────────────────────
type DesignForm = { title: string; code: string; category: string; owner: string; audience: string; links: string; launch: string; notes: string };

export function DesignFormSheet({ open, onClose, design }: { open: boolean; onClose: () => void; design?: Design }) {
  const nav = useNavigate();
  const founders = useFounders();
  const codes = useList<{ code: string }>("v_designs", { columns: "code" }, { enabled: open && !design });
  const autoCode = nextFreeCode((codes.data ?? []).map((c) => c.code));
  const create = useCommand<{ p: Record<string, unknown> }, string>("create_design", { success: "Design created" });
  const update = useCommand<{ p_design: string; p: Record<string, unknown> }>("update_design", { success: "Design updated" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useSheetForm<DesignForm>(open, {
    title: design?.title ?? "",
    code: "",
    category: design?.category ?? "trend_drop",
    owner: design?.owner_founder_id ?? "",
    audience: design?.target_audience ?? "",
    links: (design?.inspiration_links ?? []).join("\n"),
    launch: isoDate(design?.proposed_launch),
    notes: design?.notes ?? "",
  });
  const e = formState.errors;

  const submit = handleSubmit(async (f) => {
    setErr(null);
    const links = parseLinks(f.links);
    const p = {
      title: f.title.trim(),
      category: f.category,
      owner_founder_id: f.owner,
      target_audience: f.audience.trim(),
      inspiration_links: links,
      proposed_launch: f.launch,
      notes: f.notes.trim(),
    };
    try {
      if (design) {
        await update.mutateAsync({ p_design: design.id, p });
        onClose();
      } else {
        const id = await create.mutateAsync({ p: { ...p, code: f.code.trim().toUpperCase() || (codes.data ? autoCode : "") } });
        onClose();
        nav(`/app/designs/${id}`);
      }
    } catch (x) {
      setErr(x);
    }
  });

  const activeFounders = (founders.data ?? []).filter((x) => x.status === "active" || x.id === design?.owner_founder_id);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={design ? `Edit ${design.code}` : "New design"}
      description={design ? undefined : "Starts as an idea. Move it through the stages from its page."}
      footer={<Footer onClose={onClose} form="design-form" label={design ? "Save changes" : "Create design"} loading={create.isPending || update.isPending} />}
    >
      <form id="design-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" error={e.title?.message} {...register("title", { validate: (v) => v.trim().length > 0 || "Give the design a working title." })} />
        {!design && (
          <TextField
            label="Code"
            optional
            hint={`Leave blank to use the next free code${codes.data ? ` (${autoCode})` : ""}.`}
            error={e.code?.message}
            autoCapitalize="characters"
            {...register("code", { validate: (v) => !v.trim() || /^[A-Z0-9][A-Z0-9-]{1,20}$/.test(v.trim().toUpperCase()) || "2 to 21 letters, digits or dashes." })}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Category" {...register("category")}>
            {CATEGORIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SelectField>
          <SelectField label="Owner" optional {...register("owner")}>
            <option value="">No owner yet</option>
            {activeFounders.map((x) => (
              <option key={x.id} value={x.id}>
                {x.full_name}
              </option>
            ))}
          </SelectField>
        </div>
        <TextField label="Target audience" optional placeholder="e.g. college students who like minimal graphics" {...register("audience")} />
        <TextareaField
          label="Inspiration links"
          optional
          hint="One link per line. They open in a new tab."
          error={e.links?.message}
          {...register("links", { validate: (v) => parseLinks(v).every(isUrl) || "Each line should be a full link starting with https://" })}
        />
        <TextField label="Proposed launch" type="date" optional {...register("launch")} />
        <TextareaField label="Notes" optional {...register("notes")} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Move stage ─────────────────────────────────────────────────────────────
interface Proposal {
  id: string;
  ref: string;
  title: string;
  type: string;
}

export function MoveStageSheet({ design, target, hasApproved, onClose }: { design: Design; target: Stage | null; hasApproved: boolean; onClose: () => void }) {
  const open = Boolean(target);
  const move = useCommand<{ p_design: string; p_stage: string; p_note: string; p_proposal: string | null }>("move_design_stage", {
    success: () => `Moved to ${stageLabel(target).toLowerCase()}`,
  });
  const needsProposal = target === "ready_to_launch" || target === "launched";
  const proposals = useList<Proposal>(
    "v_proposals",
    { filters: [["effective_status", "eq", "passed"], ["type", "in", ["product_launch", "budget", "major_commitment"]]], order: [{ column: "created_at", ascending: false }], columns: "id,ref,title,type" },
    { enabled: open && needsProposal },
  );
  const [err, setErr] = useState<unknown>(null);
  const closing = target ? CLOSED.includes(target) : false;
  const reasonRequired = target === "rejected" || target === "cancelled" || (target === "archived" && design.stage !== "launched");
  const { register, handleSubmit, formState } = useSheetForm<{ note: string; proposal: string }>(open, { note: "", proposal: design.launch_proposal_id ?? "" });
  const problems = target ? gateProblems(design, target, hasApproved) : [];

  const submit = handleSubmit(async (f) => {
    if (!target) return;
    setErr(null);
    try {
      await move.mutateAsync({ p_design: design.id, p_stage: target, p_note: f.note.trim(), p_proposal: needsProposal && f.proposal ? f.proposal : null });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={closing ? `Mark as ${stageLabel(target).toLowerCase()}` : `Move to ${stageLabel(target).toLowerCase()}`}
      description={`${design.code} · now ${stageLabel(design.stage).toLowerCase()}`}
      footer={<Footer onClose={onClose} form="move-form" label={closing ? `Mark ${stageLabel(target).toLowerCase()}` : "Move"} loading={move.isPending} danger={closing} disabled={problems.length > 0} />}
    >
      <form id="move-form" onSubmit={submit} className="space-y-4" noValidate>
        {problems.length > 0 && (
          <Note tone="warn">
            <p className="font-medium">Before this move:</p>
            <ul className="mt-1 list-disc pl-4">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Note>
        )}
        {closing && <Note>{target === "archived" ? "Archived designs stay in history." : "This closes the design."} It can't be moved again; start a new design to restart the idea.</Note>}
        {needsProposal && (
          <SelectField
            label="Launch approval (passed proposal)"
            optional
            hint={proposals.data && !proposals.data.length ? "No passed product launch, budget or major commitment proposals yet." : "Link the founder vote that agreed this launch, if there was one."}
            {...register("proposal")}
          >
            <option value="">None</option>
            {(proposals.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {`${p.ref} · ${p.title}`}
              </option>
            ))}
          </SelectField>
        )}
        <TextareaField
          label={reasonRequired ? "Reason" : "Note"}
          optional={!reasonRequired}
          hint="Saved to the review notes."
          error={formState.errors.note?.message}
          {...register("note", { validate: (v) => !reasonRequired || v.trim().length >= 3 || "Say why (a few words is fine)." })}
        />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Rights ─────────────────────────────────────────────────────────────────
export function RightsSheet({ design, open, onClose }: { design: Design; open: boolean; onClose: () => void }) {
  const cmd = useCommand<{ p_design: string; p_status: Rights; p_note: string }>("set_design_rights", { success: "Rights check saved" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState, watch } = useSheetForm<{ status: Rights; note: string }>(open, { status: design.rights_status, note: design.rights_note });
  const status = watch("status");

  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({ p_design: design.id, p_status: f.status, p_note: f.note.trim() });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Originality and rights"
      description={design.code}
      footer={<Footer onClose={onClose} form="rights-form" label="Save check" loading={cmd.isPending} />}
    >
      <form id="rights-form" onSubmit={submit} className="space-y-4" noValidate>
        <Note>Check the artwork has no unauthorised copyrighted artwork, logos or characters, and no fonts or photos we don't have a licence for. Artwork can only be approved when this is clear.</Note>
        <SelectField label="Status" {...register("status")}>
          {(Object.keys(RIGHTS_LABEL) as Rights[]).map((r) => (
            <option key={r} value={r}>
              {RIGHTS_LABEL[r]}
            </option>
          ))}
        </SelectField>
        <TextareaField
          label={status === "clear" ? "How was it checked?" : "Note"}
          optional={status !== "clear"}
          placeholder={status === "clear" ? "e.g. drawn in-house, no third-party logos or characters" : status === "concern" ? "What's the concern?" : undefined}
          error={formState.errors.note?.message}
          {...register("note", { validate: (v) => status !== "clear" || v.trim().length >= 5 || "Say how originality was checked (at least a few words)." })}
        />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Add / edit version ─────────────────────────────────────────────────────
type RefMode = "keep" | "upload" | "link" | "none";

function RefPicker({ label, current, mode, setMode, link, setLink, file, setFile, error, files }: {
  label: string;
  current: string;
  mode: RefMode;
  setMode: (m: RefMode) => void;
  link: string;
  setLink: (s: string) => void;
  file: File | null;
  setFile: (f: File | null) => void;
  error?: string;
  files: ReturnType<typeof useVaultFiles>;
}) {
  const modes: [RefMode, string][] = [...(current ? ([["keep", "Keep current"]] as [RefMode, string][]) : []), ["upload", "Upload file"], ["link", "Paste link"], ["none", "None"]];
  const base = label.toLowerCase().replace(/\W+/g, "-");
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`${label} source`}>
        {modes.map(([m, l]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={cx("h-9 rounded-full px-3 text-sm", mode === m ? "bg-obsidian text-ivory" : "border border-line-strong text-ink hover:border-ink")}
          >
            {l}
          </button>
        ))}
      </div>
      {mode === "keep" && (
        <p className="text-sm">
          Current: <FileRef value={current} files={files} />
        </p>
      )}
      {mode === "upload" && (
        <Field label={`${label} file`} htmlFor={`${base}-file`} hint="PDF, PNG, JPEG, AI, PSD or ZIP, up to 25 MB. Stored in the private vault." error={error}>
          <input
            id={`${base}-file`}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.ai,.eps,.psd,.zip,.heic"
            className="block w-full text-sm file:mr-3 file:h-10 file:rounded-lg file:border file:border-line-strong file:bg-paper file:px-3 file:text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {file && <p className="text-[13px] text-muted">Selected: {file.name}</p>}
        </Field>
      )}
      {mode === "link" && (
        <Field label={`${label} link`} htmlFor={`${base}-link`} hint="A link to the editable file (Drive, Figma, Canva…)." error={error}>
          <Input id={`${base}-link`} type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" aria-invalid={Boolean(error)} />
        </Field>
      )}
    </fieldset>
  );
}

function useRefState(open: boolean, current: string) {
  const [mode, setMode] = useState<RefMode>(current ? "keep" : "upload");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState("");
  const k = `${open}:${current}`;
  if (k !== key) {
    setKey(k);
    setMode(current ? "keep" : "upload");
    setLink("");
    setFile(null);
  }
  return { mode, setMode, link, setLink, file, setFile };
}

export function VersionSheet({ design, version, open, onClose }: { design: Design; version?: DesignVersion; open: boolean; onClose: () => void }) {
  const add = useCommand<{ p_design: string; p: Record<string, string> }>("add_design_version", { success: "Version added" });
  const edit = useCommand<{ p_version: string; p: Record<string, string> }>("update_design_version", { success: "Draft updated" });
  const { upload, busy } = useUpload();
  const files = useVaultFiles([version?.artwork_ref ?? "", version?.mockup_ref ?? ""]);
  const art = useRefState(open, version?.artwork_ref ?? "");
  const mock = useRefState(open, version?.mockup_ref ?? "");
  const [refErr, setRefErr] = useState<{ art?: string; mock?: string }>({});
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit } = useSheetForm<{ notes: string; test: string }>(open, { notes: version?.notes ?? "", test: version?.test_result ?? "" });

  function check(s: ReturnType<typeof useRefState>) {
    if (s.mode === "upload" && !s.file) return "Choose a file, or pick another option.";
    if (s.mode === "link" && !isUrl(s.link)) return "Paste a full link starting with https://";
    return undefined;
  }

  async function resolve(s: ReturnType<typeof useRefState>, current: string, kind: string): Promise<string | null> {
    if (s.mode === "keep") return current;
    if (s.mode === "none") return "";
    if (s.mode === "link") return s.link.trim();
    const id = await upload(s.file!, { category: "artwork", linked_type: "design", linked_id: design.id, title: `${design.code} ${kind} v${version?.version_no ?? (design.latest_version ?? 0) + 1}` });
    return id ? `${VAULT_PREFIX}${id}` : null;
  }

  const submit = handleSubmit(async (f) => {
    setErr(null);
    const e = { art: check(art), mock: check(mock) };
    setRefErr(e);
    if (e.art || e.mock) return;
    const artwork_ref = await resolve(art, version?.artwork_ref ?? "", "artwork");
    if (artwork_ref === null) return;
    const mockup_ref = await resolve(mock, version?.mockup_ref ?? "", "mockup");
    if (mockup_ref === null) return;
    const p = { artwork_ref, mockup_ref, notes: f.notes.trim(), test_result: f.test.trim() };
    try {
      if (version) await edit.mutateAsync({ p_version: version.id, p });
      else await add.mutateAsync({ p_design: design.id, p });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={version ? `Edit draft v${version.version_no}` : "Add artwork version"}
      description={version ? "Drafts can be changed until they're approved." : `Saved as draft v${(design.latest_version ?? 0) + 1}. Approve it once the sample checks out.`}
      footer={<Footer onClose={onClose} form="version-form" label={version ? "Save draft" : "Add version"} loading={busy || add.isPending || edit.isPending} />}
    >
      <form id="version-form" onSubmit={submit} className="space-y-5" noValidate>
        <RefPicker label="Artwork" current={version?.artwork_ref ?? ""} {...art} error={refErr.art} files={files} />
        <RefPicker label="Mockup" current={version?.mockup_ref ?? ""} {...mock} error={refErr.mock} files={files} />
        <TextareaField label="Notes" optional placeholder="What changed in this version" {...register("notes")} />
        <TextareaField label="Test result" optional placeholder="Sample, print or wash test findings" {...register("test")} />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Approve / reject a version ─────────────────────────────────────────────
export function ApproveVersionSheet({ design, version, previous, onClose }: { design: Design; version: DesignVersion | null; previous?: DesignVersion; onClose: () => void }) {
  const cmd = useCommand<{ p_version: string }>("approve_design_version", { success: "Version approved and frozen" });
  const [err, setErr] = useState<unknown>(null);
  const problems = [
    ...(design.rights_status !== "clear" ? ["Record the originality and rights check as clear first."] : []),
    ...(version && !version.artwork_ref.trim() ? ["Attach or link the artwork file first (edit the draft)."] : []),
  ];
  return (
    <Sheet
      open={Boolean(version)}
      onClose={onClose}
      title={`Approve v${version?.version_no ?? ""}`}
      description={design.code}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={cmd.isPending}
            disabled={problems.length > 0}
            onClick={async () => {
              if (!version) return;
              setErr(null);
              try {
                await cmd.mutateAsync({ p_version: version.id });
                onClose();
              } catch (x) {
                setErr(x);
              }
            }}
          >
            Approve and freeze
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p>Approving makes this the production file for print runs. Its artwork, mockup and notes are frozen and can never be replaced; a change later means adding a new version.</p>
        {previous ? <p>v{previous.version_no} is approved now. It becomes superseded and stays in history.</p> : <p>This is the first approved version of this design.</p>}
        {problems.length > 0 && (
          <Note tone="warn">
            {problems.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </Note>
        )}
        <FormError error={err} />
      </div>
    </Sheet>
  );
}

export function RejectVersionSheet({ version, onClose }: { version: DesignVersion | null; onClose: () => void }) {
  const open = Boolean(version);
  const cmd = useCommand<{ p_version: string; p_note: string }>("reject_design_version", { success: "Version rejected" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useSheetForm<{ note: string }>(open, { note: "" });
  const submit = handleSubmit(async (f) => {
    if (!version) return;
    setErr(null);
    try {
      await cmd.mutateAsync({ p_version: version.id, p_note: f.note.trim() });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Reject v${version?.version_no ?? ""}`}
      description="The version stays in history as rejected. Add a new version with the fixes."
      footer={<Footer onClose={onClose} form="reject-form" label="Reject version" loading={cmd.isPending} danger />}
    >
      <form id="reject-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextareaField
          label="Why?"
          hint="Added to the version's test result."
          error={formState.errors.note?.message}
          {...register("note", { validate: (v) => v.trim().length >= 3 || "Say what was wrong (a few words is fine)." })}
        />
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

// ── Link product ───────────────────────────────────────────────────────────
interface ProductOption {
  id: string;
  title: string;
  status: string;
  design_ref: string;
}

export function LinkProductSheet({ design, open, onClose }: { design: Design; open: boolean; onClose: () => void }) {
  const products = useList<ProductOption>("products", { order: [{ column: "title" }], columns: "id,title,status,design_ref" }, { enabled: open });
  const cmd = useCommand<{ p_design: string; p_product: string | null }>("link_design_product", { success: "Product link saved" });
  const [err, setErr] = useState<unknown>(null);
  const { register, handleSubmit, watch } = useSheetForm<{ product: string }>(open, { product: design.product_id ?? "" });
  const chosen = (products.data ?? []).find((p) => p.id === watch("product"));
  const submit = handleSubmit(async (f) => {
    setErr(null);
    try {
      await cmd.mutateAsync({ p_design: design.id, p_product: f.product || null });
      onClose();
    } catch (x) {
      setErr(x);
    }
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Linked product"
      description="The sellable product this design becomes. Sales of it count as this design's results."
      footer={<Footer onClose={onClose} form="link-form" label="Save link" loading={cmd.isPending} />}
    >
      <form id="link-form" onSubmit={submit} className="space-y-4" noValidate>
        <SelectField label="Product" hint={products.data && !products.data.length ? "No products yet. Create one in Products first." : undefined} {...register("product")}>
          <option value="">Not linked</option>
          {(products.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {`${p.title} · ${p.status}${p.design_ref ? ` · ${p.design_ref}` : ""}`}
            </option>
          ))}
        </SelectField>
        {chosen && chosen.status !== "active" && <Note>This product is {chosen.status}. It must be active before the design can be launched.</Note>}
        <FormError error={err} />
      </form>
    </Sheet>
  );
}

export function RightsSummary({ design, name }: { design: Design; name: (u: string | null) => string }) {
  return (
    <Details
      items={[
        ["Status", RIGHTS_LABEL[design.rights_status]],
        ["Note", design.rights_note ? <span className="whitespace-pre-line">{design.rights_note}</span> : "—"],
        ["Checked by", design.rights_checked_by ? name(design.rights_checked_by) : "Not checked yet"],
        ["Checked", dateTime(design.rights_checked_at)],
      ]}
    />
  );
}
