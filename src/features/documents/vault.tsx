/**
 * Document-vault building blocks shared by the vault screen and the screens
 * that attach files to their records (expenses, supplier bills, meetings).
 * Files are never rendered inside the app: they open in a new tab or download.
 */
import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Paperclip, Upload } from "lucide-react";
import { useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { ALLOWED_TYPES, MAX_FILE_BYTES, checkFile, mimeFor, openFile } from "@/lib/data/files";
import { errorMessage } from "@/lib/errors";
import { date, relative } from "@/lib/format";
import { Button, ErrorState, LoadingRows, cx } from "@/components/ui/ui";
import { useToast } from "@/components/ui/toast";
import { useUpload, type UploadMeta } from "./useUpload";

export type Category = UploadMeta["category"];

export interface VaultFile {
  id: string;
  group_id: string;
  version_no: number;
  title: string;
  category: Category;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  linked_type: string | null;
  linked_id: string | null;
  notes: string;
  archived: boolean;
  uploaded_by: string | null;
  uploaded_by_name: string;
  created_at: string;
  is_latest: boolean;
  version_count: number;
}

export const CATEGORIES: { value: Category; label: string; one: string }[] = [
  { value: "agreement", label: "Agreements", one: "Agreement" },
  { value: "invoice", label: "Invoices", one: "Invoice" },
  { value: "receipt", label: "Receipts", one: "Receipt" },
  { value: "quote", label: "Quotes", one: "Quote" },
  { value: "brand", label: "Brand", one: "Brand" },
  { value: "artwork", label: "Artwork", one: "Artwork" },
  { value: "minutes", label: "Minutes", one: "Minutes" },
  { value: "policy", label: "Policies", one: "Policy" },
  { value: "template", label: "Templates", one: "Template" },
  { value: "photo", label: "Photos", one: "Photo" },
  { value: "other", label: "Other", one: "Other" },
];
export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.value === c)?.one ?? c;

/** Record types a document can be linked to: where to read them, how to name them, where they live. */
export const LINK_TYPES: Record<string, { label: string; view: string; order: string; name: (r: any) => string; href: (id: string) => string }> = {
  order: { label: "Order", view: "v_orders", order: "created_at", name: (r) => `${r.ref}${r.customer_name ? ` · ${r.customer_name}` : ""}`, href: (id) => `/app/orders/${id}` },
  expense: { label: "Expense", view: "v_expenses", order: "created_at", name: (r) => `${r.ref} · ${r.description}`, href: (id) => `/app/finance/expenses?id=${id}` },
  supplier_bill: { label: "Supplier bill", view: "v_supplier_bills", order: "created_at", name: (r) => `${r.ref} · ${r.supplier_name}`, href: (id) => `/app/purchases?tab=bills&files=${id}` },
  purchase_order: { label: "Purchase order", view: "v_purchase_orders", order: "created_at", name: (r) => `${r.ref} · ${r.supplier_name}`, href: (id) => `/app/purchases/${id}` },
  design: { label: "Design", view: "v_designs", order: "created_at", name: (r) => `${r.code} · ${r.title}`, href: (id) => `/app/designs/${id}` },
  meeting: { label: "Meeting", view: "meetings", order: "meeting_date", name: (r) => `${r.title} · ${date(r.meeting_date)}`, href: (id) => `/app/meetings/${id}` },
  product: { label: "Product", view: "products", order: "created_at", name: (r) => r.title, href: (id) => `/app/products/${id}` },
};

export function fileSize(bytes: number) {
  const b = Number(bytes);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
export const typeLabel = (mime: string) => ALLOWED_TYPES[mime] ?? mime;

const EXTENSIONS = ".pdf,.png,.jpg,.jpeg,.webp,.heic,.txt,.csv,.docx,.xlsx,.pptx,.doc,.xls,.ai,.eps,.psd,.zip";
/** `accept` for file inputs: the allowed types plus extensions browsers don't map (AI, PSD, HEIC). On phones this offers the camera too. */
export const ACCEPT = `${Object.keys(ALLOWED_TYPES).join(",")},${EXTENSIONS}`;
export const ALLOWED_SUMMARY = `PDF, PNG/JPEG/WebP/HEIC images, Word, Excel, PowerPoint, CSV or text, Illustrator/EPS, Photoshop and ZIP. Up to ${MAX_FILE_BYTES / 1024 / 1024} MB each.`;

/** Same check the database runs, with a clearer word on SVG/HTML (refused because they can carry scripts). */
export function fileProblem(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["svg", "svgz", "html", "htm", "xhtml"].includes(ext) || /svg|html/.test(file.type))
    return `${file.name} can't be uploaded: SVG and HTML files are refused because they can carry scripts. Export it as PDF or PNG instead.`;
  const p = checkFile(file);
  return p ? `${file.name} can't be uploaded. ${p}` : null;
}

/** Opens a stored file in a new tab (or downloads it). Errors become a toast. */
export function useOpenFile() {
  const toast = useToast();
  return async (f: Pick<VaultFile, "storage_path" | "file_name">) => {
    try {
      await openFile(f.storage_path, f.file_name);
    } catch (e) {
      toast.show({ tone: "bad", text: errorMessage(e) });
    }
  };
}

