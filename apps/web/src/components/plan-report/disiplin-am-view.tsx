"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { SkeletonCards } from "@/components/ui/loading";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { ExportButton } from "@/components/ui/export-button";

// F178 — tab Disiplin AM (HRD). Definisi = dokumen Evaluasi Disiplin AM 15 Des 2026,
// BEDA dari tab Compliance (F64): di sini satu hari kerja dinilai dari #Report-nya
// (bolong / hari sama / telat), bukan dari ada-tidaknya #Plan.

type Nilai = "Baik" | "Perlu perhatian" | "Kritis";
interface DisiplinRow {
  am_id: string; nama: string; panggilan: string | null; cabang: string | null;
  hari_kerja: number; bolong: number; sama: number; telat: number; plan_tepat: number; plan_bareng: number;
  bolong_pct: number | null; sama_pct: number | null; plan_tepat_pct: number | null;
  bolong_beruntun_max: number; bolong_beruntun_kini: number; tanggal_bolong: string[];
  nilai: Nilai | null;
}
interface DisiplinResp {
  from: string; to: string; hari_kecuali: string[];
  summary: { am: number; hari_kerja: number; bolong: number; sama: number; telat: number;
    bolong_pct: number | null; sama_pct: number | null; telat_pct: number | null;
    baik: number; perlu_perhatian: number; kritis: number };
  rows: DisiplinRow[];
}

const NILAI_CLS: Record<Nilai, string> = {
  Baik: "bg-success-soft text-success",
  "Perlu perhatian": "bg-warning-soft text-warning",
  Kritis: "bg-danger-soft text-danger",
};

const pct = (v: number | null) => (v == null ? "—" : `${v}%`);
const tgl = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
};

function Angka({ label, value, sub, tone }: { label: string; value: string | number; sub: string; tone?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className={cn("text-xl font-semibold tabular-nums", tone)}>{value}</div>
      <div className="text-muted-foreground text-xs">{sub}</div>
    </div>
  );
}

