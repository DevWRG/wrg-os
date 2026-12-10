// F145 Fase B (migrasi 264) — basis harga Simulator KSO. Murni (tanpa React) supaya bisa diuji.
import { PANEL_CONSUMABLE } from "./model";
import type { KsoAnalyzer, KsoMaster, KsoMeta, KsoParameter } from "./types";

/**
 * Basis harga (Pedoman Komite KSO Forum v01, Fase B): "beli" = harga beli WRG (reagen/kit/kontrol) + HPP alat F172.
 * "daftar" = perilaku lama (price list / distributor). Rumus panel TIDAK berubah — yang diganti
 * hanya nilai awal harga yang dimasukkan ke panel.
 *
 * 348 (keputusan Direktur, Des 2026): harga beli sudah berurutan di server (rata-rata faktur 12 bln → harga principal →
 * HPP average Finance → isian Finance). Barang yang tetap tanpa angka TIDAK lagi memakai harga daftar: harganya
 * diestimasi = harga daftar × rasio harga beli/harga daftar brand yang sama, dan diberi penanda `estimasi`.
 * Estimasi hanya di Simulator — Bottom Line membaca master mentah (harga asli wajib sebelum diajukan ke Komite).
 */
export type BasisHarga = "beli" | "daftar";

/** Minimal pasangan (harga beli, harga daftar) satu brand supaya rasionya dipakai; kurang dari itu → rasio semua barang. */
export const MIN_PASANGAN = 3;

/** Angka meta yang ikut basis beli (kontrol/kalibrator); paket reagen per mode = `modes.<id>`. */
const META_HARGA = ["ctrlPl", "calPl", "xnCtrlPl", "xrCtrlPl"] as const;

/** Reagen paket cartridge DN-X6 (migrasi 288) — sumber yang sama dengan Bottom Line untuk mode cartridge Elektrolit. */
const REAGEN_ELEKTRO = "cart_reagen";
/** Detergent Kimia Klinik: baris consumable parameter CC ke-1/ke-2 (model.ts hitungKk) = reagen `conc`/`probe_d` Bottom Line. */
const DETERGENT_KK = ["conc", "probe_d"] as const;

export interface Rasio { rasio: number; pasangan: number; asal: string }
export interface RasioEstimasi { perBrand: Map<string, Rasio>; semua: Rasio | null; alat: Rasio | null }

const kunci = (b: string | null | undefined) => (b ?? "").trim().toLowerCase();
const daftarOf = (pl: number | null | undefined, dp: number | null | undefined) =>
  pl != null && pl > 0 ? pl : dp != null && dp > 0 ? dp : null;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const t = Math.floor(s.length / 2);
  return s.length % 2 ? s[t] : (s[t - 1] + s[t]) / 2;
}

/** Brand parameter: grup imunologi = brand reagennya; kimia klinik = brand alat CC. */
function brandParameter(p: KsoParameter, m: KsoMaster): string {
  if (p.grup === "SNIBE") return "snibe";
  if (p.grup === "WONDFO") return "wondfo";
  return kunci(m.analyzers.find((a) => a.kategori === p.grup)?.brand) || kunci(p.grup);
}

function nilaiMeta(meta: KsoMeta, k: string): number | null {
  if (k.startsWith("modes.")) return meta.modes?.[k.slice(6)]?.price ?? null;
  const v = (meta as Record<string, unknown>)[k];
  return typeof v === "number" ? v : null;
}
const kunciMeta = (meta: KsoMeta) =>
  [...META_HARGA.filter((k) => nilaiMeta(meta, k) != null), ...Object.keys(meta.modes ?? {}).map((k) => `modes.${k}`)];

/** Harga beli angka meta, termasuk cadangan reagen cartridge DN-X6 untuk mode cartridge Elektrolit. */
function hargaMeta(a: KsoAnalyzer, k: string): { harga: number; sumber: string | null } | null {
  const x = a.hargaBeliMeta?.[k];
  if (x) return x;
  if (a.kategori === "ELEKTRO" && /^modes\.cart/i.test(k)) {
    const r = a.reagents.find((y) => y.kode === REAGEN_ELEKTRO);
    if (r?.hargaBeli != null) return { harga: r.hargaBeli, sumber: r.hargaBeliSumber ?? null };
  }
  return null;
}

