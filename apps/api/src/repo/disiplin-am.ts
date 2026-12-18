import { createHash } from "node:crypto";

import { db } from "../db.js";
import { sendViaWaGateway, type WaSendResult } from "../wasend.js";

// F178 — Rekap disiplin #Plan/#Report per AM untuk HRD.
//
// Definisinya SENGAJA beda dari F64 (reportCompliance). F64 menghitung "miss" =
// tak ada plan, sehingga AM yang tiap hari kirim #Plan tapi tak pernah #Report
// jatuh ke "telat/parsial" — padahal itulah pola terberat yang perlu dilihat HRD.
// Di sini satu hari kerja per AM diklasifikasi menurut #REPORT-nya:
//   bolong — tak ada #Report sama sekali untuk tanggal itu (tidak juga susulan)
//   sama   — #Report pertama masuk sebelum tengah malam di tanggal itu (WIB)
//   telat  — #Report pertama baru masuk sesudah tengah malam
// ditambah dua sinyal plan:
//   plan tepat   — semua baris #Plan hari itu tak bertanda is_late_plan (batas 08.00)
//   plan bareng  — #Plan pertama masuk ≤10 menit dari #Report pertama: plan ditulis
//                  sesudah kunjungan, tak berfungsi sebagai rencana.
// "Ada #Report" = ada baris activity_log source 'wa-inbound%' (AM, tanggal), bukan
// sales_plan.reported — laporan yang tak cocok rencana (is_unmatched) tetap laporan.
// LIKE, bukan '=': laporan hasil pemulihan gap gateway tercatat 'wa-inbound+bf-*'
// dengan created_at = jam kirim asli. Dengan '=' 16 hari-AM (Jun–Agu 2026) terbaca
// bolong padahal AM-nya melapor.
// Jam masuk diambil dari wa_message.received_at (activity_log.created_at bila pesan
// tak tertaut).
//
// Hari kerja = Senin–Jumat, minus master_holiday, minus cuti tercatat (user_leave),
// minus DISIPLIN_HARI_KECUALI (tanggal gangguan sistem, dipisah koma). Hari gangguan
// TIDAK ditaruh di master_holiday karena kalender itu juga mematikan pengingat lain.

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const BARENG_DETIK = 600;

export type StatusHari = "bolong" | "sama" | "telat";
export type Nilai = "Baik" | "Perlu perhatian" | "Kritis";

export interface HariAm {
  tanggal: string;
  status: StatusHari;
  plan_tepat: boolean;
  plan_bareng: boolean;
}

export interface DisiplinRow {
  am_id: string;
  nama: string;
  panggilan: string | null;
  cabang: string | null;
  hari_kerja: number;
  bolong: number;
  sama: number;
  telat: number;
  plan_tepat: number;
  plan_bareng: number;
  bolong_pct: number | null;
  sama_pct: number | null;
  plan_tepat_pct: number | null;
  bolong_beruntun_max: number;
  /** Bolong beruntun yang masih berjalan sampai hari kerja terakhir rentang. */
  bolong_beruntun_kini: number;
  tanggal_bolong: string[];
  nilai: Nilai | null;
}

export function hariKecualiDariEnv(raw = process.env.DISIPLIN_HARI_KECUALI ?? ""): string[] {
  return raw.split(",").map((s) => s.trim()).filter((s) => ISO.test(s));
}

const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

// Batas nilai = batas dokumen Evaluasi Disiplin AM (15 Des 2026). Pembanding
// memakai rasio mentah, bukan persen yang sudah dibulatkan: bolong 6/117 = 5,13%
// harus gagal "maks. 5%" walau tampil sebagai 5,1%.
export function nilaiDisiplin(r: { hari_kerja: number; bolong: number; sama: number; plan_tepat: number }): Nilai | null {
  if (r.hari_kerja <= 0) return null;
  const bolong = r.bolong / r.hari_kerja;
  const sama = r.sama / r.hari_kerja;
  const plan = r.plan_tepat / r.hari_kerja;
  if (bolong > 0.2 || sama < 0.3) return "Kritis";
  if (bolong <= 0.05 && sama >= 0.6 && plan >= 0.75) return "Baik";
  return "Perlu perhatian";
}

