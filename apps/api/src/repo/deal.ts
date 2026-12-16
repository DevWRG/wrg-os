import { db } from "../db.js";
import type { PlanCustomer } from "../parsers/plan.js";
import type { ReportItem } from "../parsers/report.js";
import { type DataScope, isRestricted } from "./access-scope.js";
import { userCan } from "./rbac.js";
import { enqueueDuplicateCustomerName, type DupNameCandidate } from "./hitl.js";
import { accountIdDariTulisan } from "./akun-faskes.js";

// Jembatan parser CRM (legacy #PLAN/#REPORT) ke schema kanonik D1 (deal/spt_state_log).
// MAPPING:
//   #PLAN   → upsert `deal` per (am_id, customer). Customer baru → deal stage 'Cold'
//             (intent to engage = pipeline entry). tujuan+goal → notes.
//   #REPORT → fuzzy-match (pg_trgm) ke deal milik AM, lalu catat `spt_state_log`
//             (touch). Kalau body kasih `to_stage` valid → transisi stage + update deal.

const AUTO = 0.7;
const AMBIGUOUS = 0.4;
// F1-SPT: 7-stage kanonik (migrasi 069 — 'First Contact' dilebur ke Prospecting,
// 'Offering' ke Quotation, + tahap 'Closing'). Nilai DB 'Closing-Won'/'Closing-Lost'
// dipertahankan (dipakai literal di query report); UI menampilkannya "Won"/"Lost".
const CLOSED = ["Closing-Won", "Closing-Lost"];
export const DEAL_STAGES = [
  "Prospecting",
  "Presentation",
  "Quotation",
  "Negotiation",
  "Closing",
  "Closing-Won",
  "Closing-Lost",
];

// F1-SPT: derive kategori/probabilitas/forecast dari stage (selaras STAGE_DERIVE
// importer scripts/db/import_hs_s1.py + migrasi 069 — SATU sumber kebenaran, jaga
// tetap sinkron). Kategori prospek: Cold s/d Quotation, Warm Negotiation, Hot Closing+.
export const STAGE_META: Record<string, { prospect: string; prob: number; forecast: string }> = {
  "Prospecting":   { prospect: "Cold", prob: 0.1,  forecast: "D - Omit" },
  "Presentation":  { prospect: "Cold", prob: 0.3,  forecast: "C - Pipeline" },
  "Quotation":     { prospect: "Cold", prob: 0.5,  forecast: "C - Pipeline" },
  "Negotiation":   { prospect: "Warm", prob: 0.7,  forecast: "B - Best Case" },
  "Closing":       { prospect: "Hot",  prob: 0.9,  forecast: "A - Commit" },
  "Closing-Won":   { prospect: "Hot",  prob: 1.0,  forecast: "Won" },
  "Closing-Lost":  { prospect: "",     prob: 0.0,  forecast: "Lost" },
};

// enum deal_loss_reason (migrasi 057 + 075) — wajib saat transisi ke Closing-Lost.
// Opsi baru per Direktur (075). Nilai lama tetap valid di enum utk data historis,
// tapi tak lagi ditawarkan/diterima untuk transisi baru.
export const DEAL_LOSS_REASONS = ["spesifikasi", "harga", "populasi", "komitmen"];

// Pipeline Dormant (migrasi 273) — penanda di ATAS tahap, bukan tahap ke-8.
// 45 hari kalender tanpa pergerakan → Dormant; 15 hari lagi tetap diam → Lost
// otomatis (job deal-dormant, repo/deal-dormant.ts). Alasan 'tidak-bergerak'
// sengaja TIDAK masuk DEAL_LOSS_REASONS: hanya job yang boleh memakainya, supaya
// laporan alasan kalah bisa memisahkan "gugur" dari "kalah harga/spesifikasi".
export const DORMANT_HARI = 45;
export const GUGUR_HARI = 15;
export const DORMANT_ACTOR = "system:dormant";
export const LOSS_TIDAK_BERGERAK = "tidak-bergerak";

/**
 * Pergerakan terakhir deal ber-alias `d`: pindah tahap (stage_entered_at), edit
 * deal (updated_at), atau entri Riwayat apa pun — #REPORT, #PLAN, AM ditunjuk —
 * KECUALI tulisan job Dormant sendiri (kalau dihitung, menandai Dormant justru
 * melepas Dormant). JANGAN diganti stage_entered_at saja: #REPORT harian tidak
 * mereset kolom itu, jadi deal yang rutin dilaporkan akan ikut gugur.
 */
export const lastActivitySql = (sql: ReturnType<typeof db>) => sql`GREATEST(
  d.stage_entered_at, d.updated_at,
  (SELECT max(l.occurred_at) FROM spt_state_log l
    WHERE l.deal_id = d.deal_id AND l.changed_by IS DISTINCT FROM ${DORMANT_ACTOR}))`;

// Error dgn status HTTP eksplisit → endpoint map ke response code yg tepat.
export class DealError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "DealError";
  }
}

const rpTes = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;

/**
 * F170 Komite KSO (migrasi 280) — Pedoman: "pipeline terkunci di bawah batas bawah". Deal ber-model KSO yang
 * faskes + alatnya cocok dengan mandat aktif (kso_mandat_untuk_deal) tak boleh berharga per tes di bawah batas
 * bawah mandat. Hanya jalur tulis UI/API (buat, ubah, opsi) — importer & job tidak, supaya satu baris tak
 * menggagalkan satu batch. Keputusan user 6 Nov 2026: tautan otomatis per faskes + alat.
 */
export async function cekMandatKso(d: { account_id: unknown; coop_model: unknown; brand: unknown; product: unknown; unit_price: unknown }): Promise<void> {
  if (String(d.coop_model ?? "").trim().toUpperCase() !== "KSO") return;
  const harga = d.unit_price == null || d.unit_price === "" ? null : Number(d.unit_price);
  if (harga == null || !Number.isFinite(harga) || d.account_id == null || d.account_id === "") return;
  const teks = [d.brand, d.product].filter((x) => x != null && String(x).trim()).join(" ");
  if (!teks) return;
  const [m] = await db()`SELECT nomor, lantai::float8 AS lantai, berlaku_sampai::text AS sampai
                           FROM kso_mandat_untuk_deal(${Number(d.account_id)}, ${teks})`;
  if (m && harga < Number(m.lantai)) {
    throw new DealError(409, `Harga ${rpTes(harga)}/tes di bawah batas bawah mandat ${m.nomor} (${rpTes(Number(m.lantai))}/tes, berlaku s/d ${m.sampai}). `
      + `Minta kelonggaran lewat WhatsApp: #KSO kelonggaran ${m.nomor} <alasan>.`);
  }
}

// Write-guard: boleh ubah deal kalau superuser, ATAU deal miliknya (am_id match),
// ATAU deal di cabang yg dia pegang (HoD via cabangScope). Reuse resolveScope shape.
function canWrite(scope: DataScope, deal: { am_id: string | null; cabang: string | null }): boolean {
  if (scope.superuser) return true;
  if (scope.amId && deal.am_id && deal.am_id === scope.amId) return true;
  if (scope.cabangScope && deal.cabang && scope.cabangScope.includes(deal.cabang)) return true;
  return false;
}

// Read-guard: sejalan dgn filter getPipeline. Scope TAK membatasi (FULL_SCOPE/
// superuser/HoD-tanpa-territory) → boleh baca semua; AM → deal sendiri; HoD → cabang.
function canRead(scope: DataScope, deal: { am_id: string | null; cabang: string | null }): boolean {
  if (!isRestricted(scope)) return true;
  if (scope.amOnly && scope.amId && deal.am_id === scope.amId) return true;
  if (scope.cabangScope && deal.cabang && scope.cabangScope.includes(deal.cabang)) return true;
  return false;
}

function custId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "unknown"
  );
}

// F9 Duplicate Customer Name Alert. 0.72 SENGAJA lebih tinggi dari AUTO (0.7)
// #REPORT di atas, bukan lebih rendah — preseden F142 Price Book: nama identik
// tak selalu berarti entitas sama (2 cabang bisa share nama), jadi ambang
// rendah cuma bikin alert palsu yang ngerusak kepercayaan ke dashboard HITL.
const DUP_THRESHOLD = 0.72;

// Best-effort, dipanggil setelah deal ke-INSERT — GAK PERNAH melempar (ini
// alert, bukan gate; blocking create deal krn tebakan heuristik akan
// mengganggu rep yang legit). 2 sinyal independen:
//  A) vs customer_name deal LAIN (semua AM/cabang — inti masalahnya justru
//     2 AM beda yang mengetik nama customer sama dengan ejaan beda).
//  B) vs accurate_customer.name (customer yang sudah dikenal Accurate) — deal
//     baru account_id-nya SELALU NULL, jadi ini nangkep "rep ngetik nama baru
//     padahal customer-nya udah ada, seharusnya di-link bukan bikin nama baru".
async function flagDuplicateCustomerName(dealId: string, customerName: string, amId: string | null, cabang: string | null): Promise<void> {
  const sql = db();
  const norm = custId(customerName);

  const peers = await sql`
    SELECT deal_id, customer_name, am_id, cabang, similarity(customer_name, ${customerName}) AS score
    FROM deal
    WHERE deal_id != ${dealId} AND similarity(customer_name, ${customerName}) >= ${DUP_THRESHOLD}
      -- Sesama Multi-Opsi (274) memang sengaja bernama sama — bukan duplikat.
      AND (opsi_grup IS NULL OR opsi_grup IS DISTINCT FROM (SELECT opsi_grup FROM deal WHERE deal_id = ${dealId}))
    ORDER BY score DESC LIMIT 5
  `;
  const known = await sql`
    SELECT id, name, similarity(name, ${customerName}) AS score
    FROM accurate_customer
    WHERE name IS NOT NULL AND similarity(name, ${customerName}) >= ${DUP_THRESHOLD}
    ORDER BY score DESC LIMIT 5
  `;

  const candidates: DupNameCandidate[] = [
    ...peers.map((r) => ({
      kind: "deal" as const,
      ref_id: String(r.deal_id),
      customer_name: String(r.customer_name),
      am_id: r.am_id == null ? null : String(r.am_id),
      cabang: r.cabang == null ? null : String(r.cabang),
      score: Number(r.score),
      exact: custId(String(r.customer_name)) === norm,
    })),
    ...known.map((r) => ({
      kind: "accurate_customer" as const,
      ref_id: String(r.id),
      customer_name: String(r.name),
      am_id: null,
      cabang: null,
      score: Number(r.score),
      exact: custId(String(r.name)) === norm,
    })),
  ];
  if (candidates.length === 0) return;

  await enqueueDuplicateCustomerName({ dealId, customerName, amId, cabang, candidates });
}

