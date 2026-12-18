import { aiDryRun, callAi } from "../ai.js";
import { db } from "../db.js";
import { sendViaWaGateway } from "../wasend.js";
import { upsertDigests } from "./monitor.js";
import { formatWaRingkas, muatOrangPeta, muatPetaHod, muatTuaHariIni, simpanTautan, tautanDs, uraiRingkasan } from "./dailysummary-link.js";
import { barisTuaWa, petakanTua, type HodPeta, type ItemTua } from "./dailysummary-hod.js";

// Daily Summary — port wrg-crm/scripts/wrg-daily.sh JOB daily_summary.
// Kumpulkan aktivitas hari ini (activity_log AM-mode + sales_todo.report_data
// TODO-mode yg sudah reported) → stats + list NO_PLAN/NON_REPORTERS/ON_LEAVE →
// services/ai POST /daily-summary (LLM ringkas) → kirim ke grup HOD Squad.
// Skema wrg-os pakai am_id + tabel user_leave (selaras compliance.ts).

// Default target = HOD Squad (hardcode legacy: grup khusus semua HOD, single
// source — supaya summary tak nyebar ke grup divisi). Override via env.
const HOD_SQUAD_JID = "120363042143432430@g.us";

const wibNow = (): Date => new Date(Date.now() + 7 * 3600 * 1000);
const HARI_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
function hariTanggal(): { hari: string; tanggal: string } {
  const d = wibNow();
  return { hari: HARI_ID[d.getUTCDay()], tanggal: `${d.getUTCDate()} ${BULAN_ID[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
}

export interface StatsDaily {
  anggota_aktif: number;
  total_report: number;
  matched: number;
  unmatched: number;
  wajib_total: number;
}

// Persen laporan sesuai plan. Dihitung DI SINI, bukan di prompt: `matched` yang
// dikirim ke LLM itu jumlah baris, sedangkan template lama menulis "{matched}%".
export function matchedPct(s: Pick<StatsDaily, "matched" | "total_report">): number {
  return s.total_report > 0 ? Math.round((s.matched * 100) / s.total_report) : 0;
}

export function blokOverview(s: StatsDaily): string {
  const baris = [
    `• ${s.anggota_aktif} dari ${s.wajib_total} tim wajib aktif lapor`,
    s.total_report > 0 ? `• ${s.total_report} laporan masuk` : "• Belum ada laporan masuk",
  ];
  if (s.total_report > 0) {
    baris.push(`• ${matchedPct(s)}% sesuai plan · ${s.unmatched} aktivitas di luar plan`);
  }
  return `*Overview*\n${baris.join("\n")}`;
}

const isJudulSection = (l: string): boolean => /^\*[^*]+\*$/.test(l.trim());

// Layer-2 anti-halusinasi untuk ANGKA — sekerabat dengan pemaksaan baris tanggal
// di bawah. Seluruh isi Overview sudah diketahui pasti di sini, jadi versi LLM
// dibuang dan diganti; tak ada gunanya memberi ruang mengarang. Kalau LLM sampai
// tidak menulis section-nya sama sekali, blok ini disisipkan setelah judul.
export function paksaOverview(summary: string, s: StatsDaily): string {
  const lines = summary.split("\n");
  const blok = blokOverview(s).split("\n");
  const i = lines.findIndex((l) => /^\*?overview\*?$/i.test(l.trim()));
  if (i === -1) return [lines[0] ?? "", "", ...blok, ...lines.slice(1)].join("\n");
  let j = i + 1;
  while (j < lines.length && !isJudulSection(lines[j])) j++;
  // sisakan satu baris kosong sebagai pemisah ke section berikutnya
  const ekor = lines.slice(j);
  return [...lines.slice(0, i), ...blok, ...(ekor.length ? [""] : []), ...ekor].join("\n");
}

export interface DaftarNama {
  non_reporters: string[];
  no_plan: string[];
  on_leave: string[];
}

// Perhatian & Ijin isinya murni daftar dari DB. Dulu LLM yang menuliskannya,
// dengan dua akibat: (a) nama bisa salah salin, (b) kalau jawaban LLM kena
// plafon token, section ini — yang justru paling dituntut tindak lanjut —
// hilang tanpa jejak karena posisinya paling bawah.
export function blokDaftar(d: DaftarNama): string {
  const bagian: string[] = ["*Perhatian*"];
  if (d.non_reporters.length) bagian.push(`• Belum report (${d.non_reporters.length}): ${d.non_reporters.join(", ")}`);
  if (d.no_plan.length) bagian.push(`• Belum plan (${d.no_plan.length}): ${d.no_plan.join(", ")}`);
  if (!d.non_reporters.length && !d.no_plan.length) bagian.push("• (semua wajib user sudah submit)");
  if (d.on_leave.length) bagian.push("", "*Ijin*", `• ${d.on_leave.join(", ")}`);
  return bagian.join("\n");
}

// Buang section Perhatian/Ijin versi LLM (kalau masih nekat menulis), lalu
// tempel versi dari DB di akhir.
export function paksaDaftar(summary: string, d: DaftarNama): string {
  const lines = summary.split("\n");
  const keep: string[] = [];
  let buang = false;
  for (const l of lines) {
    if (isJudulSection(l)) buang = /^\*(perhatian|ijin|izin)\*$/i.test(l.trim());
    if (!buang) keep.push(l);
  }
  while (keep.length && keep[keep.length - 1].trim() === "") keep.pop();
  return `${keep.join("\n")}\n\n${blokDaftar(d)}`;
}

// Jawaban LLM yang kena plafon token berhenti di tengah kalimat — tak ada error,
// pesan tetap terkirim separuh. Tandai supaya pembaca tahu ada yang hilang.
export function tandaiTerpotong(summary: string): string {
  const akhir = summary.trimEnd();
  const barisAkhir = akhir.split("\n").pop() ?? "";
  const utuh = /[.!?)\]]$/.test(barisAkhir) || barisAkhir.trim() === "" || isJudulSection(barisAkhir);
  return utuh ? summary : `${akhir} …\n_(ringkasan terpotong — lihat detail di dashboard)_`;
}

export interface DailySummaryResult {
  sent: boolean;
  skipped?: "no-activity";
  error?: string;
  dryRun?: boolean;
  to?: string;
  model?: string;
  rows?: number;
  payload?: string;
  /** 308: tautan halaman detail /ds/<token> (versi ringkas). */
  link?: string;
}

export async function runDailySummary(
  opts: { dryRun?: boolean; target?: string } = {},
): Promise<DailySummaryResult> {
  const sql = db();
  const target = opts.target || process.env.DAILY_SUMMARY_TARGET || HOD_SQUAD_JID;

  // Aktivitas hari ini — UNION AM-mode (activity_log) + TODO-mode (report_data).
  const rows = await sql`
    SELECT mu.nama AS nama, mu.cabang AS area, COALESCE(al.customer_name, '') AS customer,
           COALESCE(al.hasil, '') AS hasil, COALESCE(al.next_action, '') AS next_action,
           COALESCE(sp.tujuan, al.tujuan, '') AS tujuan, COALESCE(al.is_unmatched, false) AS is_unmatched
    FROM activity_log al
    JOIN master_user mu ON mu.am_id = al.am_id
    LEFT JOIN sales_plan sp ON sp.id = al.plan_id
    WHERE al.tanggal = CURRENT_DATE
    UNION ALL
    SELECT mu.nama, mu.cabang, '' AS customer,
           COALESCE(item->>'task', '') AS hasil, COALESCE(item->>'result', '') AS next_action,
           '' AS tujuan, (COALESCE(item->>'status', 'matched') = 'unmatched') AS is_unmatched
    FROM sales_todo st
    JOIN master_user mu ON mu.am_id = st.am_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(st.report_data, '[]'::jsonb)) AS item
    WHERE st.tanggal = CURRENT_DATE AND st.reported = TRUE
    ORDER BY nama
  `;

  const [stats] = await sql`
    WITH am AS (SELECT am_id, is_unmatched FROM activity_log WHERE tanggal = CURRENT_DATE),
    todo_items AS (
      SELECT st.am_id, COALESCE(item->>'status', 'matched') AS status
      FROM sales_todo st CROSS JOIN LATERAL jsonb_array_elements(COALESCE(st.report_data, '[]'::jsonb)) AS item
      WHERE st.tanggal = CURRENT_DATE AND st.reported = TRUE
    )
    SELECT
      (SELECT count(DISTINCT am_id)::int FROM (SELECT am_id FROM am UNION SELECT am_id FROM todo_items) u) AS anggota_aktif,
      ((SELECT count(*) FROM am) + (SELECT count(*) FROM todo_items))::int AS total_report,
      ((SELECT count(*) FROM am WHERE is_unmatched = false) + (SELECT count(*) FROM todo_items WHERE status <> 'unmatched'))::int AS matched,
      ((SELECT count(*) FROM am WHERE is_unmatched = true) + (SELECT count(*) FROM todo_items WHERE status = 'unmatched'))::int AS unmatched,
      (SELECT count(DISTINCT am_id)::int FROM (
         SELECT am_id FROM sales_plan WHERE tanggal = CURRENT_DATE
         UNION SELECT am_id FROM sales_todo WHERE tanggal = CURRENT_DATE) p) AS anggota_plan
  `;

  if (rows.length === 0 && Number(stats?.anggota_plan ?? 0) === 0) {
    return { sent: false, skipped: "no-activity" };
  }

  const [wajib] = await sql`
    SELECT count(*)::int AS n FROM master_user mu
    WHERE mu.aktif AND COALESCE(mu.wajib_plan_report, true)
      AND NOT EXISTS (SELECT 1 FROM user_leave ul WHERE ul.am_id = mu.am_id AND CURRENT_DATE BETWEEN ul.start_date AND ul.end_date)
  `;

  // 308: `pendek` = panggilan untuk pesan WA ringkas; nama lengkap tetap untuk halaman detail & versi lengkap.
  const noPlan = await sql`
    SELECT COALESCE(mu.nama, mu.panggilan, mu.wa_number) AS nm,
           COALESCE(NULLIF(btrim(mu.panggilan), ''), mu.nama, mu.wa_number) AS pendek FROM master_user mu
    WHERE mu.aktif AND COALESCE(mu.wajib_plan_report, true)
      AND NOT EXISTS (SELECT 1 FROM user_leave ul WHERE ul.am_id = mu.am_id AND CURRENT_DATE BETWEEN ul.start_date AND ul.end_date)
      AND NOT EXISTS (SELECT 1 FROM sales_plan WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE)
      AND NOT EXISTS (SELECT 1 FROM sales_todo WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE)
    ORDER BY mu.nama
  `;
  const nonReporters = await sql`
    SELECT COALESCE(mu.nama, mu.panggilan, mu.wa_number) AS nm,
           COALESCE(NULLIF(btrim(mu.panggilan), ''), mu.nama, mu.wa_number) AS pendek FROM master_user mu
    WHERE mu.aktif AND COALESCE(mu.wajib_plan_report, true)
      AND NOT EXISTS (SELECT 1 FROM user_leave ul WHERE ul.am_id = mu.am_id AND CURRENT_DATE BETWEEN ul.start_date AND ul.end_date)
      AND (EXISTS (SELECT 1 FROM sales_plan WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE)
           OR EXISTS (SELECT 1 FROM sales_todo WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE))
      AND NOT EXISTS (SELECT 1 FROM activity_log WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE)
      AND NOT EXISTS (SELECT 1 FROM sales_todo WHERE am_id = mu.am_id AND tanggal = CURRENT_DATE AND reported)
    ORDER BY mu.nama
  `;
  const onLeave = await sql`
    SELECT COALESCE(mu.nama, mu.panggilan, mu.wa_number) || ' (' || COALESCE(ul.jenis, 'ijin') || ')' AS nm,
           COALESCE(NULLIF(btrim(mu.panggilan), ''), mu.nama, mu.wa_number) || ' (' || COALESCE(ul.jenis, 'ijin') || ')' AS pendek
    FROM user_leave ul JOIN master_user mu ON mu.am_id = ul.am_id
    WHERE mu.aktif AND COALESCE(mu.wajib_plan_report, true) AND CURRENT_DATE BETWEEN ul.start_date AND ul.end_date
    ORDER BY mu.nama
  `;

  const daftar: DaftarNama = {
    no_plan: noPlan.map((r) => String(r.nm)).filter(Boolean),
    non_reporters: nonReporters.map((r) => String(r.nm)).filter(Boolean),
    on_leave: onLeave.map((r) => String(r.nm)).filter(Boolean),
  };
  const pendek: DaftarNama = {
    no_plan: noPlan.map((r) => String(r.pendek ?? r.nm)).filter(Boolean),
    non_reporters: nonReporters.map((r) => String(r.pendek ?? r.nm)).filter(Boolean),
    on_leave: onLeave.map((r) => String(r.pendek ?? r.nm)).filter(Boolean),
  };

  const { hari, tanggal } = hariTanggal();
  const st: StatsDaily = {
    anggota_aktif: Number(stats?.anggota_aktif ?? 0),
    total_report: Number(stats?.total_report ?? 0),
    matched: Number(stats?.matched ?? 0),
    unmatched: Number(stats?.unmatched ?? 0),
    wajib_total: Number(wajib?.n ?? 0),
  };
  const { status, data } = await callAi("/daily-summary", {
    hari,
    tanggal,
    stats: {
      ...st,
      matched_pct: matchedPct(st),
      anggota_plan: Number(stats?.anggota_plan ?? 0),
    },
    rows: rows.map((r) => ({
      nama: String(r.nama ?? ""),
      area: r.area ? String(r.area) : null,
      customer: String(r.customer ?? ""),
      hasil: String(r.hasil ?? ""),
      next_action: String(r.next_action ?? ""),
      tujuan: r.tujuan ? String(r.tujuan) : null,
      is_unmatched: Boolean(r.is_unmatched),
    })),
    ...daftar,
    dry_run: aiDryRun(),
  });

  if (status !== 200) return { sent: false, error: `services/ai ${status}`, rows: rows.length };
  let summary = String(data.summary ?? "");
  if (summary.length < 50) return { sent: false, error: "AI returned empty/short", rows: rows.length };
  // model "dry-run" = services/ai sengaja tak memanggil LLM (AI_DRY_RUN atau
  // OPENROUTER_API_KEY tak terbaca) dan `summary` berisi dump prompt, bukan
  // ringkasan. callAi cuma menolak "dry-run-fallback", jadi yang ini dulu lolos
  // dan terkirim ke grup (5 Nov 2026). Pratinjau (opts.dryRun) tetap boleh lihat.
  if (data.dry_run && !opts.dryRun) {
    console.error(`[daily-summary] services/ai mode dry-run (model=${String(data.model ?? "")}) — TIDAK disimpan & TIDAK dikirim.`);
    return { sent: false, error: "services/ai mode dry-run (LLM tidak dipanggil) — cek OPENROUTER_API_KEY / AI_DRY_RUN", rows: rows.length };
  }

  // Layer-2 anti-halusinasi (port pelajaran legacy ai-placeholder-hallucination):
  // prompt-only "jangan ngarang tanggal" gagal ~10% → paksa baris header tanggal
  // pakai nilai bash-known. Header format: "📊 *Daily Summary — {hari}, {tanggal}*".
  summary = summary.replace(/^.*Daily Summary\b.*$/m, `📊 *Daily Summary — ${hari}, ${tanggal}*`);
  summary = paksaOverview(summary, st);
  summary = tandaiTerpotong(summary);
  summary = paksaDaftar(summary, daftar);

  // Simpan untuk arsip/inspeksi (monitor_digest kind='daily').
  const dateStr = wibNow().toISOString().slice(0, 10);
  const jam = wibNow().toISOString().slice(11, 16);
  await upsertDigests([{ kind: "daily", tanggal: dateStr, waktu: jam, content: summary, source_file: "generated" }]);

  // 308 (keputusan product owner 11 Nov 2026): grup menerima versi RINGKAS + tautan halaman detail publik
  // /ds/<token>. DAILY_SUMMARY_FORMAT=lengkap = kembali ke pesan panjang. Tanpa WEB_PUBLIC_URL, atau simpan tautan
  // gagal, otomatis versi lengkap (lebih baik panjang daripada tautan mati).
  let pesan = summary;
  let link: string | null = null;
  const base = (process.env.WEB_PUBLIC_URL || "").replace(/\/+$/, "");
  if ((process.env.DAILY_SUMMARY_FORMAT ?? "ringkas").toLowerCase() !== "lengkap" && base) {
    try {
      // 311: TUA per HOD — gagal di sini tak boleh menghentikan ringkasan (tanpa baris TUA saja)
      let hod: HodPeta[] = [];
      let tua: ItemTua[] = [];
      let tuaSumber: string | null = null;
      try {
        hod = await muatPetaHod();
        const t = await muatTuaHariIni(dateStr);
        tuaSumber = t.sumber;
        tua = petakanTua(t.baris, await muatOrangPeta(), hod);
      } catch (e) {
        console.error("[daily-summary] TUA/HOD gagal dimuat — tanpa TUA:", (e as Error).message);
        tuaSumber = null;
      }
      const token = opts.dryRun ? "PRATINJAU-TOKEN-0000000"
        : await simpanTautan({ tanggal: dateStr, hari, label: tanggal, stats: st, daftar, content: summary, hod, tua, tua_sumber: tuaSumber });
      link = tautanDs(base, token);
      pesan = formatWaRingkas({ hari, tanggal, stats: st, pendek, highlight: uraiRingkasan(summary).highlight[0] ?? null, link,
                                tua: barisTuaWa(tuaSumber, tua, hod), jam: jam.replace(":", ".") });
    } catch (e) {
      console.error("[daily-summary] simpan tautan gagal — kirim versi lengkap:", (e as Error).message);
    }
  }

  if (opts.dryRun) {
    return { sent: false, dryRun: true, to: target, model: String(data.model ?? ""), rows: rows.length, payload: pesan, ...(link ? { link } : {}) };
  }
  const g = await sendViaWaGateway(target, pesan);
  return { sent: g.sent, to: target, model: String(data.model ?? ""), dryRun: Boolean(data.dry_run), rows: rows.length, ...(link ? { link } : {}) };
}
