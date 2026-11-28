import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { Button, TextField } from "@/components/ui/ui";
import { errorMessage } from "@/lib/errors";
import { Wordmark } from "../AppShell";

export default function ResetPasswordPage() {
  const nav = useNavigate();
  const [err, setErr] = useState<string>();
  const { register, handleSubmit, formState } = useForm<{ password: string; confirm: string }>();
  const submit = handleSubmit(async ({ password, confirm }) => {
    if (password.length < 10) return setErr("Use at least 10 characters.");
    if (password !== confirm) return setErr("The passwords don't match.");
    try {
      const m = await import("@/lib/data/supabase-backend");
      await m.updatePassword(password);
      nav("/app", { replace: true });
    } catch (e) {
      setErr(errorMessage(e));
    }
  });
  return (
    <div className="flex min-h-dvh items-center justify-center p-5">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-paper p-6" noValidate>
        <Wordmark className="text-obsidian" />
        <h1 className="mt-4 text-lg font-semibold">Choose a new password</h1>
        <div className="mt-4 flex flex-col gap-4">
          <TextField label="New password" type="password" autoComplete="new-password" {...register("password")} />
          <TextField label="Repeat password" type="password" autoComplete="new-password" {...register("confirm")} />
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
          <Button type="submit" variant="primary" loading={formState.isSubmitting}>
            Save password
          </Button>
        </div>
      </form>
    </div>
  );
}
