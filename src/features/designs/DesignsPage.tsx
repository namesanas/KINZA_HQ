import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { date } from "@/lib/format";
import { DataList, type Column } from "@/components/ui/data-list";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRows, PageHeader, SearchInput, Tabs } from "@/components/ui/ui";
import { PermissionNote } from "@/features/inventory/form-bits";
import { DesignFormSheet } from "./design-sheets";
import { CLOSED, PIPELINE, RIGHTS_LABEL, RIGHTS_TONE, stageLabel, type Design } from "./designs";

type View = "board" | "list" | "closed";

function RightsBadge({ d }: { d: Design }) {
  return <Badge tone={RIGHTS_TONE[d.rights_status]}>{RIGHTS_LABEL[d.rights_status]}</Badge>;
}

function BoardCard({ d }: { d: Design }) {
  return (
    <li>
      <Link to={`/app/designs/${d.id}`} className="block rounded-lg border border-line bg-paper p-3 transition-colors hover:border-line-strong focus-visible:outline-2">
        <p className="text-[12px] font-medium tabular text-muted">{d.code}</p>
        <p className="mt-0.5 font-medium leading-snug break-words">{d.title}</p>
        <p className="mt-1 text-[13px] text-muted">{d.owner_name ?? "No owner"}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <RightsBadge d={d} />
          {d.approved_version ? <Badge tone="good">Approved v{d.approved_version}</Badge> : <Badge>No approved version</Badge>}
        </div>
        {d.proposed_launch && <p className="mt-2 text-[12px] text-muted">Launch {date(d.proposed_launch)}</p>}
      </Link>
    </li>
  );
}

const columns: Column<Design>[] = [
  { key: "code", header: "Code", cell: (d) => <span className="tabular">{d.code}</span>, csv: (d) => d.code },
  { key: "title", header: "Title", cell: (d) => d.title, primary: true },
  { key: "stage", header: "Stage", cell: (d) => stageLabel(d.stage), csv: (d) => stageLabel(d.stage) },
  { key: "owner", header: "Owner", cell: (d) => d.owner_name ?? "—", hideOnMobile: true },
  { key: "rights", header: "Rights", cell: (d) => <RightsBadge d={d} />, csv: (d) => RIGHTS_LABEL[d.rights_status] },
  { key: "approved", header: "Approved", cell: (d) => (d.approved_version ? `v${d.approved_version}` : "—"), csv: (d) => d.approved_version ?? "" },
  { key: "product", header: "Product", cell: (d) => d.product_title ?? "—", hideOnMobile: true },
  { key: "launch", header: "Proposed launch", cell: (d) => date(d.proposed_launch), csv: (d) => d.proposed_launch ?? "", hideOnMobile: true },
];

export default function DesignsPage() {
  const { can } = useSession();
  const canEdit = can("catalog.manage");
  const [params, setParams] = useSearchParams();
  const view = (["board", "list", "closed"].includes(params.get("view") ?? "") ? params.get("view") : "board") as View;
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(params.get("action") === "new");
  const q = useList<Design>("v_designs", { order: [{ column: "code" }] });

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? []).filter((d) => !s || `${d.code} ${d.title} ${d.owner_name ?? ""} ${d.product_title ?? ""}`.toLowerCase().includes(s));
  }, [q.data, search]);
  const open = filtered.filter((d) => !CLOSED.includes(d.stage));
  const closed = filtered.filter((d) => CLOSED.includes(d.stage));

  const setView = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === "board") next.delete("view");
    else next.set("view", v);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Designs"
        subtitle="From idea to launch. Approved artwork is frozen; print runs use the exact version."
        actions={
          canEdit ? (
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              New design
            </Button>
          ) : (
            <PermissionNote>Adding designs needs catalogue permission.</PermissionNote>
          )
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <Tabs
          items={[
            { value: "board", label: "Board", count: q.data ? open.length : undefined },
            { value: "list", label: "List", count: q.data ? open.length : undefined },
            { value: "closed", label: "Closed", count: q.data ? closed.length : undefined },
          ]}
          value={view}
          onChange={setView}
        />
        <div className="mb-4">
          <SearchInput value={search} onChange={setSearch} placeholder="Search designs" />
        </div>
      </div>

      {view === "board" ? (
        q.isLoading ? (
          <Card padded={false}>
            <LoadingRows />
          </Card>
        ) : q.error ? (
          <Card>
            <ErrorState error={q.error} retry={() => void q.refetch()} />
          </Card>
        ) : !(q.data ?? []).length ? (
          <Card>
            <EmptyState
              title="No designs yet"
              body="Start with an idea: a working title is enough. Add artwork versions and samples as it develops."
              action={canEdit ? <Button onClick={() => setCreating(true)}>New design</Button> : undefined}
            />
          </Card>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0" role="region" aria-label="Design board by stage" tabIndex={0}>
            <div className="flex items-start gap-3">
              {PIPELINE.map((s) => {
                const items = open.filter((d) => d.stage === s.key);
                return (
                  <section key={s.key} className={`${items.length ? "w-64" : "w-36"} shrink-0 rounded-[var(--radius-card)] border border-line bg-ivory/60 p-2.5`} aria-label={`${s.label}: ${items.length}`}>
                    <h2 className="flex items-start justify-between gap-2 px-1 pb-2 text-[13px] leading-tight font-semibold">
                      {s.label} <span className="tabular font-normal text-muted">{items.length}</span>
                    </h2>
                    {items.length ? (
                      <ul className="space-y-2">
                        {items.map((d) => (
                          <BoardCard key={d.id} d={d} />
                        ))}
                      </ul>
                    ) : (
                      <p className="px-1 pb-1 text-[13px] text-subtle">None</p>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        )
      ) : (
        <Card padded={false}>
          <DataList
            rows={view === "closed" ? closed : open}
            columns={columns}
            href={(d) => `/app/designs/${d.id}`}
            rowKey={(d) => d.id}
            isLoading={q.isLoading}
            error={q.error}
            retry={() => void q.refetch()}
            exportName={view === "closed" ? "designs-closed" : "designs"}
            empty={
              <EmptyState
                title={search ? "No designs match" : view === "closed" ? "No closed designs" : "No open designs"}
                body={search ? "Try another search." : view === "closed" ? "Archived, rejected and cancelled designs show here." : undefined}
              />
            }
          />
        </Card>
      )}

      {canEdit && <DesignFormSheet open={creating} onClose={() => setCreating(false)} />}
    </>
  );
}
