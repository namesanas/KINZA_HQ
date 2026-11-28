import { useSession } from "@/lib/session";
import { useList } from "@/lib/queries";
import { label } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/ui";
import { DataList, type Column } from "@/components/ui/data-list";
import { SettingsNav } from "./SettingsNav";

interface Channel {
  id: string;
  code: string;
  name: string;
  kind: string;
  active: boolean;
}

export default function IntegrationsSettingsPage() {
  const { businessName } = useSession();
  const q = useList<Channel>("channels", { order: [{ column: "name" }] });
  const columns: Column<Channel>[] = [
    { key: "name", header: "Channel", primary: true, cell: (c) => c.name },
    { key: "kind", header: "Kind", cell: (c) => label(c.kind) },
    { key: "how", header: "How orders arrive", cell: () => "Entered by hand in HQ" },
    { key: "active", header: "Status", cell: (c) => (c.active ? <Badge tone="good">Available</Badge> : <Badge>Turned off</Badge>) },
  ];
  return (
    <>
      <PageHeader title="Settings" subtitle={businessName} />
      <SettingsNav />
      <div className="space-y-6">
        <Card title="Sales channels" padded={false}>
          <p className="border-b border-line px-5 py-3 text-sm text-muted">Each order records the channel it came from. Nothing syncs automatically: founders enter orders in HQ.</p>
          <DataList rows={q.data} columns={columns} rowKey={(c) => c.id} isLoading={q.isLoading} error={q.error} retry={() => void q.refetch()} empty={<EmptyState title="No channels recorded" />} />
        </Card>
        <Card title="Connected services">
          <div className="space-y-2 text-sm">
            <p>No integrations are connected yet. This is deliberate: HQ starts with manual entry, so every order, payment and shipment is checked by a founder.</p>
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>Marketplaces: not connected. Enter marketplace orders by hand with the Marketplace channel.</li>
              <li>Couriers: not connected. Record the courier and AWB when dispatching; tracking links are typed in.</li>
              <li>Payments (UPI, gateway, COD remittance): not connected. Record payments against the order with the transaction reference.</li>
            </ul>
            <p className="text-muted">Integrations may be added later once the manual process is settled.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
