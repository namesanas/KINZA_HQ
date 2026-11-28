import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useSession } from "@/lib/session";
import { DATA_MODE, supabaseConfigured } from "@/lib/data/backend";
import { Button, TextField } from "@/components/ui/ui";
import { errorMessage } from "@/lib/errors";
import { Wordmark } from "../AppShell";

export default function LoginPage() {
  const s = useSession();
  if (s.status === "ready") return <Navigate to="/app" replace />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ivory p-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <Wordmark className="text-xl text-obsidian" />
          <p className="mt-2 text-sm text-muted">Private workspace for the KINZA NOIR founders</p>
        </div>
        <div className="rounded-2xl border border-line bg-paper p-6">{DATA_MODE === "sandbox" ? <SandboxLogin /> : supabaseConfigured() ? <SupabaseLogin /> : <NotConfigured />}</div>
      </div>
    </div>
  );
}

function SandboxLogin() {
  const [users, setUsers] = useState<{ id: string; name: string; role: string }[] | null>(null);
  if (!users) {
    void import("@/lib/data/sandbox-backend").then((m) => setUsers(m.SANDBOX_USERS));
    return <p className="text-sm text-muted">Loading…</p>;
  }
  return (
    <div>
      <h1 className="text-lg font-semibold">Sandbox sign-in</h1>
      <p className="mt-1 text-sm text-muted">Practice database in this browser with sample data. Choose who to act as.</p>
      <div className="mt-5 flex flex-col gap-2">
        {users.map((u) => (
          <button
            key={u.id}
            onClick={() => void import("@/lib/data/sandbox-backend").then((m) => m.sandboxSignIn(u.id))}
            className="rounded-xl border border-line-strong px-4 py-3 text-left hover:border-ink"
          >
            <span className="block font-medium">{u.name}</span>
            <span className="block text-[13px] text-muted">{u.role}</span>
          </button>
        ))}
      </div>
      <button className="mt-5 text-[13px] text-muted underline" onClick={() => void import("@/lib/data/sandbox-backend").then((m) => m.resetSandbox())}>
        Reset sandbox data
      </button>
    </div>
  );
}

function SupabaseLogin() {
  const [mode, setMode] = useState<"password" | "link" | "reset">("password");
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const { register, handleSubmit, formState } = useForm<{ email: string; password: string }>();

  const submit = handleSubmit(async ({ email, password }) => {
    setMsg(null);
    const m = await import("@/lib/data/supabase-backend");
    try {
      if (mode === "password") await m.signInWithPassword(email.trim(), password);
      else if (mode === "link") {
        await m.sendMagicLink(email.trim());
        setMsg({ tone: "good", text: "Check your email for a sign-in link." });
      } else {
        await m.sendPasswordReset(email.trim());
        setMsg({ tone: "good", text: "If that email has an account, a reset link is on its way." });
      }
    } catch (e) {
      setMsg({ tone: "bad", text: errorMessage(e) });
    }
  });

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <h1 className="text-lg font-semibold">{mode === "reset" ? "Reset password" : "Sign in"}</h1>
      <TextField label="Email" type="email" autoComplete="email" required {...register("email", { required: true })} />
      {mode === "password" && <TextField label="Password" type="password" autoComplete="current-password" required {...register("password", { required: true })} />}
      {msg && (
        <p role={msg.tone === "bad" ? "alert" : "status"} className={msg.tone === "bad" ? "text-sm text-bad" : "text-sm text-good"}>
          {msg.text}
        </p>
      )}
      <Button type="submit" variant="primary" loading={formState.isSubmitting}>
        {mode === "password" ? "Sign in" : mode === "link" ? "Email me a sign-in link" : "Send reset link"}
      </Button>
      <div className="flex justify-between text-[13px] text-muted">
        <button type="button" className="underline" onClick={() => setMode(mode === "link" ? "password" : "link")}>
          {mode === "link" ? "Use password" : "Email me a link instead"}
        </button>
        <button type="button" className="underline" onClick={() => setMode(mode === "reset" ? "password" : "reset")}>
          {mode === "reset" ? "Back to sign in" : "Forgot password?"}
        </button>
      </div>
      <p className="text-[12px] text-subtle">Invitation only. There is no public sign-up.</p>
    </form>
  );
}

function NotConfigured() {
  return (
    <div>
      <h1 className="text-lg font-semibold">Not connected yet</h1>
      <p className="mt-2 text-sm text-muted">
        Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code> (see README → Setup), or run{" "}
        <code>npm run dev:sandbox</code> to try HQ with sample data.
      </p>
    </div>
  );
}