export function DisiplinAmView({ range }: { range: { from: string; to: string } }) {
  const [data, setData] = useState<DisiplinResp | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    let aktif = true;
    // Rentang berubah → muat ulang; setState terjadi setelah await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState("loading");
    fetch(`/api/report/disiplin-am?from=${range.from}&to=${range.to}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<DisiplinResp>) : null))
      .then((d) => {
        if (!aktif) return;
        setData(d);
        setState(d ? "ok" : "error");
      })
      .catch(() => aktif && setState("error"));
    return () => {
      aktif = false;
    };
  }, [range.from, range.to]);

  if (state === "loading" && !data) return <SkeletonCards />;
  if (state === "error" || !data) return <p className="text-danger text-sm">Gagal memuat rekap disiplin. Muat ulang halaman.</p>;

  const s = data.summary;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Angka label="Hari kerja dicek" value={s.hari_kerja} sub={`${s.am} AM`} />
        <Angka label="Tanpa report (bolong)" value={pct(s.bolong_pct)} sub={`${s.bolong} hari`} tone="text-danger" />
        <Angka label="Report telat" value={pct(s.telat_pct)} sub={`${s.telat} hari, lewat tengah malam`} tone="text-warning" />
        <Angka label="Report di hari yang sama" value={pct(s.sama_pct)} sub={`${s.sama} hari`} tone="text-success" />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className={cn("rounded-full px-2.5 py-0.5 font-medium", NILAI_CLS.Kritis)}>{s.kritis} Kritis</span>
        <span className={cn("rounded-full px-2.5 py-0.5 font-medium", NILAI_CLS["Perlu perhatian"])}>{s.perlu_perhatian} Perlu perhatian</span>
        <span className={cn("rounded-full px-2.5 py-0.5 font-medium", NILAI_CLS.Baik)}>{s.baik} Baik</span>
      </div>

      <DataTable
        data={data.rows}
        getKey={(r) => r.am_id}
        searchPlaceholder="Cari nama / cabang…"
        toolbar={
          <ExportButton<DisiplinRow>
            filename={`disiplin-am_${data.from}_${data.to}`}
            label="Export Excel"
            data={data.rows}
            columns={[
              { header: "Nama", value: (r) => r.nama },
              { header: "Cabang", value: (r) => r.cabang ?? "" },
              { header: "Hari kerja", value: (r) => r.hari_kerja },
              { header: "Bolong", value: (r) => r.bolong },
              { header: "Bolong %", value: (r) => r.bolong_pct ?? "" },
              { header: "Lapor hari sama", value: (r) => r.sama },
              { header: "Lapor hari sama %", value: (r) => r.sama_pct ?? "" },
              { header: "Telat", value: (r) => r.telat },
              { header: "Plan tepat waktu", value: (r) => r.plan_tepat },
              { header: "Plan tepat %", value: (r) => r.plan_tepat_pct ?? "" },
              { header: "Plan bareng report", value: (r) => r.plan_bareng },
              { header: "Bolong beruntun terpanjang", value: (r) => r.bolong_beruntun_max },
              { header: "Bolong beruntun berjalan", value: (r) => r.bolong_beruntun_kini },
              { header: "Nilai", value: (r) => r.nilai ?? "" },
              { header: "Tanggal bolong", value: (r) => r.tanggal_bolong.join(", ") },
            ]}
          />
        }
        columns={[
          { id: "nama", header: "AM", sortable: true, accessor: (r) => r.panggilan ?? r.nama,
            cell: (r) => <div><div className="font-medium">{r.panggilan ?? r.nama}</div><div className="text-muted-foreground text-xs">{r.cabang ?? "—"}</div></div> },
          { id: "hk", header: "Hari kerja", align: "right", sortable: true, accessor: (r) => r.hari_kerja },
          { id: "bolong", header: "Bolong", align: "right", sortable: true, accessor: (r) => r.bolong,
            cell: (r) => (r.bolong > 0 ? <span className="text-danger">{r.bolong} <span className="text-xs">({pct(r.bolong_pct)})</span></span> : 0) },
          { id: "sama", header: "Hari sama", align: "right", sortable: true, accessor: (r) => r.sama_pct ?? -1, cell: (r) => pct(r.sama_pct) },
          { id: "telat", header: "Telat", align: "right", sortable: true, accessor: (r) => r.telat,
            cell: (r) => (r.telat > 0 ? <span className="text-warning">{r.telat}</span> : 0) },
          { id: "plan", header: "Plan ≤08.00", align: "right", sortable: true, accessor: (r) => r.plan_tepat_pct ?? -1, cell: (r) => pct(r.plan_tepat_pct) },
          { id: "bareng", header: "Plan bareng report", align: "right", sortable: true, accessor: (r) => r.plan_bareng,
            cell: (r) => (r.plan_bareng > 0 ? <span className="text-warning">{r.plan_bareng}</span> : 0) },
          { id: "beruntun", header: "Bolong beruntun", align: "right", sortable: true, accessor: (r) => r.bolong_beruntun_max,
            cell: (r) => r.bolong_beruntun_max === 0 ? 0 : (
              <span title={r.tanggal_bolong.map(tgl).join(", ")}>
                {r.bolong_beruntun_max}
                {r.bolong_beruntun_kini > 0 && <span className="text-danger text-xs"> · berjalan {r.bolong_beruntun_kini}</span>}
              </span>
            ) },
          { id: "nilai", header: "Nilai", sortable: true, accessor: (r) => (r.nilai ? ["Kritis", "Perlu perhatian", "Baik"].indexOf(r.nilai) : 9),
            cell: (r) => (r.nilai ? <Badge className={cn("border-transparent", NILAI_CLS[r.nilai])}>{r.nilai}</Badge> : <span className="text-muted-foreground">—</span>) },
        ] satisfies DataColumn<DisiplinRow>[]}
      />
      <p className="text-muted-foreground text-xs">
        Bolong = hari kerja tanpa #Report sama sekali · Hari sama = #Report pertama masuk sebelum tengah malam · Telat = baru masuk sesudahnya ·
        Plan ≤08.00 = semua baris #Plan hari itu tepat waktu · Plan bareng report = #Plan masuk ≤10 menit dari #Report (ditulis sesudah kunjungan).
        Nilai Baik: bolong ≤5%, hari sama ≥60%, plan tepat ≥75% · Kritis: bolong &gt;20% atau hari sama &lt;30% · selain itu Perlu perhatian.
        Hari kerja = Senin–Jumat di luar libur nasional dan cuti/sakit/izin tercatat di WRG-OS
        {data.hari_kecuali.length > 0 && <>, juga tanpa hari gangguan sistem ({data.hari_kecuali.map(tgl).join(", ")})</>}.
        Cuti yang tak tercatat ikut terhitung bolong — cocokkan dengan absensi HRD.
      </p>
    </div>
  );
}
