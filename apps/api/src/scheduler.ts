import nodeCron, { type ScheduledTask } from "node-cron";
import { catatJalan } from "./repo/job-run.js";
import { runAgenda, runDireksi, runDireksiLewatBatas, runLewatBatasHod, runPendapatBelumMasuk, runPenawaranPagi, runSegarkanReferensi, runVerifikasiBulan6 } from "./repo/kso-jadwal.js";

import { db, isDbEnabled } from "./db.js";
import {
  runArWatch,
  runCollectionDrafter,
  runDistillationCascade,
  runPipelineAuthenticity,
  runAnomalyDetection,
  runSalesDocDrafter,
  runProductIntelligence,
  runSentimentExtraction,
  runSpiderNetwork,
  runExecutiveSynthesis,
  runCoachingSynthesis,
  runPeopleAnalytics,
} from "./repo/agents.js";
import { runReminders } from "./repo/reminder.js";
import { runMaintenanceReminders } from "./repo/maintenance.js";
import { runHodDaily, runMissStreakEscalation } from "./repo/hodreminder.js";
import { runDisiplinWeekly } from "./repo/disiplin-am.js";
import { runGeoSweep } from "./repo/geowatch.js";
import { runVisitWeeklyRecap } from "./repo/visitweekly.js";
import { generateRekap, generateResume } from "./repo/monitor.js";
import {
  syncAccurateInvoices, syncSalesOrders, syncDeliveryOrders, syncCustomers,
  syncSalesOrderItems, syncDeliveryOrderItems,
  syncItems, syncItemStockBranch, syncFixedAssets, refreshOpenInvoices, syncPurchaseOrders, syncReceiveItems, syncPurchaseInvoices,
} from "./repo/accurateSync.js";
import { syncBiayaArea } from "./repo/biaya-area-sync.js";
import { runPlanCheck, runReportCheck } from "./repo/compliance.js";
import { runNotifTua } from "./repo/notiftua.js";
import { runSeninBrief } from "./repo/senin-brief.js";
import { runDirekturInbox } from "./repo/direktur-inbox.js";
import { runRingkasanSalesArea } from "./repo/sales-area-ringkasan.js";
import { runSoPacingAlert } from "./repo/so-pacing.js";
import { runDailySummary } from "./repo/dailysummary.js";
import { runRaportNarrative } from "./repo/raportnarrative.js";
import { runWeeklyReport } from "./repo/weeklyreport.js";
import { mirrorFreshness } from "./repo/mirror-health.js";
import { runDetectLeaveScan } from "./repo/detectleave.js";
import { runGaAduanScan } from "./repo/ga-aduan-wa.js";
import { runExtractCompetitor } from "./repo/extractcompetitor.js";
import { runWeekendBriefing } from "./repo/weekendbriefing.js";
import { runWeeklyBriefing } from "./repo/weekly-briefing.js";
import { runPolaKomunikasi } from "./repo/polakomunikasi.js";
import { runRefreshMembers } from "./repo/listmembers.js";
import { runNotifQuota } from "./repo/notifquota.js";
import { evaluateSalesAlerts } from "./repo/sales-analytics-alert-eval.js";
import { computeNpk, currentPeriod } from "./repo/npk.js";
import { computeNpkAm } from "./repo/npk-am.js";
import {
  computePeriode as computeInsentifPeriode, semuaAmBerTier, periodeHppDefault,
} from "./repo/insentif.js";
import { runCashinResume } from "./repo/cashin.js";
import { snapshotLastWeek } from "./repo/watchpoint-weekly.js";
import { runPreVisitCheck } from "./repo/pickup-plan.js";
import { runEdWatch } from "./repo/stock-batch.js";
import { runVehicleAlerts } from "./repo/vehicle.js";
import { runMaintenanceAlerts, runGaMaintenanceBscFeed } from "./repo/ga-maintenance.js";
import { runGaHelpdeskOverdueAlert, runGaHelpdeskBscFeed } from "./repo/ga-helpdesk.js";
import { runAuditFindingApprovalReminder } from "./repo/audit-finding.js";
import { runApprovalSla } from "./repo/approval.js";
import { runLpseTenderReminder } from "./repo/lpse-tender.js";
import { runLeadAging } from "./repo/lead.js";
import { runDealDormant } from "./repo/deal-dormant.js";
import { runTrialReminder } from "./repo/demo-trial.js";
import { runRekapKesehatanKso } from "./repo/kso-kesehatan.js";
import { runRekapSuplaiKso } from "./repo/kso-suplai.js";
import { susunDraft, bulanDepan } from "./repo/jadwal-teknisi.js";
import { runInvoiceReminder, runOverdueRecap } from "./repo/faktur.js";
import { runRekapDoBelumFaktur } from "./repo/do-belum-faktur.js";
import { runTutupBukuCountdown } from "./repo/tutup-buku.js";
import { runCekFakturisDiam, runRekapFakturis } from "./repo/fakturis-diam.js";
import { prosesRevisiSesudahSync, revisiAktif } from "./repo/revisi-faktur.js";
import { cekAktif, runCekHarian } from "./repo/cek-keluar.js";
import { runRekapKualitas } from "./repo/sales-command.js";
import { terapkanKpiBulan } from "./repo/kpi-measure.js";
import { tandaiTidakRealisasi } from "./repo/teknisi-efek.js";
import { bersihkanFotoStart, ingatkanBelumReport, teknisiFotoStartRetensiAktif, teknisiStartReminderAktif } from "./repo/teknisi-start.js";
import { ingatkanFotoKurang, teknisiFotoIngatAktif } from "./repo/teknisi-plan-report.js";
import { sendViaWaGateway } from "./wasend.js";

// Penjadwal agen in-process (Blueprint v2.3). Default MATI — aktif hanya bila
// AGENT_SCHEDULE_ENABLED=true. Tiap run tetap menulis ke audit_log via repo
// agen, jadi eksekusi terjadwal pun ter-governance & auditable (Layer 4).
//
// Cadence default mengikuti Blueprint: A1 (distillation cascade / rekap) tiap
// 5 jam; A2 (AR aging watch) tiap pagi 08:00. Override lewat env cron-expr.

interface JobDef {
  id: string;
  expr: string;
  run: () => Promise<unknown>;
}

export interface ScheduleStatus {
  enabled: boolean;
  timezone: string;
  jobs: { id: string; expr: string; valid: boolean }[];
}

let status: ScheduleStatus = { enabled: false, timezone: "", jobs: [] };

// ── Papan status job (migrasi 275) ──────────────────────────────────────────────
// `cron` di file ini = pembungkus node-cron: SETIAP eksekusi job dicatat ke job_run lewat
// catatJalan(). Nama job diambil dari `live.push("nama=expr")` yang selalu mengikuti
// cron.schedule() di tiap blok (59 pasang per 4 Nov) — jadi job baru otomatis tercatat asal
// mengikuti pola yang sama. Lihat repo/job-run.ts.
interface SlotJob { nama: string | null; expr: string; task?: ScheduledTask }
const terdaftar = new Map<string, SlotJob>();
const MISSED_TOLERANCE_MS = 30_000;
let slotTerakhir: SlotJob | null = null;

const cron = {
  // Ekspresi tak valid dulu dilewati DIAM-DIAM (pola `if (enabled && cron.validate(expr))`
  // di bawah) — Senin Brief hilang 8 hari tanpa jejak karena env berkutip. Sekarang
  // tercatat di log; JSON.stringify memperlihatkan kutip/spasi yang menyusup.
  validate(expr: string): boolean {
    const ok = nodeCron.validate(expr);
    if (!ok) console.warn(`[scheduler] ekspresi cron TIDAK VALID, job dilewati: ${JSON.stringify(expr)}`);
    return ok;
  },
  // Toleransi telat: bawaan node-cron 4 hanya 1 dtk — tick yang telat >1 dtk (event loop
  // sibuk, Mac bangun dari sleep) DIBUANG diam-diam, bukan ditunda. Begitulah detect-leave,
  // accurate-po-sync, sales-alert-eval dkk. tak jalan 11/15/16 Nov tanpa jejak di job_run.
  // 30 dtk menelan jeda event loop wajar; sleep berjam-jam tetap dilewati (sengaja — job
  // basi tak perlu menyusul). Yang tetap terlewat kini tercatat di log.
  schedule(expr: string, fn: () => unknown, opts?: Parameters<typeof nodeCron.schedule>[2]): ScheduledTask {
    const slot: SlotJob = { nama: null, expr };
    const task = nodeCron.schedule(
      expr,
      () => catatJalan(slot.nama ?? `tanpa-nama ${expr}`, expr, () => task.getNextRun(), fn),
      { missedExecutionTolerance: MISSED_TOLERANCE_MS, ...opts },
    );
    // Listener ini sekaligus menggantikan peringatan bawaan node-cron (yang tanpa nama job).
    task.on("execution:missed", (ctx) => {
      console.warn(
        `[scheduler] run TERLEWAT (telat >${MISSED_TOLERANCE_MS} ms): ${slot.nama ?? expr} @ ${ctx.date?.toISOString?.() ?? "?"}`,
      );
    });
    slot.task = task;
    slotTerakhir = slot;
    return task;
  },
};

function namaiJob(entri: string): void {
  const slot = slotTerakhir;
  if (!slot) return;
  slotTerakhir = null;
  slot.nama = entri.split("=")[0];
  terdaftar.set(slot.nama, slot);
}

/** Job yang benar-benar terjadwal di proses ini (saklarnya nyala) + jadwal berikutnya. */
export function jadwalTerdaftar(): { nama: string; expr: string; berikut: string | null }[] {
  return [...terdaftar.values()].map((s) => ({
    nama: s.nama!,
    expr: s.expr,
    berikut: s.task?.getNextRun()?.toISOString() ?? null,
  }));
}

export function getScheduleStatus(): ScheduleStatus {
  return status;
}

const TZ = (): string => process.env.AGENT_CRON_TZ ?? "Asia/Jakarta";

// Tanggal & jam WIB (UTC+7) untuk job monitor — selaras dgn endpoint /monitor/*/generate.
const wibNow = (): Date => new Date(Date.now() + 7 * 3600 * 1000);
const wibDate = (): string => wibNow().toISOString().slice(0, 10);
const wibJam = (): string => wibNow().toISOString().slice(11, 16);

// Hari kerja WIB: bukan Sabtu/Minggu & bukan libur (master_holiday).
async function isWorkday(): Promise<boolean> {
  const wib = wibNow();
  const dow = wib.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  try {
    const [h] = await db()`SELECT 1 FROM master_holiday WHERE tanggal = ${wib.toISOString().slice(0, 10)} LIMIT 1`;
    return !h;
  } catch {
    return true;
  }
}

