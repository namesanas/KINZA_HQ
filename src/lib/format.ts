/** Money is always integer paise in the app and the database. */
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function money(paise: number | string | null | undefined, opts: { whole?: boolean } = {}) {
  if (paise === null || paise === undefined || paise === "") return "—";
  const n = Number(paise) / 100;
  return opts.whole && Number.isInteger(n) ? inrWhole.format(n) : inr.format(n);
}

/** "1,199.50" → 119950 paise. Returns NaN for invalid input. */
export function toPaise(rupees: string | number): number {
  const s = String(rupees).replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const [r, p = ""] = s.split(".");
  return Number(r) * 100 + Number((p + "00").slice(0, 2));
}

export function rupeesInput(paise: number | null | undefined) {
  if (paise === null || paise === undefined) return "";
  return (Number(paise) / 100).toFixed(2).replace(/\.00$/, "");
}

const TZ = "Asia/Kolkata";
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function date(v: string | Date | null | undefined) {
  if (!v) return "—";
  return dateFmt.format(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00+05:30") : new Date(v));
}

export function dateTime(v: string | Date | null | undefined) {
  if (!v) return "—";
  return dateTimeFmt.format(new Date(v));
}

export function relative(v: string | Date | null | undefined) {
  if (!v) return "—";
  const diff = (Date.now() - new Date(v).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return date(v);
}

/** Today's date in India as YYYY-MM-DD. */
export function todayIST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export function isoDate(v: string | Date | null | undefined) {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(v));
}

export function label(s: string | null | undefined) {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function percent(bps: number) {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

/** Stable idempotency key for one submit attempt. */
export function newKey(prefix = "web") {
  return `${prefix}-${crypto.randomUUID()}`;
}
