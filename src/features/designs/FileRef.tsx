import { useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { useList } from "@/lib/queries";
import { openFile } from "@/lib/data/files";
import { errorMessage } from "@/lib/errors";
import { useToast } from "@/components/ui/toast";
import { isUrl, vaultId } from "./designs";

interface FileRow {
  id: string;
  storage_path: string;
  file_name: string;
}

/** Vault file rows for a set of `vault:<id>` refs (one query for the whole page). */
export function useVaultFiles(refs: string[]) {
  const ids = [...new Set(refs.map(vaultId).filter((x): x is string => Boolean(x)))];
  const q = useList<FileRow>("v_files", { filters: [["id", "in", ids]], columns: "id,storage_path,file_name" }, { enabled: ids.length > 0 });
  return new Map((q.data ?? []).map((f) => [f.id, f]));
}

/** Shows an artwork/mockup reference: a vault file (opens via a short-lived link), a web link, or plain text. */
export function FileRef({ value, files }: { value: string; files: Map<string, FileRow> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const v = value.trim();
  if (!v) return <span className="text-muted">None</span>;
  const id = vaultId(v);
  if (id) {
    const f = files.get(id);
    if (!f) return <span className="text-muted">Vault file (loading or not found)</span>;
    return (
      <button
        type="button"
        disabled={busy}
        className="inline-flex max-w-full items-center gap-1.5 text-left underline hover:text-ink disabled:opacity-60"
        onClick={async () => {
          setBusy(true);
          try {
            await openFile(f.storage_path, f.file_name);
          } catch (e) {
            toast.show({ tone: "bad", text: errorMessage(e) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <FileText className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{f.file_name}</span>
        <span className="sr-only">(opens the vault file)</span>
      </button>
    );
  }
  if (isUrl(v)) {
    return (
      <a href={v} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 underline hover:text-ink">
        <span className="truncate">{v.replace(/^https?:\/\//, "")}</span>
        <ExternalLink className="size-3.5 shrink-0" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return <span className="break-words">{v}</span>;
}