/**
 * Drag-and-drop zone that is also a button (opens the file picker), plus a
 * labelled file input. Validates on selection and shows the problem inline.
 */
export function FilePicker({ file, onChange, label = "File", compact }: { file: File | null; onChange: (f: File | null) => void; label?: string; compact?: boolean }) {
  const inputId = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const take = (f: File | undefined | null) => {
    if (!f) return;
    const p = fileProblem(f);
    setProblem(p);
    onChange(p ? null : f);
    if (input.current) input.current.value = "";
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input id={inputId} ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-describedby={hintId} onChange={(e) => take(e.target.files?.[0])} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        aria-describedby={hintId}
        className={cx(
          "flex w-full items-center gap-3 rounded-lg border border-dashed px-4 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/30",
          compact ? "min-h-[52px] py-2" : "min-h-[88px] py-4",
          over ? "border-ink bg-ivory" : problem ? "border-bad" : "border-line-strong hover:border-ink",
        )}
      >
        <Upload className="size-5 shrink-0 text-muted" aria-hidden />
        {file ? (
          <span className="min-w-0">
            <span className="block truncate font-medium">{file.name}</span>
            <span className="block text-[13px] text-muted">
              {typeLabel(mimeFor(file))} · {fileSize(file.size)} · tap to choose a different file
            </span>
          </span>
        ) : (
          <span>
            <span className="font-medium">Choose a file</span>
            <span className="text-muted"> or drop it here</span>
            {!compact && <span className="block text-[13px] text-muted">On a phone you can take a photo.</span>}
          </span>
        )}
      </button>
      <p id={hintId} className="text-[13px] text-muted">
        {ALLOWED_SUMMARY}
      </p>
      {problem && (
        <p className="text-[13px] text-bad" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The name of a linked record, as a link to it. */
export function LinkedRecord({ type, id }: { type: string | null; id: string | null }) {
  const def = type ? LINK_TYPES[type] : undefined;
  const q = useList<any>(def?.view ?? "meetings", { filters: [["id", "eq", id ?? ""]], limit: 1 }, { enabled: Boolean(def && id) });
  if (!type || !id) return <span className="text-subtle">Not linked</span>;
  if (!def) return <span>{type} · {id}</span>;
  const row = q.data?.[0];
  return (
    <Link to={def.href(id)} className="text-info underline">
      {def.label}: {q.isLoading ? "loading…" : row ? def.name(row) : "record not found"}
    </Link>
  );
}

/**
 * Files attached to a record, newest version of each document, each with an
 * Open action. Optionally lets the founder attach another file.
 */
export function LinkedFiles({ linkedType, linkedId, category, attachLabel = "Attach a file", titleFor, heading, emptyText = "No files attached yet." }: {
  linkedType: string;
  linkedId: string;
  category: Category;
  attachLabel?: string;
  titleFor?: (f: File) => string;
  heading?: ReactNode;
  emptyText?: string;
}) {
  const { can } = useSession();
  const q = useList<VaultFile>("v_files", { filters: [["linked_type", "eq", linkedType], ["linked_id", "eq", linkedId]], order: [{ column: "created_at", ascending: false }] });
  const { upload, busy } = useUpload();
  const open = useOpenFile();
  const [file, setFile] = useState<File | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = (q.data ?? []).filter((f) => f.is_latest && !f.archived);
  const canAttach = can("operations");

  const send = async () => {
    if (!file) return;
    const id = await upload(file, { category, title: titleFor ? titleFor(file) : file.name, linked_type: linkedType, linked_id: linkedId });
    if (id) {
      setFile(null);
      setAdding(false);
    }
  };

  return (
    <section className="space-y-3">
      {heading}
      {q.isLoading ? (
        <LoadingRows rows={1} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : rows.length ? (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {rows.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2">
              <Paperclip className="size-4 shrink-0 text-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <Link to={`/app/documents?id=${f.id}`} className="block truncate text-sm font-medium hover:underline">
                  {f.title}
                </Link>
                <span className="block truncate text-[12px] text-muted">
                  {f.file_name} · {fileSize(f.size_bytes)}
                  {f.version_count > 1 ? ` · v${f.version_no}` : ""} · {f.uploaded_by_name} {relative(f.created_at)}
                </span>
              </div>
              <Button size="sm" variant="secondary" icon={<ExternalLink className="size-4" aria-hidden />} onClick={() => void open(f)} aria-label={`Open ${f.title}`}>
                Open
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{emptyText}</p>
      )}
      {canAttach ? (
        adding ? (
          <div className="space-y-3 rounded-lg border border-line bg-ivory/50 p-3">
            <FilePicker file={file} onChange={setFile} label={attachLabel} compact />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAdding(false);
                  setFile(null);
                }}
              >
                Cancel
              </Button>
              <Button size="sm" variant="primary" disabled={!file} loading={busy} onClick={() => void send()}>
                Upload
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" icon={<Paperclip className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {attachLabel}
          </Button>
        )
      ) : (
        <p className="text-[13px] text-muted">Only founders with the operations permission can attach files.</p>
      )}
    </section>
  );
}

export const PRIVACY_NOTE = "Files are private to the four founders. Open links are made fresh each time and expire after a minute, so they can't be forwarded.";
