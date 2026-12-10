// Master Simulator KSO (tabel kso_analyzer / kso_reagent / kso_parameter /
// kso_panel, migrasi 074). Menu /kso-simulator di apps/web.
//
// Cuma baca. Simulasi itu coret-coretan penawaran di layar sales — angka yang
// dia ubah (harga nego, diskon, jumlah test) TIDAK disimpan balik ke sini;
// tabel ini titik berangkat, bukan penampung hasil.
//
// Satu endpoint mengirim seluruh master sekaligus (±14 analyzer, 55 reagen,
// 386 parameter ≈ 60 KB JSON). Dipecah per-kategori tidak ada gunanya: user
// berpindah tab bolak-balik saat membandingkan skema, dan payload sekecil ini
// lebih murah sekali kirim daripada tujuh kali bolak-balik.

import { db, isDbEnabled } from "../db.js";

export interface KsoReagent {
  kode: string;
  jenis: "reagent" | "consumable" | "cartridge" | "qc";
  nama: string;
  pack: string | null;
  vol: number | null;         // isi kemasan (mL) — reagen cair
  yieldTest: number | null;   // hasil kemasan (test) — kit/cartridge
  hargaDp: number | null;
  hargaPl: number | null;
  /** Harga beli WRG per kemasan (Finance, migrasi 264). null = belum diisi. */
  hargaBeli: number | null;
  /** 348: asal hargaBeli — 'rata-rata beli 12 bln' / 'harga principal' / 'HPP average Finance' / isian Finance. */
  hargaBeliSumber?: string | null;
  flags: Record<string, unknown>;
}

/** 348: harga beli angka meta (kontrol, kalibrator, paket reagen per mode) — kunci = nama field meta / `modes.<id>`. */
export type KsoHargaMeta = Record<string, { harga: number; sumber: string | null }>;

export interface KsoAnalyzer {
  kategori: string;
  kode: string;
  label: string;
  brand: string | null;
  defaultCapex: number;
  defaultCapexPl: number | null;
  defaultDisc: number;
  defaultKsoBulan: number;
  defaultMarkup: number;
  defaultTests: number;
  /** HPP alat dari F172 (HPP standar Finance / aset tetap cocok SN) lewat kso_analyzer.model_key. */
  hppAlat: number | null;
  hppSumber: string | null;
  /** 281: model Bottom Line Alat (F172) — kunci biaya otomatis. */
  modelKey?: string | null;
  /** 348: harga beli angka meta (kso_meta_hpp_v). */
  hargaBeliMeta?: KsoHargaMeta;
  presets: number[];
  meta: Record<string, unknown>;
  reagents: KsoReagent[];
}

export interface KsoParameter {
  grup: "CC" | "SNIBE" | "WONDFO";
  no: number;
  nama: string;
  panel: string | null;
  pack: string | null;
  testsPerKit: number | null;
  hargaDp: number | null;
  hargaPl: number | null;
  hargaBeli: number | null;
  /** 348: asal hargaBeli (kso_parameter_hpp_v). */
  hargaBeliSumber?: string | null;
  flags: Record<string, unknown>;
}

export interface KsoPanel {
  grup: string;
  nama: string;
}

