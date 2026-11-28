import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/session";
import { checkFile, mimeFor, storagePath, uploadBytes } from "@/lib/data/files";
import { errorMessage } from "@/lib/errors";
import { useToast } from "@/components/ui/toast";

export type UploadMeta = {
  title?: string;
  category: "agreement" | "invoice" | "receipt" | "quote" | "brand" | "artwork" | "minutes" | "policy" | "template" | "photo" | "other";
  linked_type?: string;
  linked_id?: string;
  notes?: string;
  /** add as a new version of an existing document */
  group_id?: string;
};

/**
 * Upload a file to the private vault and register it. Usable from any screen
 * (e.g. attach a receipt to an expense, artwork to a design version).
 * Returns the new file id.
 */
export function useUpload() {
  const { backend, businessId } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function upload(file: File, meta: UploadMeta): Promise<string | null> {
    const problem = checkFile(file);
    if (problem) {
      toast.show({ tone: "bad", text: problem });
      return null;
    }
    setBusy(true);
    try {
      const path = storagePath(businessId, file.name);
      await uploadBytes(path, file);
      const id = await backend!.rpc<string>("register_file", {
        p_business: businessId,
        p: { storage_path: path, file_name: file.name, mime_type: mimeFor(file), size_bytes: file.size, title: meta.title || file.name, ...meta },
      });
      await qc.invalidateQueries();
      toast.show({ tone: "good", text: `Uploaded ${file.name}` });
      return id;
    } catch (e) {
      toast.show({ tone: "bad", text: errorMessage(e) });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { upload, busy };
}