// `hari` urut tanggal naik. Bolong beruntun dihitung atas HARI KERJA (urutan di
// array), jadi akhir pekan/libur/cuti yang sudah dibuang tak memutus rentetan.
export function rekapAm(hari: HariAm[]): Omit<DisiplinRow, "am_id" | "nama" | "panggilan" | "cabang"> {
  let bolong = 0, sama = 0, telat = 0, planTepat = 0, planBareng = 0, run = 0, runMax = 0;
  const tanggalBolong: string[] = [];
  for (const h of hari) {
    if (h.status === "bolong") {
      bolong += 1;
      run += 1;
      if (run > runMax) runMax = run;
      tanggalBolong.push(h.tanggal);
    } else {
      run = 0;
      if (h.status === "sama") sama += 1;
      else telat += 1;
    }
    if (h.plan_tepat) planTepat += 1;
    if (h.plan_bareng) planBareng += 1;
  }
  const n = hari.length;
  const base = { hari_kerja: n, bolong, sama, telat, plan_tepat: planTepat };
  return {
    ...base,
    plan_bareng: planBareng,
    bolong_pct: pct(bolong, n),
    sama_pct: pct(sama, n),
    plan_tepat_pct: pct(planTepat, n),
    bolong_beruntun_max: runMax,
    bolong_beruntun_kini: run,
    tanggal_bolong: tanggalBolong,
    nilai: nilaiDisiplin(base),
  };
}

export async function reportDisiplinAm(from: string, to: string, kecuali: string[] = hariKecualiDariEnv()): Promise<{
  hari_kecuali: string[];
  summary: { am: number; hari_kerja: number; bolong: number; sama: number; telat: number;
    bolong_pct: number | null; sama_pct: number | null; telat_pct: number | null;
    baik: number; perlu_perhatian: number; kritis: number };
  rows: DisiplinRow[];
}> {
  const sql = db();
  const grid = await sql<{
    am_id: string; nama: string; panggilan: string | null; cabang: string | null;
    tanggal: string | null; status: StatusHari | null; plan_tepat: boolean | null; plan_bareng: boolean | null;
  }[]>`
    WITH wdays AS (
      SELECT g.d::date AS tanggal
      FROM generate_series(${from}::date, ${to}::date, '1 day') g(d)
      WHERE EXTRACT(DOW FROM g.d) NOT IN (0,6)
        AND NOT EXISTS (SELECT 1 FROM master_holiday h WHERE h.tanggal = g.d::date)
        AND NOT (g.d::date = ANY(${kecuali}::date[]))
    ),
    am AS (
      SELECT am_id, nama, panggilan, cabang FROM master_user
      WHERE role = 'AM' AND aktif AND wajib_plan_report
    ),
    hari AS (
      SELECT a.am_id, w.tanggal,
        (SELECT min(COALESCE(m.received_at, al.created_at))
           FROM activity_log al LEFT JOIN wa_message m ON m.message_id = al.message_id
          WHERE al.am_id = a.am_id AND al.tanggal = w.tanggal AND al.source LIKE 'wa-inbound%') AS rep_at,
        (SELECT min(COALESCE(sp.submitted_at, sp.created_at))
           FROM sales_plan sp WHERE sp.am_id = a.am_id AND sp.tanggal = w.tanggal) AS plan_at,
        (SELECT bool_and(NOT sp.is_late_plan)
           FROM sales_plan sp WHERE sp.am_id = a.am_id AND sp.tanggal = w.tanggal) AS plan_ok
      FROM am a CROSS JOIN wdays w
      WHERE NOT EXISTS (SELECT 1 FROM user_leave ul
                         WHERE ul.am_id = a.am_id AND w.tanggal BETWEEN ul.start_date AND ul.end_date)
    )
    SELECT a.am_id, a.nama, a.panggilan, a.cabang, h.tanggal::text AS tanggal,
      CASE WHEN h.tanggal IS NULL THEN NULL
           WHEN h.rep_at IS NULL THEN 'bolong'
           WHEN (h.rep_at AT TIME ZONE 'Asia/Jakarta')::date <= h.tanggal THEN 'sama'
           ELSE 'telat' END AS status,
      COALESCE(h.plan_ok, false) AS plan_tepat,
      (h.rep_at IS NOT NULL AND h.plan_at IS NOT NULL
        AND abs(extract(epoch FROM h.rep_at - h.plan_at)) <= ${BARENG_DETIK}) AS plan_bareng
    FROM am a LEFT JOIN hari h ON h.am_id = a.am_id
    ORDER BY a.am_id, h.tanggal
  `;

  const perAm = new Map<string, { info: Pick<DisiplinRow, "am_id" | "nama" | "panggilan" | "cabang">; hari: HariAm[] }>();
  for (const g of grid) {
    let e = perAm.get(g.am_id);
    if (!e) {
      e = { info: { am_id: g.am_id, nama: g.nama, panggilan: g.panggilan, cabang: g.cabang }, hari: [] };
      perAm.set(g.am_id, e);
    }
    if (g.tanggal && g.status) {
      e.hari.push({ tanggal: g.tanggal, status: g.status, plan_tepat: !!g.plan_tepat, plan_bareng: !!g.plan_bareng });
    }
  }
  const urutNilai: Record<Nilai, number> = { Kritis: 0, "Perlu perhatian": 1, Baik: 2 };
  const rows: DisiplinRow[] = [...perAm.values()]
    .map((e) => ({ ...e.info, ...rekapAm(e.hari) }))
    .sort((a, b) =>
      (a.nilai ? urutNilai[a.nilai] : 3) - (b.nilai ? urutNilai[b.nilai] : 3)
      || b.bolong - a.bolong
      || a.nama.localeCompare(b.nama));

  const sum = (k: "hari_kerja" | "bolong" | "sama" | "telat") => rows.reduce((s, r) => s + r[k], 0);
  const hk = sum("hari_kerja");
  return {
    hari_kecuali: kecuali,
    summary: {
      am: rows.length,
      hari_kerja: hk,
      bolong: sum("bolong"),
      sama: sum("sama"),
      telat: sum("telat"),
      bolong_pct: pct(sum("bolong"), hk),
      sama_pct: pct(sum("sama"), hk),
      telat_pct: pct(sum("telat"), hk),
      baik: rows.filter((r) => r.nilai === "Baik").length,
      perlu_perhatian: rows.filter((r) => r.nilai === "Perlu perhatian").length,
      kritis: rows.filter((r) => r.nilai === "Kritis").length,
    },
    rows,
  };
}