export function startScheduler(): ScheduleStatus {
  const enabled = (process.env.AGENT_SCHEDULE_ENABLED ?? "false").toLowerCase() === "true";
  // Per-agen: AGENT_<ID>_ENABLED=true (mis. AGENT_A11_ENABLED) menyalakan SATU
  // agen A1-12 tanpa menghidupkan semuanya (A8/A10 ber-LLM → mahal). Pengisi
  // /hitl = A4+A5, pengisi /coaching = A11 — tanpa ini kedua halaman kosong
  // selama AGENT_SCHEDULE_ENABLED=false (kondisi prod sejak awal).
  const agentOn = (id: string): boolean =>
    enabled || (process.env[`AGENT_${id}_ENABLED`] ?? "false").toLowerCase() === "true";
  // Gating granular: reminder (AM note + HOD) bisa nyala SENDIRI tanpa memicu
  // A1-12 / monitor / accurate-sync (yang ikut AGENT_SCHEDULE_ENABLED).
  const remindersEnabled = (process.env.REMINDER_SCHEDULE_ENABLED ?? "false").toLowerCase() === "true";
  // Eskalasi kepatuhan (F57): AM miss plan/report N hari-kerja berturut → rekap ke
  // grup HoD. Flag SENDIRI (default off) supaya tak surprise-kirim WA saat deploy.
  const missEscalationEnabled = (process.env.MISS_ESCALATION_ENABLED ?? "false").toLowerCase() === "true";
  // ED Watch (F38): pindai batch ber-ED, kirim peringatan saat melintasi ambang
  // 90/60/30 hari. Flag SENDIRI (default off) — mengirim WA.
  const edWatchEnabled = (process.env.ED_WATCH_ENABLED ?? "false").toLowerCase() === "true";
  // Rekap kunjungan mingguan (F16): volume kunjungan minggu lalu vs target per AM.
  // Flag SENDIRI (default off) — sama alasannya: jangan kirim WA tanpa diminta.
  const visitWeeklyEnabled = (process.env.VISIT_WEEKLY_ENABLED ?? "false").toLowerCase() === "true";
  const disiplinWeeklyEnabled = (process.env.DISIPLIN_WEEKLY_ENABLED ?? "false").toLowerCase() === "true";
  // Sweep harian "foto visit tanpa koordinat" → grup AM. Flag SENDIRI (default
  // off) karena mengirim WA; target grup dari GEO_SWEEP_WA_TARGET /
  // COMPLIANCE_AM_GROUP / REMINDER_WA_TARGET.
  const geoSweepEnabled = (process.env.GEO_SWEEP_ENABLED ?? "false").toLowerCase() === "true";
  // Cek pra-trip Kirim-Tagih H-1 (F45): verifikasi hari libur + PIC untuk trip
  // besok, kirim ke nomor kurir masing-masing. Flag SENDIRI (default off).
  const preVisitEnabled = (process.env.PREVISIT_CHECK_ENABLED ?? "false").toLowerCase() === "true";
  // accurate-sync (puller invoice, read-only ke API Accurate, tanpa kirim WA)
  // bisa nyala SENDIRI tanpa ikut menyalakan A1-12 / monitor.
  const accurateEnabled = (process.env.ACCURATE_SCHEDULE_ENABLED ?? "false").toLowerCase() === "true";
  // monitor rekap/resume (GENERATE-ONLY, simpan ke monitor_digest, tanpa kirim WA)
  // bisa nyala SENDIRI tanpa ikut menyalakan A1-12 / accurate-sync.
  const monitorEnabled = (process.env.MONITOR_SCHEDULE_ENABLED ?? "false").toLowerCase() === "true";
  // notif-tua (port notif_tua.sh) — KIRIM WA item TUA dari resume ke grup tujuan.
  // Nyala sendiri; hanya dijadwalkan bila NOTIF_TUA_TARGET di-set (anti broadcast
  // tak sengaja). Butuh resume → praktis berpasangan dgn monitor generate.
  const notifTuaEnabled = (process.env.NOTIF_TUA_ENABLED ?? "false").toLowerCase() === "true";
  // daily-summary (port wrg-daily.sh daily_summary) — KIRIM ringkasan harian AI
  // ke grup HOD Squad, 22:00 hari kerja. Nyala sendiri via flag.
  const dailySummaryEnabled = (process.env.DAILY_SUMMARY_ENABLED ?? "false").toLowerCase() === "true";
  // raport-narrative (Fase 3) — generate narasi AI Raport 360 semua karyawan,
  // 23:00 hari kerja. Display-only (bukan broadcast WA).
  const raportNarrativeEnabled = (process.env.RAPORT_NARRATIVE_ENABLED ?? "false").toLowerCase() === "true";
  // weekly-report (port cron_weekly_report.sh) — KPI mingguan ke HOD Squad, Senin 07:00.
  const weeklyReportEnabled = (process.env.WEEKLY_REPORT_ENABLED ?? "false").toLowerCase() === "true";
  // detect-leave (port detect_leave.sh) — scan grup HRD tiap 10 menit, deteksi
  // izin/sakit/cuti via LLM + approval admin. KIRIM WA ke grup HRD.
  const detectLeaveEnabled = (process.env.DETECT_LEAVE_ENABLED ?? "false").toLowerCase() === "true";
  // ga-aduan-scan — pindai grup WA "Aduan GA" tiap 10 menit, catat aduan jadi
  // tiket Helpdesk GA + balasan staf GA jadi progres/selesai (LLM flash-lite).
  // TANPA kirim WA.
  const gaAduanScanEnabled = (process.env.GA_ADUAN_SCAN_ENABLED ?? "false").toLowerCase() === "true";
  // extract-competitor (port extract_competitor.sh) — LLM ekstrak sebutan
  // kompetitor dari activity_log → competitor_intel. TANPA kirim WA. Harian 23:00.
  const extractCompetitorEnabled = (process.env.EXTRACT_COMPETITOR_ENABLED ?? "false").toLowerCase() === "true";
  // weekend-briefing (port briefing_weekend.sh) — briefing direktur dari resume
  // 7 hari, GENERATE-ONLY (simpan kind='briefing', tanpa kirim WA). Sabtu & Minggu 07:00.
  const weekendBriefingEnabled = (process.env.WEEKEND_BRIEFING_ENABLED ?? "false").toLowerCase() === "true";
  // pola-komunikasi (port pola_komunikasi.sh) — profil pola per-grup, GENERATE-ONLY
  // (isi monitor_pola.content, feeds weekend-briefing), nightly 23:30.
  const polaEnabled = (process.env.POLA_ENABLED ?? "false").toLowerCase() === "true";
  // list-members (port list_members.sh, versi pragmatis) — sync roster master_user
  // → monitor_member. Tanpa WA/LLM. Harian 22:30.
  const listMembersEnabled = (process.env.LIST_MEMBERS_ENABLED ?? "false").toLowerCase() === "true";
  // notif-quota (port notif_quota.sh) — probe OpenRouter key/limit → alert owner WA. Tiap 6 jam.
  const notifQuotaEnabled = (process.env.NOTIF_QUOTA_ENABLED ?? "false").toLowerCase() === "true";
  const salesAlertEvalEnabled = (process.env.SALES_ALERT_EVAL_ENABLED ?? "false").toLowerCase() === "true";
  // npk-compute (F66) — recompute NPK 8 HoD utk semester BERJALAN, harian 01:00.
  // Display-only (isi npk_score_semester + npk_aspect_score, tanpa WA/LLM). Sebelum
  // ada job ini compute cuma lewat POST /npk/compute manual → angka bisa basi berhari-hari.
  const npkComputeEnabled = (process.env.NPK_COMPUTE_ENABLED ?? "false").toLowerCase() === "true";
  // insentif-compute (F67) — hitung ulang insentif bulan BERJALAN + bulan LALU tiap
  // dini hari. Display-only (tanpa WA/LLM); yang membuatnya perlu berkala adalah
  // pelunasan: sebuah faktur baru masuk hitungan setelah lunas, dan pelunasan bulan
  // Agustus bisa terjadi di bulan Oktober. Tanpa job ini angka hanya berubah kalau
  // ada yang menekan tombol hitung ulang.
  //
  // Rekap yang sudah lewat tahap review TIDAK ditimpa (computePeriode.paksa=false) —
  // job harian tak boleh mengubah angka yang sudah ditandatangani orang.
  const insentifComputeEnabled = (process.env.INSENTIF_COMPUTE_ENABLED ?? "false").toLowerCase() === "true";
  // watchpoint-snapshot — bekukan metric computed MINGGU LALU tiap Senin dini hari,
  // sebelum job lain menggeser angka. Tanpa ini papan Weekly tak punya riwayat:
  // metric computed dihitung live sehingga minggu lewat ikut berubah tiap dibuka.
  const watchpointSnapshotEnabled = (process.env.WATCHPOINT_SNAPSHOT_ENABLED ?? "false").toLowerCase() === "true";
  // ga-maintenance-alert (F137) — reminder due-date jadwal maintenance aset GA.
  const gaMaintenanceAlertEnabled = (process.env.GA_MAINTENANCE_ALERT_ENABLED ?? "false").toLowerCase() === "true";
  // ga-maintenance-bsc-feed (F137) — auto-isi kpi_measurement Dito bulanan
  // (preseden pertama auto-feed, sebelumnya semua manual lewat UI).
  const gaMaintenanceBscEnabled = (process.env.GA_MAINTENANCE_BSC_ENABLED ?? "false").toLowerCase() === "true";
  // ga-helpdesk-overdue (F139) — alert SLA tiket helpdesk terlewati ke
  // assignee + Husni (fixed, RACI: 1 HoD utk seluruh proses). Flag SENDIRI
  // (default off) — mengirim WA.
  const gaHelpdeskOverdueEnabled = (process.env.GA_HELPDESK_OVERDUE_ENABLED ?? "false").toLowerCase() === "true";
  // ga-helpdesk-bsc-feed (F139) — auto-isi kpi_measurement Dito ('SLA
  // compliance %'), bulanan. Display-only, tanpa WA.
  const gaHelpdeskBscEnabled = (process.env.GA_HELPDESK_BSC_ENABLED ?? "false").toLowerCase() === "true";
  // audit-finding-reminder (F60) — WA ke anggota grup tahap approval yang
  // pending & telat >N hari (dedup harian via reminded_at). Flag SENDIRI
  // (default off) — mengirim WA.
  const auditFindingReminderEnabled = (process.env.AUDIT_FINDING_REMINDER_ENABLED ?? "false").toLowerCase() === "true";
  // approval-sla (F11 kanonik) — pengingat ke approver saat tahap lewat
  // sla_jam alurnya, eskalasi ke Direktur saat lewat 2×. Flag SENDIRI
  // (default off) — mengirim WA.
  const approvalSlaEnabled = (process.env.APPROVAL_SLA_ENABLED ?? "false").toLowerCase() === "true";
  // kpi-measure — auto-isi kpi_measurement KPI sales dari data operasional
  // (kunjungan, kepatuhan plan-report, revenue, customer baru, prospek).
  // Cakupannya sengaja sempit: hanya KPI yang punya sumber tak-ambigu; sisanya
  // dibiarkan kosong. Display-only, tanpa WA. Idempoten (upsert per kpi+periode)
  // sehingga aman dijalankan tiap hari — bulan berjalan ikut disegarkan, bukan
  // cuma dibekukan sekali di akhir bulan.
  const kpiMeasureEnabled = (process.env.KPI_MEASURE_ENABLED ?? "false").toLowerCase() === "true";
  // lpse-tender-reminder (F20) — WA ke PIC kalau tender LPSE/E-Catalog macet
  // >N hari di status berjalan (belum selesai). Flag SENDIRI (default off).
  const lpseTenderReminderEnabled = (process.env.LPSE_TENDER_REMINDER_ENABLED ?? "false").toLowerCase() === "true";
  // F65 — pengingat lead belum dihubungi (AM ≥3 hari kerja, HoD ≥7). DM per orang;
  // MATI sampai user menentukan penerimanya (keputusan 13 Okt 2026).
  const leadAgingEnabled = (process.env.LEAD_AGING_ENABLED ?? "false").toLowerCase() === "true";
  // F18 — pengingat trial yang sudah berakhir tapi belum dicatat hasilnya (DM ke AM). MATI by default.
  const trialReminderEnabled = (process.env.TRIAL_REMINDER_ENABLED ?? "false").toLowerCase() === "true";
  // F73 — rekap mingguan kesehatan KSO ke HoD (faskes yang baru memburuk) +
  // snapshot pembandingnya. MATI by default (keputusan user 13 Okt 2026).
  const ksoKesehatanEnabled = (process.env.KSO_KESEHATAN_REKAP_ENABLED ?? "false").toLowerCase() === "true";
  // F7 — rekap mingguan suplai reagen KSO: faskes × jenis alat yang baru telat order ke
  // HoD + item stok kurang ke KSO_SUPLAI_PO_HOD. Default MATI.
  const ksoSuplaiEnabled = (process.env.KSO_SUPLAI_REKAP_ENABLED ?? "false").toLowerCase() === "true";
  // F154 — susun draft jadwal kunjungan rutin teknisi bulan depan (tgl 20). Tanpa WA:
  // terbit tetap manual oleh HoD Aftersales. Default MATI.
  const jadwalRutinEnabled = (process.env.JADWAL_RUTIN_DRAFT_ENABLED ?? "false").toLowerCase() === "true";
  // F175 — item #PLAN Teknisi yang tak dilaporkan s/d kemarin → Plan Tidak Realisasi.
  // Tanpa WA (hanya menandai baris). Default MATI.
  const teknisiTidakRealisasiEnabled = (process.env.TEKNISI_TIDAK_REALISASI_ENABLED ?? "false").toLowerCase() === "true";
  // F175 #START (323): pengingat start-belum-report + retensi foto start. Saklar sendiri, default mati.
  const teknisiStartReminderEnabled = teknisiStartReminderAktif();
  const teknisiFotoStartRetensiEnabled = teknisiFotoStartRetensiAktif();
  // 336: pengingat foto wajib #REPORT (jumlah tes & kondisi alat) 30 menit sesudah report. Default mati.
  const teknisiFotoIngatEnabled = teknisiFotoIngatAktif();
  // deal-dormant (migrasi 273) — Pipeline Dormant 45 hari + gugur ke Lost 15 hari
  // kemudian. Default MATI; begitu dinyalakan pun default DRY-RUN (hitung + log,
  // tanpa tulis DB / WA) sampai DEAL_DORMANT_DRY_RUN=false secara sadar.
  const dealDormantEnabled = (process.env.DEAL_DORMANT_ENABLED ?? "false").toLowerCase() === "true";
  // F170 Komite KSO — irama forum Selasa/Kamis + lewat batas HOD + penawaran pagi + verifikasi bulan-6.
  const ksoJadwalEnabled = (process.env.KSO_JADWAL_ENABLED ?? "false").toLowerCase() === "true";
  // F10 — alarm fakturis diam (sesudah accurate-sync) + rekap mingguan beban akun fakturis. Default MATI.
  const fakturisDiamEnabled = (process.env.F10_SPOF_ENABLED ?? "false").toLowerCase() === "true";
  // F91 — reminder jatuh tempo invoice (D-7/D-day/overdue) ke Finance + AM.
  const invoiceReminderEnabled = (process.env.INVOICE_REMINDER_ENABLED ?? "false").toLowerCase() === "true";
  // accurate-stock-sync (F2) — refresh accurate_item.quantity tiap 5 menit,
  // dipakai #STOK (inbound.ts) supaya total stok tak basi. Flag SENDIRI,
  // TERPISAH dari accurate-sync (itu utk invoice/SO/DO, cadence 6x/hari).
  const accurateStockSyncEnabled = (process.env.ACCURATE_STOCK_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  // stok-gudang-sync (F37) — dideklarasikan di sini supaya ikut daftar `enabled` + gerbang `return`
  // (perbaikan main 79aeb810: tanpa ini job tak terjadwal bila semua saklar lain mati).
  const stockBranchEnabled = (process.env.STOCK_BRANCH_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  // accurate-fa-sync (F34) — cermin aset tetap harian. Sengaja HANYA flag sendiri
  // (tak ikut AGENT_SCHEDULE_ENABLED): sapuan ≈10 menit / 1.394 panggilan ke
  // Accurate, jadi dinyalakan eksplisit sesudah sinkron manual pertama dicek.
  const fixedAssetSyncEnabled = (process.env.ACCURATE_FA_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  // biaya-area-sync (F150 tahap 2) — tarik biaya operasional Accurate (read-only) + tanda area.
  // Flag sendiri: N+1 detail.do per dokumen, dinyalakan eksplisit sesudah sinkron manual pertama dicek.
  const biayaAreaSyncEnabled = (process.env.BIAYA_AREA_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  // accurate-open-refresh (#1840) — tarik ulang detail faktur OPEN yang basi (accurate-sync
  // cuma 7 hari terakhir). Flag sendiri: ±1.900 panggilan/sapuan, nyalakan eksplisit.
  const openRefreshEnabled = (process.env.ACCURATE_OPEN_REFRESH_ENABLED ?? "false").toLowerCase() === "true";
  // accurate-po-sync (F13, migrasi 205) — cermin PO Accurate ke PO Tracker.
  // Flag sendiri: sinkron pertama ±1.100 panggilan detail, dinyalakan
  // eksplisit sesudah sinkron manual pertama dicek.
  const poSyncEnabled = (process.env.ACCURATE_PO_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  const apInvoiceSyncEnabled = (process.env.AP_PURCHASE_INVOICE_SYNC_ENABLED ?? "false").toLowerCase() === "true";
  // cashin-resume (F-CASHIN) — jaring pengaman gerbang konfirmasi Finance.
  // Flag SENDIRI (default off) karena mengirim WA ke grup Finance.
  //
  // ⚠️ Job ini TIDAK mengirim apa pun ke Direktur. Sejak migrasi 178 resume
  // hanya sampai ke Direktur setelah Finance membalas "ya <kode>"; job ini cuma
  // membuat draft yang tertinggal dan mengingatkan draft yang menggantung.
  const cashinResumeEnabled = (process.env.CASHIN_RESUME_ENABLED ?? "false").toLowerCase() === "true";
  // senin-brief (F85) — Senin 06:30 nilai kesiapan materi 8 HoD atas minggu yang
  // baru tutup → simpan → WA ke Direktur. Flag SENDIRI (default off) dan SENGAJA
  // tak ikut AGENT_SCHEDULE_ENABLED: job ini mengirim WA ke Direktur.
  const seninBriefEnabled = (process.env.SENIN_BRIEF_ENABLED ?? "false").toLowerCase() === "true";
  // direktur-inbox (F59) — hari kerja pagi, digest WA antrean approval yang menunggu
  // Direktur (kosong = tak kirim). Flag SENDIRI (default off), tak ikut
  // AGENT_SCHEDULE_ENABLED: mengirim WA ke Direktur. WAJIB terdaftar di DUA tempat
  // di bawah (daftar `enabled:` DAN gerbang `return`) — lupa yang kedua = job tak jalan.
  const direkturInboxEnabled = (process.env.DIREKTUR_INBOX_ENABLED ?? "false").toLowerCase() === "true";
  // sales-area-ringkasan — WA "Sales Area Performance" (YTD/bulan/minggu/hari + top sales)
  // ke grup Koord HoD. Flag SENDIRI (default off), tak ikut AGENT_SCHEDULE_ENABLED.
  const salesAreaRingkasanEnabled = (process.env.SALES_AREA_RINGKASAN_ENABLED ?? "false").toLowerCase() === "true";
  // weekly-briefing (F63) — Senin 07:00: rekap+resume minggu lalu → briefing minggu depan
  // → tab "Briefing Mingguan" + WA berupa LINK ke Direktur. Flag SENDIRI (default off), tak
  // ikut AGENT_SCHEDULE_ENABLED: mengirim WA. WAJIB terdaftar di DUA tempat (lihat catatan F59).
  const weeklyBriefingEnabled = (process.env.WEEKLY_BRIEFING_ENABLED ?? "false").toLowerCase() === "true";
  // so-pacing (F21) — hari kerja 14:10, pacing sales bulan berjalan per region;
  // WA ke grup HoD HANYA kalau ada region <50% target prorata. Flag SENDIRI
  // (default off) — mengirim WA.
  const soPacingEnabled = (process.env.SO_PACING_ALERT_ENABLED ?? "false").toLowerCase() === "true";
  // pm-kalibrasi-reminder (F24) — WAJIB ikut gate agregat di bawah. Dulu dibaca
  // sesudah gate itu, jadi kalau hanya flag ini yang nyala, scheduler keluar
  // "tidak dijadwalkan" dan reminder PM tak pernah jalan (uji dev 12 Okt 2026,
  // kelas bug yang sama dgn KPI_MEASURE_ENABLED #1377).
  const pmKalibrasiEnabled = (process.env.PM_KALIBRASI_REMINDER_ENABLED ?? "false").toLowerCase() === "true";
  const pmKalibrasiExpr = process.env.PM_KALIBRASI_REMINDER_CRON ?? "0 8 * * *";
  const timezone = TZ();
  const jobs: JobDef[] = [
    {
      id: "A1",
      expr: process.env.A1_CRON ?? "0 */5 * * *",
      run: () => runDistillationCascade({}),
    },
    {
      id: "A2",
      expr: process.env.A2_CRON ?? "0 8 * * *",
      run: () => runArWatch(),
    },
    {
      // A3 setelah A2 (08:30) — AR aging fresh dulu baru draft penagihan.
      id: "A3",
      expr: process.env.A3_CRON ?? "30 8 * * *",
      run: () => runCollectionDrafter({}),
    },
    {
      // A4 audit keaslian pipeline tiap pagi (09:00).
      id: "A4",
      expr: process.env.A4_CRON ?? "0 9 * * *",
      run: () => runPipelineAuthenticity(),
    },
    {
      // A5 deteksi anomali numerik (09:15, setelah audit pipeline).
      id: "A5",
      expr: process.env.A5_CRON ?? "15 9 * * *",
      run: () => runAnomalyDetection(),
    },
    {
      // A6 draft dokumen penjualan (10:00). Token tier HIGH — batch dibatasi.
      id: "A6",
      expr: process.env.A6_CRON ?? "0 10 * * *",
      run: () => runSalesDocDrafter({}),
    },
    {
      // A7 intelijen produk (10:30). Deterministik, murah (LOW).
      id: "A7",
      expr: process.env.A7_CRON ?? "30 10 * * *",
      run: () => runProductIntelligence(),
    },
    {
      // A8 anotasi sentiment/entity wa_message (tiap 6 jam, ikut arus pesan).
      id: "A8",
      expr: process.env.A8_CRON ?? "0 */6 * * *",
      run: () => runSentimentExtraction({}),
    },
    {
      // A9 analisis jaringan relasi (11:00, setelah anotasi A8 terkumpul).
      id: "A9",
      expr: process.env.A9_CRON ?? "0 11 * * *",
      run: () => runSpiderNetwork({}),
    },
    {
      // A10 briefing eksekutif (07:30 — capstone, merangkum semalam + pagi).
      id: "A10",
      expr: process.env.A10_CRON ?? "30 7 * * *",
      run: () => runExecutiveSynthesis({}),
    },
    {
      // A11 sintesis coaching per AM — bulanan (tgl 1, 07:00).
      id: "A11",
      expr: process.env.A11_CRON ?? "0 7 1 * *",
      run: () => runCoachingSynthesis({}),
    },
    {
      // A12 people analytics — bulanan (tgl 1, 07:30, setelah A11).
      id: "A12",
      expr: process.env.A12_CRON ?? "30 7 1 * *",
      run: () => runPeopleAnalytics(),
    },
  ];
  const anyAgent = jobs.some((j) => agentOn(j.id));

  status = {
    enabled: anyAgent || remindersEnabled || accurateEnabled || monitorEnabled || notifTuaEnabled || dailySummaryEnabled || raportNarrativeEnabled || weeklyReportEnabled || detectLeaveEnabled || gaAduanScanEnabled || extractCompetitorEnabled || weekendBriefingEnabled || polaEnabled || listMembersEnabled || notifQuotaEnabled || salesAlertEvalEnabled || missEscalationEnabled || npkComputeEnabled || watchpointSnapshotEnabled || preVisitEnabled || edWatchEnabled || gaMaintenanceAlertEnabled || gaMaintenanceBscEnabled || gaHelpdeskOverdueEnabled || gaHelpdeskBscEnabled || lpseTenderReminderEnabled || accurateStockSyncEnabled || stockBranchEnabled || cashinResumeEnabled || geoSweepEnabled || kpiMeasureEnabled || invoiceReminderEnabled || auditFindingReminderEnabled || approvalSlaEnabled || seninBriefEnabled || soPacingEnabled || fixedAssetSyncEnabled || biayaAreaSyncEnabled || openRefreshEnabled || poSyncEnabled || pmKalibrasiEnabled || leadAgingEnabled || trialReminderEnabled || ksoKesehatanEnabled || ksoSuplaiEnabled || ksoJadwalEnabled || direkturInboxEnabled || salesAreaRingkasanEnabled || jadwalRutinEnabled || weeklyBriefingEnabled || dealDormantEnabled || teknisiTidakRealisasiEnabled || teknisiStartReminderEnabled || teknisiFotoStartRetensiEnabled || teknisiFotoIngatEnabled || fakturisDiamEnabled || cekAktif(),
    timezone,
    jobs: jobs.map((j) => ({ id: j.id, expr: j.expr, valid: cron.validate(j.expr) })),
  };

  if (!anyAgent && !remindersEnabled && !accurateEnabled && !monitorEnabled && !notifTuaEnabled && !dailySummaryEnabled && !raportNarrativeEnabled && !weeklyReportEnabled && !detectLeaveEnabled && !gaAduanScanEnabled && !extractCompetitorEnabled && !weekendBriefingEnabled && !polaEnabled && !listMembersEnabled && !notifQuotaEnabled && !salesAlertEvalEnabled && !missEscalationEnabled && !npkComputeEnabled && !watchpointSnapshotEnabled && !preVisitEnabled && !edWatchEnabled && !gaMaintenanceAlertEnabled && !gaMaintenanceBscEnabled && !gaHelpdeskOverdueEnabled && !gaHelpdeskBscEnabled && !lpseTenderReminderEnabled && !accurateStockSyncEnabled && !stockBranchEnabled && !cashinResumeEnabled && !geoSweepEnabled && !kpiMeasureEnabled && !invoiceReminderEnabled && !auditFindingReminderEnabled && !approvalSlaEnabled && !seninBriefEnabled && !soPacingEnabled && !fixedAssetSyncEnabled && !biayaAreaSyncEnabled && !openRefreshEnabled && !poSyncEnabled && !pmKalibrasiEnabled && !leadAgingEnabled && !trialReminderEnabled && !ksoKesehatanEnabled && !ksoSuplaiEnabled && !ksoJadwalEnabled && !direkturInboxEnabled && !salesAreaRingkasanEnabled && !jadwalRutinEnabled && !weeklyBriefingEnabled && !dealDormantEnabled && !teknisiTidakRealisasiEnabled && !teknisiStartReminderEnabled && !teknisiFotoStartRetensiEnabled && !teknisiFotoIngatEnabled && !fakturisDiamEnabled && !cekAktif()) {
    console.log("[scheduler] semua *_SCHEDULE/_ENABLED flag != true — tidak dijadwalkan");
    return status;
  }
  if (!isDbEnabled()) {
    console.warn("[scheduler] DATABASE_URL off — tidak dijadwalkan");
    status = { ...status, enabled: false };
    return status;
  }

  const live: string[] = [];
  const pushLive = live.push.bind(live);
  live.push = (...entri: string[]) => {
    for (const e of entri) namaiJob(e);
    return pushLive(...entri);
  };
  // A1-12 bila AGENT_SCHEDULE_ENABLED, atau per agen lewat AGENT_<ID>_ENABLED.
  for (const j of jobs) {
    if (!agentOn(j.id)) continue;
    if (!cron.validate(j.expr)) {
      console.error(`[scheduler] ${j.id} cron-expr tidak valid: "${j.expr}" — dilewati`);
      continue;
    }
    cron.schedule(
      j.expr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await j.run();
          console.log(`[scheduler] ${j.id} ok @ ${startedAt} ${JSON.stringify(r).slice(0, 240)}`);
        } catch (e) {
          console.error(`[scheduler] ${j.id} gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`${j.id}=${j.expr}`);
  }

  // Reminder CRM (fitur, bukan Blueprint agent → dijadwalkan langsung, tidak
  // masuk daftar agen). H pagi 07:00 + heads-up H-1 sore 17:00.
  const reminderJobs = [
    { label: "reminder-h", expr: process.env.REMINDER_H_CRON ?? "0 7 * * *", mode: "h" as const },
    { label: "reminder-h-1", expr: process.env.REMINDER_HMINUS1_CRON ?? "0 17 * * *", mode: "h-minus-1" as const },
  ];
  for (const j of reminderJobs) {
    if (!cron.validate(j.expr)) {
      console.error(`[scheduler] ${j.label} cron-expr tidak valid: "${j.expr}" — dilewati`);
      continue;
    }
    cron.schedule(
      j.expr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runReminders(j.mode);
          console.log(`[scheduler] ${j.label} ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] ${j.label} gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`${j.label}=${j.expr}`);
  }

  // PM & Kalibrasi Alat (F24, AFTERSALES) — reminder H-14 ke teknisi per alat.
  // Nyala SENDIRI (default off), tidak ikut AGENT_SCHEDULE_ENABLED.
  // (Flag-nya dibaca di atas, bersama flag lain, supaya ikut gate agregat.)
  if (pmKalibrasiEnabled) {
    if (!cron.validate(pmKalibrasiExpr)) {
      console.error(`[scheduler] pm-kalibrasi-reminder cron-expr tidak valid: "${pmKalibrasiExpr}" — dilewati`);
    } else {
      cron.schedule(
        pmKalibrasiExpr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runMaintenanceReminders();
            console.log(`[scheduler] pm-kalibrasi-reminder ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          } catch (e) {
            console.error(`[scheduler] pm-kalibrasi-reminder gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`pm-kalibrasi-reminder=${pmKalibrasiExpr}`);
    }
  }

  // F45 previsit-check — verifikasi trip Kirim-Tagih BESOK (hari libur + PIC),
  // 16:00 sore = ~24 jam sebelum. Predikat tanggalnya `current_date + 1`, pola
  // sama reminder-h-1 di atas.
  //
  // SENGAJA TIDAK dibungkus isWorkday(): justru gunanya memperingatkan bahwa
  // BESOK libur. Kalau di-gate hari kerja, peringatan "besok cuti bersama" tak
  // akan pernah terkirim di hari terakhir sebelum libur panjang — persis kasus
  // yang paling bikin rebound trip. reminder-h/h-1 juga tidak di-gate.
  const preVisitExpr = process.env.PREVISIT_CHECK_CRON ?? "0 16 * * *";
  if (preVisitEnabled) {
    if (!cron.validate(preVisitExpr)) {
      console.error(`[scheduler] previsit-check cron-expr tidak valid: "${preVisitExpr}" — dilewati`);
    } else {
      cron.schedule(
        preVisitExpr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runPreVisitCheck();
            console.log(`[scheduler] previsit-check ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          } catch (e) {
            console.error(`[scheduler] previsit-check gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`previsit-check=${preVisitExpr}`);
    }
  }

  // Kendaraan Operasional Log (F50, OPS) — alert service-due (km-based) +
  // STNK H-30. Nyala SENDIRI (default off), tidak ikut AGENT_SCHEDULE_ENABLED.
  const vehicleAlertEnabled = (process.env.VEHICLE_ALERT_ENABLED ?? "false").toLowerCase() === "true";
  const vehicleAlertExpr = process.env.VEHICLE_ALERT_CRON ?? "0 8 * * *";
  if (vehicleAlertEnabled) {
    if (!cron.validate(vehicleAlertExpr)) {
      console.error(`[scheduler] vehicle-alert cron-expr tidak valid: "${vehicleAlertExpr}" — dilewati`);
    } else {
      cron.schedule(
        vehicleAlertExpr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runVehicleAlerts();
            console.log(`[scheduler] vehicle-alert ok @ ${startedAt} ${JSON.stringify(r)}`);
          } catch (e) {
            console.error(`[scheduler] vehicle-alert gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`vehicle-alert=${vehicleAlertExpr}`);
    }
  }

  // HOD daily reminder — rekap kepatuhan plan/report (08:30, setelah AM plan pagi).
  const hodExpr = process.env.HOD_REMINDER_CRON ?? "30 8 * * *";
  if (cron.validate(hodExpr)) {
    cron.schedule(
      hodExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runHodDaily();
          console.log(`[scheduler] reminder-hod ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] reminder-hod gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`reminder-hod=${hodExpr}`);
  }

  // F38 ed-watch — pindai batch ber-ED, peringatkan saat melintasi ambang
  // 90/60/30 hari. Pagi 07:30 supaya sudah masuk sebelum tim gudang mulai
  // menyiapkan kiriman.
  //
  // SENGAJA TIDAK dibungkus isWorkday(): ED tidak berhenti jalan di hari libur,
  // dan barang yang melintasi ambang 30 hari tepat di awal libur panjang justru
  // yang paling perlu diketahui lebih dulu. Pola sama previsit-check (F45).
  //
  // Tanggal pembanding dihitung WIB di dalam runEdWatch (bukan `current_date`
  // SQL yang mengikuti timezone container = UTC), jadi jadwal ini boleh digeser
  // ke jam berapa pun tanpa menggeser perhitungan sisa-hari.
  const edWatchExpr = process.env.ED_WATCH_CRON ?? "30 7 * * *";
  if (edWatchEnabled) {
    if (!cron.validate(edWatchExpr)) {
      console.error(`[scheduler] ed-watch cron-expr tidak valid: "${edWatchExpr}" — dilewati`);
    } else {
      cron.schedule(
        edWatchExpr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runEdWatch();
            console.log(`[scheduler] ed-watch ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          } catch (e) {
            console.error(`[scheduler] ed-watch gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`ed-watch=${edWatchExpr}`);
    }
  }

  // Compliance reminder per-grup (port plan_check/report_check) — ikut gating
  // reminder. plan-check skip non-hari-kerja; report-check weekend opt-in.
  const planCheckExpr = process.env.PLAN_CHECK_CRON ?? "15 8 * * *";
  if (cron.validate(planCheckExpr)) {
    cron.schedule(
      planCheckExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] plan-check skip (bukan hari kerja)`);
            return;
          }
          const r = await runPlanCheck();
          console.log(`[scheduler] plan-check @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] plan-check gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`plan-check=${planCheckExpr}`);
  }
  // 21:30, bukan 20:30. Distribusi laporan pertama per AM per hari (grup ALLIANCE,
  // 30 hari): puncaknya 20:00 (35), 21:00 (26), 22:00 (39), 23:00 (38) — 48% baru
  // datang setelah jam 21:00. Jam 20:30 memotong tepat di tengah puncak, jadi
  // separuh teguran menyasar orang yang memang akan melapor 2-3 jam kemudian.
  // Catatan: 21:30 hanya menggeser sedikit (puncak 22:00 & 23:00 tetap di depan);
  // kalau masih terlalu dini, naikkan ke "5 22 * * *" — cukup satu baris.
  const reportCheckExpr = process.env.REPORT_CHECK_CRON ?? "30 21 * * *";
  if (cron.validate(reportCheckExpr)) {
    cron.schedule(
      reportCheckExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const wd = await isWorkday();
          const r = await runReportCheck(wd);
          console.log(`[scheduler] report-check @ ${startedAt} wd=${wd} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] report-check gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`report-check=${reportCheckExpr}`);
  }

  // Eskalasi kepatuhan (F57): AM miss plan/report N hari-kerja berturut → rekap ke
  // grup HoD. Pagi hari kerja, lihat N hari-kerja SELESAI sebelum hari ini. Flag
  // sendiri MISS_ESCALATION_ENABLED (default off). Target = MISS_ESCALATION_WA_TARGET
  // / HOD_WA_TARGET / REMINDER_WA_TARGET. Hari libur otomatis ke-skip (hari-kerja saja).
  const missExpr = process.env.MISS_ESCALATION_CRON ?? "0 8 * * 1-5";
  const missDays = Math.max(2, Number(process.env.MISS_ESCALATION_DAYS) || 2);
  if (missEscalationEnabled && cron.validate(missExpr)) {
    cron.schedule(
      missExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runMissStreakEscalation(missDays);
          console.log(`[scheduler] miss-escalation @ ${startedAt} ${JSON.stringify({ escalated: r.escalated.length, workdays: r.workdays }).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] miss-escalation gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`miss-escalation=${missExpr}`);
  }

  // Rekap disiplin Plan & Report AM untuk HRD (F178): Senin pagi, minggu lalu
  // Senin–Jumat, hanya AM yang kena pemicu (bolong ≥2, telat ≥3, plan bareng report,
  // bolong beruntun ≥5). Flag DISIPLIN_WEEKLY_ENABLED (default off). Target WAJIB
  // DISIPLIN_WEEKLY_WA_TARGET — sengaja tanpa fallback ke grup HoD/AM.
  const disiplinExpr = process.env.DISIPLIN_WEEKLY_CRON ?? "0 8 * * 1";
  if (disiplinWeeklyEnabled && cron.validate(disiplinExpr)) {
    cron.schedule(
      disiplinExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runDisiplinWeekly();
          if (r.skipped) console.error(`[scheduler] disiplin-weekly dilewati @ ${startedAt}: ${r.skipped}`);
          else console.log(`[scheduler] disiplin-weekly @ ${startedAt} ${JSON.stringify({ rentang: r.rentang, dipicu: r.dipicu, sent: r.gateway?.sent ?? false })}`);
        } catch (e) {
          console.error(`[scheduler] disiplin-weekly gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`disiplin-weekly=${disiplinExpr}`);
  }

  // Rekap kunjungan mingguan (F16 CRM Fase 1): Senin pagi, capaian MINGGU LALU
  // vs target 20 kunjungan + 6 prospek baru per AM → grup HoD, sebagai bahan push
  // sebelum batas weekly submit Senin 12:00. Target grup = VISIT_WEEKLY_WA_TARGET
  // / HOD_WA_TARGET / REMINDER_WA_TARGET.
  const visitWeeklyExpr = process.env.VISIT_WEEKLY_CRON ?? "0 8 * * 1";
  if (visitWeeklyEnabled && cron.validate(visitWeeklyExpr)) {
    cron.schedule(
      visitWeeklyExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runVisitWeeklyRecap();
          console.log(`[scheduler] visit-weekly @ ${startedAt} ${JSON.stringify({ week: r.iso_week, team: r.team, on_track: r.on_track }).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] visit-weekly gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`visit-weekly=${visitWeeklyExpr}`);
  }

  // Sweep geotag harian: kunjungan yang fotonya menempel tapi tanpa koordinat
  // tak pernah masuk menu Visits. Jendelanya 2 hari (lihat repo/geowatch.ts) —
  // banyak AM melapor lewat tengah malam, jadi sapuan hari-ini saja akan
  // melewatkan mereka selamanya. Sunyi kalau bersih: tak ada pesan dikirim.
  const geoSweepExpr = process.env.GEO_SWEEP_CRON ?? "30 21 * * *";
  if (geoSweepEnabled) {
    if (!cron.validate(geoSweepExpr)) {
      console.error(`[scheduler] geo-sweep cron-expr tidak valid: "${geoSweepExpr}" — dilewati`);
    } else {
      cron.schedule(
        geoSweepExpr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runGeoSweep();
            console.log(`[scheduler] geo-sweep @ ${startedAt} ${JSON.stringify({ tanggal: r.tanggal, am: r.am_terdampak, customer: r.customer, dikirim: r.message !== null }).slice(0, 200)}`);
          } catch (e) {
            console.error(`[scheduler] geo-sweep gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`geo-sweep=${geoSweepExpr}`);
    }
  }

  // ga-helpdesk-overdue (F139) — alert SLA tiket helpdesk terlewati, pagi
  // 07:15. Naggy by design (pola F24/F52, tanpa penanda anti-spam persisten
  // di luar sla_alert_sent_at) — anti-broadcast internal (target kosong = skip).
  const gaHelpdeskOverdueExpr = process.env.GA_HELPDESK_OVERDUE_CRON ?? "15 7 * * *";
  if (gaHelpdeskOverdueEnabled && cron.validate(gaHelpdeskOverdueExpr)) {
    cron.schedule(
      gaHelpdeskOverdueExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runGaHelpdeskOverdueAlert();
          console.log(`[scheduler] ga-helpdesk-overdue @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] ga-helpdesk-overdue gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`ga-helpdesk-overdue=${gaHelpdeskOverdueExpr}`);
  }

  // ga-helpdesk-bsc-feed (F139) — auto-isi kpi_measurement Dito ('SLA
  // compliance %'), bulanan (tgl 1, 02:15 — setelah tengah malam WIB, data
  // bulan lalu sudah final). Display-only, tanpa WA.
  const gaHelpdeskBscExpr = process.env.GA_HELPDESK_BSC_CRON ?? "15 2 1 * *";
  if (gaHelpdeskBscEnabled && cron.validate(gaHelpdeskBscExpr)) {
    cron.schedule(
      gaHelpdeskBscExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runGaHelpdeskBscFeed();
          console.log(`[scheduler] ga-helpdesk-bsc-feed @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] ga-helpdesk-bsc-feed gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`ga-helpdesk-bsc-feed=${gaHelpdeskBscExpr}`);
  }

  // audit-finding-reminder (F60) — cek tahap approval pending yang telat,
  // pagi 08:00 hari kerja (pola sama miss-escalation). Threshold hari via env
  // (default 3, minimal 1 — cegah salah isi jadi 0/negatif spam tiap jam).
  const auditFindingReminderExpr = process.env.AUDIT_FINDING_REMINDER_CRON ?? "0 8 * * 1-5";
  const auditFindingReminderDays = Math.max(1, Number(process.env.AUDIT_FINDING_REMINDER_DAYS) || 3);
  if (auditFindingReminderEnabled && cron.validate(auditFindingReminderExpr)) {
    cron.schedule(
      auditFindingReminderExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runAuditFindingApprovalReminder(auditFindingReminderDays);
          console.log(`[scheduler] audit-finding-reminder @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] audit-finding-reminder gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`audit-finding-reminder=${auditFindingReminderExpr}`);
  }

  // approval-sla (F11) — tiap jam di jam kerja. Hitungan SLA memakai jam
  // kalender sejak notifikasi; job hanya MENGIRIM di jam kerja, jadi
  // pengingat yang jatuh tempo malam hari terkirim pagi berikutnya.
  const approvalSlaExpr = process.env.APPROVAL_SLA_CRON ?? "0 8-17 * * 1-5";
  if (approvalSlaEnabled && cron.validate(approvalSlaExpr)) {
    cron.schedule(
      approvalSlaExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runApprovalSla();
          console.log(`[scheduler] approval-sla @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] approval-sla gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`approval-sla=${approvalSlaExpr}`);
  }

  // Monitor (port wrg-monitor) — rekap & resume GENERATE-ONLY (tidak kirim WA;
  // tidak mengganggu cron wrg-monitor lama). Cadence mengikuti legacy:
  // rekap 07/12/17/22 WIB, resume 14:00 & 22:10 WIB. Kirim WA (notif TUA) belum
  // diport — lihat docs/CUTOVER.md.
  const monitorJobs = [
    { label: "monitor-rekap", expr: process.env.MONITOR_REKAP_CRON ?? "0 7,12,17,22 * * *", run: () => generateRekap(wibDate(), wibJam()) },
    { label: "monitor-resume", expr: process.env.MONITOR_RESUME_CRON ?? "0 14 * * *", run: () => generateResume(wibDate(), wibJam()) },
    { label: "monitor-resume-malam", expr: process.env.MONITOR_RESUME2_CRON ?? "10 22 * * *", run: () => generateResume(wibDate(), wibJam()) },
  ];
  if (enabled || monitorEnabled) for (const j of monitorJobs) {
    if (!cron.validate(j.expr)) {
      console.error(`[scheduler] ${j.label} cron-expr tidak valid: "${j.expr}" — dilewati`);
      continue;
    }
    cron.schedule(
      j.expr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await j.run();
          console.log(`[scheduler] ${j.label} ok @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] ${j.label} gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`${j.label}=${j.expr}`);
  }

  // Sync Accurate (port sync_accurate.sh) — puller invoice, weekday 6× (jam kerja).
  // Read-only ke API Accurate; skip otomatis bila hari ini libur (master_holiday).
  const accExpr = process.env.ACCURATE_SYNC_CRON ?? "0 10,12,14,16,18,20 * * 1-5";
  if ((enabled || accurateEnabled) && cron.validate(accExpr)) {
    cron.schedule(
      accExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
          const [h] = await db()`SELECT 1 FROM master_holiday WHERE tanggal = ${today} LIMIT 1`;
          if (h) {
            console.log(`[scheduler] accurate-sync skip (libur ${today})`);
            return;
          }
          const r = await syncAccurateInvoices({});
          console.log(`[scheduler] accurate-sync @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          // F10 — alarm fakturis diam, menempel di sini karena faktur baru hanya terlihat sesudah
          // sync. Hanya bila sync sukses: mirror basi = alarm palsu. Libur sudah dilewati di atas.
          // F10 bagian 2 — tutup otomatis tiket #REVISI, deteksi input ulang, pengingat lewat SLA.
          if (revisiAktif() && r.ok) {
            try {
              const rv = await prosesRevisiSesudahSync();
              if (rv.ditutup || rv.dideteksi || rv.terlambat_dikirim) console.log(`[scheduler] f10-revisi ${JSON.stringify(rv)}`);
            } catch (e5) {
              console.error(`[scheduler] f10-revisi gagal @ ${startedAt}:`, e5);
            }
          }
          if (fakturisDiamEnabled && r.ok) {
            try {
              const d = await runCekFakturisDiam();
              if (d.aksi !== "normal") console.log(`[scheduler] f10-fakturis-diam ${JSON.stringify(d)}`);
            } catch (e4) {
              console.error(`[scheduler] f10-fakturis-diam gagal @ ${startedAt}:`, e4);
            }
          }
          // Mirror sales-order/delivery-order utk menu Orders/Shipments. Paginasi
          // berhenti berdasarkan tanggal (sinceDays), bukan jumlah halaman.
          try {
            const so = await syncSalesOrders({});
            const so2 = await syncDeliveryOrders({});
            const cu = await syncCustomers();
            console.log(`[scheduler] accurate-sync orders=${JSON.stringify(so)} shipments=${JSON.stringify(so2)} customers=${JSON.stringify(cu)}`);
          } catch (e2) {
            console.error(`[scheduler] accurate-sync orders/shipments gagal @ ${startedAt}:`, e2);
          }
          // Baris item SO/DO (dasar fill rate). Satu detail.do per dokumen, jadi
          // berbatas per siklus — backfill awal habis bertahap, bukan sekali jalan.
          // Dipisah dari blok di atas supaya kegagalannya tak menjatuhkan mirror header.
          try {
            const si = await syncSalesOrderItems({});
            const di = await syncDeliveryOrderItems({});
            console.log(`[scheduler] accurate-sync so-items=${JSON.stringify(si)} do-items=${JSON.stringify(di)}`);
          } catch (e3) {
            console.error(`[scheduler] accurate-sync item SO/DO gagal @ ${startedAt}:`, e3);
          }
          // Snapshot produktivitas KSO (migrasi 185) disegarkan DI SINI, bukan
          // lewat cron sendiri: sumbernya cuma berubah oleh sinkron di atas,
          // jadi menempelkannya membuat snapshot selalu sesegar datanya tanpa
          // perlu menebak jadwal. CONCURRENTLY supaya pembacaan tidak terkunci
          // selama refresh (~2 menit) — butuh indeks unik, ada di migrasi 185.
          // try/catch sendiri: snapshot basi jauh lebih ringan akibatnya
          // daripada sinkron Accurate yang gagal gara-gara refresh.
          try {
            const t0 = Date.now();
            // Lewat fungsi SECURITY DEFINER (migrasi 188), BUKAN REFRESH langsung:
            // REFRESH menuntut kepemilikan, sedangkan aplikasi konek sebagai
            // wrg_app yang sengaja DML-saja. Versi langsung gagal di prod dengan
            // "must be owner of materialized view" — diam di layar, karena yang
            // patah cuma penyegarannya, bukan pembacaannya. Urutan refresh
            // (revenue dulu, baru snapshot atas) hidup di dalam fungsi itu.
            await db()`SELECT kso_refresh_snapshots()`;
            console.log(`[scheduler] kso-mv refresh ${Date.now() - t0}ms`);
          } catch (e4) {
            console.error(`[scheduler] kso-mv refresh gagal @ ${startedAt}:`, e4);
          }
        } catch (e) {
          console.error(`[scheduler] accurate-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-sync=${accExpr}`);
    if (fakturisDiamEnabled) live.push(`f10-fakturis-diam=sesudah accurate-sync`);
    if (revisiAktif()) live.push(`f10-revisi=sesudah accurate-sync`);
  }

  // mirror-freshness — pengawas kesegaran mirror Accurate. Bukan penarik data;
  // hanya berteriak kalau mirror mendekati batas jendela tarik 7 hari.
  //
  // NYALA BAWAAN, tanpa flag. Ini satu-satunya job yang tak menyentuh dunia luar:
  // tak memanggil API Accurate, tak mengirim WA — cuma membaca max(last_synced_at)
  // lalu menulis log. Kalau ia ikut mati bersama flag lain, pengawasnya padam
  // bersama yang diawasi, dan itu justru pola yang bikin outage senyap.
  //
  // TIDAK memeriksa hari libur — beda dari accurate-sync yang memang skip libur.
  // Jendela 7 hari itu kalender dan tak berhenti saat libur, jadi libur panjang
  // justru saat alarm ini paling dibutuhkan.
  const freshExpr = process.env.MIRROR_FRESHNESS_CRON ?? "5 9 * * *";
  if (cron.validate(freshExpr)) {
    cron.schedule(
      freshExpr,
      async () => {
        try {
          const h = await mirrorFreshness();
          if (h.ok) {
            console.log(`[scheduler] mirror-freshness OK — ${h.catatan}`);
            return;
          }
          const rinci = h.sumber
            .filter((s) => s.stale)
            .map((s) => `${s.sumber}=${s.umurHari ?? "belum pernah"}h`)
            .join(" ");
          console.error(`[scheduler] ⚠ MIRROR BASI (ambang ${h.ambangHari}h): ${rinci} — ${h.catatan}`);
        } catch (e) {
          console.error("[scheduler] mirror-freshness gagal:", e);
        }
      },
      { timezone },
    );
    live.push(`mirror-freshness=${freshExpr}`);
  }

  // accurate-fa-sync (F34) — 02:15, sesudah jurnal depresiasi Accurate yang
  // biasanya diposting di jam kerja; sapuan penuh, hasil di accurate_sync_state.
  const faSyncExpr = process.env.ACCURATE_FA_SYNC_CRON ?? "15 2 * * *";
  if (fixedAssetSyncEnabled && cron.validate(faSyncExpr)) {
    cron.schedule(
      faSyncExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncFixedAssets();
          console.log(`[scheduler] accurate-fa-sync @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] accurate-fa-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-fa-sync=${faSyncExpr}`);
  }

  // biaya-area-sync (F150) — 03:00, sesudah accurate-fa-sync (02:15). Berbatas per run (detailLimit),
  // sisa dilanjutkan run berikut; hasil di accurate_sync_state entity 'biaya-area'.
  const biayaAreaExpr = process.env.BIAYA_AREA_SYNC_CRON ?? "0 3 * * *";
  if (biayaAreaSyncEnabled && cron.validate(biayaAreaExpr)) {
    cron.schedule(
      biayaAreaExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncBiayaArea();
          console.log(`[scheduler] biaya-area-sync @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] biaya-area-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`biaya-area-sync=${biayaAreaExpr}`);
  }

  // accurate-open-refresh (#1840) — 05:30, sebelum jam kerja dan jauh dari deploy (deploy
  // me-restart API = sapuan in-process mati). Tiap hari termasuk libur: pelunasan tak libur.
  const openRefreshExpr = process.env.ACCURATE_OPEN_REFRESH_CRON ?? "30 5 * * *";
  if (openRefreshEnabled && cron.validate(openRefreshExpr)) {
    cron.schedule(
      openRefreshExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await refreshOpenInvoices();
          console.log(`[scheduler] accurate-open-refresh @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] accurate-open-refresh gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-open-refresh=${openRefreshExpr}`);
  }

  // accurate-reinput-sweep — Minggu 04:30, sejam sebelum open-refresh. accurate-sync harian
  // cuma menarik faktur bertanggal 7 hari terakhir; faktur yang DIINPUT ULANG di Accurate
  // dengan tanggal lama (id baru, nomor sama) tak pernah ditarik, sementara id lamanya
  // diarsip open-refresh sebagai hantu → piutang hilang dari WRG-OS (PJE/2229-2609-MJK,
  // Rp 54,8 jt, ketahuan saat rekonsiliasi Finance 4 Nov). skip_existing = cuma faktur baru.
  // Ikut saklar open-refresh: urusan yang sama (kesegaran AR).
  const reinputSweepExpr = process.env.ACCURATE_REINPUT_SWEEP_CRON ?? "30 4 * * 0";
  if (openRefreshEnabled && cron.validate(reinputSweepExpr)) {
    cron.schedule(
      reinputSweepExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncAccurateInvoices({ days: 120, skipExisting: true });
          console.log(`[scheduler] accurate-reinput-sweep @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] accurate-reinput-sweep gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-reinput-sweep=${reinputSweepExpr}`);
  }

  // accurate-po-sync (F13) — tiap 30 menit jam kerja-ish. Inkremental per
  // lastUpdate Accurate, jadi siklus tanpa perubahan cuma 1 halaman list.
  // Penerimaan Barang (F36, migrasi 206) ikut di job yang sama, SESUDAH PO:
  // baris penerimaan menaut ke PO lewat accurate_po_id. Faktur Pembelian (F152, 240) terakhir.
  const poSyncExpr = process.env.ACCURATE_PO_SYNC_CRON ?? "*/30 7-21 * * *";
  if (poSyncEnabled && cron.validate(poSyncExpr)) {
    cron.schedule(
      poSyncExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncPurchaseOrders();
          console.log(`[scheduler] accurate-po-sync @ ${startedAt} ${JSON.stringify(r)}`);
          const ri = await syncReceiveItems();
          console.log(`[scheduler] accurate-po-sync receive-item @ ${startedAt} ${JSON.stringify(ri)}`);
          // F152 — faktur pembelian SESUDAH PO & penerimaan: barisnya menaut ke keduanya.
          // Saklar sendiri, default MATI: rilis bertahap (tarik manual dulu lewat
          // POST /accurate/sync/purchase-invoices, cek bersama, baru nyalakan).
          if (apInvoiceSyncEnabled) {
            const pi = await syncPurchaseInvoices();
            console.log(`[scheduler] accurate-po-sync purchase-invoice @ ${startedAt} ${JSON.stringify(pi)}`);
          }
        } catch (e) {
          console.error(`[scheduler] accurate-po-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-po-sync=${poSyncExpr}`);
  }

  // accurate-stock-sync (F2) — refresh accurate_item.quantity tiap 5 menit
  // (default), dipakai #STOK. TERPISAH dari accurate-sync di atas (beda
  // cadence: 5 menit vs 6x/hari) — SENGAJA tak di-gate isWorkday/libur, sales
  // di lapangan tetap boleh cek stok kapan pun.
  const stockSyncExpr = process.env.ACCURATE_STOCK_SYNC_CRON ?? "*/5 * * * *";
  if ((enabled || accurateStockSyncEnabled) && cron.validate(stockSyncExpr)) {
    cron.schedule(
      stockSyncExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncItems();
          console.log(`[scheduler] accurate-stock-sync @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] accurate-stock-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`accurate-stock-sync=${stockSyncExpr}`);
  }

  // stok-gudang-sync (F37/#836) — stok PER GUDANG ke item_stock_branch.
  // HARIAN 02:00, dan itu batasnya bukan pilihan gaya: saldo per gudang cuma
  // ada di item/detail.do per SKU, jadi sapuan penuh ±5.900 panggilan. Memasang
  // ini di cron pendek akan membanjiri API Accurate dan menabrak job lain yang
  // memakai kredensial sama. Tiap run berbatas + melanjutkan dari yang paling
  // lama tak tersegarkan, jadi backlog habis bertahap lintas hari.
  //
  // Flag SENDIRI dan TIDAK ikut `enabled`: berbeda dari accurate-stock-sync di
  // atas, job ini menulis ke tabel yang punya sumber lain (CSV opname tim
  // gudang). Menyalakannya harus keputusan sadar, bukan efek samping
  // AGENT_SCHEDULE_ENABLED.
  const stockBranchExpr = process.env.STOCK_BRANCH_SYNC_CRON ?? "0 2 * * *";
  const stockBranchLimit = Math.min(Math.max(Number(process.env.STOCK_BRANCH_SYNC_LIMIT) || 1500, 1), 6000);
  if (stockBranchEnabled && cron.validate(stockBranchExpr)) {
    cron.schedule(
      stockBranchExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await syncItemStockBranch({ limit: stockBranchLimit });
          console.log(`[scheduler] stok-gudang-sync @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] stok-gudang-sync gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`stok-gudang-sync=${stockBranchExpr}`);
  }

  // F127 sales-alert-eval — evaluasi threshold alert & kirim WA saat transisi
  // ke breach (edge-triggered). Default tiap jam 08–20 WIB. Gated SALES_ALERT_EVAL_ENABLED.
  const alertEvalExpr = process.env.SALES_ALERT_EVAL_CRON ?? "0 8-20 * * *";
  if ((enabled || salesAlertEvalEnabled) && cron.validate(alertEvalExpr)) {
    cron.schedule(
      alertEvalExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await evaluateSalesAlerts();
          console.log(`[scheduler] sales-alert-eval @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] sales-alert-eval gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`sales-alert-eval=${alertEvalExpr}`);
  }

  // notif-tua (port notif_tua.sh) — KIRIM WA item TUA dari resume terbaru ke
  // NOTIF_TUA_TARGET. Cadence legacy: 14:05 & 22:15 (sesudah resume 14:00/22:10).
  // Hanya dijadwalkan bila target di-set (hindari kirim tanpa tujuan jelas).
  const notifTuaTarget = process.env.NOTIF_TUA_TARGET ?? "";
  if ((enabled || notifTuaEnabled) && notifTuaTarget) {
    const tuaJobs = [
      { label: "notif-tua-siang", expr: process.env.NOTIF_TUA_CRON1 ?? "5 14 * * *" },
      { label: "notif-tua-malam", expr: process.env.NOTIF_TUA_CRON2 ?? "15 22 * * *" },
    ];
    for (const j of tuaJobs) {
      if (!cron.validate(j.expr)) {
        console.error(`[scheduler] ${j.label} cron-expr tidak valid: "${j.expr}" — dilewati`);
        continue;
      }
      cron.schedule(
        j.expr,
        async () => {
          const startedAt = new Date().toISOString();
          try {
            const r = await runNotifTua({});
            console.log(`[scheduler] ${j.label} @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          } catch (e) {
            console.error(`[scheduler] ${j.label} gagal @ ${startedAt}:`, e);
          }
        },
        { timezone },
      );
      live.push(`${j.label}=${j.expr}`);
    }
  }

  // daily-summary (port wrg-daily.sh daily_summary) — ringkasan harian AI ke
  // HOD Squad, 22:00 hari kerja (skip Sabtu/Minggu & libur master_holiday).
  const dsExpr = process.env.DAILY_SUMMARY_CRON ?? "0 22 * * 1-5";
  if ((enabled || dailySummaryEnabled) && cron.validate(dsExpr)) {
    cron.schedule(
      dsExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] daily-summary skip (bukan hari kerja)`);
            return;
          }
          const r = await runDailySummary({});
          console.log(`[scheduler] daily-summary @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] daily-summary gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`daily-summary=${dsExpr}`);
  }

  // raport-narrative (Fase 3) — generate narasi AI Raport 360 semua karyawan,
  // 23:00 hari kerja (setelah data harian settle). Display-only, tak kirim WA.
  const rnExpr = process.env.RAPORT_NARRATIVE_CRON ?? "0 23 * * 1-5";
  if ((enabled || raportNarrativeEnabled) && cron.validate(rnExpr)) {
    cron.schedule(
      rnExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] raport-narrative skip (bukan hari kerja)`);
            return;
          }
          const r = await runRaportNarrative({});
          console.log(`[scheduler] raport-narrative @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] raport-narrative gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`raport-narrative=${rnExpr}`);
  }

  // weekly-report (port cron_weekly_report.sh) — KPI minggu kerja lalu ke HOD
  // Squad, Senin 07:00. Tanpa skip workday (Senin pagi merangkum minggu lalu).
  const wrExpr = process.env.WEEKLY_REPORT_CRON ?? "0 7 * * 1";
  if ((enabled || weeklyReportEnabled) && cron.validate(wrExpr)) {
    cron.schedule(
      wrExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runWeeklyReport({});
          console.log(`[scheduler] weekly-report @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] weekly-report gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`weekly-report=${wrExpr}`);
  }

  // so-pacing (F21) — 14:10, SESUDAH accurate-sync 14:00 supaya faktur & SO
  // siang sudah masuk. Hari libur dilewati (tak ada yang perlu dikejar).
  const spExpr = process.env.SO_PACING_ALERT_CRON ?? "10 14 * * 1-5";
  if (soPacingEnabled && cron.validate(spExpr)) {
    cron.schedule(
      spExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] so-pacing skip (bukan hari kerja)`);
            return;
          }
          const r = await runSoPacingAlert({});
          console.log(`[scheduler] so-pacing @ ${startedAt} merah=${r.merah.join(",") || "-"} wa=${JSON.stringify(r.wa)}`);
        } catch (e) {
          console.error(`[scheduler] so-pacing gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`so-pacing=${spExpr}`);
  }

  // senin-brief (F85) — 30 menit setelah watchpoint-snapshot supaya angka minggu
  // lalu sudah beku (runSeninBrief juga memastikan snapshot sendiri, idempoten).
  // Senin libur = tak ada rapat → dilewati.
  const sbExpr = process.env.SENIN_BRIEF_CRON ?? "30 6 * * 1";
  if (seninBriefEnabled && cron.validate(sbExpr)) {
    cron.schedule(
      sbExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] senin-brief skip (bukan hari kerja)`);
            return;
          }
          const r = await runSeninBrief({});
          console.log(`[scheduler] senin-brief @ ${startedAt} ${JSON.stringify(r).slice(0, 300)}`);
        } catch (e) {
          console.error(`[scheduler] senin-brief gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`senin-brief=${sbExpr}`);
  }

  // direktur-inbox (F59) — 07:30 hari kerja; hari libur dilewati. Isi kosong tak dikirim,
  // isi sama di hari yang sama tak dikirim ulang (notif_state).
  const diExpr = process.env.DIREKTUR_INBOX_CRON ?? "30 7 * * 1-5";
  if (direkturInboxEnabled && cron.validate(diExpr)) {
    cron.schedule(
      diExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] direktur-inbox skip (bukan hari kerja)`);
            return;
          }
          const r = await runDirekturInbox({});
          console.log(`[scheduler] direktur-inbox @ ${startedAt} ${JSON.stringify({ total: r.total, gagal: r.gagal, wa: r.wa }).slice(0, 300)}`);
        } catch (e) {
          console.error(`[scheduler] direktur-inbox gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`direktur-inbox=${diExpr}`);
  }

  // sales-area-ringkasan — default 17:00 hari kerja (libur dilewati); sekali per hari per
  // target (notif_state). Target grup: SALES_AREA_RINGKASAN_TARGET.
  const sarExpr = process.env.SALES_AREA_RINGKASAN_CRON ?? "0 17 * * 1-5";
  if (salesAreaRingkasanEnabled && cron.validate(sarExpr)) {
    cron.schedule(
      sarExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] sales-area-ringkasan skip (bukan hari kerja)`);
            return;
          }
          const r = await runRingkasanSalesArea({});
          console.log(`[scheduler] sales-area-ringkasan @ ${startedAt} ${JSON.stringify(r.wa)}`);
        } catch (e) {
          console.error(`[scheduler] sales-area-ringkasan gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`sales-area-ringkasan=${sarExpr}`);
  }

  // weekly-briefing (F63) — Senin 07:00, setelah resume/rekap Minggu malam tersedia.
  // Senin libur = tak ada rapat → dilewati. Pengiriman WA patuh target WEEKLY_BRIEFING_TARGET
  // (kosong → akun Direktur) dan WA_DRY_RUN.
  const wbrExpr = process.env.WEEKLY_BRIEFING_CRON ?? "0 7 * * 1";
  if (weeklyBriefingEnabled && cron.validate(wbrExpr)) {
    cron.schedule(
      wbrExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] weekly-briefing skip (bukan hari kerja)`);
            return;
          }
          const r = await runWeeklyBriefing({ dryRun: false, kirimWa: true });
          console.log(`[scheduler] weekly-briefing @ ${startedAt} ${JSON.stringify({ ...r, wa: r.wa && { sent: r.wa.sent, error: r.wa.error, skipped: r.wa.skipped } }).slice(0, 300)}`);
        } catch (e) {
          console.error(`[scheduler] weekly-briefing gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`weekly-briefing=${wbrExpr}`);
  }

  // watchpoint-snapshot — Senin 06:00, bekukan metric computed minggu lalu ke
  // watchpoint_weekly. Idempoten (UPSERT) & tidak menimpa input manual HoD,
  // jadi aman kalau job jalan dua kali atau HoD sudah mengisi duluan.
  const wpsExpr = process.env.WATCHPOINT_SNAPSHOT_CRON ?? "0 6 * * 1";
  if ((enabled || watchpointSnapshotEnabled) && cron.validate(wpsExpr)) {
    cron.schedule(
      wpsExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await snapshotLastWeek();
          console.log(`[scheduler] watchpoint-snapshot @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] watchpoint-snapshot gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`watchpoint-snapshot=${wpsExpr}`);
  }

  // cashin-resume (F-CASHIN) — jaring pengaman harian gerbang konfirmasi.
  //
  // Pemicu UTAMA draft bukan di sini: draft terbentuk begitu koran hari itu
  // lengkap (di dalam ingestKoran). Job ini menangani sisanya — draft yang
  // tertinggal karena file terakhir masuk lewat menu web, dan draft yang
  // menggantung tanpa konfirmasi Finance.
  //
  // Default 17:30 Sen–Sab (keputusan user 17 Sep 2026); override lewat
  // CASHIN_RESUME_CRON tanpa ubah kode. Aman dijalankan berkali-kali:
  // monitor_digest di-UPSERT per tanggal, draft dikirim sekali
  // (draft_terkirim_at), pengingat sekali sehari (ingat_terakhir_at).
  const cashinExpr = process.env.CASHIN_RESUME_CRON ?? "30 17 * * 1-6";
  if ((enabled || cashinResumeEnabled) && cron.validate(cashinExpr)) {
    cron.schedule(
      cashinExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runCashinResume();
          console.log(`[scheduler] cashin-resume @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] cashin-resume gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`cashin-resume=${cashinExpr}`);
  }

  // detect-leave (port detect_leave.sh) — scan grup HRD tiap 10 menit.
  const dlExpr = process.env.DETECT_LEAVE_CRON ?? "*/10 * * * *";
  if ((enabled || detectLeaveEnabled) && cron.validate(dlExpr)) {
    cron.schedule(
      dlExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runDetectLeaveScan({});
          if (r.scanned > 0 || r.pending_created > 0 || r.approved > 0 || r.rejected > 0) {
            console.log(`[scheduler] detect-leave @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
          }
        } catch (e) {
          console.error(`[scheduler] detect-leave gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`detect-leave=${dlExpr}`);
  }

  // ga-aduan-scan — grup WA Aduan GA → tiket Helpdesk GA, tiap 10 menit.
  const gaAduanExpr = process.env.GA_ADUAN_SCAN_CRON ?? "*/10 * * * *";
  if ((enabled || gaAduanScanEnabled) && cron.validate(gaAduanExpr)) {
    cron.schedule(
      gaAduanExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runGaAduanScan({});
          if (r.berhenti && r.berhenti.startsWith("ai-")) {
            console.error(`[scheduler] ga-aduan-scan berhenti @ ${startedAt}: ${r.berhenti}`);
          } else if (r.dipindai > 0 || r.berhenti) {
            console.log(`[scheduler] ga-aduan-scan @ ${startedAt} ${JSON.stringify(r)}`);
          }
        } catch (e) {
          console.error(`[scheduler] ga-aduan-scan gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`ga-aduan-scan=${gaAduanExpr}`);
  }

  // extract-competitor (port extract_competitor.sh) — harian 23:00, tanpa WA.
  const ecExpr = process.env.EXTRACT_COMPETITOR_CRON ?? "0 23 * * *";
  if ((enabled || extractCompetitorEnabled) && cron.validate(ecExpr)) {
    cron.schedule(
      ecExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runExtractCompetitor({});
          console.log(`[scheduler] extract-competitor @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] extract-competitor gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`extract-competitor=${ecExpr}`);
  }

  // weekend-briefing (port briefing_weekend.sh) — Sabtu & Minggu 07:00, generate-only.
  const wbExpr = process.env.WEEKEND_BRIEFING_CRON ?? "0 7 * * 6,0";
  if ((enabled || weekendBriefingEnabled) && cron.validate(wbExpr)) {
    cron.schedule(
      wbExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runWeekendBriefing({});
          console.log(`[scheduler] weekend-briefing @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] weekend-briefing gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`weekend-briefing=${wbExpr}`);
  }

  // pola-komunikasi (port pola_komunikasi.sh) — profil per-grup, nightly 23:30, generate-only.
  const polaExpr = process.env.POLA_CRON ?? "30 23 * * *";
  if ((enabled || polaEnabled) && cron.validate(polaExpr)) {
    cron.schedule(
      polaExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runPolaKomunikasi({});
          console.log(`[scheduler] pola-komunikasi @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] pola-komunikasi gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`pola-komunikasi=${polaExpr}`);
  }

  // list-members (port list_members.sh, pragmatis) — sync roster → monitor_member, harian 22:30.
  const lmExpr = process.env.LIST_MEMBERS_CRON ?? "30 22 * * *";
  if ((enabled || listMembersEnabled) && cron.validate(lmExpr)) {
    cron.schedule(
      lmExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runRefreshMembers({});
          console.log(`[scheduler] list-members @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] list-members gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`list-members=${lmExpr}`);
  }

  // notif-quota (port notif_quota.sh) — probe OpenRouter, alert owner bila bermasalah. Tiap 6 jam.
  const nqExpr = process.env.NOTIF_QUOTA_CRON ?? "0 */6 * * *";
  if ((enabled || notifQuotaEnabled) && cron.validate(nqExpr)) {
    cron.schedule(
      nqExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runNotifQuota({});
          if (r.alerted || r.reason) console.log(`[scheduler] notif-quota @ ${startedAt} ${JSON.stringify(r).slice(0, 200)}`);
        } catch (e) {
          console.error(`[scheduler] notif-quota gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`notif-quota=${nqExpr}`);
  }

  // it-ticket-sla (F52) dicabut — Tiket IT diserap Helpdesk GA (migrasi 306);
  // tiket ber-aset yang lewat SLA ikut alert overdue Helpdesk.

  // npk-compute (F66) — recompute NPK semester berjalan, harian 01:00 WIB: 8 HoD
  // (npk_score_semester/…_aspect_score) DAN semua AM (npk_am_*, migrasi 078) dalam
  // satu job — dua-duanya display-only, tanpa WA/LLM, sumber datanya beririsan.
  // Periode dari currentPeriod() supaya ikut berpindah S1→S2 tanpa ubah cron.
  const npkExpr = process.env.NPK_COMPUTE_CRON ?? "0 1 * * *";
  if ((enabled || npkComputeEnabled) && cron.validate(npkExpr)) {
    cron.schedule(
      npkExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          // wibNow() dipakai utk penentuan periode DAN sebagai `now` perhitungan
          // (pro-rata elapsed + cutoff AR) → kalender WIB, bukan UTC yg masih H-1 pk 01:00.
          const now = wibNow();
          const { year, period } = currentPeriod(now);
          const r = await computeNpk({ year, period, now });
          // AM dihitung terpisah supaya kegagalan salah satu jalur tidak menelan
          // hasil jalur satunya (log-nya juga jadi jelas jalur mana yang bermasalah).
          let am: { computed: number } | { error: string };
          try {
            am = await computeNpkAm({ year, period, now });
          } catch (e) {
            am = { error: (e as Error).message };
            console.error(`[scheduler] npk-compute(am) gagal @ ${startedAt}:`, e);
          }
          console.log(`[scheduler] npk-compute ok @ ${startedAt} hod=${JSON.stringify(r)} am=${JSON.stringify(am)}`);
        } catch (e) {
          console.error(`[scheduler] npk-compute gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`npk-compute=${npkExpr}`);
  }

  // insentif-compute (F67) — bulan berjalan + bulan lalu, harian 02:30 WIB.
  const insentifExpr = process.env.INSENTIF_COMPUTE_CRON ?? "30 2 * * *";
  if ((enabled || insentifComputeEnabled) && cron.validate(insentifExpr)) {
    cron.schedule(
      insentifExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const amIds = await semuaAmBerTier();
          if (amIds.length === 0) {
            // Bukan error, tapi juga bukan "tidak ada apa-apa": tanpa tier tak ada
            // satu pun insentif yang terhitung. Dicetak supaya kondisi ini kelihatan
            // di log, bukan tampak seperti bulan yang memang sepi.
            console.log(`[scheduler] insentif-compute skip @ ${startedAt} — insentif_am_config kosong`);
            return;
          }
          // wibNow() sudah bergeser +7 jam, jadi bagian TANGGALNYA harus dibaca sebagai
          // UTC (pola wibDate/wibJam di berkas ini). Memakai getMonth()/getFullYear()
          // lokal akan menggeser dua kali dan, tiap tanggal 1 dini hari, menghitung
          // bulan yang salah.
          const now = wibNow();
          const ym = (d: Date) => d.toISOString().slice(0, 7);
          const lalu = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
          // try per bulan: dulu satu try membungkus keduanya, jadi bulan berjalan
          // yang gagal (overflow GP, 9–12 Okt 2026) ikut menahan bulan lalu —
          // padahal bulan lalu justru yang sedang ditagih pelunasannya.
          for (const periode of [ym(now), ym(lalu)]) {
            try {
              const r = await computeInsentifPeriode({
                periode,
                periodeHpp: periodeHppDefault(),
                amIds,
                effortPerAm: new Map(),   // Effort/Presales dibaca dari tabel (184)
                apply: true,
              });
              console.log(`[scheduler] insentif-compute ${periode} @ ${startedAt} ${JSON.stringify(r).slice(0, 300)}`);
              if (r.gp_ekstrem.length > 0) {
                console.warn(
                  `[scheduler] insentif-compute ${periode}: ${r.gp_ekstrem.length} faktur ber-GP ekstrem (HPP/satuan salah petakan?) — ` +
                    r.gp_ekstrem.slice(0, 10).join(", "),
                );
              }
            } catch (e) {
              console.error(`[scheduler] insentif-compute ${periode} gagal @ ${startedAt}:`, e);
            }
          }
        } catch (e) {
          console.error(`[scheduler] insentif-compute gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`insentif-compute=${insentifExpr}`);
  }

  // ga-maintenance-alert (F137) — reminder due-date jadwal maintenance aset
  // GA. Default harian 07:00. Naggy by design (pola F24, tanpa penanda
  // anti-spam persisten) — target kosong = skip (anti broadcast).
  const gaMaintAlertExpr = process.env.GA_MAINTENANCE_ALERT_CRON ?? "0 7 * * *";
  if ((enabled || gaMaintenanceAlertEnabled) && cron.validate(gaMaintAlertExpr)) {
    cron.schedule(
      gaMaintAlertExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runMaintenanceAlerts();
          if (r.alerts > 0) console.log(`[scheduler] ga-maintenance-alert @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] ga-maintenance-alert gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`ga-maintenance-alert=${gaMaintAlertExpr}`);
  }

  // ga-maintenance-bsc-feed (F137) — auto-isi kpi_measurement Dito, bulanan
  // (tgl 1, 02:00 — setelah tengah malam WIB, data bulan lalu sudah final).
  const gaMaintBscExpr = process.env.GA_MAINTENANCE_BSC_CRON ?? "0 2 1 * *";
  if ((enabled || gaMaintenanceBscEnabled) && cron.validate(gaMaintBscExpr)) {
    cron.schedule(
      gaMaintBscExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runGaMaintenanceBscFeed();
          console.log(`[scheduler] ga-maintenance-bsc-feed @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] ga-maintenance-bsc-feed gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`ga-maintenance-bsc-feed=${gaMaintBscExpr}`);
  }

  // kpi-measure — harian 01:30 WIB. Menyegarkan BULAN BERJALAN dan bulan lalu:
  // faktur Accurate & laporan WA masih berdatangan sesudah tanggal 1, jadi
  // menulis sekali di akhir bulan akan membekukan angka yang belum lengkap.
  const kpiMeasureExpr = process.env.KPI_MEASURE_CRON ?? "30 1 * * *";
  if (kpiMeasureEnabled && cron.validate(kpiMeasureExpr)) {
    cron.schedule(
      kpiMeasureExpr,
      async () => {
        const startedAt = new Date().toISOString();
        const kini = wibDate().slice(0, 7);
        const [y, m] = kini.split("-").map(Number);
        const lalu = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}`;
        for (const period of [lalu, kini]) {
          try {
            const r = await terapkanKpiBulan(period);
            console.log(`[scheduler] kpi-measure ${period} @ ${startedAt} ${JSON.stringify(r.ringkas)}`);
          } catch (e) {
            console.error(`[scheduler] kpi-measure ${period} gagal @ ${startedAt}:`, e);
          }
        }
      },
      { timezone },
    );
    live.push(`kpi-measure=${kpiMeasureExpr}`);
  }

  // F18 trial-reminder — hari kerja 09:05 WIB; trial yang tanggal selesainya
  // lewat & belum ditutup → DM ringkasan ke AM pemilik, sekali per trial.
  const trialReminderExpr = process.env.TRIAL_REMINDER_CRON ?? "5 9 * * 1-5";
  if (trialReminderEnabled && cron.validate(trialReminderExpr)) {
    cron.schedule(
      trialReminderExpr,
      async () => {
        try {
          if (!(await isWorkday())) return;
          const r = await runTrialReminder();
          console.log(`[scheduler] trial-reminder → ${r.terkirim} AM${r.lewati.length ? `, dilewati: ${r.lewati.join("; ")}` : ""}`);
        } catch (e) {
          console.error("[scheduler] trial-reminder gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`trial-reminder=${trialReminderExpr}`);
  }

  // F73 kso-kesehatan-rekap — Senin 07:15 WIB: snapshot status kesehatan semua
  // faskes KSO + DM rekap ke HoD tiap cabang untuk faskes yang baru memburuk.
  const ksoKesehatanExpr = process.env.KSO_KESEHATAN_REKAP_CRON ?? "15 7 * * 1";
  if (ksoKesehatanEnabled && cron.validate(ksoKesehatanExpr)) {
    cron.schedule(
      ksoKesehatanExpr,
      async () => {
        try {
          const r = await runRekapKesehatanKso();
          console.log(`[scheduler] kso-kesehatan-rekap ${r.minggu} → ${r.memburuk} memburuk, ${r.kirim.filter((k) => k.terkirim).length} HoD${r.lewati.length ? `, dilewati: ${r.lewati.join("; ")}` : ""}`);
        } catch (e) {
          console.error("[scheduler] kso-kesehatan-rekap gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`kso-kesehatan-rekap=${ksoKesehatanExpr}`);
  }

  // F7 kso-suplai-rekap — Senin 07:20 WIB: faskes × jenis alat yang baru telat order
  // (minggu ini) ke HoD cabang + item reagen stok < 2 bln ke HoD KSO_SUPLAI_PO_HOD.
  const ksoSuplaiExpr = process.env.KSO_SUPLAI_REKAP_CRON ?? "20 7 * * 1";
  if (ksoSuplaiEnabled && cron.validate(ksoSuplaiExpr)) {
    cron.schedule(
      ksoSuplaiExpr,
      async () => {
        try {
          const r = await runRekapSuplaiKso();
          console.log(`[scheduler] kso-suplai-rekap ${r.hari_ini} → ${r.baru_telat} baru telat, ${r.item_kurang} item kurang, ${r.kirim.filter((k) => k.terkirim).length} terkirim${r.lewati.length ? `, dilewati: ${r.lewati.join("; ")}` : ""}`);
        } catch (e) {
          console.error("[scheduler] kso-suplai-rekap gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`kso-suplai-rekap=${ksoSuplaiExpr}`);
  }

  // F154 jadwal-rutin-draft — tgl 20 07:00 WIB: susun draft bulan depan bila belum ada
  // barisnya (jangan menimpa draft yang sudah mulai diedit HoD).
  const jadwalRutinExpr = process.env.JADWAL_RUTIN_DRAFT_CRON ?? "0 7 20 * *";
  if (jadwalRutinEnabled && cron.validate(jadwalRutinExpr)) {
    cron.schedule(
      jadwalRutinExpr,
      async () => {
        try {
          const bulan = bulanDepan();
          const [ada] = await db()`SELECT count(*)::int AS n FROM jadwal_rutin WHERE bulan = ${bulan}::date`;
          if (Number(ada?.n) > 0) { console.log(`[scheduler] jadwal-rutin-draft ${bulan}: sudah ada ${ada.n} baris — dilewati`); return; }
          const r = await susunDraft(bulan, "sistem");
          console.log(`[scheduler] jadwal-rutin-draft ${bulan} → ${r.disusun} kunjungan (${r.tanpa_teknisi} tanpa teknisi, ${r.melebihi} melebihi hari kerja)`);
        } catch (e) {
          console.error("[scheduler] jadwal-rutin-draft gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`jadwal-rutin-draft=${jadwalRutinExpr}`);
  }

  // F175 teknisi-tidak-realisasi — 09:00 WIB: plan teknisi tanggal < hari ini yang tak
  // dilaporkan sama sekali ditandai (laporan telat sampai pagi berikutnya masih sah).
  const teknisiTidakRealisasiExpr = process.env.TEKNISI_TIDAK_REALISASI_CRON ?? "0 9 * * *";
  if (teknisiTidakRealisasiEnabled && cron.validate(teknisiTidakRealisasiExpr)) {
    cron.schedule(
      teknisiTidakRealisasiExpr,
      async () => {
        try {
          const hariIni = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
          const r = await tandaiTidakRealisasi(hariIni);
          console.log(`[scheduler] teknisi-tidak-realisasi < ${hariIni} → ${r.ditandai} item`);
        } catch (e) {
          console.error("[scheduler] teknisi-tidak-realisasi gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`teknisi-tidak-realisasi=${teknisiTidakRealisasiExpr}`);
  }

  // F175 #START — 17:00 WIB: pekerjaan yang sudah di-#START tapi belum di-#REPORT hari ini →
  // satu pengingat per teknisi di grup tempat ia mengirim #START. Esok pagi yang tetap kosong
  // ditandai oleh teknisi-tidak-realisasi di atas.
  const teknisiStartReminderExpr = process.env.TEKNISI_START_REMINDER_CRON ?? "0 17 * * *";
  if (teknisiStartReminderEnabled && cron.validate(teknisiStartReminderExpr)) {
    cron.schedule(
      teknisiStartReminderExpr,
      async () => {
        try {
          const r = await ingatkanBelumReport();
          console.log(`[scheduler] teknisi-start-reminder ${JSON.stringify(r)}`);
        } catch (e) {
          console.error("[scheduler] teknisi-start-reminder gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`teknisi-start-reminder=${teknisiStartReminderExpr}`);
  }

  // F175 #START — 03:30 WIB: foto start lebih tua dari TEKNISI_FOTO_START_RETENSI_HARI (default 30)
  // dihapus; koordinat & jam tetap. Foto #REPORT tidak disentuh.
  const teknisiFotoStartExpr = process.env.TEKNISI_FOTO_START_RETENSI_CRON ?? "30 3 * * *";
  if (teknisiFotoStartRetensiEnabled && cron.validate(teknisiFotoStartExpr)) {
    cron.schedule(
      teknisiFotoStartExpr,
      async () => {
        try {
          const r = await bersihkanFotoStart();
          console.log(`[scheduler] teknisi-foto-start-retensi ${JSON.stringify(r)}`);
        } catch (e) {
          console.error("[scheduler] teknisi-foto-start-retensi gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`teknisi-foto-start-retensi=${teknisiFotoStartExpr}`);
  }

  // F175 foto wajib (336) — tiap 10 menit: kunjungan #REPORT ≥30 menit yang foto jumlah tes / kondisi alatnya
  // masih kurang → satu pengingat di grup report. Tiap kunjungan diperiksa sekali (foto_ingat_at).
  const teknisiFotoIngatExpr = process.env.TEKNISI_FOTO_INGAT_CRON ?? "*/10 * * * *";
  if (teknisiFotoIngatEnabled && cron.validate(teknisiFotoIngatExpr)) {
    cron.schedule(
      teknisiFotoIngatExpr,
      async () => {
        try {
          const r = await ingatkanFotoKurang(sendViaWaGateway);
          if (r.diperiksa) console.log(`[scheduler] teknisi-foto-ingat ${JSON.stringify(r)}`);
        } catch (e) {
          console.error("[scheduler] teknisi-foto-ingat gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`teknisi-foto-ingat=${teknisiFotoIngatExpr}`);
  }

  // F170 Komite KSO — semua di belakang KSO_JADWAL_ENABLED. Forum Selasa/Kamis TIDAK dilewati saat
  // libur (SK: forum tidak pernah batal); penawaran pagi hanya hari kerja. Lewat batas HOD tiap jam:
  // batasnya sendiri sudah dihitung dalam hari kerja (migrasi 231).
  if (ksoJadwalEnabled) {
    const jobKso: [string, string, () => Promise<unknown>][] = [
      ["kso-agenda", process.env.KSO_AGENDA_CRON ?? "0 14 * * 2,4", () => runAgenda()],
      ["kso-pendapat-hod", process.env.KSO_PENDAPAT_CRON ?? "0 16 * * 2,4", () => runPendapatBelumMasuk()],
      ["kso-direksi-daftar", process.env.KSO_DIREKSI_CRON ?? "30 17 * * *", () => runDireksi("daftar")],
      ["kso-direksi-pengingat", process.env.KSO_DIREKSI_PENGINGAT_CRON ?? "30 21 * * *", () => runDireksi("pengingat")],
      // sesudah batas 22.00 lewat: ingatkan tiap pagi hari kerja sampai diputus (19 Des 2026)
      ["kso-direksi-lewat-batas", process.env.KSO_DIREKSI_LEWAT_CRON ?? "0 8 * * 1-5", async () => ((await isWorkday()) ? runDireksiLewatBatas() : { lewati: "libur" })],
      ["kso-lewat-batas-hod", process.env.KSO_LEWAT_BATAS_CRON ?? "5 7-21 * * *", () => runLewatBatasHod()],
      ["kso-penawaran-pagi", process.env.KSO_PENAWARAN_CRON ?? "0 7 * * 1-5", async () => ((await isWorkday()) ? runPenawaranPagi() : { lewati: "libur" })],
      ["kso-verifikasi-bulan6", process.env.KSO_VERIFIKASI_CRON ?? "0 8 6 * *", () => runVerifikasiBulan6()],
      // sesudah refresh AR harian (~18.00) & sebelum orang bekerja: piutang di gerbang 5 = kemarin malam
      ["kso-segarkan-referensi", process.env.KSO_REFRESH_CRON ?? "30 1 * * *", () => runSegarkanReferensi()],
    ];
    for (const [nama, expr, fn] of jobKso) {
      if (!cron.validate(expr)) { console.error(`[scheduler] ${nama}: cron tidak sah "${expr}"`); continue; }
      cron.schedule(
        expr,
        async () => {
          try {
            console.log(`[scheduler] ${nama} →`, JSON.stringify(await fn()));
          } catch (e) {
            console.error(`[scheduler] ${nama} gagal:`, (e as Error).message);
          }
        },
        { timezone },
      );
      live.push(`${nama}=${expr}`);
    }
  }

  // F65 lead-aging — hari kerja 09:00 WIB; libur (master_holiday) dilewati.
  // Satu ringkasan per AM/HoD; penanda terkirim hanya bila WA live (repo/lead.ts).
  const leadAgingExpr = process.env.LEAD_AGING_CRON ?? "0 9 * * 1-5";
  if (leadAgingEnabled && cron.validate(leadAgingExpr)) {
    cron.schedule(
      leadAgingExpr,
      async () => {
        try {
          if (!(await isWorkday())) return;
          const r = await runLeadAging();
          console.log(`[scheduler] lead-aging → AM ${r.am}, HoD ${r.hod}${r.lewati.length ? `, dilewati: ${r.lewati.join("; ")}` : ""}`);
        } catch (e) {
          console.error("[scheduler] lead-aging gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`lead-aging=${leadAgingExpr}`);
  }

  // deal-dormant — hari kerja 07:30, sebelum AM mulai lapor. Hitungan 45/15 hari
  // tetap hari KALENDER (sama dengan "Mangkrak >2mg"); job cuma tak jalan di hari
  // libur supaya WA tak datang saat libur — deal yang jatuh tempo di hari libur
  // digugurkan di hari kerja berikutnya.
  const dealDormantExpr = process.env.DEAL_DORMANT_CRON ?? "30 7 * * 1-5";
  const dealDormantDry = (process.env.DEAL_DORMANT_DRY_RUN ?? "true").toLowerCase() !== "false";
  if (dealDormantEnabled && cron.validate(dealDormantExpr)) {
    cron.schedule(
      dealDormantExpr,
      async () => {
        try {
          if (!(await isWorkday())) return;
          const r = await runDealDormant({ dryRun: dealDormantDry });
          console.log(`[scheduler] deal-dormant${r.dry_run ? " (DRY-RUN)" : ""} → tandai ${r.tandai}, gugur ${r.gugur}, lepas ${r.lepas}, total Dormant ${r.dormant_total}, WA AM ${r.wa_am}, HoD ${r.wa_hod}${r.lewati.length ? `, dilewati: ${r.lewati.join("; ")}` : ""}`);
        } catch (e) {
          console.error("[scheduler] deal-dormant gagal:", (e as Error).message);
        }
      },
      { timezone },
    );
    live.push(`deal-dormant=${dealDormantExpr}${dealDormantDry ? "(dry)" : ""}`);
  }

  // lpse-tender-reminder (F20) — harian 08:00 WIB, cek tender macet >N hari
  // (LPSE_TENDER_REMINDER_DAYS, default 3) di status berjalan.
  const lpseTenderReminderExpr = process.env.LPSE_TENDER_REMINDER_CRON ?? "0 8 * * *";
  if (lpseTenderReminderEnabled && cron.validate(lpseTenderReminderExpr)) {
    cron.schedule(
      lpseTenderReminderExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          const r = await runLpseTenderReminder();
          console.log(`[scheduler] lpse-tender-reminder ok @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] lpse-tender-reminder gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`lpse-tender-reminder=${lpseTenderReminderExpr}`);
  }

  // invoice-reminder (F91) — hari kerja 08:00 WIB, HANYA D-7/D-day. Tahap memakai
  // rentang, jadi hari libur yang dilewati tertangkap di run berikutnya.
  // Overdue = rekap mingguan Finance (job invoice-overdue-recap di bawah).
  const invoiceReminderExpr = process.env.INVOICE_REMINDER_CRON ?? "0 8 * * 1-5";
  if (invoiceReminderEnabled && cron.validate(invoiceReminderExpr)) {
    cron.schedule(
      invoiceReminderExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) {
            console.log(`[scheduler] invoice-reminder skip (bukan hari kerja)`);
            return;
          }
          const r = await runInvoiceReminder();
          console.log(`[scheduler] invoice-reminder ok @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] invoice-reminder gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`invoice-reminder=${invoiceReminderExpr}`);
  }

  // invoice-overdue-recap (F91) — dicek tiap hari kerja, terkirim SEKALI per
  // minggu ISO (dedupe notif_state) → Senin libur = terkirim Selasa, bukan hilang.
  const overdueRecapExpr = process.env.INVOICE_OVERDUE_RECAP_CRON ?? "5 8 * * 1-5";
  if (invoiceReminderEnabled && cron.validate(overdueRecapExpr)) {
    cron.schedule(
      overdueRecapExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runOverdueRecap();
          if (r.skipped?.startsWith("sudah terkirim")) return; // hari kerja ke-2..5: diam
          console.log(`[scheduler] invoice-overdue-recap @ ${startedAt} ${JSON.stringify({ ...r, payload: undefined })}`);
        } catch (e) {
          console.error(`[scheduler] invoice-overdue-recap gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`invoice-overdue-recap=${overdueRecapExpr}`);
  }

  // do-belum-faktur-rekap (F149) — DO terkirim yang lewat ambang hari kerja tanpa faktur
  // → grup Finance (DO_BELUM_FAKTUR_WA_TARGET, cadangan INVOICE_REMINDER_FINANCE_TARGET).
  // Saklar sendiri DO_BELUM_FAKTUR_REKAP_ENABLED (default mati). Dicek tiap hari kerja,
  // terkirim SEKALI per minggu ISO (notif_state) → Senin libur = terkirim Selasa.
  const doRekapEnabled = process.env.DO_BELUM_FAKTUR_REKAP_ENABLED === "true";
  const doRekapExpr = process.env.DO_BELUM_FAKTUR_REKAP_CRON ?? "10 8 * * 1-5";
  if (doRekapEnabled && cron.validate(doRekapExpr)) {
    cron.schedule(
      doRekapExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runRekapDoBelumFaktur();
          if (r.skipped?.startsWith("sudah terkirim")) return; // hari kerja ke-2..5: diam
          console.log(`[scheduler] do-belum-faktur-rekap @ ${startedAt} ${JSON.stringify({ ...r, payload: undefined })}`);
        } catch (e) {
          console.error(`[scheduler] do-belum-faktur-rekap gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`do-belum-faktur-rekap=${doRekapExpr}`);
  }

  // tutup-buku-countdown (F61) — penjualan belum difaktur per AM menjelang tutup buku,
  // ke grup sales region (TUTUP_BUKU_TARGET_EAST/_WEST) pada H-7/H-3/H-1 hari kerja;
  // H-1 juga eskalasi ke TUTUP_BUKU_ESKALASI_TARGET. Saklar TUTUP_BUKU_COUNTDOWN_ENABLED
  // (default mati). Dedupe per (bulan, H-n, tujuan) di notif_state.
  const tutupBukuEnabled = process.env.TUTUP_BUKU_COUNTDOWN_ENABLED === "true";
  const tutupBukuExpr = process.env.TUTUP_BUKU_COUNTDOWN_CRON ?? "20 8 * * 1-5";
  if (tutupBukuEnabled && cron.validate(tutupBukuExpr)) {
    cron.schedule(
      tutupBukuExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runTutupBukuCountdown();
          if ("skipped" in r && r.skipped) return; // bukan H-7/H-3/H-1: diam
          console.log(`[scheduler] tutup-buku-countdown @ ${startedAt} ${JSON.stringify({ ...r, hasil: r.hasil.map((h) => ({ ...h, payload: undefined })) })}`);
          for (const h of r.hasil) if (h.error || h.skipped === "tujuan grup belum diatur") console.error(`[scheduler] tutup-buku-countdown ${h.tujuan}: ${h.error ?? h.skipped}`);
        } catch (e) {
          console.error(`[scheduler] tutup-buku-countdown gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`tutup-buku-countdown=${tutupBukuExpr}`);
  }

  // f10-cek-harian — register cek: cair otomatis dari rekening koran + pengingat jatuh tempo H-3/H
  // (sekali per cek per tahap, notif_state). Saklar F10_CEK_ENABLED (default mati). Hari kerja saja.
  const cekHarianExpr = process.env.F10_CEK_CRON ?? "30 8 * * 1-5";
  if (cekAktif() && cron.validate(cekHarianExpr)) {
    cron.schedule(
      cekHarianExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runCekHarian();
          if (r.cair || r.pengingat) console.log(`[scheduler] f10-cek-harian @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] f10-cek-harian gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`f10-cek-harian=${cekHarianExpr}`);
  }

  // f10-fakturis-rekap — beban faktur per akun minggu lalu + kejadian diam → grup Finance.
  // Ikut saklar F10_SPOF_ENABLED. Dicek tiap hari kerja, terkirim SEKALI per minggu ISO.
  const fakturisRekapExpr = process.env.F10_REKAP_CRON ?? "15 8 * * 1-5";
  if (fakturisDiamEnabled && cron.validate(fakturisRekapExpr)) {
    cron.schedule(
      fakturisRekapExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runRekapFakturis();
          if ("skipped" in r && r.skipped) return;
          console.log(`[scheduler] f10-fakturis-rekap @ ${startedAt} ${JSON.stringify(r)}`);
        } catch (e) {
          console.error(`[scheduler] f10-fakturis-rekap gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`f10-fakturis-rekap=${fakturisRekapExpr}`);
  }

  // scc-kualitas-rekap (Sales Command Center) — kualitas data pipeline per region ke HoD
  // (DM, penerima dari hod_territory → waHod). Saklar SCC_KUALITAS_REKAP_ENABLED (default
  // mati). Dicek tiap hari kerja, terkirim SEKALI per minggu ISO per region (notif_state).
  const sccRekapEnabled = process.env.SCC_KUALITAS_REKAP_ENABLED === "true";
  const sccRekapExpr = process.env.SCC_KUALITAS_REKAP_CRON ?? "30 7 * * 1-5";
  if (sccRekapEnabled && cron.validate(sccRekapExpr)) {
    cron.schedule(
      sccRekapExpr,
      async () => {
        const startedAt = new Date().toISOString();
        try {
          if (!(await isWorkday())) return;
          const r = await runRekapKualitas();
          if (r.regions.every((x) => x.skipped?.startsWith("sudah terkirim"))) return; // hari kerja ke-2..5: diam
          console.log(`[scheduler] scc-kualitas-rekap @ ${startedAt} ${JSON.stringify(r.regions.map((x) => ({ ...x, payload: undefined })))}`);
          for (const x of r.regions) if (x.skipped?.startsWith("nomor WA HoD region tak ditemukan")) console.error(`[scheduler] scc-kualitas-rekap ${x.region}: ${x.skipped}`);
        } catch (e) {
          console.error(`[scheduler] scc-kualitas-rekap gagal @ ${startedAt}:`, e);
        }
      },
      { timezone },
    );
    live.push(`scc-kualitas-rekap=${sccRekapExpr}`);
  }

  console.log(`[scheduler] aktif (TZ=${timezone}): ${live.join(", ") || "(tidak ada job valid)"}`);
  return status;
}