export interface PipelineDeal {
  deal_id: string;
  customer_name: string;
  facility_name: string | null;
  instansi_type: string | null;        // jenis faskes: RS / Klinik / Puskesmas / Dinkes / Lab
  am_id: string | null;
  am_name: string | null;              // panggilan AM (resolve dari master_user)
  brand: string | null;
  product: string | null;
  product_category: string | null;    // IVD / Medical
  prospect_category: string | null;    // Cold / Warm / Hot
  stage: string;
  probability: number | null;
  forecast_category: string | null;
  estimate_amount: number | null;
  qty_num: number | null;              // QTY / test per-bulan
  // Satuan dari qty_num. Kolomnya sudah ada di migrasi 057 dan DIISI kedua
  // importer (parse_qty memecah "50 unit" → 50 + "unit"), tapi dulu tak pernah
  // terekspos di jalur tulis web — jadi baris hasil impor punya penanda satuan
  // sementara baris buatan UI selalu NULL. Campuran itu lebih menyesatkan
  // daripada tak punya penanda sama sekali: qty_num bisa berarti unit mesin
  // atau consumable, dan tak ada cara membedakannya (#1178).
  qty_unit: string | null;
  unit_price: number | null;           // harga per test / unit
  /** F170 (280): mandat Komite KSO aktif untuk faskes + alat deal KSO ini — harga tak boleh di bawah `lantai`. */
  mandat_kso: { nomor: string; lantai: number; berlaku_sampai: string } | null;
  weighted: number;                    // estimate_amount × probability(stage)
  pic_hod: string | null;
  cabang: string | null;
  coop_model: string | null;
  sumber_lead: string | null;          // asal lead (F96); null = Lainnya
  city: string | null;
  province: string | null;
  purchase_month: number | null;       // estimasi bulan beli (1–12)
  purchase_year: number | null;
  days_in_stage: number | null;
  stale: boolean;                      // >14 hari di stage non-terminal
  // Dormant (migrasi 273): true hanya bila dormant_at terisi DAN belum ada
  // pergerakan sesudahnya — pergerakan baru melepasnya seketika, tanpa nunggu job.
  dormant: boolean;
  dormant_at: string | null;
  gugur_at: string | null;             // dormant_at + GUGUR_HARI → otomatis Lost
  // Lost karena gugur otomatis job Dormant (loss_reason 'tidak-bergerak'), bukan
  // kekalahan yang dipilih AM — dipisah di filter & infografis board.
  gugur_dormant: boolean;
  days_idle: number | null;            // hari sejak pergerakan terakhir (deal jalan)
  notes: string | null;
  updated_at: string;
  // Multi-Opsi (274). opsi_utama = baris ini DIHITUNG di nilai pipeline (deal tunggal
  // selalu true); opsi lain dalam grupnya false — kartunya tetap tampil, nilainya tidak.
  opsi_grup: string | null;
  opsi_no: number | null;
  opsi_utama: boolean;
  opsi_jumlah: number;
}

export interface PipelineStage {
  stage: string;
  count: number;
  total_value: number;
  weighted_value: number;
  deals: PipelineDeal[];
}

export interface PipelineSummary {
  total_deals: number;
  total_value: number;
  weighted_value: number;
  stale_count: number;
  dormant_count: number;
  by_forecast: { forecast: string; count: number; value: number }[];
}

// F1-SPT read model: board by 8-stage + weighted (estimate×prob) + stale flag + summary.
export async function getPipeline(
  scope?: DataScope,
): Promise<{ stages: PipelineStage[]; summary: PipelineSummary; total_deals: number; total_value: number }> {
  const sql = db();
  const cols = sql`deal_id, customer_name, facility_name, instansi_type, am_id, brand, product, product_category,
    prospect_category, stage, probability, forecast_category,
    COALESCE(estimated_value, estimate_amount) AS estimate_amount,
    qty_num, qty_unit, unit_price,
    pic_hod, cabang, coop_model, sumber_lead, city, province, purchase_month, purchase_year, notes, updated_at,
    GREATEST(0, EXTRACT(DAY FROM (now() - stage_entered_at))::int) AS days_in_stage,
    dormant_at, COALESCE(on_hold, false) AS on_hold, loss_reason::text AS loss_reason, ${lastActivitySql(sql)} AS last_activity_at,
    opsi_grup, opsi_no, opsi_utama,
    CASE WHEN upper(coop_model) = 'KSO' AND account_id IS NOT NULL THEN
      (SELECT json_build_object('nomor', m.nomor, 'lantai', m.lantai, 'berlaku_sampai', m.berlaku_sampai)
         FROM kso_mandat_untuk_deal(account_id, concat_ws(' ', brand, product)) m) END AS mandat_kso,
    CASE WHEN opsi_grup IS NULL THEN 1 ELSE count(*) FILTER (WHERE loss_status IS DISTINCT FROM 'dropped') OVER (PARTITION BY opsi_grup) END AS opsi_jumlah`;
  // Opsi yang di-drop (opsi lain Won) bukan kekalahan dan bukan pekerjaan — tak ditampilkan
  // di board. Riwayatnya tetap ada di spt_state_log.
  const bukanDrop = sql`loss_status IS DISTINCT FROM 'dropped'`;
  // Row-level scope (pakai semantik isRestricted spt F127): scope TAK membatasi
  // (FULL_SCOPE / superuser/admin / HoD-tanpa-territory / tanpa x-user-id) → lihat
  // SEMUA; AM → deal sendiri; HoD ber-territory → deal di cabang timnya.
  let rows;
  if (!scope || !isRestricted(scope)) {
    rows = await sql`SELECT ${cols} FROM deal d WHERE ${bukanDrop} ORDER BY updated_at DESC`;
  } else if (scope.amOnly && scope.amId) {
    rows = await sql`SELECT ${cols} FROM deal d WHERE am_id = ${scope.amId} AND ${bukanDrop} ORDER BY updated_at DESC`;
  } else {
    // isRestricted true & bukan amOnly → pasti punya cabangScope (HoD ber-territory).
    // upper(btrim()): cabangScope sudah huruf besar (resolveScope), kolom deal.cabang
    // tidak selalu — perbandingan persis dulu membuang deal ber-ejaan campuran dari board HoD.
    rows = await sql`SELECT ${cols} FROM deal d WHERE upper(btrim(cabang)) = ANY(${scope.cabangScope!}) AND ${bukanDrop} ORDER BY updated_at DESC`;
  }

  // Resolve am_id → panggilan (master_user) untuk tampilan & filter AM.
  const amRows = await sql`SELECT am_id, panggilan FROM master_user WHERE COALESCE(panggilan,'') <> ''`;
  const amMap = new Map(amRows.map((r) => [String(r.am_id), String(r.panggilan)]));

  const TERMINAL = new Set(["Closing-Won", "Closing-Lost"]);
  const byStage = new Map<string, PipelineDeal[]>();
  for (const s of DEAL_STAGES) byStage.set(s, []);
  let totalValue = 0, weightedTotal = 0, staleCount = 0, dormantCount = 0;
  const now = Date.now();
  const byForecast = new Map<string, { count: number; value: number }>();

  for (const r of rows) {
    const stage = String(r.stage);
    const est = r.estimate_amount != null ? Number(r.estimate_amount) : null;
    const prob = r.probability != null ? Number(r.probability) : null;
    const weighted = (est ?? 0) * (prob ?? 0);
    const dis = r.days_in_stage != null ? Number(r.days_in_stage) : null;
    const stale = !TERMINAL.has(stage) && dis != null && dis > 14;
    if (stale) staleCount += 1;
    const lastAct = r.last_activity_at ? new Date(r.last_activity_at as string) : null;
    const dormAt = r.dormant_at ? new Date(r.dormant_at as string) : null;
    const dormant = !TERMINAL.has(stage) && !r.on_hold && dormAt != null && (lastAct == null || lastAct <= dormAt);
    if (dormant) dormantCount += 1;
    const d: PipelineDeal = {
      deal_id: String(r.deal_id),
      customer_name: String(r.customer_name ?? ""),
      facility_name: r.facility_name ? String(r.facility_name) : null,
      instansi_type: r.instansi_type ? String(r.instansi_type) : null,
      am_id: r.am_id ? String(r.am_id) : null,
      am_name: r.am_id ? (amMap.get(String(r.am_id)) ?? null) : null,
      brand: r.brand ? String(r.brand) : null,
      product: r.product ? String(r.product) : null,
      product_category: r.product_category ? String(r.product_category) : null,
      prospect_category: r.prospect_category ? String(r.prospect_category) : null,
      stage,
      probability: prob,
      forecast_category: r.forecast_category ? String(r.forecast_category) : null,
      estimate_amount: est,
      qty_num: r.qty_num != null ? Number(r.qty_num) : null,
      qty_unit: r.qty_unit ? String(r.qty_unit) : null,
      unit_price: r.unit_price != null ? Number(r.unit_price) : null,
      mandat_kso: r.mandat_kso ? (r.mandat_kso as { nomor: string; lantai: number; berlaku_sampai: string }) : null,
      weighted,
      pic_hod: r.pic_hod ? String(r.pic_hod) : null,
      cabang: r.cabang ? String(r.cabang) : null,
      coop_model: r.coop_model ? String(r.coop_model) : null,
      sumber_lead: r.sumber_lead ? String(r.sumber_lead) : null,
      city: r.city ? String(r.city) : null,
      province: r.province ? String(r.province) : null,
      purchase_month: r.purchase_month != null ? Number(r.purchase_month) : null,
      purchase_year: r.purchase_year != null ? Number(r.purchase_year) : null,
      days_in_stage: dis,
      stale,
      dormant,
      dormant_at: dormant && dormAt ? dormAt.toISOString() : null,
      gugur_at: dormant && dormAt ? new Date(dormAt.getTime() + GUGUR_HARI * 86_400_000).toISOString() : null,
      gugur_dormant: stage === "Closing-Lost" && r.loss_reason === LOSS_TIDAK_BERGERAK,
      days_idle: !TERMINAL.has(stage) && lastAct ? Math.max(0, Math.floor((now - lastAct.getTime()) / 86_400_000)) : null,
      notes: r.notes ? String(r.notes) : null,
      updated_at: String(r.updated_at),
      opsi_grup: r.opsi_grup ? String(r.opsi_grup) : null,
      opsi_no: r.opsi_no != null ? Number(r.opsi_no) : null,
      opsi_utama: r.opsi_utama !== false,
      opsi_jumlah: Number(r.opsi_jumlah ?? 1),
    };
    if (!byStage.has(stage)) byStage.set(stage, []);
    byStage.get(stage)!.push(d);
    // Nilai grup Multi-Opsi = opsi utama saja (keputusan pemilik): opsi lain tampil
    // sebagai kartu, tapi tak menambah total — kalau dijumlah, satu kebutuhan RS
    // terhitung dua-tiga kali.
    if (!d.opsi_utama) continue;
    totalValue += est ?? 0;
    weightedTotal += weighted;
    const fc = d.forecast_category ?? "—";
    const cur = byForecast.get(fc) ?? { count: 0, value: 0 };
    cur.count += 1; cur.value += est ?? 0;
    byForecast.set(fc, cur);
  }
  const stages: PipelineStage[] = [...byStage.entries()].map(([stage, deals]) => ({
    stage,
    count: deals.length,
    total_value: deals.reduce((a, d) => a + (d.opsi_utama ? (d.estimate_amount ?? 0) : 0), 0),
    weighted_value: deals.reduce((a, d) => a + (d.opsi_utama ? d.weighted : 0), 0),
    deals,
  }));
  const summary: PipelineSummary = {
    total_deals: rows.length,
    total_value: totalValue,
    weighted_value: weightedTotal,
    stale_count: staleCount,
    dormant_count: dormantCount,
    by_forecast: [...byForecast.entries()]
      .map(([forecast, v]) => ({ forecast, count: v.count, value: v.value }))
      .sort((a, b) => b.value - a.value),
  };
  return { stages, summary, total_deals: rows.length, total_value: totalValue };
}

