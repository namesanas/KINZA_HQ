/**
 * KINZA HQ shared UI kit. Small, accessible, consistent. Feature screens
 * compose these; they don't restyle them.
 */
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, Inbox, AlertTriangle } from "lucide-react";
import { label as humanize } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// ── Buttons ────────────────────────────────────────────────────────────────
type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-obsidian text-ivory hover:bg-ink",
  secondary: "border border-line-strong bg-paper text-ink hover:border-ink",
  ghost: "text-ink hover:bg-line/60",
  danger: "border border-bad/40 bg-paper text-bad hover:bg-bad-bg",
};
const btnSizes = { sm: "h-9 px-3 text-sm", md: "h-11 px-4 text-sm", lg: "h-12 px-5" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: keyof typeof btnSizes;
  loading?: boolean;
  icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={cx(btnBase, btnVariants[variant], btnSizes[size], className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({ to, variant = "secondary", size = "md", icon, className, children }: { to: string; variant?: BtnVariant; size?: keyof typeof btnSizes; icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={cx(btnBase, btnVariants[variant], btnSizes[size], className)}>
      {icon}
      {children}
    </Link>
  );
}

// ── Form fields ────────────────────────────────────────────────────────────
const inputBase =
  "w-full rounded-lg border border-line-strong bg-paper px-3 text-[15px] text-ink placeholder:text-subtle focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 disabled:bg-line/40 aria-[invalid=true]:border-bad";

export function Field({ label, hint, error, children, className, htmlFor, optional }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string; htmlFor?: string; optional?: boolean }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-subtle">(optional)</span>}
      </label>
      {children}
      {hint && !error && <p className="text-[13px] text-muted">{hint}</p>}
      {error && (
        <p className="text-[13px] text-bad" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputBase, "h-11", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputBase, "min-h-[88px] py-2.5", className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx(/\bw-/.test(className ?? "") ? inputBase.replace("w-full ", "") : inputBase, "h-11 pr-8", className)} {...rest}>
      {children}
    </select>
  );
});

/** Labelled input in one go: <TextField label="Name" {...register("name")} error={…} /> */
export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; optional?: boolean; prefix?: string }>(
  function TextField({ label, hint, error, optional, prefix, id, className, ...rest }, ref) {
    const auto = useId();
    const fid = id ?? auto;
    return (
      <Field label={label} hint={hint} error={error} htmlFor={fid} optional={optional} className={className}>
        {prefix ? (
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span>
            <Input ref={ref} id={fid} aria-invalid={Boolean(error)} className="pl-7 tabular" {...rest} />
          </div>
        ) : (
          <Input ref={ref} id={fid} aria-invalid={Boolean(error)} {...rest} />
        )}
      </Field>
    );
  },
);

export const SelectField = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; error?: string; optional?: boolean }>(
  function SelectField({ label, hint, error, optional, id, className, children, ...rest }, ref) {
    const auto = useId();
    const fid = id ?? auto;
    return (
      <Field label={label} hint={hint} error={error} htmlFor={fid} optional={optional} className={className}>
        <Select ref={ref} id={fid} aria-invalid={Boolean(error)} {...rest}>
          {children}
        </Select>
      </Field>
    );
  },
);

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string; optional?: boolean }>(
  function TextareaField({ label, hint, error, optional, id, className, ...rest }, ref) {
    const auto = useId();
    const fid = id ?? auto;
    return (
      <Field label={label} hint={hint} error={error} htmlFor={fid} optional={optional} className={className}>
        <Textarea ref={ref} id={fid} aria-invalid={Boolean(error)} {...rest} />
      </Field>
    );
  },
);

/** Rupee amount input. Use with RHF: register("amount", { setValueAs: toPaise }) and validate with Number.isFinite. */
export const MoneyField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; optional?: boolean }>(
  function MoneyField(props, ref) {
    return <TextField ref={ref} prefix="₹" inputMode="decimal" autoComplete="off" placeholder="0.00" {...props} />;
  },
);

export function Checkbox({ label, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" className="mt-1 size-[18px] accent-obsidian" {...rest} />
      <label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </label>
    </div>
  );
}