export interface KsoMaster {
  analyzers: KsoAnalyzer[];
  parameters: KsoParameter[];
  panels: KsoPanel[];
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export async function master(): Promise<KsoMaster> {
  if (!isDbEnabled()) return { analyzers: [], parameters: [], panels: [] };
  const sql = db();

  // 348: satu urutan sumber harga beli untuk Simulator & Bottom Line (keputusan Direktur, Des 2026):
  // rata-rata faktur beli 12 bln → harga principal (Setup Harga) → HPP average Finance → isian manual Finance.
  // Urutannya ditetapkan di view (kso_reagent_hpp_v / kso_parameter_hpp_v / kso_meta_hpp_v), bukan di sini.
  const [aRows, rRows, pRows, nRows, mRows] = await Promise.all([
    sql<Record<string, unknown>[]>`
      SELECT a.id, a.kategori, a.kode, a.label, a.brand, a.default_capex, a.default_capex_pl,
             a.default_disc, a.default_kso_bulan, a.default_markup, a.default_tests, a.presets, a.meta,
             COALESCE(m.hpp, ab.harga_rata) AS hpp_alat,
             CASE WHEN m.hpp IS NOT NULL THEN m.hpp_sumber
                  WHEN ab.harga_rata IS NOT NULL THEN 'rata-rata faktur beli alat 12 bln' ELSE m.hpp_sumber END AS hpp_sumber,
             a.model_key
        FROM kso_analyzer a
        LEFT JOIN kso_bottomline_model_v m ON m.model_key = a.model_key
        LEFT JOIN harga_beli_rata_v ab ON ab.item_no = a.accurate_item_no
       WHERE a.aktif
       ORDER BY a.urutan, a.kategori, a.kode`,
    sql<Record<string, unknown>[]>`
      SELECT r.analyzer_id, r.kode, r.jenis, r.nama, r.pack, r.vol, r.yield_test, r.harga_dp, r.harga_pl,
             h.hpp AS harga_beli, r.flags, h.hpp_sumber AS harga_beli_sumber
        FROM kso_reagent r
        LEFT JOIN kso_reagent_hpp_v h ON h.reagent_id = r.id
       ORDER BY r.analyzer_id, r.urutan, r.kode`,
    sql<Record<string, unknown>[]>`
      SELECT p.grup, p.no, p.nama, p.panel, p.pack, p.tests_per_kit, p.harga_dp, p.harga_pl, p.flags,
             h.hpp AS harga_beli, h.hpp_sumber AS harga_beli_sumber
        FROM kso_parameter p
        LEFT JOIN kso_parameter_hpp_v h ON h.parameter_id = p.id
       WHERE p.aktif
       ORDER BY p.grup, p.no`,
    sql<Record<string, unknown>[]>`SELECT grup, nama FROM kso_panel ORDER BY grup, urutan, nama`,
    sql<Record<string, unknown>[]>`SELECT analyzer_id, meta_key, hpp, hpp_sumber FROM kso_meta_hpp_v WHERE hpp IS NOT NULL`,
  ]);

  const metaPer = new Map<number, KsoHargaMeta>();
  for (const r of mRows) {
    const id = Number(r.analyzer_id);
    const m = metaPer.get(id) ?? {};
    m[String(r.meta_key)] = { harga: Number(r.hpp), sumber: (r.hpp_sumber as string) ?? null };
    metaPer.set(id, m);
  }

  const perAnalyzer = new Map<number, KsoReagent[]>();
  for (const r of rRows) {
    const id = Number(r.analyzer_id);
    const list = perAnalyzer.get(id) ?? [];
    list.push({
      kode: String(r.kode),
      jenis: r.jenis as KsoReagent["jenis"],
      nama: String(r.nama),
      pack: (r.pack as string) ?? null,
      vol: numOrNull(r.vol),
      yieldTest: numOrNull(r.yield_test),
      hargaDp: numOrNull(r.harga_dp),
      hargaPl: numOrNull(r.harga_pl),
      hargaBeli: numOrNull(r.harga_beli),
      hargaBeliSumber: (r.harga_beli_sumber as string) ?? null,
      flags: obj(r.flags),
    });
    perAnalyzer.set(id, list);
  }

  return {
    analyzers: aRows.map((a) => ({
      kategori: String(a.kategori),
      kode: String(a.kode),
      label: String(a.label),
      brand: (a.brand as string) ?? null,
      defaultCapex: num(a.default_capex),
      defaultCapexPl: numOrNull(a.default_capex_pl),
      defaultDisc: num(a.default_disc),
      defaultKsoBulan: num(a.default_kso_bulan),
      defaultMarkup: num(a.default_markup),
      defaultTests: num(a.default_tests),
      hppAlat: numOrNull(a.hpp_alat),
      hppSumber: (a.hpp_sumber as string) ?? null,
      modelKey: (a.model_key as string) ?? null,
      hargaBeliMeta: metaPer.get(Number(a.id)) ?? {},
      presets: Array.isArray(a.presets) ? (a.presets as number[]).map(Number) : [],
      meta: obj(a.meta),
      reagents: perAnalyzer.get(Number(a.id)) ?? [],
    })),
    parameters: pRows.map((p) => ({
      grup: p.grup as KsoParameter["grup"],
      no: Number(p.no),
      nama: String(p.nama),
      panel: (p.panel as string) ?? null,
      pack: (p.pack as string) ?? null,
      testsPerKit: numOrNull(p.tests_per_kit),
      hargaDp: numOrNull(p.harga_dp),
      hargaPl: numOrNull(p.harga_pl),
      hargaBeli: numOrNull(p.harga_beli),
      hargaBeliSumber: (p.harga_beli_sumber as string) ?? null,
      flags: obj(p.flags),
    })),
    panels: nRows.map((n) => ({ grup: String(n.grup), nama: String(n.nama) })),
  };
}