// ── F127 Pipeline Report (tab "Pipeline" di Sales Analytics) ────────────────
// 3 report agregasi baca `deal`: Funnel per stage, Weighted Forecast per
// kategori, Win-Loss. Row-level scope IDENTIK getPipeline (AM→deal sendiri,
// HoD→cabang timnya, admin/superuser/tanpa-batas→semua).
export interface PipelineFunnelRow {
  stage: string;
  count: number;
  value: number;
  weighted: number;
}
export interface PipelineForecastRow {
  category: string;
  count: number;
  value: number;
  weighted: number;
}
export interface PipelineWinLoss {
  won: number;
  lost: number;
  open: number;
  win_rate: number;
  // Alasan yang BENAR-BENAR terisi saja. `loss_reason` kosong TIDAK ikut di
  // sini — lihat lost_tanpa_alasan.
  by_reason: { reason: string; count: number }[];
  // Deal kalah yang loss_reason-nya kosong. Ini BUKAN sebuah alasan, jadi tak
  // boleh berdiri sebagai batang di grafik: kalau ikut, ia jadi kategori
  // terbesar (190 dari 305 di prod = 62%) dan seluruh alasan nyata tampil
  // kerdil karena skala batang mengikuti dia.
  //
  // Kosongnya juga bisa disimpulkan asalnya: jalur aplikasi MEWAJIBKAN
  // loss_reason saat transisi ke Closing-Lost (lihat moveDealStage), jadi baris
  // kosong mustahil datang dari pemakaian normal — itu sisa impor massal.
  lost_tanpa_alasan: number;
  // Penyebut yang benar untuk membaca by_reason: lost − lost_tanpa_alasan.
  // Dipisah supaya pembaca tak menghitung persentase terhadap `lost` dan
  // mendapat angka yang terlalu kecil untuk semua alasan.
  lost_dengan_alasan: number;
}
export interface PipelineGroupRow {
  key: string;
  count: number;
  value: number;
  weighted: number;
}
export interface PipelineReport {
  funnel: PipelineFunnelRow[];
  forecast: PipelineForecastRow[];
  by_category: PipelineGroupRow[];
  by_brand: PipelineGroupRow[];
  winloss: PipelineWinLoss;
}

export async function getPipelineReport(scope?: DataScope): Promise<PipelineReport> {
  const sql = db();
  // Fragment kondisi reusable (tanpa keyword WHERE → gampang di-AND untuk by_reason).
  // Semantik sama isRestricted spt getPipeline: scope TAK membatasi → TRUE (semua).
  // `opsi_utama`: grup Multi-Opsi dihitung SEKALI lewat opsi utamanya (274) — funnel,
  // forecast, win-loss, dan alasan kalah membaca kebutuhan, bukan alternatif tawaran.
  // Opsi yang di-drop (opsi_utama false) otomatis tak ikut Lost.
  const cond =
    !scope || !isRestricted(scope)
      ? sql`opsi_utama`
      : scope.amOnly && scope.amId
        ? sql`opsi_utama AND am_id = ${scope.amId}`
        : sql`opsi_utama AND cabang = ANY(${scope.cabangScope!})`;
  const val = sql`COALESCE(estimated_value, estimate_amount)`;
  const weighted = sql`COALESCE(estimated_value, estimate_amount) * COALESCE(probability, 0)`;

  // Funnel: agregasi per stage (isi 0 utk stage kosong, urut DEAL_STAGES).
  const funnelRows = await sql`
    SELECT stage,
      COUNT(*)::bigint AS count,
      COALESCE(SUM(${val}), 0) AS value,
      COALESCE(SUM(${weighted}), 0) AS weighted
    FROM deal WHERE ${cond}
    GROUP BY stage
  `;
  const funnelMap = new Map(
    funnelRows.map((r) => [
      String(r.stage),
      { count: Number(r.count), value: Number(r.value), weighted: Number(r.weighted) },
    ]),
  );
  const funnel: PipelineFunnelRow[] = DEAL_STAGES.map((stage) => {
    const m = funnelMap.get(stage);
    return { stage, count: m?.count ?? 0, value: m?.value ?? 0, weighted: m?.weighted ?? 0 };
  });

  // Weighted Forecast: group by forecast_category (null → '—').
  const forecastRows = await sql`
    SELECT COALESCE(forecast_category, '—') AS category,
      COUNT(*)::bigint AS count,
      COALESCE(SUM(${val}), 0) AS value,
      COALESCE(SUM(${weighted}), 0) AS weighted
    FROM deal WHERE ${cond}
    GROUP BY COALESCE(forecast_category, '—')
    ORDER BY weighted DESC
  `;
  const forecast: PipelineForecastRow[] = forecastRows.map((r) => ({
    category: String(r.category),
    count: Number(r.count),
    value: Number(r.value),
    weighted: Number(r.weighted),
  }));

  // Breakdown per kategori produk (IVD/Medical) & brand (top 15 by weighted).
  const catRows = await sql`
    SELECT COALESCE(product_category, '—') AS key,
      COUNT(*)::bigint AS count,
      COALESCE(SUM(${val}), 0) AS value,
      COALESCE(SUM(${weighted}), 0) AS weighted
    FROM deal WHERE ${cond}
    GROUP BY COALESCE(product_category, '—')
    ORDER BY weighted DESC
  `;
  const brandRows = await sql`
    SELECT COALESCE(NULLIF(brand, ''), '—') AS key,
      COUNT(*)::bigint AS count,
      COALESCE(SUM(${val}), 0) AS value,
      COALESCE(SUM(${weighted}), 0) AS weighted
    FROM deal WHERE ${cond}
    GROUP BY COALESCE(NULLIF(brand, ''), '—')
    ORDER BY weighted DESC
    LIMIT 15
  `;
  const by_category: PipelineGroupRow[] = catRows.map((r) => ({ key: String(r.key), count: Number(r.count), value: Number(r.value), weighted: Number(r.weighted) }));
  const by_brand: PipelineGroupRow[] = brandRows.map((r) => ({ key: String(r.key), count: Number(r.count), value: Number(r.value), weighted: Number(r.weighted) }));

  // Win-Loss: won/lost/open dari stage; by_reason group loss_reason (Closing-Lost).
  const stageCounts = await sql`
    SELECT stage, COUNT(*)::bigint AS count
    FROM deal WHERE ${cond}
    GROUP BY stage
  `;
  let won = 0,
    lost = 0,
    open = 0;
  for (const r of stageCounts) {
    const n = Number(r.count);
    if (String(r.stage) === "Closing-Won") won += n;
    else if (String(r.stage) === "Closing-Lost") lost += n;
    else open += n;
  }
  // Yang kosong SENGAJA disaring keluar di SQL, bukan dibuang di TypeScript:
  // dengan COALESCE(...,'—') seperti sebelumnya, "tidak diketahui" masuk ke
  // daftar sebagai kalau-kalau sebuah alasan dan langsung jadi yang terbesar.
  const reasonRows = await sql`
    SELECT loss_reason::text AS reason, COUNT(*)::bigint AS count
    FROM deal WHERE ${cond} AND stage = 'Closing-Lost' AND loss_reason IS NOT NULL
    GROUP BY loss_reason::text
    ORDER BY count DESC
  `;
  const [kosong] = await sql`
    SELECT COUNT(*)::bigint AS count
    FROM deal WHERE ${cond} AND stage = 'Closing-Lost' AND loss_reason IS NULL
  `;
  const lostTanpaAlasan = Number(kosong?.count ?? 0);
  const winloss: PipelineWinLoss = {
    won,
    lost,
    open,
    win_rate: won + lost > 0 ? won / (won + lost) : 0,
    by_reason: reasonRows.map((r) => ({ reason: String(r.reason), count: Number(r.count) })),
    lost_tanpa_alasan: lostTanpaAlasan,
    lost_dengan_alasan: Math.max(0, lost - lostTanpaAlasan),
  };

  return { funnel, forecast, by_category, by_brand, winloss };
}

