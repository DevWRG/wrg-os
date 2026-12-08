import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { rpRingkas, type Ringkasan } from "@/components/proyek-hd/types";

// Rekap Program HD di halaman Pipeline (#1178). Sumber resmi program penempatan mesin HD
// = modul Proyek HD (hd_proyek), BUKAN tabel deal — jadi angka di sini sengaja tidak
// dijumlah ke board/forecast pipeline. Halaman hanya merender kartu ini bila pemakai
// boleh melihat /proyek-hd (nilai mesin sama dengan yang tampil di tracker).
export function ProgramHdCard({ data }: { data: Ringkasan }) {
  const k = data.kpi;
  const isi = [
    { label: "Proyek on hand", nilai: String(k.proyek), sub: k.merah > 0 ? `${k.merah} berstatus Merah` : undefined },
    { label: "Unit KSO", nilai: String(k.kso), sub: `${k.terinstal} terinstal · ${k.running} running` },
    { label: "Nilai mesin program", nilai: rpRingkas(k.nilai), sub: "unit KSO × harga unit" },
    { label: "Kebutuhan dana mesin", nilai: rpRingkas(k.dana), sub: "unit belum terinstal" },
  ];
  const tahap = data.tahap.filter((t) => t.jumlah > 0);

  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
        <div>
          <CardTitle>Program HD</CardTitle>
          <p className="text-muted-foreground mt-1 text-xs">
            Penempatan mesin hemodialisa dari modul Proyek HD — tidak ikut dijumlah ke board & forecast pipeline.
          </p>
        </div>
        <Link href="/proyek-hd" className="text-primary text-sm font-semibold">Buka Proyek HD</Link>
      </CardHeader>
      <CardContent className="space-y-3">
        {k.proyek === 0 ? (
          <p className="text-muted-foreground text-sm">Belum ada proyek HD tercatat. Tambahkan lewat menu Proyek HD.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {isi.map((c) => (
                <div key={c.label} className="space-y-1 rounded-lg border p-3">
                  <div className="text-muted-foreground text-xs font-medium">{c.label}</div>
                  <div className="text-xl font-semibold tracking-tight">{c.nilai}</div>
                  {c.sub && <div className="text-muted-foreground text-xs">{c.sub}</div>}
                </div>
              ))}
            </div>
            {tahap.length > 0 && (
              <p className="text-muted-foreground text-xs">
                Per tahap: {tahap.map((t) => `${t.kode} ${t.nama.replace(" — konstruksi", "")} (${t.jumlah})`).join(" · ")}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
