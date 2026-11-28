import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Archive, ArchiveRestore, ExternalLink, Pencil, Upload } from "lucide-react";
import { useCommand, useList } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { date, dateTime } from "@/lib/format";
import { Badge, Button, Card, Details, EmptyState, PageHeader, SearchInput, SelectField, Tabs, TextField, TextareaField } from "@/components/ui/ui";
import { Sheet } from "@/components/ui/sheet";
import { DataList, type Column } from "@/components/ui/data-list";
import { useToast } from "@/components/ui/toast";
import { useUpload } from "./useUpload";
import { CATEGORIES, FilePicker, LINK_TYPES, LinkedRecord, PRIVACY_NOTE, categoryLabel, fileSize, typeLabel, useOpenFile, type Category, type VaultFile } from "./vault";

const NO_OPS = "Only founders with the operations permission can upload or change documents.";

export default function DocumentsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const cat = params.get("cat") ?? "all";
  const search = params.get("q") ?? "";
  const showArchived = params.get("archived") === "1";
  const openId = params.get("id");
  const uploading = params.get("action") === "upload";
  const canEdit = can("operations");

  const setParam = (patch: Record<string, string | null>) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
        return next;
      },
      { replace: true },
    );

  const q = useList<VaultFile>("v_files", { order: [{ column: "created_at", ascending: false }] });
  const all = q.data ?? [];
  const latest = useMemo(() => all.filter((f) => f.is_latest && (showArchived || !f.archived)), [all, showArchived]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    latest.forEach((f) => (c[f.category] = (c[f.category] ?? 0) + 1));
    return c;
  }, [latest]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return latest.filter(
      (f) => (cat === "all" || f.category === cat) && (!s || [f.title, f.file_name, f.notes, f.uploaded_by_name].some((x) => x?.toLowerCase().includes(s))),
    );
  }, [latest, cat, search]);

  // `?id=` may name any version; show its whole document.
  const opened = openId ? all.find((f) => f.id === openId) : undefined;
  const versions = opened ? all.filter((f) => f.group_id === opened.group_id).sort((a, b) => b.version_no - a.version_no) : [];

  const columns: Column<VaultFile>[] = [
    {
      key: "title",
      header: "Document",
      primary: true,
      cell: (f) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {f.title}
          {f.archived && <Badge>Archived</Badge>}
        </span>
      ),
      csv: (f) => f.title,
    },
    { key: "cat", header: "Category", cell: (f) => categoryLabel(f.category), csv: (f) => f.category },
    { key: "ver", header: "Version", cell: (f) => (f.version_count > 1 ? `v${f.version_no} of ${f.version_count}` : "v1"), csv: (f) => f.version_no },
    { key: "file", header: "File", hideOnMobile: true, cell: (f) => `${f.file_name} · ${fileSize(f.size_bytes)}`, csv: (f) => f.file_name, className: "max-w-[16rem] truncate" },
    { key: "link", header: "Linked to", hideOnMobile: true, cell: (f) => (f.linked_type ? LINK_TYPES[f.linked_type]?.label ?? f.linked_type : "—"), csv: (f) => (f.linked_type ? `${f.linked_type}:${f.linked_id}` : "") },
    { key: "by", header: "Uploaded", cell: (f) => `${date(f.created_at)} · ${f.uploaded_by_name}`, csv: (f) => `${f.created_at} ${f.uploaded_by_name}`, className: "whitespace-nowrap" },
    { key: "size", header: "Size (bytes)", hideOnMobile: true, cell: () => null, csv: (f) => f.size_bytes, className: "hidden" },
    { key: "archived", header: "Archived", hideOnMobile: true, cell: () => null, csv: (f) => (f.archived ? "yes" : "no"), className: "hidden" },
  ];

  const hrefFor = (f: VaultFile) => {
    const p = new URLSearchParams(params);
    p.set("id", f.id);
    p.delete("action");
    return `/app/documents?${p.toString()}`;
  };

  const visibleCats = CATEGORIES.filter((c) => counts[c.value] || c.value === cat);

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle="Agreements, invoices, receipts, artwork and minutes in one private vault."
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Upload className="size-4" aria-hidden />} onClick={() => setParam({ action: "upload", id: null })}>
              Upload
            </Button>
          ) : undefined
        }
      />
      <p className="-mt-3 mb-4 text-[13px] text-muted">
        {PRIVACY_NOTE}
        {!canEdit && ` ${NO_OPS}`}
      </p>

      <Tabs
        value={cat}
        onChange={(v) => setParam({ cat: v === "all" ? null : v })}
        items={[{ value: "all", label: "All", count: q.data ? latest.length : undefined }, ...visibleCats.map((c) => ({ value: c.value as string, label: c.label, count: counts[c.value] ?? 0 }))]}
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <SearchInput value={search} onChange={(v) => setParam({ q: v })} placeholder="Search documents" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-[18px] accent-obsidian" checked={showArchived} onChange={(e) => setParam({ archived: e.target.checked ? "1" : null })} />
          Include archived
        </label>
      </div>

      <Card padded={false}>
        <DataList
          rows={rows}
          columns={columns}
          rowKey={(f) => f.id}
          href={hrefFor}
          isLoading={q.isLoading}
          error={q.error}
          retry={() => void q.refetch()}
          exportName="kinza-documents"
          empty={
            <EmptyState
              title={search || cat !== "all" ? "No documents match" : "No documents yet"}
              body={
                search || cat !== "all"
                  ? showArchived
                    ? "Try another category or search."
                    : "Try another category, or tick “Include archived”."
                  : "Upload agreements, supplier invoices, receipts, brand files and meeting minutes so everyone finds the same copy."
              }
              action={canEdit && !search && cat === "all" ? <Button onClick={() => setParam({ action: "upload" })}>Upload a document</Button> : undefined}
            />
          }
        />
      </Card>

      <UploadSheet open={uploading && canEdit} onClose={() => setParam({ action: null })} onUploaded={(id) => setParam({ action: null, id })} defaultCategory={cat !== "all" ? (cat as Category) : "other"} />
      <DocumentSheet
        open={Boolean(openId)}
        file={opened}
        versions={versions}
        loading={q.isLoading}
        canEdit={canEdit}
        onClose={() => setParam({ id: null })}
        onNewVersion={(id) => setParam({ id })}
      />
    </>
  );
}