// F127 tab "Leaderboard": ranking per-AM dari `deal` (F1 SPT).
export interface LeaderboardRow {
  am_id: string | null;
  am_name: string;           // panggilan (master_user) / am_id / '(Tanpa AM)'
  cabang: string | null;
  deal_count: number;
  total_value: number;       // SUM COALESCE(estimated_value, estimate_amount)
  weighted_value: number;    // SUM value × COALESCE(probability, 0)
  won: number;               // stage Closing-Won
  lost: number;              // stage Closing-Lost
  open: number;              // sisanya (non-terminal)
  win_rate: number;          // won / (won+lost); 0 kalau penyebut 0
}

/**
 * Leaderboard AM: satu baris per am_id yg punya deal, urut weighted_value DESC.
 * Deal dgn am_id NULL dikelompokkan jadi satu baris "(Tanpa AM)" (am_id=null) —
 * pilihan informatif (visibilitas pipeline tak ber-owner) ketimbang di-skip.
 * Scope pakai fragment `cond` IDENTIK getPipelineReport (AM→am_id sendiri,
 * HoD→cabang tim, admin/tak-terbatas→semua) — row-level, tak bocor lintas-AM.
 */
export async function getPipelineLeaderboard(scope?: DataScope): Promise<LeaderboardRow[]> {
  const sql = db();
  // `opsi_utama`: grup Multi-Opsi dihitung SEKALI lewat opsi utamanya (274) — funnel,
  // forecast, win-loss, dan alasan kalah membaca kebutuhan, bukan alternatif tawaran.
  // Opsi yang di-drop (opsi_utama false) otomatis tak ikut Lost.
  const cond =
    !scope || !isRestricted(scope)
      ? sql`opsi_utama`
      : scope.amOnly && scope.amId
        ? sql`opsi_utama AND am_id = ${scope.amId}`
        : sql`opsi_utama AND cabang = ANY(${scope.cabangScope!})`;
  const val = sql`COALESCE(estimated_value, estimate_amount)`;
  const weighted = sql`COALESCE(estimated_value, estimate_amount) * COALESCE(probability, 0)`;

  // Agregasi per am_id (NULL jadi grup tersendiri). MAX(cabang) → salah satu cabang.
  const rows = await sql`
    SELECT am_id,
      MAX(cabang) AS cabang,
      COUNT(*)::bigint AS deal_count,
      COALESCE(SUM(${val}), 0) AS total_value,
      COALESCE(SUM(${weighted}), 0) AS weighted_value,
      COUNT(*) FILTER (WHERE stage = 'Closing-Won')::bigint AS won,
      COUNT(*) FILTER (WHERE stage = 'Closing-Lost')::bigint AS lost
    FROM deal WHERE ${cond}
    GROUP BY am_id
    ORDER BY weighted_value DESC
  `;

  // Resolve am_id → panggilan (master_user) — sama spt getPipeline.
  const amRows = await sql`SELECT am_id, panggilan FROM master_user WHERE COALESCE(panggilan,'') <> ''`;
  const amMap = new Map(amRows.map((r) => [String(r.am_id), String(r.panggilan)]));

  return rows.map((r) => {
    const amId = r.am_id ? String(r.am_id) : null;
    const won = Number(r.won);
    const lost = Number(r.lost);
    const dealCount = Number(r.deal_count);
    return {
      am_id: amId,
      am_name: amId ? (amMap.get(amId) ?? amId) : "(Tanpa AM)",
      cabang: r.cabang ? String(r.cabang) : null,
      deal_count: dealCount,
      total_value: Number(r.total_value),
      weighted_value: Number(r.weighted_value),
      won,
      lost,
      open: dealCount - won - lost,
      win_rate: won + lost > 0 ? won / (won + lost) : 0,
    };
  });
}

export interface TransitionResult {
  deal_id: string;
  from_stage: string;
  stage: string;
  probability: number;
  prospect_category: string;
  forecast_category: string;
  loss_status: string | null;
  state_log_id: string;
}

/**
 * Transisi stage satu deal (drag kanban / aksi manual). Menerapkan:
 *  - write-guard via resolveScope (AM data sendiri, HoD cabang, admin semua),
 *  - validasi stage target ∈ DEAL_STAGES,
 *  - gate Closing-Lost WAJIB loss_reason (∈ enum) → loss_status='pending' (nunggu HoD),
 *  - derive probability/kategori/forecast dari stage (STAGE_META),
 *  - reset stage_entered_at (days_in_stage/stale mulai ulang),
 *  - catat timeline di spt_state_log.
 * Melempar DealError(status) → endpoint map ke 400/403/404.
 */
