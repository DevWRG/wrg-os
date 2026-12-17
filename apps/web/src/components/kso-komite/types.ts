// F170 Komite KSO — tipe & helper layar. Bentuk data = apps/api/src/repo/kso-komite.ts.
import type { TabKso } from "@/lib/kso-komite-access";

export interface TabBoleh { tab: TabKso; bolehAksi: boolean }

export interface Ringkasan {
  total_diajukan: number; menunggu_hod: number; menunggu_forum: number; menunggu_direksi: number;
  siap_penawaran: number; ditahan: number; total_jalur_cepat: number; total_jalur_forum: number;
  /** Tidak ada bila respons disaring (AM / HOD Sales / Admin Sales / Teknik — keputusan 10 Nov, margin & HPP). */
  capex_disetujui?: number;
}

export interface BarisAntrean {
  antrean: string; id: number; nomor: string | null; status: string; faskes_nama: string; alat_nama: string;
  capex?: number; sejak: string | null; batas: string | null; am_nama: string; cabang: string | null;
  jalur: string | null; pola_gerbang: string | null; gerbang_merah: string | null; volume_sumber: string | null;
  /** F170 v2 (266): zona setelah eskalasi + GPM deal; volume_terverifikasi NULL = belum diperiksa Sekretaris. */
  zona?: Zona | null; gpm_deal?: number | null; volume_terverifikasi?: boolean | null;
  /** 303: faskes baru (calon customer) + kotanya. */
  faskes_baru?: boolean; faskes_kota?: string | null; alat_baru?: boolean;
  /** Antre forum berikutnya (18 Nov 2026): diloloskan ke forum (329) / tertahan verifikasi bukti volume (285). */
  diloloskan?: boolean; tunggu_verifikasi?: boolean;
}