/** Harga beli detergent KK dari reagen alat CC (alat pertama yang punya angka). */
function hargaDetergent(m: KsoMaster): (number | null)[] {
  return DETERGENT_KK.map((kode) => {
    for (const a of m.analyzers) {
      if (a.kategori !== "CC") continue;
      const r = a.reagents.find((x) => x.kode === kode);
      if (r?.hargaBeli != null) return r.hargaBeli;
    }
    return null;
  });
}

/** Harga beli parameter, dengan detergent KK diambil dari baris reagen yang dipakai Bottom Line. */
function hargaParameter(m: KsoMaster, det: (number | null)[]): (p: KsoParameter) => number | null {
  const cons = m.parameters.filter((p) => p.grup === "CC" && p.panel === PANEL_CONSUMABLE);
  return (p) => {
    const i = cons.indexOf(p);
    return i >= 0 && i < det.length && det[i] != null ? det[i] : p.hargaBeli;
  };
}

/** Rasio harga beli ÷ harga daftar (median) per brand, semua barang, dan alat — dari barang yang punya keduanya. */
export function hitungRasio(m: KsoMaster): RasioEstimasi {
  const per = new Map<string, number[]>();
  const semua: number[] = [];
  const tambah = (brand: string, beli: number | null | undefined, daftar: number | null) => {
    if (beli == null || beli <= 0 || daftar == null) return;
    const r = beli / daftar;
    semua.push(r);
    per.set(brand, [...(per.get(brand) ?? []), r]);
  };
  for (const a of m.analyzers) {
    const b = kunci(a.brand);
    for (const r of a.reagents) tambah(b, r.hargaBeli, daftarOf(r.hargaPl, r.hargaDp));
    for (const k of kunciMeta(a.meta)) tambah(b, hargaMeta(a, k)?.harga, daftarOf(nilaiMeta(a.meta, k), null));
  }
  const beliParam = hargaParameter(m, hargaDetergent(m));
  for (const p of m.parameters) tambah(brandParameter(p, m), beliParam(p), daftarOf(p.hargaPl, p.hargaDp));
  const alat = m.analyzers
    .filter((a) => a.hppAlat != null && a.hppAlat > 0 && daftarOf(a.defaultCapexPl, a.defaultCapex) != null)
    .map((a) => a.hppAlat! / daftarOf(a.defaultCapexPl, a.defaultCapex)!);
  const rasio = (xs: number[], asal: string): Rasio => ({ rasio: median(xs), pasangan: xs.length, asal });
  return {
    perBrand: new Map([...per].filter(([b, xs]) => b && xs.length >= MIN_PASANGAN).map(([b, xs]) => [b, rasio(xs, b)])),
    semua: semua.length ? rasio(semua, "semua barang") : null,
    alat: alat.length ? rasio(alat, "alat") : null,
  };
}

export const labelEstimasi = (r: Rasio) => `estimasi ${Math.round(r.rasio * 100)}% harga daftar (rasio ${r.asal}, ${r.pasangan} barang)`;