export async function transitionStage(
  dealId: string,
  toStage: string,
  scope: DataScope,
  opts?: { lossReason?: string; note?: string },
): Promise<TransitionResult> {
  const sql = db();
  if (!DEAL_STAGES.includes(toStage)) {
    throw new DealError(400, `stage tidak valid: ${toStage}`);
  }
  const cur = await sql`SELECT stage, am_id, cabang, loss_status FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  const fromStage = String(cur[0].stage);
  // Opsi yang di-drop hidup lagi HANYA lewat pembatalan Won opsi pemenangnya (trigger
  // 274) — kalau digeser sendiri, grup bisa punya dua opsi berjalan di samping yang Won.
  if (cur[0].loss_status === "dropped") {
    throw new DealError(409, "opsi ini di-drop karena opsi lain Won — batalkan Won opsi itu untuk menghidupkannya lagi");
  }
  const deal = { am_id: cur[0].am_id ? String(cur[0].am_id) : null, cabang: cur[0].cabang ? String(cur[0].cabang) : null };
  if (!canWrite(scope, deal)) throw new DealError(403, "tidak berwenang mengubah deal ini");

  const meta = STAGE_META[toStage];
  const toLost = toStage === "Closing-Lost";
  let lossReason: string | null = null;
  let lossStatus: string | null = null;
  if (toLost) {
    lossReason = (opts?.lossReason ?? "").trim();
    if (!DEAL_LOSS_REASONS.includes(lossReason)) {
      throw new DealError(400, `Closing-Lost wajib loss_reason (${DEAL_LOSS_REASONS.join(", ")})`);
    }
    lossStatus = "pending"; // nunggu approval HoD
  }

  // Update deal: stage + derive + reset stage_entered_at. Pindah KELUAR dari Lost → bersihin loss fields.
  await sql`
    UPDATE deal SET
      stage = ${toStage},
      prospect_category = ${meta.prospect || null},
      probability = ${meta.prob},
      forecast_category = ${meta.forecast},
      loss_reason = ${lossReason}::deal_loss_reason,
      loss_status = ${lossStatus},
      stage_entered_at = now(),
      updated_at = now()
    WHERE deal_id = ${dealId}
  `;
  // Reason = keterangan user saja. Awalan "stage A→B" TIDAK ditulis lagi: kolom
  // from_stage/to_stage sudah menyimpannya dan UI Riwayat sudah menampilkannya di
  // baris judul, jadi awalan itu cuma mengulang isi baris di atasnya.
  // (Baris lama yg terlanjur ber-awalan dibersihkan saat render — lihat
  //  pipeline-board.tsx stripStagePrefix.)
  const reason = toLost
    ? `loss: ${lossReason}${opts?.note ? ` | ${opts.note}` : ""}`
    : (opts?.note ?? null);
  const logged = await sql`
    INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
    VALUES (${dealId}, ${fromStage}, ${toStage}, ${scope.userId ?? scope.amId}, ${reason})
    RETURNING id
  `;
  return {
    deal_id: dealId,
    from_stage: fromStage,
    stage: toStage,
    probability: meta.prob,
    prospect_category: meta.prospect,
    forecast_category: meta.forecast,
    loss_status: lossStatus,
    state_log_id: String(logged[0].id),
  };
}

// Approve-guard: HoD (cabang deal ∈ cabangScope), admin/superuser, atau user
// ber-scope penuh (HoD tanpa hod_territory, direktur/office) boleh memutus loss.
// AM (amOnly) TIDAK boleh — pemisahan tugas (bukan penilai loss deal sendiri).
// Beda dari canWrite (yg izinkan AM utk deal-nya).
//
// `bolehUbah` = izin Ubah fitur Pipeline di Akses Grup. WAJIB, karena scope hanya
// menjawab "boleh LIHAT deal mana": staf kantor (bukan AM, tanpa hod_key) mendapat
// scope penuh. Tanpa izin ini grup yang cuma dicentang Lihat (Admin Sales) ikut
// memutus Lost semua cabang — terjadi 15 Des 2026, 10 keputusan.
//
// WAJIB cermin listPendingLosses: apa pun yg tampil di antrean seseorang harus
// bisa ia putuskan. Dulu tidak — scope tanpa cabang (HoD tanpa territory) melihat
// SEMUA pending tapi tiap tombolnya balas 403.
export function canApprove(scope: DataScope, deal: { cabang: string | null }, bolehUbah: boolean): boolean {
  if (scope.superuser) return true;
  if (scope.amOnly) return false;
  if (!bolehUbah) return false;
  // Mutasi wajib punya identitas (dicatat sbg changed_by). Panggilan tanpa
  // x-user-id boleh membaca antrean, tapi tidak boleh memutus.
  if (!scope.userId) return false;
  if (scope.cabangScope && scope.cabangScope.length > 0) {
    return !!deal.cabang && scope.cabangScope.includes(deal.cabang);
  }
  return true; // tanpa batas cabang — persis yg dilihat di antrean
}

/** Izin Ubah fitur Pipeline (matriks Akses Grup) — syarat memutus Lost. */
async function bolehUbahPipeline(scope: DataScope): Promise<boolean> {
  if (scope.superuser) return true;
  return scope.userId ? userCan(scope.userId, "pipeline", "edit") : false;
}

/** Batas panjang catatan follow-up (karakter). */
export const DEAL_NOTE_MAX = 1000;
/** Awalan reason di spt_state_log — Riwayat memakainya untuk label "Follow-up"
 *  (membedakan dari entri tahap-tetap lain: #REPORT, AM ditunjuk, Dormant). */
export const DEAL_NOTE_PREFIX = "follow-up: ";

/**
 * Catatan follow-up TANPA pindah tahap — mis. deal masih di Quotation tapi AM
 * terus menindaklanjuti. Ditulis ke spt_state_log (from_stage = to_stage = tahap
 * sekarang) supaya tampil di Riwayat dan TERHITUNG pergerakan: lastActivitySql
 * membaca entri Riwayat, jadi catatan ini melepas Dormant seketika (#1955).
 * Write-guard sama dengan transitionStage. Deal Won/Lost ditolak: catatan di sana
 * tak menggerakkan apa pun dan cuma mengaburkan Riwayat keputusan akhirnya.
 */
export async function addDealNote(
  dealId: string,
  scope: DataScope,
  note: string,
): Promise<{ state_log_id: string; stage: string }> {
  const sql = db();
  const isi = note.replace(/\s+/g, " ").trim();
  if (isi.length < 3) throw new DealError(400, "catatan wajib diisi (minimal 3 karakter)");
  if (isi.length > DEAL_NOTE_MAX) throw new DealError(400, `catatan maksimal ${DEAL_NOTE_MAX} karakter`);
  const cur = await sql`SELECT stage, am_id, cabang FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  const stage = String(cur[0].stage);
  if (CLOSED.includes(stage)) throw new DealError(409, "deal sudah Won/Lost — pindahkan dulu ke tahap jalan kalau masih ditindaklanjuti");
  const deal = { am_id: cur[0].am_id ? String(cur[0].am_id) : null, cabang: cur[0].cabang ? String(cur[0].cabang) : null };
  if (!canWrite(scope, deal)) throw new DealError(403, "tidak berwenang mencatat di deal ini");
  const rows = await sql`
    INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
    VALUES (${dealId}, ${stage}, ${stage}, ${scope.userId ?? scope.amId}, ${DEAL_NOTE_PREFIX + isi})
    RETURNING id`;
  await sql`UPDATE deal SET updated_at = now() WHERE deal_id = ${dealId}`;
  return { state_log_id: String(rows[0].id), stage };
}

export interface LossPending {
  deal_id: string;
  customer_name: string;
  facility_name: string | null;
  am_id: string | null;
  am_name: string | null;    // panggilan AM (master_user); null bila am_id tak terpetakan
  brand: string | null;
  product: string | null;
  cabang: string | null;
  estimate_amount: number | null;
  loss_reason: string | null;
  requested_at: string;      // occurred_at transisi masuk Closing-Lost terakhir
  requested_by: string | null;
  requested_note: string | null;
  revert_stage: string;      // stage sebelum Lost (target kalau di-reject)
}

/**
 * Daftar deal loss_status='pending' yg boleh diputus user ini (HoD cabangnya /
 * admin semua; AM → kosong). Ikutkan revert_stage (from_stage transisi masuk Lost
 * terakhir) + konteks request (kapan/siapa/alasan) utk panel approval.
 */
export async function listPendingLosses(scope: DataScope): Promise<LossPending[]> {
  const sql = db();
  // AM tak berhak approve apa pun → kembalikan kosong tanpa query.
  if (!scope.superuser && scope.amOnly) return [];
  // Tanpa izin Ubah → tak bisa memutus, jadi antreannya pun kosong (cermin canApprove).
  if (scope.userId && !(await bolehUbahPipeline(scope))) return [];
  const cabangFilter =
    !scope.superuser && scope.cabangScope && scope.cabangScope.length > 0
      ? sql`AND d.cabang = ANY(${scope.cabangScope})`
      : sql``;
  const rows = await sql`
    SELECT d.deal_id, d.customer_name, d.facility_name, d.am_id, d.brand, d.product, d.cabang,
      COALESCE(d.estimated_value, d.estimate_amount) AS estimate_amount, d.loss_reason,
      l.occurred_at AS requested_at, l.changed_by AS requested_by, l.reason AS requested_reason,
      l.from_stage AS revert_stage, mu.panggilan AS am_name
    FROM deal d
    LEFT JOIN LATERAL (
      SELECT panggilan FROM master_user
      WHERE am_id = d.am_id AND COALESCE(panggilan,'') <> '' LIMIT 1
    ) mu ON true
    LEFT JOIN LATERAL (
      SELECT occurred_at, changed_by, reason, from_stage
      FROM spt_state_log
      WHERE deal_id = d.deal_id AND to_stage = 'Closing-Lost'
      ORDER BY occurred_at DESC LIMIT 1
    ) l ON true
    WHERE d.stage = 'Closing-Lost' AND d.loss_status = 'pending'
    ${cabangFilter}
    ORDER BY l.occurred_at DESC NULLS LAST
  `;
  return rows.map((r) => {
    const rev = r.revert_stage ? String(r.revert_stage) : "";
    return {
      deal_id: String(r.deal_id),
      customer_name: String(r.customer_name ?? ""),
      facility_name: r.facility_name ? String(r.facility_name) : null,
      am_id: r.am_id ? String(r.am_id) : null,
      am_name: r.am_name ? String(r.am_name) : null,
      brand: r.brand ? String(r.brand) : null,
      product: r.product ? String(r.product) : null,
      cabang: r.cabang ? String(r.cabang) : null,
      estimate_amount: r.estimate_amount != null ? Number(r.estimate_amount) : null,
      loss_reason: r.loss_reason ? String(r.loss_reason) : null,
      requested_at: r.requested_at ? String(r.requested_at) : "",
      requested_by: r.requested_by ? String(r.requested_by) : null,
      requested_note: r.requested_reason ? String(r.requested_reason) : null,
      // Kalau from_stage kosong/terminal (data lama) → default Negotiation (stage wajar sebelum Lost).
      revert_stage: rev && DEAL_STAGES.includes(rev) && !CLOSED.includes(rev) ? rev : "Negotiation",
    };
  });
}

export interface LossDecisionResult {
  deal_id: string;
  decision: "approved" | "rejected";
  stage: string;          // Closing-Lost (approve) / revert_stage (reject)
  loss_status: string | null;
  state_log_id: string;
}

/**
 * Putuskan loss pending (HoD/admin). approve → loss_status='approved', tetap Closing-Lost.
 * reject → deal BALIK ke stage sebelum Lost (from_stage transisi masuk Lost), loss_reason
 * & loss_status dibersihkan, derive prob/kategori/forecast dari stage baru, reset
 * stage_entered_at. Kedua keputusan dicatat di spt_state_log. Guard canApprove (AM ditolak).
 */