// ── Layout pieces ──────────────────────────────────────────────────────────
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden /> Back
          </Link>
        )}
        <h1 className="truncate text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ title, actions, children, className, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx("rounded-[var(--radius-card)] border border-line bg-paper", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? "p-5" : undefined}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, to }: { label: string; value: ReactNode; hint?: string; to?: string }) {
  const body = (
    <>
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular">{value}</p>
      {hint && <p className="mt-1 text-[12px] text-subtle">{hint}</p>}
    </>
  );
  const cls = "block rounded-[var(--radius-card)] border border-line bg-paper p-4 transition-colors";
  return to ? (
    <Link to={to} className={cx(cls, "hover:border-line-strong")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Definition list for record details. */
export function Details({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-[13px] text-muted">{k}</dt>
          <dd className="mt-0.5 break-words text-[15px]">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

// ── Status ─────────────────────────────────────────────────────────────────
type Tone = "neutral" | "good" | "warn" | "bad" | "info" | "dark";
const toneCls: Record<Tone, string> = {
  neutral: "bg-line/70 text-ink",
  good: "bg-good-bg text-good",
  warn: "bg-warn-bg text-warn",
  bad: "bg-bad-bg text-bad",
  info: "bg-info-bg text-info",
  dark: "bg-obsidian text-ivory",
};
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap", toneCls[tone])}>{children}</span>;
}

const STATUS_TONE: Record<string, Tone> = {
  // generic
  draft: "neutral", open: "info", active: "good", archived: "neutral", cancelled: "neutral", closed: "neutral",
  // website orders
  new: "warn", converted: "good", dismissed: "neutral",
  // orders
  confirmed: "info", unallocated: "neutral", allocated: "info", awaiting_production: "warn", picking: "info", qc: "info",
  packed: "info", dispatched: "info", delivered: "good", failed_delivery: "bad", returned: "warn",
  unpaid: "warn", partial: "warn", paid: "good", refund_pending: "bad", partially_refunded: "warn", refunded: "neutral",
  // purchasing / finance
  awaiting_approval: "warn", approved: "good", ordered: "info", partially_received: "warn", received: "good",
  pending: "warn", posted: "good", rejected: "bad", reimbursed: "good", void: "neutral",
  // production
  materials_issued: "info", completed: "good",
  // proposals / tasks
  passed: "good", expired: "neutral", withdrawn: "neutral", in_progress: "info", blocked: "bad", review: "warn", done: "good",
  requested: "warn",
};
export function StatusBadge({ status, prefix }: { status: string | null | undefined; prefix?: string }) {
  if (!status) return null;
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"}>
      {prefix && <span className="mr-1 opacity-70">{prefix}</span>}
      {humanize(status)}
    </Badge>
  );
}

// ── States ─────────────────────────────────────────────────────────────────
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <Inbox className="size-8 text-subtle" aria-hidden />
      <p className="mt-3 font-medium">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error && typeof error === "object" && "detail" in error && (error as any).detail ? (error as any).detail : error instanceof Error ? error.message : "Could not load.";
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center" role="alert">
      <AlertTriangle className="size-7 text-bad" aria-hidden />
      <p className="mt-3 font-medium">Couldn't load this</p>
      <p className="mt-1 max-w-sm text-sm text-muted">{msg}</p>
      {retry && (
        <Button className="mt-4" size="sm" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton h-4", className)} aria-hidden />;
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

// ── Tabs (as links or buttons) ─────────────────────────────────────────────
export function Tabs<T extends string>({ items, value, onChange }: { items: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="-mx-1 mb-4 flex gap-1 overflow-x-auto pb-1">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx(
            "flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm transition-colors",
            value === it.value ? "bg-obsidian text-ivory" : "text-muted hover:bg-line/60 hover:text-ink",
          )}
        >
          {it.label}
          {it.count !== undefined && <span className={cx("tabular text-[12px]", value === it.value ? "text-ivory/70" : "text-subtle")}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = "Search" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-10 max-w-xs" />;
}