export type Zona = "am" | "hod" | "forum" | "direktur";
export const LABEL_ZONA: Record<Zona, string> = { am: "Zona AM", hod: "Zona 2 HOD", forum: "Zona Forum", direktur: "Zona Direktur" };
// chip zona: warna/10 + teks warna-700 (bg-muted tak terlihat di mode terang — standar UI)
export const ZONA_CLS: Record<Zona, string> = {
  am: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  hod: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  forum: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  direktur: "bg-red-500/10 text-red-700 dark:text-red-400",
};
export const persen = (g: number | null | undefined) =>
  g == null ? "—" : `${(g * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;

/** Angka GPM per zona (kso.app_angka_gpm, migrasi 268). */
export interface AngkaGpm {
  gpm: number | null; zona: Zona | null; hd: boolean; catatan: string | null; biaya_per_tes: number | null;
  harga_am: number | null; harga_hod: number | null; harga_forum: number | null; volume_min_forum: number | null;
}

export interface BarisAgenda {
  forum_id: number; tanggal: string; hari: string; mode: string; jenis: string | null; urut: number | null;
  rencana_id: number | null; nomor: string | null; am_nama: string | null; faskes_nama: string | null; alat_nama: string | null;
  capex: number | null; pola_gerbang: string | null; gerbang_merah: string | null; status: string | null; pendapat_hod_masuk: number | null;
}

export type BarisKpi = Record<string, string | number | null> & { am_id: string; am_nama: string; periode: string };

/**
 * `tanpa_angka` = API membuang margin/HPP untuk tab ini (keputusan product owner 10 Nov): AM, HOD Sales, Admin Sales,
 * Teknik. Kolom capex, GPM, harga bersih, harga minimum zona, harga mandat (Admin Sales: kecuali pembuka), biaya CPRR
 * tidak dikirim — layar menampilkan gerbang hijau/merah saja.
 */
export interface DataTab { tab: TabKso; ringkasan: Ringkasan; baris?: BarisAntrean[]; agenda?: BarisAgenda[]; kpi?: BarisKpi[]; verifikasi?: BarisAntrean[]; antre?: BarisAntrean[]; restu?: BarisAntrean[]; forum_berikut?: string | null; tanpa_angka?: boolean }

export interface Detail {
  rencana: Record<string, unknown> & {
    id: number; nomor: string | null; status: string; jalur: string | null; am_nama: string; faskes_nama: string; cabang: string | null;
    alat_nama: string; jumlah: number; capex?: number; volume_estimasi: number | null; volume_sumber: string | null;
    harga_per_test: number | null; tenor_bulan: number | null; alasan_forum: string | null; payback_bulan?: number | null;
    zona?: Zona | null; zona_dasar?: Zona | null; gpm_deal?: number | null; alasan_strategis?: string | null; harga_pesaing?: number | null;
    volume_terverifikasi?: boolean | null; volume_verifikasi_catatan?: string | null; volume_verifikasi_at?: string | null;
    /** 282: hari kerja alat/bulan dari AM; null = default parameter Bottom Line. */
    hari_kerja?: number | null; hari_kerja_default?: number | null;
    /** 302: fee ke RS/perantara (%), harga setelah fee, klausul ADA/TIDAK, kompetitor dari format #KSO. GPM = bersih fee. */
    fee_persen?: number | null; harga_bersih?: number | null; klausul_ada?: boolean | null; klausul_detail?: string | null;
    kompetitor_alat?: string | null;
    /** 303: faskes baru (calon customer, id BARU-n) + kota. */
    faskes_baru?: boolean; faskes_kota?: string | null; alat_baru?: boolean;
    /** 329: diloloskan ke agenda forum walau isian belum lengkap (putusan Direktur 17 Nov 2026). */
    diloloskan_at?: string | null; diloloskan_alasan?: string | null;
    /** 338: opini Komite untuk usulan Zona Direktur (markdown). Tidak ada di respons yang disaring. */
    opini_komite?: string | null; opini_komite_oleh?: string | null; opini_komite_at?: string | null;
  };
  gerbang: { no: number; nama: string; status: string; nilai: string | null }[];
  pendukung: { nama: string; tipe: string; kontak_terakhir_tanggal: string | null; kontak_terakhir_cara: string | null }[];
  klausul: { kode: string; label: string }[];
  pendapat: { hod_id: string; hod_nama: string | null; jenis: string; keputusan: string | null; catatan: string | null; dianggap_setuju: boolean; at: string }[];
  mandat: {
    harga_lantai?: number; harga_target?: number | null; harga_pembuka?: number | null; volume_terbukti?: number | null; tenor_maks_bulan: number; capex_maks?: number; volume_minimum: number | null;
    klausul_dilarang: string[]; klausul_wajib: string[]; berlaku_sampai: string; sumber: string;
  } | null;
  usulan: { usulan: string; syarat: { isi: string; tipe: string }[] | null; data_kurang: string | null; pemilik: string | null; tanggal_kembali: string | null; alasan: string | null; at: string }[];
  /** 351: catatan null bila pembaca bukan Direksi/Sekretaris KSO (lihat catatan_direksi_terbatas); syarat terbaca semua. */
  putusan: { putusan: string; syarat: string | null; catatan: string | null; at: string } | null;
  catatan_direksi_terbatas?: boolean;
  riwayat: { dari: string | null; ke: string; oleh: string | null; oleh_peran: string | null; oleh_nama: string | null; at: string }[];
  forum: { forum_id: number; tanggal: string } | null;
  /** pilihan centang form PKS: klausul khusus RS */
  klausul_khusus: { kode: string; label: string }[];
  /** F170 v2 (268): GPM deal + harga minimum per zona. */
  angka_gpm?: AngkaGpm | null;
  /** 302: lampiran PDF Simulator CPRR (terbaru dulu) + yang masih kurang (sumber sama dengan balasan WA). */
  lampiran_terakhir?: Lampiran | null;
  lampiran?: Lampiran[];
  kurang?: ItemKurang[];
  /** 303: akun master paling mirip untuk faskes baru — hanya tab Sekretariat / Agenda (yang boleh menautkan). */
  faskes_saran_master?: { id: string; nama: string; cabang: string | null; skor: number }[];
  /** 312: SPH KSO yang sudah terbit (terbaru dulu). */
  sph?: SphKso[];
  /** 337: permintaan restu Direktur atas PKS yang menyimpang dari putusan (terbaru dulu). */
  pengecualian?: PengecualianPks[];
  /** 312: pilihan penanda tangan SPH (akun Direktur) + default — hanya tab Sekretariat / Terbitkan Penawaran. */
  ttd_kandidat?: { userId: string; nama: string; jabatan: string | null }[];
  ttd_default?: string | null;
  /** Respons disaring (lihat DataTab.tanpa_angka). */
  tanpa_angka?: boolean;
}

/** 337: PKS menyimpang dari putusan yang dimintakan restu Direktur. selisih = kalimat layar (tanpa kode). */
export interface PengecualianPks {
  id: number; harga_deal: number; tenor_bulan: number; volume_minimum: number; klausul: string[]; selisih: string; alasan: string;
  status: "MENUNGGU" | "DISETUJUI" | "DITOLAK" | "DIBATALKAN"; diminta_oleh: string; diminta_at: string;
  diputus_oleh: string | null; diputus_at: string | null; catatan_direksi: string | null;
}

/** 312: snapshot SPH KSO (kso.sph). */
export interface SphKso {
  id: number; nomor: string; harga_per_test: number; jumlah: number; tenor_bulan: number; volume_minimum: number | null;
  klausul_wajib: string[]; faskes_nama: string; faskes_kota: string | null; alat_nama: string; berlaku_hari: number;
  terbit_at: string; berlaku_sampai: string; ttd_nama: string; ttd_jabatan: string | null;
}

// ---------------------------------------------------------------- 302: format #KSO + lampiran

export type StatusCocok = "cocok" | "beda" | "kosong";
export interface CocokIsian { label: string; status: StatusCocok; pdf: string | null; wa: string | null }

/** Isian hasil OCR PDF Simulator (services/ai /kso/ocr-cprr) — boleh null semua. */
export interface IsianCprr {
  tanggal?: string | null; nama_sales?: string | null; nama_faskes?: string | null; kota?: string | null; analyzer?: string | null;
  capex_total?: number | null; masa_bulan?: number | null; test_per_bulan?: number | null; hari_kerja?: number | null;
  markup_persen?: number | null; capex_per_test?: number | null; reagen_per_test?: number | null; qc_per_test?: number | null;
  base_cost_per_test?: number | null; cprr_per_test?: number | null; kompetitor_teks?: string | null;
}

export interface Lampiran {
  id: number; wa_message_id: string | null; lolos: boolean; cocok: Record<string, CocokIsian> | null; isian: IsianCprr | null;
  galat: string | null; ok: boolean; peringatan: string[] | null; tanggal: string | null; dibuat_at: string; ada_berkas: boolean;
  /** 305: PDF tidak disimpan sesudah dibaca — kapan diunggah (= dibuat_at), kapan dibaca final, berkas sudah dihapus. */
  diunggah_at?: string | null; dibaca_at?: string | null; berkas_dihapus?: boolean;
}

export interface ItemKurang { kunci: string; teks: string; contoh: string }

/** Baris daftar "Belum lengkap" / "Lolos tanpa forum" (GET /kso-komite/:tab/daftar/:filter). */
export interface BarisDaftar {
  id: number; nomor: string | null; status: string; jalur: string | null; am_nama: string; cabang: string | null;
  faskes_nama: string; alat_nama: string; zona: Zona | null; zona_dasar?: Zona | null; gpm_deal?: number | null;
  harga_per_test: number | null; fee_persen: number | null; harga_bersih?: number | null; volume_estimasi: number | null;
  tenor_bulan: number | null; dibuat_at: string | null; diajukan_at: string | null; diubah_at: string | null;
  /** 303: faskes baru (calon customer) + kotanya. */
  faskes_baru?: boolean; faskes_kota?: string | null; alat_baru?: boolean;
  lampiran: { id: number; lolos: boolean; tanggal: string | null; dibuat_at: string } | null;
  mandat: {
    harga_pembuka?: number | null; harga_target?: number | null; harga_lantai?: number | null; volume_terbukti: number | null;
    berlaku_sampai: string | null; sumber: string | null;
  } | null;
  kurang?: ItemKurang[];
}
export interface DataDaftar { tab: TabKso; filter: string; baris: BarisDaftar[]; tanpa_angka?: boolean }

/** Perlindungan wajib WRG di setiap PKS (mandat.klausul_wajib) — label untuk layar. */
export const LABEL_PERLINDUNGAN: Record<string, string> = {
  eskalasi_tahunan: "Kenaikan harga tahunan",
  lapor_test: "Kewajiban lapor jumlah test",
  denda_telat: "Denda keterlambatan bayar",
};

export type Komite = "kso_forum" | "product_development";
export const LABEL_KOMITE: Record<Komite, string> = { kso_forum: "KSO Forum", product_development: "Product Development" };

export interface Susunan {
  bolehUbah: boolean;
  jabatan: { kode: string; label: string; komite: Komite; urut: number; aktif: boolean; pemegang: { user_id: string; nama: string | null; mulai: string } | null }[];
  riwayat: { jabatan_kode: string; label: string; user_id: string; nama: string | null; mulai: string; selesai: string | null; dicatat_oleh: string | null; dicatat_at: string }[];
  akun: { id: string; name: string }[];
}

export const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft", DIAJUKAN: "Diajukan", JALUR_CEPAT: "Jalur cepat", JALUR_FORUM: "Jalur forum", DIAGENDAKAN: "Diagendakan",
  DITAHAN: "Ditahan", DIREKOMENDASIKAN: "Direkomendasikan", DIREKOMENDASIKAN_BERSYARAT: "Direkomendasikan bersyarat",
  TIDAK_DIREKOMENDASIKAN: "Tidak direkomendasikan", DIPUTUS_AM: "Diputus AM (zona ≥ 55%)", DIPUTUS_HOD: "Diputus HOD", DITOLAK_HOD: "Ditolak HOD",
  MANDAT_TERBIT: "Mandat terbit", DITOLAK_DIREKSI: "Ditolak Direksi", PENAWARAN_TERBIT: "Penawaran terbit",
  PKS_TTD: "PKS ditandatangani", TERPASANG: "Terpasang", KALAH: "Kalah",
};

// chip status: warna/10 + teks warna-600 (bg-muted tak terlihat di mode terang — standar UI)
export const GERBANG_CLS: Record<string, string> = {
  hijau: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  merah: "bg-red-500/10 text-red-700 dark:text-red-400",
  belum: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
};
export const GERBANG_IKON: Record<string, string> = { hijau: "✓", merah: "✕", belum: "?" };
// kotak nomor gerbang di kartu & panel: isi solid, angka putih (pola dashboard Direktur)
export const GERBANG_SOLID: Record<string, string> = {
  hijau: "bg-emerald-600 text-white",
  merah: "bg-red-600 text-white",
  belum: "bg-amber-500 text-white",
};
export const GERBANG_KATA: Record<string, string> = { hijau: "hijau", merah: "merah", belum: "belum dicek" };

/** Nada label status: menunggu = amber, jalan = hijau, penawaran = biru, berhenti = merah, draft = abu. */
const NADA_STATUS: Record<string, "abu" | "amber" | "hijau" | "biru" | "merah"> = {
  DRAFT: "abu", DIAJUKAN: "amber", JALUR_CEPAT: "amber", JALUR_FORUM: "amber", DIAGENDAKAN: "amber",
  DIREKOMENDASIKAN: "amber", DIREKOMENDASIKAN_BERSYARAT: "amber", TIDAK_DIREKOMENDASIKAN: "merah", DITAHAN: "merah",
  DIPUTUS_AM: "hijau", DIPUTUS_HOD: "hijau", MANDAT_TERBIT: "hijau", PKS_TTD: "hijau", TERPASANG: "hijau",
  PENAWARAN_TERBIT: "biru", DITOLAK_HOD: "merah", DITOLAK_DIREKSI: "merah", KALAH: "merah",
};
const NADA_CLS = {
  abu: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
  amber: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  hijau: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  biru: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  merah: "bg-red-500/10 text-red-700 dark:text-red-400",
} as const;
export const statusCls = (s: string) => NADA_CLS[NADA_STATUS[s] ?? "abu"];
export const POLA_STATUS: Record<string, string> = { h: "hijau", m: "merah", b: "belum" };

export const rp = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
export const rpJt = (n: number | null | undefined) =>
  n == null ? "—" : `Rp ${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
export const waktu = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

/** fetch JSON + pesan galat dari apps/api apa adanya (sudah diterjemahkan ke bahasa manusia di sana). */
export async function kirim<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String((data as { error?: string }).error ?? `gagal (HTTP ${res.status})`));
  return data as T;
}