export async function decideLoss(
  dealId: string,
  decision: "approved" | "rejected",
  scope: DataScope,
  note?: string,
): Promise<LossDecisionResult> {
  const sql = db();
  if (decision !== "approved" && decision !== "rejected") throw new DealError(400, "decision harus approved/rejected");
  const cur = await sql`SELECT stage, cabang, loss_status FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  const deal = { cabang: cur[0].cabang ? String(cur[0].cabang) : null };
  if (!canApprove(scope, deal, await bolehUbahPipeline(scope))) {
    throw new DealError(403, "hanya HoD/admin dengan izin Ubah di Pipeline yang boleh memutus loss");
  }
  if (String(cur[0].stage) !== "Closing-Lost" || String(cur[0].loss_status ?? "") !== "pending") {
    throw new DealError(409, "deal tidak dalam status loss pending");
  }
  const by = scope.userId ?? scope.amId;

  // Transaksi: UPDATE + log harus jadi satu. Tanpa itu, insert log yg gagal
  // meninggalkan deal terlanjur ter-approve sementara API balas 500.
  if (decision === "approved") {
    const logged = await sql.begin(async (tx) => {
      await tx`UPDATE deal SET loss_status = 'approved', updated_at = now() WHERE deal_id = ${dealId}`;
      return await tx`
        INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
        VALUES (${dealId}, 'Closing-Lost', 'Closing-Lost', ${by}, ${`loss approved${note ? ` | ${note}` : ""}`})
        RETURNING id
      `;
    });
    return { deal_id: dealId, decision, stage: "Closing-Lost", loss_status: "approved", state_log_id: String(logged[0].id) };
  }

  // reject → cari from_stage transisi masuk Lost terakhir, revert ke situ.
  const prev = await sql`
    SELECT from_stage FROM spt_state_log
    WHERE deal_id = ${dealId} AND to_stage = 'Closing-Lost'
    ORDER BY occurred_at DESC LIMIT 1
  `;
  const rev = prev.length > 0 && prev[0].from_stage ? String(prev[0].from_stage) : "";
  const revertStage = rev && DEAL_STAGES.includes(rev) && !CLOSED.includes(rev) ? rev : "Negotiation";
  const meta = STAGE_META[revertStage];
  const logged = await sql.begin(async (tx) => {
    await tx`
      UPDATE deal SET
        stage = ${revertStage},
        prospect_category = ${meta.prospect || null},
        probability = ${meta.prob},
        forecast_category = ${meta.forecast},
        loss_reason = NULL,
        loss_status = NULL,
        stage_entered_at = now(),
        updated_at = now()
      WHERE deal_id = ${dealId}
    `;
    return await tx`
      INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
      VALUES (${dealId}, 'Closing-Lost', ${revertStage}, ${by}, ${`loss rejected → balik ${revertStage}${note ? ` | ${note}` : ""}`})
      RETURNING id
    `;
  });
  return { deal_id: dealId, decision, stage: revertStage, loss_status: null, state_log_id: String(logged[0].id) };
}

export interface TimelineEntry {
  id: string;
  from_stage: string | null;
  to_stage: string;
  changed_by: string | null;      // nilai mentah: app_user.id (UUID) ATAU am_id
  changed_by_name: string | null; // nama manusia hasil resolusi; null bila tak terpetakan
  reason: string | null;
  occurred_at: string;
}

/**
 * Riwayat spt_state_log satu deal (perpindahan stage + approval/reject Lost),
 * terbaru dulu. Guard baca (canRead) sejalan dgn akses board — deal yg tak boleh
 * dilihat user → 403.
 */
export async function getDealTimeline(dealId: string, scope: DataScope): Promise<TimelineEntry[]> {
  const sql = db();
  const cur = await sql`SELECT am_id, cabang FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  const deal = { am_id: cur[0].am_id ? String(cur[0].am_id) : null, cabang: cur[0].cabang ? String(cur[0].cabang) : null };
  if (!canRead(scope, deal)) throw new DealError(403, "tidak berwenang melihat deal ini");
  // changed_by menyimpan DUA jenis nilai: app_user.id (UUID, aksi dari dashboard)
  // atau am_id (aksi dari jalur WA). Dua-duanya di-resolve ke nama supaya user
  // tak disodori UUID mentah. Bandingkan `au.id::text = s.changed_by` — mencast
  // sisi text ke uuid akan meledak pada baris ber-am_id ("16" bukan UUID).
  // Volumenya seuprit (satu deal), jadi cast di join tak jadi soal di sini.
  const rows = await sql`
    SELECT s.id, s.from_stage, s.to_stage, s.changed_by, s.reason, s.occurred_at,
      COALESCE(
        NULLIF(au.name, ''),
        NULLIF(aumu.nama, ''),
        NULLIF(mu.nama, ''),
        NULLIF(mu.panggilan, ''),
        NULLIF(split_part(COALESCE(au.email, ''), '@', 1), '')
      ) AS changed_by_name
    FROM spt_state_log s
    LEFT JOIN app_user au    ON au.id::text = s.changed_by
    LEFT JOIN master_user aumu ON aumu.am_id = au.am_id
    LEFT JOIN master_user mu ON mu.am_id = s.changed_by
    WHERE s.deal_id = ${dealId}
    ORDER BY s.occurred_at DESC, s.id DESC
  `;
  return rows.map((r) => ({
    id: String(r.id),
    from_stage: r.from_stage ? String(r.from_stage) : null,
    to_stage: String(r.to_stage),
    changed_by: r.changed_by ? String(r.changed_by) : null,
    changed_by_name: r.changed_by_name ? String(r.changed_by_name) : null,
    reason: r.reason ? String(r.reason) : null,
    occurred_at: String(r.occurred_at),
  }));
}

// Field deal yg boleh di-set user via form create/edit (whitelist — cegah user
// nyetel stage/loss/am_id/probability langsung; itu lewat jalur khusus).
const DEAL_EDITABLE = [
  "customer_name", "facility_name", "brand", "product", "product_category",
  "estimate_amount", "qty_num", "qty_unit", "unit_price", "cabang", "coop_model", "sumber_lead", "city", "province",
  "purchase_month", "purchase_year",
  "pic_hod", "notes",
] as const;

// Field numerik pada whitelist — dicast ke Number ("" sudah jadi null lebih dulu).
const DEAL_NUMERIC = new Set(["estimate_amount", "purchase_month", "purchase_year", "qty_num", "unit_price"]);

const PRODUCT_CATEGORIES = ["IVD", "Medical"];

// Asal lead (migrasi 252). Kosong = Lainnya; WA/web bukan sumber.
export const SUMBER_LEAD = ["tender", "referensi", "vendor", "pameran", "cold_call"] as const;

function cekSumberLead(fields: Record<string, unknown>): void {
  const v = fields.sumber_lead;
  if (v != null && !(SUMBER_LEAD as readonly string[]).includes(String(v))) {
    throw new DealError(400, `sumber_lead harus salah satu: ${SUMBER_LEAD.join(", ")}`);
  }
}

// Ambil hanya field whitelist dari input; "" → null; angka di-cast.
function pickEditable(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of DEAL_EDITABLE) {
    if (input[k] === undefined) continue;
    let v: unknown = input[k];
    if (v === "") v = null;
    if (DEAL_NUMERIC.has(k) && v != null) {
      const n = Number(v);
      v = Number.isFinite(n) ? n : null;
      // Estimasi bulan beli hanya masuk akal 1–12 (smallint) — di luar itu → null.
      if (k === "purchase_month" && typeof v === "number" && (v < 1 || v > 12)) v = null;
    }
    out[k] = v;
  }
  return out;
}

// Estimasi nilai deal = QTY/test per-bulan × harga per unit. Server yang authoritative:
// bila keduanya terisi (>0/finite) → override estimate_amount; jika tidak, biarkan.
function applyEstimate(fields: Record<string, unknown>): void {
  const q = fields.qty_num, p = fields.unit_price;
  if (typeof q === "number" && Number.isFinite(q) && typeof p === "number" && Number.isFinite(p)) {
    fields.estimate_amount = q * p;
  }
}

/**
 * Isi deal.account_id bila masih kosong, dari nama faskes + kota deal (penaut
 * sadar-jenis akun-faskes.ts). Tautan yang sudah ada tak pernah ditimpa. Gagal
 * = dibiarkan kosong — deal tetap tersimpan. Tanpa tautan, deal tak muncul di
 * briefing/timeline faskesnya (dulu 92% deal prod tanpa account_id).
 */
async function tautkanAkunDeal(dealId: string): Promise<void> {
  try {
    const sql = db();
    const [d] = await sql`SELECT account_id, COALESCE(NULLIF(facility_name,''), customer_name) AS nama, city FROM deal WHERE deal_id = ${dealId}`;
    if (!d || d.account_id != null) return;
    const id = await accountIdDariTulisan(d.nama ? String(d.nama) : null, d.city ? String(d.city) : null);
    if (id != null) await sql`UPDATE deal SET account_id = ${id} WHERE deal_id = ${dealId} AND account_id IS NULL`;
  } catch (e) {
    console.error("[deal] tautan akun gagal (non-fatal):", (e as Error).message);
  }
}

export interface DealMutationResult {
  deal_id: string;
  stage: string;
}

/**
 * Validasi AM tujuan penunjukan deal (form create/edit HoD/admin). AM aktif
 * ber-peran AM; HoD hanya boleh menunjuk AM di cabang timnya — aturan yang sama
 * dengan pemindahan pemilik akun (account.ts) supaya deal tak bisa "dibuang" ke
 * cabang lain lalu hilang dari board HoD-nya sendiri.
 */
async function amTujuan(scope: DataScope, amId: string): Promise<{ nama: string; cabang: string | null }> {
  const [mu] = await db()`
    SELECT COALESCE(NULLIF(panggilan,''), NULLIF(nama,''), am_id) AS nama, NULLIF(upper(btrim(cabang)),'') AS cabang
    FROM master_user WHERE am_id = ${amId} AND aktif AND upper(role) = 'AM'`;
  if (!mu) throw new DealError(400, `AM ${amId} tidak ada / nonaktif di roster`);
  const cabang = mu.cabang ? String(mu.cabang) : null;
  if (!scope.superuser && scope.cabangScope?.length && !(cabang && scope.cabangScope.includes(cabang))) {
    throw new DealError(403, "AM tujuan di luar cabang tim Anda");
  }
  return { nama: String(mu.nama), cabang };
}

/**
 * Buat deal baru. AM → am_id dipaksa ke dirinya; HoD/admin boleh set am_id (opsional).
 * Stage awal 'Prospecting' (derive prob/kategori/forecast), catat spt_state_log.
 */