// ── Link-to-record fields ───────────────────────────────────────────────────
function RecordSelect({ type, value, onChange }: { type: string; value: string; onChange: (v: string) => void }) {
  const def = LINK_TYPES[type];
  const q = useList<any>(def?.view ?? "meetings", { order: [{ column: def?.order ?? "created_at", ascending: false }], limit: 200 }, { enabled: Boolean(def) });
  if (!def) return null;
  return (
    <SelectField
      label={def.label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      hint={q.isLoading ? "Loading…" : q.error ? "Couldn't load the list." : q.data && !q.data.length ? `No ${def.label.toLowerCase()}s yet.` : undefined}
    >
      <option value="">Choose…</option>
      {q.data?.map((r) => (
        <option key={r.id} value={r.id}>
          {def.name(r)}
        </option>
      ))}
    </SelectField>
  );
}

function LinkFields({ type, id, onType, onId }: { type: string; id: string; onType: (v: string) => void; onId: (v: string) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        label="Link to a record"
        optional
        value={type}
        onChange={(e) => {
          onType(e.target.value);
          onId("");
        }}
      >
        <option value="">Not linked</option>
        {Object.entries(LINK_TYPES).map(([k, d]) => (
          <option key={k} value={k}>
            {d.label}
          </option>
        ))}
      </SelectField>
      {type && <RecordSelect type={type} value={id} onChange={onId} />}
    </div>
  );
}

// ── Upload ──────────────────────────────────────────────────────────────────
type UploadForm = { title: string; category: Category; notes: string };

function UploadSheet({ open, onClose, onUploaded, defaultCategory }: { open: boolean; onClose: () => void; onUploaded: (id: string) => void; defaultCategory: Category }) {
  const { upload, busy } = useUpload();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [linkType, setLinkType] = useState("");
  const [linkId, setLinkId] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const { register, handleSubmit, reset, setValue, getValues } = useForm<UploadForm>();

  useEffect(() => {
    if (!open) return;
    reset({ title: "", category: defaultCategory, notes: "" });
    setFile(null);
    setFileError(null);
    setLinkType("");
    setLinkId("");
    setLinkError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (f: File | null) => {
    setFile(f);
    if (f) setFileError(null);
    if (f && !getValues("title").trim()) setValue("title", f.name.replace(/\.[^.]+$/, ""));
  };

  const submit = handleSubmit(async (v) => {
    if (!file) return setFileError("Choose a file to upload.");
    if (linkType && !linkId) return setLinkError("Choose the record, or set the link to “Not linked”.");
    const id = await upload(file, { title: v.title.trim() || file.name, category: v.category, notes: v.notes.trim(), linked_type: linkType || undefined, linked_id: linkId || undefined });
    if (id) onUploaded(id);
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Upload a document"
      description="Stored privately for the four founders. Nothing is ever deleted; old files can be archived."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="upload-form" loading={busy}>
            Upload
          </Button>
        </>
      }
    >
      <form id="upload-form" onSubmit={submit} className="space-y-4" noValidate>
        <FilePicker file={file} onChange={pick} />
        {fileError && (
          <p className="-mt-2 text-[13px] text-bad" role="alert">
            {fileError}
          </p>
        )}
        <TextField label="Title" hint="Defaults to the file name." {...register("title")} />
        <SelectField label="Category" {...register("category")}>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.one}
            </option>
          ))}
        </SelectField>
        <TextareaField label="Notes" optional {...register("notes")} />
        <LinkFields
          type={linkType}
          id={linkId}
          onType={(t) => {
            setLinkType(t);
            setLinkError(null);
          }}
          onId={(i) => {
            setLinkId(i);
            setLinkError(null);
          }}
        />
        {linkError && (
          <p className="-mt-2 text-[13px] text-bad" role="alert">
            {linkError}
          </p>
        )}
      </form>
    </Sheet>
  );
}

