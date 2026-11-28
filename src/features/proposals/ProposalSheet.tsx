import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Sheet } from "@/components/ui/sheet";
import { Button, Checkbox, MoneyField, SelectField, TextField, TextareaField } from "@/components/ui/ui";
import { useCommand } from "@/lib/queries";
import { rupeesInput, todayIST, toPaise } from "@/lib/format";
import { AMOUNT_TYPES, PROPOSAL_TYPES, TYPE_HINT, TYPE_LABEL, deadlineFromDate, type Proposal, type ProposalType } from "./model";
import { PayloadBuilder, buildPayload, draftFromPayload, emptyDraft, type PayloadDraft } from "./PayloadBuilder";
import { useGovernanceData } from "./data";

interface FormValues {
  type: ProposalType;
  title: string;
  description: string;
  amount: string;
  deadline: string;
  openNow: boolean;
}

/** Plain sentence for the voting rule a type will get when voting opens. */
export function ruleSentence(type: string, gov: ReturnType<typeof useGovernanceData>) {
  const s = gov.settings;
  if (!s) return "";
  const eligible = gov.founders.filter((f) => f.status === "active").length;
  const major = s.major_proposal_types.includes(type);
  const need = Math.min(major ? s.major_approvals_required : s.ordinary_approvals_required, eligible);
  return `Under current rules this is ${major ? "a major" : "an ordinary"} decision: it needs ${need} of ${eligible} founders to approve. The rule is frozen when voting opens.`;
}

export function ProposalSheet({ open, onClose, onDone, initial, revising }: {
  open: boolean;
  onClose: () => void;
  onDone: (id: string) => void;
  initial?: { type?: ProposalType; field?: string; member?: string };
  /** when set, the sheet creates a new version of this proposal */
  revising?: Proposal;
}) {
  const gov = useGovernanceData();
  const create = useCommand<{ p: Record<string, unknown> }, string>("create_proposal", { success: "Proposal saved" });
  const openIt = useCommand<{ p_proposal: string }>("open_proposal", { success: "Voting is open" });
  const revise = useCommand<{ p_proposal: string; p: Record<string, unknown> }, string>("revise_proposal", { success: "New version created as a draft" });
  const [draft, setDraft] = useState<PayloadDraft>(emptyDraft);
  const [payloadError, setPayloadError] = useState<string>();

  const { register, handleSubmit, watch, reset, formState } = useForm<FormValues>({
    defaultValues: { type: "other", title: "", description: "", amount: "", deadline: "", openNow: true },
  });
  const type = watch("type");

  // (re)initialise whenever the sheet opens
  useEffect(() => {
    if (!open) return;
    setPayloadError(undefined);
    if (revising) {
      reset({ type: revising.type, title: revising.title, description: revising.description, amount: rupeesInput(revising.amount_paise), deadline: "", openNow: false });
      setDraft(draftFromPayload(revising.type, revising.payload ?? {}));
    } else {
      const t = initial?.type && PROPOSAL_TYPES.includes(initial.type) ? initial.type : "other";
      reset({ type: t, title: "", description: "", amount: "", deadline: "", openNow: true });
      const d = emptyDraft();
      if (initial?.field) d.fields = [initial.field];
      if (initial?.member) d.membership_id = initial.member;
      setDraft(d);
    }
  }, [open, revising, initial?.type, initial?.field, initial?.member, reset]);

  const busy = create.isPending || openIt.isPending || revise.isPending;

  const submit = handleSubmit(async (v) => {
    setPayloadError(undefined);
    const p: Record<string, unknown> = { title: v.title.trim(), description: v.description.trim() };
    if (AMOUNT_TYPES.includes(v.type)) {
      const paise = toPaise(v.amount);
      if (!Number.isFinite(paise)) return;
      p.amount_paise = paise;
    }
    if (["policy", "team", "ownership", "capital"].includes(v.type)) {
      const built = buildPayload(v.type, draft, gov);
      if ("error" in built) {
        setPayloadError(built.error);
        return;
      }
      p.payload = built.payload;
    }
    try {
      if (revising) {
        const id = await revise.mutateAsync({ p_proposal: revising.id, p });
        onDone(id);
        return;
      }
      p.type = v.type;
      p.deadline = deadlineFromDate(v.deadline);
      const id = await create.mutateAsync({ p });
      if (v.openNow) {
        try {
          await openIt.mutateAsync({ p_proposal: id });
        } catch {
          /* saved as a draft; the toast explains why it couldn't open */
        }
      }
      onDone(id);
    } catch {
      /* toast already shown */
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      wide
      title={revising ? `Revise ${revising.ref}` : "New proposal"}
      description={
        revising
          ? "This withdraws the current version (if voting is open) and creates a new draft version. All votes reset: founders vote again on the new version."
          : "Founders vote with one equal vote each. Missing votes never count as approval."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="proposal-form" loading={busy}>
            {revising ? "Create new version" : watch("openNow") ? "Create and open voting" : "Save as draft"}
          </Button>
        </>
      }
    >
      <form id="proposal-form" onSubmit={submit} className="space-y-4" noValidate>
        {revising ? (
          <p className="text-sm">
            <span className="text-muted">Type:</span> {TYPE_LABEL[revising.type]}
          </p>
        ) : (
          <SelectField label="Type" hint={TYPE_HINT[type]} {...register("type")}>
            {PROPOSAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </SelectField>
        )}
        <TextField label="Title" placeholder="e.g. Set the spending approval limit" {...register("title", { validate: (s) => s.trim().length > 0 || "Give it a short title." })} error={formState.errors.title?.message} />
        <TextareaField label="Description" optional placeholder="Why, and anything founders should know before voting" {...register("description")} />
        {AMOUNT_TYPES.includes(type) && (
          <MoneyField
            label="Amount"
            hint="The most this approval covers."
            {...register("amount", { validate: (s) => Number.isFinite(toPaise(s)) || "Enter an amount in rupees." })}
            error={formState.errors.amount?.message}
          />
        )}
        {!revising && (
          <TextField
            label="Voting deadline"
            optional
            type="date"
            min={todayIST()}
            hint={gov.settings ? `Leave empty to use the default: ${gov.settings.default_vote_days} days after voting opens.` : undefined}
            className="max-w-[16rem]"
            {...register("deadline", { validate: (s) => !s || s >= todayIST() || "Pick today or a later date." })}
            error={formState.errors.deadline?.message}
          />
        )}
        <PayloadBuilder type={type} value={draft} onChange={setDraft} settings={gov.settings} founders={gov.founders} members={gov.members} error={payloadError} />
        <p className="rounded-lg bg-ivory/70 px-3 py-2.5 text-[13px] text-muted">{ruleSentence(type, gov)}</p>
        {!revising && <Checkbox label="Open voting straight away" hint="Untick to keep it as a draft you can review first." {...register("openNow")} />}
      </form>
    </Sheet>
  );
}
