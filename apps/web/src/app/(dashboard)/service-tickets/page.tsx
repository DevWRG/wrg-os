import { gatewayFetch } from "@/lib/gateway";
import { PageHeader } from "@/components/dashboard/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ServiceTicketInbox } from "@/components/crm/service-ticket-inbox";
import { AddTicketSheet } from "@/components/crm/add-ticket-sheet";
import { ServiceTicketsTable, type ServiceTicket } from "@/components/tables/service-tickets-table";

export const dynamic = "force-dynamic";

async function getTickets(): Promise<ServiceTicket[] | null> {
  try {
    const res = await gatewayFetch("/service-tickets");
    if (!res.ok) return null;
    const data = (await res.json()) as { tickets: ServiceTicket[] };
    return data.tickets ?? [];
  } catch {
    return null;
  }
}

export default async function ServiceTicketsPage() {
  const tickets = await getTickets();
  return (
    <>
      <PageHeader
        title="Service Tickets"
        description="Komplain dari grup WA customer & grup tambahan — pilih pesan jadi tiket, assign teknisi & selesaikan manual."
        action={<AddTicketSheet />}
      />
      <Tabs defaultValue="tiket" className="gap-4">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="tiket">Tiket</TabsTrigger>
          <TabsTrigger value="pesan">Pesan masuk</TabsTrigger>
        </TabsList>
        <TabsContent value="tiket">
      <Card>
        <CardContent className="pt-6">
          {!tickets ? (
            <EmptyState title="Data tidak tersedia" description="Muat ulang halaman; kalau tetap kosong, laporkan ke admin sistem." />
          ) : tickets.length === 0 ? (
            <EmptyState title="Belum ada ticket" description="Jadikan tiket dari tab Pesan masuk, atau tambah manual lewat tombol di atas." />
          ) : (
            <ServiceTicketsTable tickets={tickets} />
          )}
        </CardContent>
      </Card>
        </TabsContent>
        <TabsContent value="pesan">
          <ServiceTicketInbox />
        </TabsContent>
      </Tabs>
    </>
  );
}