// ── Document detail ─────────────────────────────────────────────────────────
function DocumentSheet({ open, file, versions, loading, canEdit, onClose, onNewVersion }: {
  open: boolean;
  file?: VaultFile;
  versions: VaultFile[];
  loading: boolean;
  canEdit: boolean;
  onClose: () => void;
  onNewVersion: (id: string) => void;
}) {
  const [mode, setMode] = useState<null | "version" | "edit">(null);
  const openFile = useOpenFile();
  const current = versions[0]; // latest version holds the document's details
  useEffect(() => setMode(null), [open, file?.group_id]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      wide
      title={current?.title ?? (loading ? "Document" : "Document not found")}
      description={current ? `${categoryLabel(current.category)} · ${current.version_count > 1 ? `${current.version_count} versions` : "1 version"}` : undefined}
    >
      {!current ? (
        loading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : (
          <EmptyState title="That document could not be found" body="The link may be wrong." />
        )
      ) : (
        <div className="space-y-6">
          {current.archived && (
            <p className="rounded-lg bg-line/60 px-3 py-2 text-sm">
              <span className="font-medium">Archived.</span> It's hidden from the vault list but kept for the record. Files are never deleted.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<ExternalLink className="size-4" aria-hidden />} onClick={() => void openFile(current)}>
              Open latest
            </Button>
            {canEdit && (
              <>
                <Button icon={<Upload className="size-4" aria-hidden />} onClick={() => setMode(mode === "version" ? null : "version")} aria-expanded={mode === "version"}>
                  Upload new version
                </Button>
                <Button icon={<Pencil className="size-4" aria-hidden />} onClick={() => setMode(mode === "edit" ? null : "edit")} aria-expanded={mode === "edit"}>
                  Edit details
                </Button>
              </>
            )}
          </div>
          {!canEdit && <p className="text-[13px] text-muted">{NO_OPS}</p>}

          {mode === "version" && <NewVersionForm current={current} onDone={(id) => { setMode(null); onNewVersion(id); }} onCancel={() => setMode(null)} />}
          {mode === "edit" && <EditForm current={current} versions={versions} onDone={() => setMode(null)} onCancel={() => setMode(null)} />}

          <Details
            items={[
              ["File", `${current.file_name} · ${typeLabel(current.mime_type)} · ${fileSize(current.size_bytes)}`],
              ["Uploaded", `${dateTime(current.created_at)} by ${current.uploaded_by_name}`],
              ["Category", categoryLabel(current.category)],
              ["Linked to", <LinkedRecord type={current.linked_type} id={current.linked_id} />],
              ...(current.notes ? ([["Notes", <span className="whitespace-pre-wrap">{current.notes}</span>]] as [string, ReactNode][]) : []),
            ]}
          />

          <section aria-labelledby="versions-h">
            <h3 id="versions-h" className="mb-2 text-[15px] font-semibold">
              Versions
            </h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="w-9 shrink-0 text-sm font-medium tabular">v{v.version_no}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      {v.file_name}
                      {v.is_latest && <span className="ml-2 text-[12px] text-good">Latest</span>}
                    </p>
                    <p className="truncate text-[12px] text-muted">
                      {fileSize(v.size_bytes)} · {v.uploaded_by_name} · {dateTime(v.created_at)}
                    </p>
                  </div>
                  <Button size="sm" icon={<ExternalLink className="size-4" aria-hidden />} onClick={() => void openFile(v)} aria-label={`Open version ${v.version_no}`}>
                    Open
                  </Button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">{PRIVACY_NOTE}</p>
          </section>

          {canEdit && <ArchiveControl current={current} versions={versions} />}
        </div>
      )}
    </Sheet>
  );
}

function NewVersionForm({ current, onDone, onCancel }: { current: VaultFile; onDone: (id: string) => void; onCancel: () => void }) {
  const { upload, busy } = useUpload();
  const [file, setFile] = useState<File | null>(null);
  const send = async () => {
    if (!file) return;
    // carry the document's details over so the new version keeps its place
    const id = await upload(file, {
      group_id: current.group_id,
      title: current.title,
      category: current.category,
      notes: current.notes,
      linked_type: current.linked_type ?? undefined,
      linked_id: current.linked_id ?? undefined,
    });
    if (id) onDone(id);
  };
  return (
    <div className="space-y-3 rounded-lg border border-line bg-ivory/50 p-4">
      <h3 className="text-sm font-semibold">Upload version {current.version_no + 1}</h3>
      <p className="text-[13px] text-muted">Earlier versions stay available below. The new file becomes the one everyone opens.</p>
      <FilePicker file={file} onChange={setFile} label="New file" compact />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!file} loading={busy} onClick={() => void send()}>
          Upload version {current.version_no + 1}
        </Button>
      </div>
    </div>
  );
}

/** Applies a details change to every version so the document reads the same whichever version is opened. */
function useGroupUpdate() {
  const cmd = useCommand<{ p_file: string; p: Record<string, unknown> }>("update_file");
  return {
    pending: cmd.isPending,
    run: async (versions: VaultFile[], p: Record<string, unknown>) => {
      for (const v of versions) await cmd.mutateAsync({ p_file: v.id, p });
    },
  };
}

function EditForm({ current, versions, onDone, onCancel }: { current: VaultFile; versions: VaultFile[]; onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const upd = useGroupUpdate();
  const [linkType, setLinkType] = useState(current.linked_type ?? "");
  const [linkId, setLinkId] = useState(current.linked_id ?? "");
  const [linkError, setLinkError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<UploadForm>({ defaultValues: { title: current.title, category: current.category, notes: current.notes } });
  const submit = handleSubmit(async (v) => {
    if (linkType && !linkId) return setLinkError("Choose the record, or set the link to “Not linked”.");
    try {
      await upd.run(versions, { title: v.title.trim(), category: v.category, notes: v.notes.trim(), linked_type: linkType, linked_id: linkType ? linkId : "" });
      toast.show({ tone: "good", text: "Document details saved" });
      onDone();
    } catch {
      /* toast shown */
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-line bg-ivory/50 p-4" noValidate>
      <h3 className="text-sm font-semibold">Edit details</h3>
      <TextField label="Title" {...register("title", { validate: (s) => s.trim().length > 0 || "Give the document a title." })} error={formState.errors.title?.message} />
      <SelectField label="Category" {...register("category")}>
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.one}
          </option>
        ))}
      </SelectField>
      <TextareaField label="Notes" optional {...register("notes")} />
      <LinkFields
        type={linkType}
        id={linkId}
        onType={(t) => {
          setLinkType(t);
          setLinkError(null);
        }}
        onId={(i) => {
          setLinkId(i);
          setLinkError(null);
        }}
      />
      {linkError && (
        <p className="-mt-2 text-[13px] text-bad" role="alert">
          {linkError}
        </p>
      )}
      <p className="text-[13px] text-muted">Changes apply to every version. The files themselves can't be changed; upload a new version instead.</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={upd.pending}>
          Save details
        </Button>
      </div>
    </form>
  );
}

function ArchiveControl({ current, versions }: { current: VaultFile; versions: VaultFile[] }) {
  const toast = useToast();
  const upd = useGroupUpdate();
  const archived = current.archived;
  const toggle = async () => {
    try {
      await upd.run(versions, { archived: !archived });
      toast.show({ tone: "good", text: archived ? "Document restored to the vault" : "Document archived" });
    } catch {
      /* toast shown */
    }
  };
  return (
    <section className="border-t border-line pt-4">
      <p className="mb-3 text-[13px] text-muted">
        {archived
          ? "Restoring puts it back in the vault list."
          : "Archiving hides it from the vault list. Files are never deleted: archived documents stay findable with “Include archived” and keep every version."}
      </p>
      <Button
        variant={archived ? "secondary" : "danger"}
        loading={upd.pending}
        icon={archived ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
        onClick={() => void toggle()}
      >
        {archived ? "Unarchive" : "Archive"}
      </Button>
    </section>
  );
}
