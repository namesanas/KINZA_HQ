import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { Button, TextField } from "@/components/ui/ui";
import { DATA_MODE } from "@/lib/data/backend";
import { errorMessage } from "@/lib/errors";
import { checkNewPassword } from "@/lib/password";
import { Wordmark } from "../AppShell";

export default function ResetPasswordPage() {
  const nav = useNavigate();
  // "checking" while the recovery session is read from the link
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">(DATA_MODE === "sandbox" ? "invalid" : "checking");
  const [linkError, setLinkError] = useState<string>(DATA_MODE === "sandbox" ? "The practice sandbox has no passwords to reset." : "");
  const [err, setErr] = useState<string>();
  const { register, handleSubmit, formState } = useForm<{ password: string; confirm: string }>();

  useEffect(() => {
    if (DATA_MODE === "sandbox") return;
    let alive = true;
    void import("@/lib/data/supabase-backend")
      .then((m) => m.prepareRecovery())
      .then((problem) => {
        if (!alive) return;
        if (problem) {
          setLinkError(problem);
          setState("invalid");
        } else setState("ready");
      })
      .catch((e) => {
        if (!alive) return;
        setLinkError(errorMessage(e));
        setState("invalid");
      });
    return () => {
      alive = false;
    };
  }, []);

  const submit = handleSubmit(async ({ password, confirm }) => {
    setErr(undefined);
    const problem = checkNewPassword(password, confirm);
    if (problem) return setErr(problem);
    try {
      const m = await import("@/lib/data/supabase-backend");
      await m.updatePassword(password);
      setState("done");
      setTimeout(() => nav("/app", { replace: true }), 1500);
    } catch (e) {
      setErr(errorMessage(e));
    }
  });

  return (
    <div className="flex min-h-dvh items-center justify-center p-5">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-paper p-6">
        <Wordmark className="text-obsidian" />
        {state === "checking" && <p className="mt-4 text-sm text-muted">Checking your reset link…</p>}

        {state === "invalid" && (
          <>
            <h1 className="mt-4 text-lg font-semibold">Link not valid</h1>
            <p role="alert" className="mt-2 text-sm text-bad">{linkError}</p>
            <Link to="/login" className="mt-5 inline-block text-sm underline">
              Back to sign in
            </Link>
          </>
        )}

        {state === "done" && (
          <>
            <h1 className="mt-4 text-lg font-semibold">Password saved</h1>
            <p role="status" className="mt-2 text-sm text-good">Your new password is set. Taking you to HQ…</p>
          </>
        )}

        {state === "ready" && (
          <form onSubmit={submit} noValidate>
            <h1 className="mt-4 text-lg font-semibold">Choose a new password</h1>
            <div className="mt-4 flex flex-col gap-4">
              <TextField label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." {...register("password")} />
              <TextField label="Repeat password" type="password" autoComplete="new-password" {...register("confirm")} />
              {err && <p role="alert" className="text-sm text-bad">{err}</p>}
              <Button type="submit" variant="primary" loading={formState.isSubmitting}>
                Save password
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