// ── Rekap mingguan HRD (Senin pagi, minggu lalu Senin–Jumat) ──
// Pemicu = ritme cek ulang di dokumen evaluasi: dalam seminggu bolong ≥2, telat ≥3,
// atau ada plan dikirim bareng report; plus bolong beruntun ≥5 hari kerja (dihitung
// atas rentang 6 minggu supaya rentetan yang mulai sebelum minggu lalu ikut terbaca).
export const PEMICU = { bolong: 2, telat: 3, planBareng: 1, beruntun: 5 } as const;

export function alasanPemicu(minggu: Pick<DisiplinRow, "bolong" | "telat" | "plan_bareng">, beruntunKini: number): string[] {
  const out: string[] = [];
  if (beruntunKini >= PEMICU.beruntun) out.push(`bolong ${beruntunKini} hari kerja berturut-turut`);
  if (minggu.bolong >= PEMICU.bolong) out.push(`bolong ${minggu.bolong} hari`);
  if (minggu.telat >= PEMICU.telat) out.push(`telat ${minggu.telat} hari`);
  if (minggu.plan_bareng >= PEMICU.planBareng) out.push(`plan bareng report ${minggu.plan_bareng} hari`);
  return out;
}

const tglPendek = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
};

export function mingguLalu(hariIniWib: string): { from: string; to: string } {
  const [y, m, d] = hariIniWib.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = t.getUTCDay(); // 0 = Minggu
  const senin = new Date(t);
  senin.setUTCDate(t.getUTCDate() - ((dow + 6) % 7) - 7);
  const jumat = new Date(senin);
  jumat.setUTCDate(senin.getUTCDate() + 4);
  return { from: senin.toISOString().slice(0, 10), to: jumat.toISOString().slice(0, 10) };
}

