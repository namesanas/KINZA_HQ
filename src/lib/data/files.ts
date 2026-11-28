/**
 * Private document storage.
 *  • supabase: private bucket "vault"; downloads use short-lived signed URLs.
 *  • sandbox: the bytes stay in this browser's IndexedDB.
 * Metadata is always registered through the `register_file` command, which
 * validates type, size and folder.
 */
import { DATA_MODE } from "./backend";
import { DbError } from "./local-db";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export const ALLOWED_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG image",
  "image/jpeg": "JPEG image",
  "image/webp": "WebP image",
  "image/heic": "HEIC photo",
  "text/plain": "Text",
  "text/csv": "CSV",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "application/msword": "Word (old)",
  "application/vnd.ms-excel": "Excel (old)",
  "application/postscript": "Illustrator / EPS",
  "image/vnd.adobe.photoshop": "Photoshop",
  "application/zip": "ZIP",
};

/** Browsers don't always know design-file types; infer from the extension. */
export function mimeFor(file: File): string {
  if (file.type && ALLOWED_TYPES[file.type]) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = { ai: "application/postscript", eps: "application/postscript", psd: "image/vnd.adobe.photoshop", heic: "image/heic", csv: "text/csv", txt: "text/plain", zip: "application/zip" };
  return (ext && map[ext]) || file.type || "application/octet-stream";
}

export function checkFile(file: File): string | null {
  if (!ALLOWED_TYPES[mimeFor(file)]) return "That file type isn't allowed. Upload PDF, images, Office documents, CSV/text, AI/PSD or ZIP.";
  if (file.size > MAX_FILE_BYTES) return "Files can be up to 25 MB. Link large videos from shared storage instead.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

export function storagePath(businessId: string, fileName: string) {
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-80);
  return `${businessId}/${crypto.randomUUID()}-${safe}`;
}

// ── sandbox IndexedDB blob store ────────────────────────────────────────────
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("kinza-hq-sandbox-files", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blobs");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key: string, blob: Blob) {
  const db = await idb();
  await new Promise<void>((res, rej) => {
    const tx = db.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put(blob, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbGet(key: string): Promise<Blob | undefined> {
  const db = await idb();
  return new Promise((res, rej) => {
    const r = db.transaction("blobs").objectStore("blobs").get(key);
    r.onsuccess = () => res(r.result as Blob | undefined);
    r.onerror = () => rej(r.error);
  });
}

/** Uploads bytes. Never overwrites (each upload gets a new random path). */
export async function uploadBytes(path: string, file: File) {
  if (DATA_MODE === "sandbox") return idbPut(path, file);
  if (!navigator.onLine) throw new DbError("offline", "You're offline. Nothing was uploaded.");
  const { supabase } = await import("./supabase-backend");
  const { error } = await supabase().storage.from("vault").upload(path, file, { contentType: mimeFor(file), upsert: false });
  if (error) throw new DbError("upload_failed", error.message);
}

/** A short-lived link to open/download a stored file (60 seconds on Supabase). */
export async function fileUrl(path: string, downloadName?: string): Promise<string> {
  if (DATA_MODE === "sandbox") {
    const blob = await idbGet(path);
    if (!blob) throw new DbError("not_found", "This sample file's bytes aren't in this browser.");
    return URL.createObjectURL(blob);
  }
  const { supabase } = await import("./supabase-backend");
  const { data, error } = await supabase().storage.from("vault").createSignedUrl(path, 60, downloadName ? { download: downloadName } : undefined);
  if (error || !data) throw new DbError("not_found", error?.message ?? "File not found.");
  return data.signedUrl;
}

/** Opens a file in a new tab without rendering it inside the app (no unsafe inline rendering). */
export async function openFile(path: string, downloadName?: string) {
  if (DATA_MODE !== "sandbox") {
    // Open the tab synchronously (inside the click) so Safari/iOS doesn't block it as a popup,
    // then point it at the signed URL once it arrives.
    const tab = window.open("", "_blank");
    if (tab) {
      tab.opener = null;
      try {
        tab.location.href = await fileUrl(path, downloadName);
      } catch (e) {
        tab.close();
        throw e;
      }
      return;
    }
  }
  const url = await fileUrl(path, downloadName);
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  if (DATA_MODE === "sandbox" && downloadName) a.download = downloadName;
  a.click();
}
