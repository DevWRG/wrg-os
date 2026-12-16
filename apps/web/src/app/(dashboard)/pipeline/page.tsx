import { gatewayFetch } from "@/lib/gateway";
import { sessionUser } from "@/lib/admin-guard";
import { featureAllowed } from "@/lib/feature-guard";
import { PipelineBoard, type PipelineData } from "@/components/pipeline/pipeline-board";
import { LossApprovalPanel } from "@/components/pipeline/loss-approval-panel";
import { ProgramHdCard } from "@/components/pipeline/program-hd-card";
import type { Ringkasan as RingkasanHd } from "@/components/proyek-hd/types";

export const dynamic = "force-dynamic";

// Teruskan x-user-id → backend resolveScope (AM deal sendiri / HoD cabang / admin
// semua). Tanpa header ini scope jadi FULL_SCOPE (lihat semua) — tetap aman, tapi
// tak ter-scope per user; maka kita kirim identitas dari sesi.
async function getPipeline(userId: string | undefined): Promise<PipelineData | null> {
  try {
    const res = await gatewayFetch(`/pipeline`, userId ? { headers: { "x-user-id": userId } } : undefined);
    if (!res.ok) return null;
    return (await res.json()) as PipelineData;
  } catch {
    return null;
  }
}

// Rekap Program HD (#1178) — sumber resmi = modul Proyek HD. Gagal muat → kartu disembunyikan,
// board pipeline tetap tampil.
async function getProgramHd(): Promise<RingkasanHd | null> {
  try {
    const res = await gatewayFetch(`/proyek-hd/ringkasan`);
    if (!res.ok) return null;
    return (await res.json()) as RingkasanHd;
  } catch {
    return null;
  }
}

export default async function PipelinePage() {
  const me = await sessionUser();
  const bolehHd = !!me && featureAllowed(me, "/proyek-hd", "view");
  const [data, hd] = await Promise.all([getPipeline(me?.id), bolehHd ? getProgramHd() : Promise.resolve(null)]);
  // Admin = role 'admin' (lama) atau superuser (RBAC) — gate tombol Hapus deal.
  const isAdmin = me?.role === "admin" || me?.superuser === true;

  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Sales Pipeline</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Digitalisasi HS-S-1. Tab <b>Pipeline</b> = board 7-stage (seret kartu untuk pindah stage; klik untuk detail),
          tab <b>Infografis</b> = grafik dari irisan filter yang sama.
        </p>
      </div>
      {/* Panel approval Lost — hanya tampil bila user (HoD/admin, izin Ubah) punya loss pending. */}
      {!!me && featureAllowed(me, "/pipeline", "edit") && <LossApprovalPanel />}
      {hd && <ProgramHdCard data={hd} />}
      {data ? (
        <PipelineBoard data={data} isAdmin={isAdmin} bolehDemo={!!me && featureAllowed(me, "/demo-trial", "create")} />
      ) : (
        <p className="text-muted-foreground">
          Data belum bisa dimuat. Muat ulang halaman; kalau tetap kosong, laporkan ke admin sistem.
        </p>
      )}
    </div>
  );
}
