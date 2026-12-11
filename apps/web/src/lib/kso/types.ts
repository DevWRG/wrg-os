// Tipe master Simulator KSO — bentuknya sama persis dengan payload
// apps/api /kso/master (repo/kso.ts). Sengaja dideklarasikan ulang di sisi web
// dan tidak diimpor dari @wrg/types: ini kontrak satu endpoint untuk satu menu,
// bukan tipe domain yang dipakai banyak tempat.

export type KsoKategori = "HEMATO" | "CC" | "XM" | "CLIA" | "HPLC" | "ELEKTRO" | "BG";
export type KsoJenisReagen = "reagent" | "consumable" | "cartridge" | "qc";
export type KsoGrupParameter = "CC" | "SNIBE" | "WONDFO";

export interface KsoReagent {
  kode: string;
  jenis: KsoJenisReagen;
  nama: string;
  pack: string | null;
  /** Isi kemasan dalam mL — reagen cair. Kosong untuk kit/cartridge. */
  vol: number | null;
  /** Hasil kemasan dalam test — kit/cartridge. Kosong untuk reagen cair. */
  yieldTest: number | null;
  hargaDp: number | null;
  hargaPl: number | null;
  /** Harga beli WRG (Finance, migrasi 264), satuan sama dengan hargaDp. null = belum diisi. */
  hargaBeli: number | null;
  /** 348: asal hargaBeli — 'rata-rata beli 12 bln' / 'harga principal' / 'HPP average Finance' / isian Finance. */
  hargaBeliSumber?: string | null;
  /** 348: harga awal hasil estimasi rasio per brand (basis beli, barang tanpa harga beli) — diisi lib/kso/basis.ts. */
  estimasi?: boolean;
  flags: Record<string, unknown>;
}

/** 348: harga beli angka meta (kontrol, kalibrator, paket reagen per mode) — kunci = nama field meta / `modes.<id>`. */
export type KsoHargaMeta = Record<string, { harga: number; sumber: string | null }>;

export interface KsoAnalyzer {
  kategori: KsoKategori;
  /** Kunci yang mengikat ke rumus di formula.ts — bukan sekadar label. */
  kode: string;
  label: string;
  brand: string | null;
  defaultCapex: number;
  defaultCapexPl: number | null;
  defaultDisc: number;
  defaultKsoBulan: number;
  defaultMarkup: number;
  defaultTests: number;
  /** HPP alat F172 (HPP standar Finance / aset tetap cocok SN) — basis harga beli. */
  hppAlat: number | null;
  hppSumber: string | null;
  /** 281: model Bottom Line Alat (F172) — kunci biaya otomatis. */
  modelKey?: string | null;
  /** 348: harga beli angka meta (API kso_meta_hpp_v). */
  hargaBeliMeta?: KsoHargaMeta;
  /** 348: harga alat hasil estimasi (basis beli, alat tanpa HPP) — diisi lib/kso/basis.ts. */
  hppEstimasi?: boolean;
  /** 348: kunci meta yang harganya estimasi — diisi lib/kso/basis.ts. */
  metaEstimasi?: string[];
  presets: number[];
  meta: KsoMeta;
  reagents: KsoReagent[];
}

/** Atribut khusus per kategori (kolom `meta` jsonb) — semuanya opsional. */
export interface KsoMeta {
  diff?: string;                       // hematologi: 3-Diff / 5-Diff / 6-Diff
  ctrlPl?: number | null;
  calPl?: number | null;
  xnCtrlPl?: number | null;            // EXZ8000
  xrCtrlPl?: number | null;            // EXZ8000
  testModes?: { id: string; label: string; short: string }[];
  methods?: { id: string; label: string; cols: number; liss_ml: number }[];
  modes?: Record<string, { label: string; calAVol: number; price: number }>;
  stability?: number;                  // blood gas: masa pakai cartridge (hari)
  dMaint?: number;                     // blood gas: biaya maintenance
}

export interface KsoParameter {
  grup: KsoGrupParameter;
  no: number;
  nama: string;
  panel: string | null;
  pack: string | null;
  testsPerKit: number | null;
  hargaDp: number | null;
  hargaPl: number | null;
  /** Harga beli WRG (Finance, migrasi 264), satuan sama dengan hargaDp. null = belum diisi. */
  hargaBeli: number | null;
  /** 348: asal hargaBeli (API kso_parameter_hpp_v). */
  hargaBeliSumber?: string | null;
  /** 348: harga awal hasil estimasi rasio per brand — diisi lib/kso/basis.ts. */
  estimasi?: boolean;
  flags: Record<string, unknown>;
}

export interface KsoMaster {
  analyzers: KsoAnalyzer[];
  parameters: KsoParameter[];
  panels: { grup: string; nama: string }[];
}

/**
 * Harga yang sedang dipakai user untuk satu reagen. `price` = harga per kemasan
 * (bisa dia timpa saat nego), `disc` = diskon dalam persen.
 */
export interface HargaInput {
  price: number;
  disc: number;
}

/** Kolom hasil per reagen: kontribusi biaya per test, dipecah siklus vs tetap. */
export interface KontribusiReagen {
  /** Terpakai tiap test dijalankan (cycle). */
  c: number;
  /** Terpakai tiap hari (startup/shutdown/cleaning), dibagi rata ke test hari itu. */
  f: number;
}

export interface HasilReagen {
  /** Biaya reagen per test = cyc + fix. */
  total: number;
  cyc: number;
  fix: number;
  pr: Record<string, KontribusiReagen>;
}