export async function createDeal(scope: DataScope, input: Record<string, unknown>): Promise<DealMutationResult> {
  const sql = db();
  const fields = pickEditable(input);
  const name = (fields.customer_name ?? fields.facility_name) as string | null;
  if (!name || !String(name).trim()) throw new DealError(400, "customer_name atau facility_name wajib diisi");
  if (fields.product_category && !PRODUCT_CATEGORIES.includes(String(fields.product_category))) {
    throw new DealError(400, "product_category harus IVD atau Medical");
  }
  cekSumberLead(fields);
  fields.customer_name = String(name).trim();
  fields.customer_id = custId(String(name));
  applyEstimate(fields);
  // AM cuma boleh bikin deal atas namanya sendiri; HoD/admin boleh tunjuk am_id.
  fields.am_id = scope.amOnly ? scope.amId : (typeof input.am_id === "string" && input.am_id ? input.am_id : null);
  if (!scope.amOnly && fields.am_id) {
    const am = await amTujuan(scope, String(fields.am_id));
    // tanpa cabang, deal hanya terlihat AM-nya & admin — ikut cabang AM
    if (!fields.cabang && am.cabang) fields.cabang = am.cabang;
  }
  const meta = STAGE_META["Prospecting"];
  fields.prospect_category = meta.prospect || null;
  fields.probability = meta.prob;
  fields.forecast_category = meta.forecast;
  // F170: harga KSO tak boleh di bawah batas bawah mandat — akun faskes dicari dengan resolver yang sama
  // dengan tautkanAkunDeal (dijalankan sesudah INSERT).
  if (String(fields.coop_model ?? "").trim().toUpperCase() === "KSO" && fields.unit_price != null) {
    const acc = await accountIdDariTulisan(String(name), fields.city ? String(fields.city) : null).catch(() => null);
    await cekMandatKso({ account_id: acc, coop_model: fields.coop_model, brand: fields.brand, product: fields.product, unit_price: fields.unit_price });
  }
  // stage sengaja tak di-set → pakai default kolom 'Prospecting'.
  const rows = await sql`INSERT INTO deal ${sql(fields)} RETURNING deal_id, stage`;
  const dealId = String(rows[0].deal_id);
  await tautkanAkunDeal(dealId);
  await sql`
    INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
    VALUES (${dealId}, NULL, 'Prospecting', ${scope.userId ?? scope.amId}, 'deal dibuat')
  `;
  try {
    await flagDuplicateCustomerName(
      dealId,
      String(fields.customer_name),
      fields.am_id == null ? null : String(fields.am_id),
      fields.cabang == null ? null : String(fields.cabang),
    );
  } catch (e) {
    console.error("F9 dup-check gagal (non-fatal):", e);
  }
  return { deal_id: dealId, stage: String(rows[0].stage) };
}

/**
 * Edit field deal (whitelist). Write-guard canWrite (AM deal sendiri / HoD cabang /
 * admin). TIDAK menyentuh stage/loss (jalur khusus).
 */
export async function updateDeal(dealId: string, scope: DataScope, input: Record<string, unknown>): Promise<DealMutationResult> {
  const sql = db();
  const cur = await sql`SELECT stage, am_id, cabang FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  const deal = { am_id: cur[0].am_id ? String(cur[0].am_id) : null, cabang: cur[0].cabang ? String(cur[0].cabang) : null };
  if (!canWrite(scope, deal)) throw new DealError(403, "tidak berwenang mengubah deal ini");
  const fields = pickEditable(input);
  // Penunjukan AM (HoD/admin) — deal dari #LEADS WA yang kotanya tak
  // terpetakan masuk tanpa AM, dan form inilah satu-satunya jalan mengisinya.
  // AM sendiri tak boleh memindahkan deal; nilai sama dengan yang sekarang
  // (form AM tak mengirimnya, tapi berjaga) diabaikan.
  let amBaru: { id: string; nama: string } | null = null;
  if (typeof input.am_id === "string" && input.am_id.trim() && input.am_id.trim() !== deal.am_id) {
    if (scope.amOnly) throw new DealError(403, "AM tidak bisa memindahkan deal ke AM lain");
    const am = await amTujuan(scope, input.am_id.trim());
    fields.am_id = input.am_id.trim();
    if (!deal.cabang && fields.cabang == null && am.cabang) fields.cabang = am.cabang;
    amBaru = { id: input.am_id.trim(), nama: am.nama };
  }
  if (Object.keys(fields).length === 0) throw new DealError(400, "tidak ada field untuk diupdate");
  if (fields.product_category && !PRODUCT_CATEGORIES.includes(String(fields.product_category))) {
    throw new DealError(400, "product_category harus IVD atau Medical");
  }
  cekSumberLead(fields);
  if (fields.customer_name != null) fields.customer_id = custId(String(fields.customer_name));
  applyEstimate(fields);
  if (["unit_price", "product", "brand", "coop_model"].some((k) => k in fields)) {
    const [d] = await sql`SELECT account_id, coop_model, brand, product, unit_price, COALESCE(NULLIF(facility_name,''), customer_name) AS nama, city
                            FROM deal WHERE deal_id = ${dealId}`;
    const gabung = { ...d, ...fields } as Record<string, unknown>;
    const acc = d?.account_id ?? (await accountIdDariTulisan(gabung.nama ? String(gabung.nama) : null, gabung.city ? String(gabung.city) : null).catch(() => null));
    await cekMandatKso({ account_id: acc, coop_model: gabung.coop_model, brand: gabung.brand, product: gabung.product, unit_price: gabung.unit_price });
  }
  await sql`UPDATE deal SET ${sql(fields)}, updated_at = now() WHERE deal_id = ${dealId}`;
  if (fields.facility_name !== undefined || fields.customer_name !== undefined || fields.city !== undefined) {
    await tautkanAkunDeal(dealId);
  }
  if (amBaru) {
    await sql`
      INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
      VALUES (${dealId}, ${cur[0].stage}, ${cur[0].stage}, ${scope.userId ?? scope.amId}, ${`AM ditunjuk: ${amBaru.nama}`})`;
  }
  // F9: createDeal cek duplikat nama saat dibuat — edit nama customer (typo diperbaiki jadi
  // sama persis dgn customer lain, atau sengaja diganti) harus ikut kena cek yang sama,
  // bukan cuma jalur create (issue ditemukan QA 2026-09-07: edit adalah cara termudah
  // menghindar dari alert F9).
  if (fields.customer_name != null) {
    try {
      await flagDuplicateCustomerName(
        dealId,
        String(fields.customer_name),
        (fields.am_id ?? deal.am_id) == null ? null : String(fields.am_id ?? deal.am_id),
        (fields.cabang ?? deal.cabang) == null ? null : String(fields.cabang ?? deal.cabang),
      );
    } catch (e) {
      console.error("F9 dup-check gagal (non-fatal):", e);
    }
  }
  return { deal_id: dealId, stage: String(cur[0].stage) };
}

/**
 * Hapus deal (+ riwayat spt_state_log-nya) dalam transaksi. Destruktif → hanya
 * admin/superuser.
 */
export async function deleteDeal(dealId: string, scope: DataScope): Promise<{ deleted: string }> {
  if (!scope.superuser) throw new DealError(403, "hanya admin yang boleh menghapus deal");
  const sql = db();
  const cur = await sql`SELECT deal_id FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new DealError(404, "deal tidak ditemukan");
  await sql.begin(async (tx) => {
    const [g] = await tx`SELECT opsi_grup FROM deal WHERE deal_id = ${dealId} FOR UPDATE`;
    await tx`DELETE FROM spt_state_log WHERE deal_id = ${dealId}`;
    await tx`DELETE FROM deal WHERE deal_id = ${dealId}`;
    if (g?.opsi_grup) await rapikanGrupSesudahHapus(tx as unknown as Sql, String(g.opsi_grup));
  });
  return { deleted: dealId };
}

export interface PlanDealResult {
  customer: string;
  deal_id: string;
  stage: string;
  created: boolean;
}

export async function upsertDealsFromPlan(
  amId: string,
  customers: PlanCustomer[],
): Promise<PlanDealResult[]> {
  const sql = db();
  const out: PlanDealResult[] = [];
  for (const c of customers) {
    const existing = await sql`
      SELECT deal_id, stage FROM deal
      WHERE am_id = ${amId} AND customer_name = ${c.customer}
        AND stage NOT IN ${sql(CLOSED)}
      ORDER BY opsi_utama DESC, updated_at DESC LIMIT 1
    `;
    const notes = `[${c.tujuan}] ${c.goal}`.trim();
    if (existing.length > 0) {
      await sql`UPDATE deal SET notes = ${notes}, updated_at = now() WHERE deal_id = ${existing[0].deal_id}`;
      out.push({ customer: c.customer, deal_id: existing[0].deal_id as string, stage: existing[0].stage as string, created: false });
    } else {
      const rows = await sql`
        INSERT INTO deal (customer_id, customer_name, am_id, stage, notes)
        VALUES (${custId(c.customer)}, ${c.customer}, ${amId}, 'Prospecting', ${notes})
        RETURNING deal_id, stage
      `;
      out.push({ customer: c.customer, deal_id: rows[0].deal_id as string, stage: rows[0].stage as string, created: true });
    }
  }
  return out;
}

export interface ReportDealMatch {
  customer: string;
  hasil: string;
  next_action: string;
  match: {
    kind: "auto" | "ambiguous" | "unmatched";
    deal_id: string | null;
    score: number;
    candidates: { deal_id: string; customer_name: string; score: number }[];
  };
  state_log_id: string | null;
  stage: string | null;
}

/**
 * Catat hasil report ke satu deal eksplisit: spt_state_log (touch) + update deal.
 * Dipakai jalur auto (logReportToDeals) DAN saat ambiguous di-approve via HITL.
 */
export async function recordReportTouch(
  amId: string,
  dealId: string,
  hasil: string,
  nextAction: string,
  toStage?: string,
): Promise<{ state_log_id: string; stage: string }> {
  const sql = db();
  const cur = await sql`SELECT stage FROM deal WHERE deal_id = ${dealId}`;
  if (cur.length === 0) throw new Error("deal tidak ditemukan");
  const fromStage = cur[0].stage as string;
  const target = toStage && DEAL_STAGES.includes(toStage) ? toStage : fromStage;
  const rows = await sql`
    INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
    VALUES (${dealId}, ${fromStage}, ${target}, ${amId}, ${`${hasil} | next: ${nextAction}`})
    RETURNING id
  `;
  if (target !== fromStage) {
    await sql`UPDATE deal SET stage = ${target}, updated_at = now() WHERE deal_id = ${dealId}`;
  } else {
    await sql`UPDATE deal SET updated_at = now() WHERE deal_id = ${dealId}`;
  }
  return { state_log_id: rows[0].id as string, stage: target };
}

