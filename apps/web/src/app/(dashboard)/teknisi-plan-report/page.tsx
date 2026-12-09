import { sessionUser } from "@/lib/admin-guard";
import { canViewTeknisiPlanReport } from "@/lib/kinerja-teknisi-access";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { KinerjaTeknisiView } from "@/components/kinerja-teknisi/kinerja-view";

export const dynamic = "force-dynamic";

// Teknisi Plan & Report (grup HR) — #PLAN/#START/#REPORT teknisi (F175), sejajar Operation &
// Visits Plan & Report. Data & cakupan sama dengan tab Plan & Report di Kinerja Teknisi.
export default async function TeknisiPlanReportPage() {
  const me = await sessionUser();
  if (!canViewTeknisiPlanReport(me)) {
    return (
      <>
        <PageHeader title="Teknisi Plan & Report" />
        <EmptyState title="Tidak punya akses" description="Fitur ini dibuka lewat matriks Akses Grup." />
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Teknisi Plan & Report"
        description="Plan harian teknisi (#PLAN) dan laporannya (#START/#REPORT): waktu kerja, SLA tiket terhadap ETA, dan kepatuhan harian."
      />
      <KinerjaTeknisiView hanyaPlanReport />
    </>
  );
}
