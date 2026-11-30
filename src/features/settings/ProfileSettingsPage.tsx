import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { LogOut } from "lucide-react";
import { useSession } from "@/lib/session";
import { useCommand, useList, useOne } from "@/lib/queries";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/errors";
import { money, percent } from "@/lib/format";
import { Badge, Button, Card, Details, PageHeader, TextField } from "@/components/ui/ui";
import { capLabel, type Founder } from "@/features/proposals/model";
import { checkNewPassword } from "@/lib/password";
import { SettingsNav } from "./SettingsNav";

function ChangePasswordCard({ email }: { email: string }) {
  const toast = useToast();
  const [err, setErr] = useState<string>();
  const { register, handleSubmit, reset, formState } = useForm<{ current: string; password: string; confirm: string }>();

  const submit = handleSubmit(async ({ current, password, confirm }) => {
    setErr(undefined);
    if (!current) return setErr("Enter your current password.");
    const problem = checkNewPassword(password, confirm);
    if (problem) return setErr(problem);
    if (password === current) return setErr("That's your current password. Choose a different one.");
    try {
      const { changePassword } = await import("@/lib/data/supabase-backend");
      await changePassword(email, current, password);
      reset({ current: "", password: "", confirm: "" });
      toast.show({ tone: "good", text: "Password changed" });
    } catch (e) {
      setErr(errorMessage(e));
    }
  });

  return (
    <Card title="Change password">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {/* hidden username helps password managers save the new password against the right account */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <TextField label="Current password" type="password" autoComplete="current-password" {...register("current")} className="max-w-md" />
        <TextField label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." {...register("password")} className="max-w-md" />
        <TextField label="Repeat new password" type="password" autoComplete="new-password" {...register("confirm")} className="max-w-md" />
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        <div>
          <Button type="submit" variant="primary" loading={formState.isSubmitting}>
            Change password
          </Button>
        </div>
        <p className="text-[13px] text-muted">Forgot it? Sign out and use "Forgot password?" on the sign-in page.</p>
      </form>
    </Card>
  );
}

export default function ProfileSettingsPage() {
  const { membership, user, businessName, refresh, signOut, backend } = useSession();
  const toast = useToast();
  const profile = useList<{ user_id: string; display_name: string; email: string | null }>("profiles", { filters: [["user_id", "eq", user?.id ?? ""]], noBusiness: true }, { enabled: Boolean(user) });
  const founder = useOne<Founder>("founders", membership?.founder_id ?? undefined);
  // update_my_profile takes no business argument, so p_business is explicitly left out
  const save = useCommand<{ p_display_name: string; p_business: undefined }>("update_my_profile", { success: "Name saved" });
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const displayName = profile.data?.[0]?.display_name ?? membership?.display_name ?? "";
  const { register, handleSubmit, reset, formState } = useForm<{ name: string }>({ defaultValues: { name: displayName } });
  useEffect(() => reset({ name: displayName }), [displayName, reset]);

  const submit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync({ p_display_name: v.name.trim(), p_business: undefined });
      await refresh();
    } catch {
      /* toast shown */
    }
  });

  const signOutAll = async () => {
    setBusy("all");
    try {
      const { signOutEverywhere } = await import("@/lib/data/supabase-backend");
      await signOutEverywhere();
      await signOut();
    } catch (e) {
      toast.show({ tone: "bad", text: errorMessage(e) });
      setBusy(null);
    }
  };

  const f = founder.data;
  return (
    <>
      <PageHeader title="Settings" subtitle={businessName} />
      <SettingsNav />
      <div className="space-y-6">
        <Card title="Your profile">
          <form onSubmit={submit} className="space-y-4" noValidate>
            <TextField
              label="Display name"
              hint="Shown to other founders where your founder name isn't used."
              autoComplete="name"
              {...register("name", { validate: (s) => s.trim().length > 0 || "Your name can't be empty." })}
              error={formState.errors.name?.message}
              className="max-w-md"
            />
            <TextField label="Email" value={user?.email ?? membership?.email ?? ""} readOnly disabled hint="Your sign-in email. It can't be changed here." className="max-w-md" />
            <div>
              <Button type="submit" variant="primary" loading={save.isPending} disabled={!formState.isDirty}>
                Save name
              </Button>
            </div>
          </form>
        </Card>

        <Card title="Your founder record">
          {f ? (
            <Details
              items={[
                ["Name", f.full_name],
                ["Designation", f.designation],
                ["Ownership", percent(f.ownership_bps)],
                ["Committed capital", money(f.committed_capital_paise)],
                ["Status", f.status === "active" ? "Active" : "Departed"],
              ]}
            />
          ) : (
            <p className="text-sm text-muted">{membership?.founder_id ? "Loading…" : "Your login isn't linked to a founder record."}</p>
          )}
          <div className="mt-5">
            <p className="text-[13px] text-muted">Your permissions</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {membership?.capabilities.length ? membership.capabilities.map((c) => <Badge key={c}>{capLabel(c)}</Badge>) : <span className="text-sm text-muted">None</span>}
            </div>
            <p className="mt-3 text-[13px] text-muted">Founder records and permissions change only through founder proposals.</p>
          </div>
        </Card>

        {backend?.mode === "supabase" && <ChangePasswordCard email={user?.email ?? ""} />}

        <Card title="Sign out">
          <div className="flex flex-wrap gap-2">
            <Button
              icon={<LogOut className="size-4" aria-hidden />}
              loading={busy === "one"}
              onClick={async () => {
                setBusy("one");
                await signOut();
              }}
            >
              Sign out
            </Button>
            {backend?.mode === "supabase" && (
              <Button variant="danger" loading={busy === "all"} onClick={signOutAll}>
                Sign out of all devices
              </Button>
            )}
          </div>
          <p className="mt-3 text-[13px] text-muted">
            {backend?.mode === "supabase"
              ? "Signing out of all devices ends every session, including phones where HQ is installed."
              : "This is the practice sandbox. Signing out returns you to the sign-in page."}
          </p>
        </Card>
      </div>
    </>
  );
}
