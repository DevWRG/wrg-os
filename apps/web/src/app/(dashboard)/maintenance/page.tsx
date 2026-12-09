import { gatewayFetch } from "@/lib/gateway";
import { PageHeader } from "@/components/dashboard/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KalibrasiSertifikat } from "@/components/crm/kalibrasi-sertifikat";
import { AddMaintenanceSheet } from "@/components/crm/add-maintenance-sheet";
import { MaintenanceTable, type MaintenanceSchedule } from "@/components/tables/maintenance-table";

export const dynamic = "force-dynamic";

async function getSchedules(): Promise<MaintenanceSchedule[] | null> {
  try {
    const res = await gatewayFetch("/maintenance");
    if (!res.ok) return null;
    const data = (await res.json()) as { schedules: MaintenanceSchedule[] };
    return data.schedules ?? [];
  } catch {
    return null;
  }
}

export default async function MaintenancePage() {
  const schedules = await getSchedules();
  return (
    <>
      <PageHeader
        title="PM & Kalibrasi"
        description="Schedule preventive maintenance per alat (reminder H-14 ke teknisi) dan arsip sertifikat kalibrasi dari PDF."
        action={<AddMaintenanceSheet />}
      />
      <Tabs defaultValue="jadwal" className="gap-4">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="jadwal">Jadwal PM</TabsTrigger>
          <TabsTrigger value="sertifikat">Sertifikat Kalibrasi</TabsTrigger>
        </TabsList>
        <TabsContent value="jadwal">
      <Card>
        <CardContent className="pt-6">
          {!schedules ? (
            <EmptyState title="Data tidak tersedia" description="Muat ulang halaman; kalau tetap kosong, laporkan ke admin sistem." />
          ) : schedules.length === 0 ? (
            <EmptyState title="Belum ada schedule PM/kalibrasi" description="Tambah lewat tombol di atas (alat harus sudah BAST di Instalasi Alat)." />
          ) : (
            <MaintenanceTable schedules={schedules} />
          )}
        </CardContent>
      </Card>
        </TabsContent>
        <TabsContent value="sertifikat">
          <KalibrasiSertifikat />
        </TabsContent>
      </Tabs>
    </>
  );
}