export function pesanMingguan(
  rentang: { from: string; to: string },
  rows: { nama: string; alasan: string[] }[],
  totalAm: number,
  tautan: string | null,
): string {
  const kena = rows.filter((r) => r.alasan.length > 0);
  const baris = [
    `📋 *Rekap Disiplin Plan & Report AM*`,
    `Minggu ${tglPendek(rentang.from)} – ${tglPendek(rentang.to)} · ${totalAm} AM dinilai`,
    "",
  ];
  if (kena.length === 0) {
    baris.push("Tidak ada AM yang memenuhi pemicu tindak lanjut minggu ini. 👍");
  } else {
    baris.push(`Perlu dihubungi HRD + HoD minggu ini (${kena.length}):`);
    for (const r of kena) baris.push(`  • ${r.nama} — ${r.alasan.join(", ")}`);
    baris.push("", `Tanpa catatan: ${totalAm - kena.length} AM.`);
  }
  baris.push("", "Pemicu: bolong ≥2 hari, telat ≥3 hari, plan dikirim bareng report, atau bolong 5 hari kerja berturut-turut.");
  if (tautan) baris.push(`Rincian: ${tautan}`);
  return baris.join("\n");
}

export async function runDisiplinWeekly(opts: { to?: string; hariIni?: string } = {}): Promise<{
  rentang: { from: string; to: string };
  dipicu: number;
  message: string | null;
  gateway: WaSendResult | null;
  audit_id: string | null;
  skipped?: string;
}> {
  const hariIni = opts.hariIni ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const rentang = mingguLalu(hariIni);
  // Tujuan WAJIB eksplisit — tak jatuh ke grup HoD/AM. Rekap ini berisi nama +
  // pelanggaran dan dokumen evaluasinya "tidak untuk diedarkan ke AM".
  const target = opts.to || process.env.DISIPLIN_WEEKLY_WA_TARGET || "";
  if (!target) return { rentang, dipicu: 0, message: null, gateway: null, audit_id: null, skipped: "DISIPLIN_WEEKLY_WA_TARGET kosong" };

  const awalPanjang = new Date(`${rentang.from}T00:00:00Z`);
  awalPanjang.setUTCDate(awalPanjang.getUTCDate() - 35);
  const [minggu, panjang] = await Promise.all([
    reportDisiplinAm(rentang.from, rentang.to),
    reportDisiplinAm(awalPanjang.toISOString().slice(0, 10), rentang.to),
  ]);
  const kini = new Map(panjang.rows.map((r) => [r.am_id, r.bolong_beruntun_kini]));
  const daftar = minggu.rows.map((r) => ({ nama: r.panggilan ? r.panggilan : r.nama, alasan: alasanPemicu(r, kini.get(r.am_id) ?? 0) }));
  const base = (process.env.WEB_PUBLIC_URL || "").replace(/\/+$/, "");
  const tautan = base ? `${base}/plan-report?tab=disiplin&from=${rentang.from}&to=${rentang.to}` : null;
  const message = pesanMingguan(rentang, daftar, minggu.rows.length, tautan);
  const dipicu = daftar.filter((d) => d.alasan.length > 0).length;

  const gateway = await sendViaWaGateway(target, message);
  if (!gateway.sent) return { rentang, dipicu, message, gateway, audit_id: null };
  const inputHash = createHash("sha256").update(`disiplin:${rentang.from}:${rentang.to}`).digest("hex");
  const outputHash = createHash("sha256").update(message).digest("hex");
  const sql = db();
  const [a] = await sql`
    INSERT INTO audit_log
      (use_case_id, correlation_id, agent_id, layer, event_type, r_tier, input_hash, output_hash, payload)
    VALUES
      ('D1', ${`disiplin-${inputHash.slice(0, 8)}`}, NULL, 4, 'crm.disiplin.weekly', 'R1',
       ${inputHash}, ${outputHash}, ${sql.json({ rentang, dipicu, am: minggu.rows.length })})
    RETURNING id
  `;
  return { rentang, dipicu, message, gateway, audit_id: a.id as string };
}
