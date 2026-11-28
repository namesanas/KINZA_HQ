import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { date } from "@/lib/format";
import { Badge, ButtonLink, Card, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { capLabel, memberName, type Founder, type Member } from "@/features/proposals/model";
import { SettingsNav } from "./SettingsNav";

interface Invitation {
  id: string;
  founder_id: string | null;
  email: string;
  capabilities: string[];
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export default function TeamSettingsPage() {
  const { businessName, membership } = useSession();
  const members = useList<Member>("v_members", { order: [{ column: "created_at" }] });
  const invites = useList<Invitation>("invitations", { filters: [["accepted_at", "is", null]], order: [{ column: "created_at" }] });
  const founders = useList<Founder>("founders");

  const columns: Column<Member>[] = [
    {
      key: "name",
      header: "Member",
      primary: true,
      cell: (m) => (
        <span>
          {memberName(m)}
          {m.id === membership?.id && <span className="font-normal text-muted"> (you)</span>}
        </span>
      ),
      csv: (m) => memberName(m),
    },
    { key: "email", header: "Email", cell: (m) => m.email ?? "—" },
    { key: "designation", header: "Designation", cell: (m) => m.designation ?? "Not a founder" },
    {
      key: "caps",
      header: "Permissions",
      cell: (m) => (
        <span className="flex flex-wrap gap-1">
          {m.capabilities.length ? m.capabilities.map((c) => <Badge key={c}>{capLabel(c)}</Badge>) : <span className="text-muted">None</span>}
        </span>
      ),
      csv: (m) => m.capabilities.join(" "),
    },
    {
      key: "active",
      header: "Access",
      cell: (m) => (m.active ? <Badge tone="good">Active</Badge> : <Badge>Removed {m.revoked_at ? date(m.revoked_at) : ""}</Badge>),
      csv: (m) => (m.active ? "active" : "removed"),
    },
    {
      key: "action",
      header: "",
      cell: (m) => (
        <ButtonLink size="sm" to={`/app/proposals?action=new&type=team&member=${m.id}`}>
          Propose access change
        </ButtonLink>
      ),
      csv: () => "",
    },
  ];

  const founderName = (id: string | null) => founders.data?.find((f) => f.id === id)?.full_name;

  return (
    <>
      <PageHeader title="Settings" subtitle={businessName} />
      <SettingsNav />
      <div className="space-y-6">
        <Card title="Members" padded={false}>
          <p className="border-b border-line px-5 py-3 text-sm text-muted">
            Permissions decide what each person can do; everyone can see everything. Changing someone's permissions or removing access needs a passed team proposal.
          </p>
          <DataList
            rows={members.data}
            columns={columns}
            rowKey={(m) => m.id}
            isLoading={members.isLoading}
            error={members.error}
            retry={() => void members.refetch()}
            empty={<EmptyState title="No members yet" />}
          />
        </Card>

        <Card title="Pending invitations" padded={false}>
          {invites.isLoading ? (
            <LoadingRows rows={2} />
          ) : invites.error ? (
            <ErrorState error={invites.error} retry={() => void invites.refetch()} />
          ) : invites.data?.length ? (
            <ul className="divide-y divide-line">
              {invites.data.map((i) => {
                const expired = new Date(i.expires_at).getTime() < Date.now();
                return (
                  <li key={i.id} className="px-5 py-3 text-sm">
                    <span className="font-medium">{i.email}</span>
                    {founderName(i.founder_id) && <span className="text-muted"> · for {founderName(i.founder_id)}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-1">
                      {i.capabilities.map((c) => (
                        <Badge key={c}>{capLabel(c)}</Badge>
                      ))}
                    </span>
                    <span className={`mt-1 block text-[13px] ${expired ? "font-medium text-bad" : "text-muted"}`}>
                      {expired ? `Expired ${date(i.expires_at)}` : `Expires ${date(i.expires_at)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No pending invitations. Everyone invited has joined.</p>
          )}
        </Card>

        <Card title="How people join">
          <div className="space-y-2 text-sm text-muted">
            <p>KINZA HQ is invitation-only. There is no public sign-up.</p>
            <p>
              Invitations are created by whoever administers the database, when the business is set up or a person is added (see the README, “Setup”). The invited person then signs in with that exact email and their access is created automatically.
            </p>
            <p>Invitations can't be created from inside the app yet.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