export function terapkanBasis(m: KsoMaster, basis: BasisHarga): KsoMaster {
  if (basis === "daftar") return m;
  const R = hitungRasio(m);
  const rasioBrand = (b: string) => R.perBrand.get(b) ?? R.semua;
  const beliParam = hargaParameter(m, hargaDetergent(m));
  // rasio reagen tak dipakai untuk alat (selisih harga beli alat jauh lebih kecil); tanpa pasangan alat → harga daftar
  const rAlat = R.alat;

  return {
    ...m,
    analyzers: m.analyzers.map((a) => {
      const rb = rasioBrand(kunci(a.brand));
      // alat: HPP F172 / rata-rata faktur alat; kosong → estimasi rasio alat lain (HPP ÷ harga daftar)
      const daftarAlat = daftarOf(a.defaultCapexPl, a.defaultCapex);
      const estAlat = rAlat && daftarAlat != null ? Math.round(daftarAlat * rAlat.rasio) : null;
      const alat: Partial<KsoAnalyzer> = a.hppAlat != null
        ? { defaultCapex: a.hppAlat, defaultCapexPl: a.hppAlat, defaultDisc: 0 }
        : estAlat != null && rAlat
          ? { defaultCapex: estAlat, defaultCapexPl: estAlat, defaultDisc: 0, hppEstimasi: true, hppSumber: labelEstimasi(rAlat) }
          : {};
      // angka meta: kontrol, kalibrator, paket reagen per mode
      const meta: KsoMeta = { ...a.meta, ...(a.meta.modes ? { modes: { ...a.meta.modes } } : {}) };
      const metaEstimasi: string[] = [];
      for (const k of kunciMeta(a.meta)) {
        const daftar = nilaiMeta(a.meta, k);
        const asli = hargaMeta(a, k);
        const beli = asli?.harga ?? (rb && daftar != null && daftar > 0 ? Math.round(daftar * rb.rasio) : null);
        if (beli == null) continue;
        if (!asli) metaEstimasi.push(k);
        if (k.startsWith("modes.")) meta.modes![k.slice(6)] = { ...meta.modes![k.slice(6)], price: beli };
        else (meta as Record<string, unknown>)[k] = beli;
      }
      return {
        ...a,
        ...alat,
        meta,
        metaEstimasi,
        reagents: a.reagents.map((r) => {
          if (r.hargaBeli != null) return { ...r, hargaDp: r.hargaBeli, hargaPl: r.hargaBeli };
          const daftar = daftarOf(r.hargaPl, r.hargaDp);
          if (!rb || daftar == null) return r;
          const est = Math.round(daftar * rb.rasio);
          return { ...r, hargaDp: est, hargaPl: est, estimasi: true, hargaBeliSumber: labelEstimasi(rb) };
        }),
      };
    }),
    parameters: m.parameters.map((p) => {
      const beli = beliParam(p);
      if (beli != null) return { ...p, hargaDp: beli, hargaPl: beli };
      const rb = rasioBrand(brandParameter(p, m));
      const daftar = daftarOf(p.hargaPl, p.hargaDp);
      if (!rb || daftar == null) return p;
      const est = Math.round(daftar * rb.rasio);
      return { ...p, hargaDp: est, hargaPl: est, estimasi: true, hargaBeliSumber: labelEstimasi(rb) };
    }),
  };
}

/** Jumlah barang & alat berestimasi di satu kategori (untuk penanda di layar). `m` = hasil terapkanBasis. */
export function ringkasEstimasi(m: KsoMaster, kategori: string): { barang: number; alat: number; total: number } {
  const an = m.analyzers.filter((a) => a.kategori === kategori);
  const param = m.parameters.filter((p) => (kategori === "CC" ? p.grup === "CC" : kategori === "CLIA" ? p.grup !== "CC" : false));
  const items = [...an.flatMap((a) => a.reagents), ...param];
  return {
    barang: items.filter((x) => x.estimasi).length + an.reduce((t, a) => t + (a.metaEstimasi?.length ?? 0), 0),
    alat: an.filter((a) => a.hppEstimasi).length,
    total: items.length + an.reduce((t, a) => t + kunciMeta(a.meta).length, 0),
  };
}

/** Master tanpa angka harga beli/HPP alat — untuk user yang tak berizin melihat basis "beli". */
export function sembunyikanHargaBeli(m: KsoMaster): KsoMaster {
  return {
    ...m,
    analyzers: m.analyzers.map((a) => ({
      ...a,
      hppAlat: null,
      hppSumber: null,
      hargaBeliMeta: {},
      reagents: a.reagents.map((r) => ({ ...r, hargaBeli: null, hargaBeliSumber: null })),
    })),
    parameters: m.parameters.map((p) => ({ ...p, hargaBeli: null, hargaBeliSumber: null })),
  };
}