export async function logReportToDeals(
  amId: string,
  items: ReportItem[],
  toStage?: string,
): Promise<ReportDealMatch[]> {
  const sql = db();
  const out: ReportDealMatch[] = [];
  for (const it of items) {
    const cands = await sql`
      SELECT deal_id, customer_name, stage, similarity(customer_name, ${it.customer}) AS score
      FROM deal
      WHERE am_id = ${amId} AND similarity(customer_name, ${it.customer}) > 0.25
        AND loss_status IS DISTINCT FROM 'dropped'
      ORDER BY score DESC, opsi_utama DESC LIMIT 3
    `;
    const top = cands[0];
    const candidates = cands.map((r) => ({
      deal_id: r.deal_id as string,
      customer_name: r.customer_name as string,
      score: Number(r.score),
    }));

    let kind: "auto" | "ambiguous" | "unmatched";
    let dealId: string | null = null;
    let stateLogId: string | null = null;
    let stage: string | null = null;

    if (!top || Number(top.score) < AMBIGUOUS) {
      kind = "unmatched";
    } else if (Number(top.score) >= AUTO) {
      kind = "auto";
      dealId = top.deal_id as string;
      const r = await recordReportTouch(amId, dealId, it.hasil, it.next_action, toStage);
      stateLogId = r.state_log_id;
      stage = r.stage;
    } else {
      kind = "ambiguous";
    }

    out.push({
      customer: it.customer,
      hasil: it.hasil,
      next_action: it.next_action,
      match: { kind, deal_id: dealId, score: Number(top?.score ?? 0), candidates },
      state_log_id: stateLogId,
      stage,
    });
  }
  return out;
}

// ── Multi-Opsi (#1964, migrasi 274) ──────────────────────────────────────
// Aturan Won → drop dan perpindahan utama ada di TRIGGER deal_opsi_atur (274) supaya
// berlaku di semua jalur pindah tahap. Di sini hanya aksi yang dimulai pengguna:
// menambah opsi dan memilih opsi utama.

type Sql = ReturnType<typeof db>;
export const OPSI_MAKS = 3;
const TERBUKA = (stage: string) => !CLOSED.includes(stage);

// Kolom yang disalin dari opsi asal: identitas kebutuhan (faskes, AM, wilayah,
// jadwal beli). Brand/produk/qty/harga/skema justru yang membedakan opsi.
const OPSI_SALIN = [
  "customer_id", "customer_name", "facility_name", "instansi_type", "account_id", "am_id", "cabang",
  "pic_hod", "city", "province", "product_category", "purchase_month", "purchase_year",
  "stage", "prospect_category", "probability", "forecast_category",
];

/** Satu anggota grup terhapus: grup tinggal satu → bubarkan; utama hilang → pilih ulang. */
async function rapikanGrupSesudahHapus(tx: Sql, grup: string): Promise<void> {
  const sisa = await tx`SELECT deal_id, stage::text AS stage, opsi_no, opsi_utama, loss_status FROM deal WHERE opsi_grup = ${grup} ORDER BY opsi_no`;
  if (sisa.length === 0) return;
  if (sisa.length === 1) {
    await tx`UPDATE deal SET opsi_grup = NULL, opsi_no = NULL, opsi_utama = true WHERE deal_id = ${sisa[0].deal_id}`;
    return;
  }
  if (sisa.some((r) => r.opsi_utama)) return;
  const pilih = sisa.find((r) => r.stage === "Closing-Won") ?? sisa.find((r) => TERBUKA(String(r.stage)))
    ?? sisa.find((r) => r.loss_status !== "dropped") ?? sisa[0];
  await tx`UPDATE deal SET opsi_utama = true WHERE deal_id = ${pilih.deal_id}`;
}

/**
 * Tambah opsi penawaran alternatif untuk kebutuhan yang sama. Deal asal yang belum
 * bergrup menjadi Opsi 1 (dan tetap utama). Opsi baru mewarisi faskes/AM/wilayah/tahap
 * dari deal asal; brand, produk, qty, harga, skema diisi dari input. Opsi baru TIDAK
 * utama — AM memindahkannya lewat jadikanOpsiUtama.
 */
export async function tambahOpsi(dealId: string, scope: DataScope, input: Record<string, unknown>): Promise<DealMutationResult & { opsi_no: number }> {
  const sql = db();
  const isian = pickEditable(input);
  for (const k of ["am_id", "cabang", "customer_name", "facility_name"]) delete isian[k];
  if (isian.product_category && !PRODUCT_CATEGORIES.includes(String(isian.product_category))) {
    throw new DealError(400, "product_category harus IVD atau Medical");
  }
  cekSumberLead(isian);
  applyEstimate(isian);

  const hasil = await sql.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [asal] = await tx`SELECT * FROM deal WHERE deal_id = ${dealId} FOR UPDATE`;
    if (!asal) throw new DealError(404, "deal tidak ditemukan");
    if (!canWrite(scope, { am_id: asal.am_id ? String(asal.am_id) : null, cabang: asal.cabang ? String(asal.cabang) : null })) {
      throw new DealError(403, "tidak berwenang mengubah deal ini");
    }
    if (!TERBUKA(String(asal.stage))) throw new DealError(409, "opsi hanya bisa ditambah dari deal yang masih berjalan");
    await cekMandatKso({ account_id: asal.account_id, coop_model: isian.coop_model ?? asal.coop_model, brand: isian.brand ?? asal.brand,
                         product: isian.product ?? asal.product, unit_price: isian.unit_price ?? asal.unit_price });
    const grup = asal.opsi_grup ? String(asal.opsi_grup) : String(asal.deal_id);
    const anggota = asal.opsi_grup
      ? await tx`SELECT opsi_no, stage::text AS stage FROM deal WHERE opsi_grup = ${grup} FOR UPDATE`
      : [];
    if (anggota.some((r) => r.stage === "Closing-Won")) throw new DealError(409, "salah satu opsi sudah Won — grup ini selesai");
    const terpakai = new Set(anggota.map((r) => Number(r.opsi_no)));
    if (!asal.opsi_grup) terpakai.add(1);
    const no = [1, 2, 3].find((n) => !terpakai.has(n));
    if (!no) throw new DealError(409, `maksimal ${OPSI_MAKS} opsi per kebutuhan`);
    if (!asal.opsi_grup) {
      await tx`UPDATE deal SET opsi_grup = ${grup}, opsi_no = 1, updated_at = now() WHERE deal_id = ${dealId}`;
      await tx`
        INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
        VALUES (${dealId}, ${asal.stage}, ${asal.stage}, ${scope.userId ?? scope.amId}, 'jadi Opsi 1 (opsi alternatif ditambahkan)')`;
    }
    const baris: Record<string, unknown> = {};
    for (const k of OPSI_SALIN) if (asal[k] !== undefined) baris[k] = asal[k];
    Object.assign(baris, isian, { opsi_grup: grup, opsi_no: no, opsi_utama: false });
    const [baru] = await tx`INSERT INTO deal ${tx(baris)} RETURNING deal_id, stage`;
    await tx`
      INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
      VALUES (${baru.deal_id}, NULL, ${baru.stage}, ${scope.userId ?? scope.amId}, ${`Opsi ${no} dibuat`})`;
    return { deal_id: String(baru.deal_id), stage: String(baru.stage), opsi_no: no };
  });
  return hasil;
}

/** Pilih opsi utama grup — hanya opsi utama yang dihitung di nilai pipeline. */
export async function jadikanOpsiUtama(dealId: string, scope: DataScope): Promise<{ deal_id: string; opsi_no: number }> {
  const sql = db();
  return await sql.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [d] = await tx`SELECT deal_id, stage::text AS stage, am_id, cabang, opsi_grup, opsi_no, opsi_utama FROM deal WHERE deal_id = ${dealId} FOR UPDATE`;
    if (!d) throw new DealError(404, "deal tidak ditemukan");
    if (!canWrite(scope, { am_id: d.am_id ? String(d.am_id) : null, cabang: d.cabang ? String(d.cabang) : null })) {
      throw new DealError(403, "tidak berwenang mengubah deal ini");
    }
    if (!d.opsi_grup) throw new DealError(409, "deal ini tidak punya opsi alternatif");
    if (!TERBUKA(String(d.stage))) throw new DealError(409, "opsi yang sudah tertutup tidak bisa dijadikan utama");
    const anggota = await tx`SELECT deal_id, stage::text AS stage, opsi_utama FROM deal WHERE opsi_grup = ${d.opsi_grup} FOR UPDATE`;
    if (anggota.some((r) => r.stage === "Closing-Won")) throw new DealError(409, "salah satu opsi sudah Won — grup ini selesai");
    if (!d.opsi_utama) {
      await tx`UPDATE deal SET opsi_utama = false WHERE opsi_grup = ${d.opsi_grup} AND opsi_utama`;
      await tx`UPDATE deal SET opsi_utama = true, updated_at = now() WHERE deal_id = ${dealId}`;
      await tx`
        INSERT INTO spt_state_log (deal_id, from_stage, to_stage, changed_by, reason)
        VALUES (${dealId}, ${d.stage}, ${d.stage}, ${scope.userId ?? scope.amId}, ${`Opsi ${d.opsi_no} dijadikan utama`})`;
    }
    return { deal_id: dealId, opsi_no: Number(d.opsi_no) };
  });
}
