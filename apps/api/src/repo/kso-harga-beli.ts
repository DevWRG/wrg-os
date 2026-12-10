// F145 Simulator KSO — kelola harga beli (migrasi 264, Pedoman Komite KSO Forum v01 Fase B).
//
// Finance mengisi harga beli WRG per kemasan reagen / kit parameter, kode barang Accurate (untuk saran
// harga dari PO terakhir), dan pemetaan analyzer → model F172 (sumber HPP alat). Simulator sendiri tetap
// baca-saja dari /kso/master; yang disimpan di sini hanya angka MASTER, bukan hasil simulasi.
//
// Izin: fitur `kso-simulator-hargabeli` (lihat = buka layar kelola, ubah = simpan). Tidak ada gate lama
// (fitur baru default tertutup); role admin TIDAK otomatis — sama dengan F172 (role admin juga HOD).
// API memeriksa sendiri karena x-service-token BFF mem-bypass JWT.

import { db } from "../db.js";
import { effectivePermissions, type Effective } from "./rbac.js";

export const FITUR_HARGA_BELI = "kso-simulator-hargabeli";

export class GalatHargaBeli extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function izinHargaBeli(eff: Effective): { lihat: boolean; ubah: boolean } {
  if (eff.superuser) return { lihat: true, ubah: true };
  const p = eff.permissions[FITUR_HARGA_BELI];
  if (!p || !p.active) return { lihat: false, ubah: false };
  return { lihat: p.view || p.edit, ubah: p.edit };
}

async function izin(userId: string) {
  if (!userId) throw new GalatHargaBeli(401, "Sesi tidak dikenal.");
  const i = izinHargaBeli(await effectivePermissions(userId));
  if (!i.lihat) throw new GalatHargaBeli(403, "Tidak punya akses ke kelola harga beli Simulator KSO.");
  return i;
}

/** Boleh membuka layar kelola? Dipakai halaman untuk menampilkan tombolnya. */
export async function aksesHargaBeli(userId: string) {
  if (!userId) return { lihat: false, ubah: false };
  return izinHargaBeli(await effectivePermissions(userId));
}

const n = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

export async function daftarHargaBeli(userId: string) {
  const { ubah } = await izin(userId);
  const sql = db();
  // 348: hpp_efektif/sumber_efektif = angka yang benar-benar dipakai Simulator & Bottom Line (rata-rata faktur 12 bln →
  // harga principal → HPP average Finance → isian Finance). Kolom harga_beli = isian manual (cadangan terakhir).
  const [reagen, parameter, analyzer, model, meta] = await Promise.all([
    sql`SELECT r.id, a.kategori, a.kode AS analyzer, a.label AS analyzer_label, r.kode, r.jenis, r.nama, r.pack,
               r.harga_dp, r.harga_pl, r.harga_beli, r.accurate_item_no, r.harga_beli_sumber, r.harga_beli_at::text AS harga_beli_at,
               r.beli_faktor, h.beli_item_no, h.hpp AS hpp_efektif, h.hpp_sumber AS sumber_efektif,
               po.item_desc AS po_item, po.unit AS po_unit, po.unit_price AS po_harga, po.po_number, po.order_date::text AS po_tanggal, po.vendor_name AS po_vendor
          FROM kso_reagent r JOIN kso_analyzer a ON a.id = r.analyzer_id
          LEFT JOIN kso_reagent_hpp_v h ON h.reagent_id = r.id
          LEFT JOIN kso_harga_po_v po ON po.item_no = r.accurate_item_no
         WHERE a.aktif ORDER BY a.urutan, a.kategori, a.kode, r.urutan, r.kode`,
    sql`SELECT p.id, p.grup, p.no, p.nama, p.panel, p.pack, p.tests_per_kit,
               p.harga_dp, p.harga_pl, p.harga_beli, p.accurate_item_no, p.harga_beli_sumber, p.harga_beli_at::text AS harga_beli_at,
               p.beli_faktor, h.beli_item_no, h.hpp AS hpp_efektif, h.hpp_sumber AS sumber_efektif,
               po.item_desc AS po_item, po.unit AS po_unit, po.unit_price AS po_harga, po.po_number, po.order_date::text AS po_tanggal, po.vendor_name AS po_vendor
          FROM kso_parameter p
          LEFT JOIN kso_parameter_hpp_v h ON h.parameter_id = p.id
          LEFT JOIN kso_harga_po_v po ON po.item_no = p.accurate_item_no
         WHERE p.aktif ORDER BY p.grup, p.no`,
    sql`SELECT a.id, a.kategori, a.kode, a.label, a.default_capex, a.default_capex_pl, a.model_key, a.accurate_item_no, a.meta,
               m.hpp, m.hpp_sumber, ab.harga_rata AS alat_rata, ab.n_faktur AS alat_n_faktur
          FROM kso_analyzer a
          LEFT JOIN kso_bottomline_model_v m ON m.model_key = a.model_key
          LEFT JOIN harga_beli_rata_v ab ON ab.item_no = a.accurate_item_no
         WHERE a.aktif ORDER BY a.urutan, a.kategori, a.kode`,
    sql`SELECT model_key, model, jenis, hpp FROM kso_bottomline_model_v ORDER BY kelompok, model`,
    sql`SELECT m.analyzer_id, m.meta_key, m.item_nos, m.beli_faktor, m.harga_beli, v.hpp AS hpp_efektif, v.hpp_sumber AS sumber_efektif
          FROM kso_meta_harga m LEFT JOIN kso_meta_hpp_v v ON v.analyzer_id = m.analyzer_id AND v.meta_key = m.meta_key`,
  ]);
  const baris = (r: Record<string, unknown>) => ({
    ...r,
    harga_dp: n(r.harga_dp), harga_pl: n(r.harga_pl), harga_beli: n(r.harga_beli), po_harga: n(r.po_harga),
    beli_faktor: n(r.beli_faktor), hpp_efektif: n(r.hpp_efektif),
  });
  // 348: angka meta (kontrol/kalibrator/paket reagen per mode) — satu baris per kunci yang ada di meta alat
  const isian = new Map(meta.map((m) => [`${m.analyzer_id}|${m.meta_key}`, m]));
  const barisMeta = analyzer.flatMap((a) => kunciMeta(a.meta).map(({ kunci, label, daftar }) => {
    const m = isian.get(`${a.id}|${kunci}`);
    return {
      analyzer_id: Number(a.id), kategori: a.kategori, analyzer: a.kode, analyzer_label: a.label, meta_key: kunci, label, harga_daftar: daftar,
      item_nos: (m?.item_nos as string[] | undefined) ?? [], beli_faktor: n(m?.beli_faktor), harga_beli: n(m?.harga_beli),
      hpp_efektif: n(m?.hpp_efektif), sumber_efektif: (m?.sumber_efektif as string | null | undefined) ?? null,
    };
  }));
  return {
    bolehUbah: ubah,
    reagen: reagen.map(baris),
    parameter: parameter.map(baris),
    meta: barisMeta,
    analyzer: analyzer.map((a) => ({ ...a, meta: undefined, default_capex: n(a.default_capex), default_capex_pl: n(a.default_capex_pl), hpp: n(a.hpp),
      alat_rata: n(a.alat_rata), alat_n_faktur: a.alat_n_faktur == null ? null : Number(a.alat_n_faktur) })),
    model: model.map((m) => ({ model_key: m.model_key, model: m.model, jenis: m.jenis, hpp: n(m.hpp) })),
  };
}

/** 348: kunci angka meta yang berharga (kontrol/kalibrator) + paket reagen per mode. Sama dengan web lib/kso/basis.ts. */
const LABEL_META: Record<string, string> = { ctrlPl: "Kontrol", calPl: "Kalibrator", xnCtrlPl: "Kontrol Check-XN", xrCtrlPl: "Kontrol Check-XR" };
function kunciMeta(meta: unknown): { kunci: string; label: string; daftar: number | null }[] {
  const m = (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>;
  const out: { kunci: string; label: string; daftar: number | null }[] = Object.keys(LABEL_META)
    .filter((k) => typeof m[k] === "number").map((k) => ({ kunci: k, label: LABEL_META[k], daftar: m[k] as number }));
  const modes = (m.modes && typeof m.modes === "object" ? m.modes : {}) as Record<string, { label?: string; price?: number }>;
  for (const [k, v] of Object.entries(modes)) out.push({ kunci: `modes.${k}`, label: `Paket reagen — ${v?.label ?? k}`, daftar: typeof v?.price === "number" ? v.price : null });
  return out;
}

const META_KEY = /^(ctrlPl|calPl|xnCtrlPl|xrCtrlPl|modes\.[A-Za-z0-9_]+)$/;
const faktorDari = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const f = Number(v);
  if (!(Number.isFinite(f) && f > 0)) throw new GalatHargaBeli(400, "Faktor kemasan harus angka > 0.");
  return f;
};

const KODE_BARANG = /^[A-Za-z0-9._\-/ ]{1,60}$/;

/** Simpan harga beli + kode barang (reagen/parameter) atau pemetaan model (analyzer). Kosong = hapus isian. */
export async function simpanHargaBeli(userId: string, b: Record<string, unknown>) {
  const { ubah } = await izin(userId);
  if (!ubah) throw new GalatHargaBeli(403, "Hanya Finance (centang ubah kelola harga beli) yang bisa menyimpan.");
  const tipe = String(b.tipe ?? "");
  const id = Number(b.id);
  if (!["reagen", "parameter", "analyzer", "meta"].includes(tipe) || !Number.isInteger(id) || id <= 0) throw new GalatHargaBeli(400, "permintaan tidak sah");
  const sql = db();

  if (tipe === "analyzer") {
    // 348: model F172 dan/atau kode barang Accurate alat (rata-rata faktur bila HPP F172 kosong) — hanya kunci yang dikirim
    if ("model_key" in b) {
      const key = b.model_key == null || b.model_key === "" ? null : String(b.model_key);
      if (key) {
        const [m] = await sql`SELECT 1 FROM kso_bottomline_model_v WHERE model_key = ${key}`;
        if (!m) throw new GalatHargaBeli(404, "Model alat tidak ada di populasi KSO.");
      }
      const r = await sql`UPDATE kso_analyzer SET model_key = ${key}, updated_at = now() WHERE id = ${id} RETURNING id`;
      if (r.length === 0) throw new GalatHargaBeli(404, "Analyzer tidak ada.");
    }
    if ("accurate_item_no" in b) {
      const item = typeof b.accurate_item_no === "string" && b.accurate_item_no.trim() ? b.accurate_item_no.trim() : null;
      if (item && !KODE_BARANG.test(item)) throw new GalatHargaBeli(400, "Kode barang Accurate tidak sah.");
      const r = await sql`UPDATE kso_analyzer SET accurate_item_no = ${item}, updated_at = now() WHERE id = ${id} RETURNING id`;
      if (r.length === 0) throw new GalatHargaBeli(404, "Analyzer tidak ada.");
    }
    return { ok: true };
  }

  if (tipe === "meta") {
    const key = String(b.meta_key ?? "");
    if (!META_KEY.test(key)) throw new GalatHargaBeli(400, "Kunci harga tidak sah.");
    const raw = Array.isArray(b.item_nos) ? b.item_nos : String(b.item_nos ?? "").split(/[,;\s]+/);
    const items = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))];
    if (items.length > 10 || items.some((x) => !KODE_BARANG.test(x))) throw new GalatHargaBeli(400, "Kode barang Accurate tidak sah (maks. 10).");
    const harga = b.harga_beli == null || b.harga_beli === "" ? null : Number(b.harga_beli);
    if (harga != null && !(Number.isFinite(harga) && harga >= 0)) throw new GalatHargaBeli(400, "Harga beli harus angka ≥ 0.");
    const faktor = faktorDari(b.beli_faktor);
    const [a] = await sql`SELECT 1 FROM kso_analyzer WHERE id = ${id}`;
    if (!a) throw new GalatHargaBeli(404, "Analyzer tidak ada.");
    if (items.length === 0 && harga == null && faktor == null) {
      await sql`DELETE FROM kso_meta_harga WHERE analyzer_id = ${id} AND meta_key = ${key}`;
      return { ok: true };
    }
    await sql`INSERT INTO kso_meta_harga (analyzer_id, meta_key, item_nos, beli_faktor, harga_beli, harga_beli_sumber, harga_beli_oleh, harga_beli_at)
              VALUES (${id}, ${key}, ${items}, ${faktor}, ${harga}, ${harga == null ? null : "isian Finance"}, ${userId}, now())
              ON CONFLICT (analyzer_id, meta_key) DO UPDATE SET item_nos = EXCLUDED.item_nos, beli_faktor = EXCLUDED.beli_faktor,
                harga_beli = EXCLUDED.harga_beli, harga_beli_sumber = EXCLUDED.harga_beli_sumber,
                harga_beli_oleh = EXCLUDED.harga_beli_oleh, harga_beli_at = now()`;
    return { ok: true };
  }

  const harga = b.harga_beli == null || b.harga_beli === "" ? null : Number(b.harga_beli);
  if (harga != null && !(Number.isFinite(harga) && harga >= 0)) throw new GalatHargaBeli(400, "Harga beli harus angka ≥ 0.");
  const item = typeof b.accurate_item_no === "string" && b.accurate_item_no.trim() ? b.accurate_item_no.trim() : null;
  if (item && !KODE_BARANG.test(item)) throw new GalatHargaBeli(400, "Kode barang Accurate tidak sah.");
  const sumber = harga == null ? null : b.sumber === "po" ? "PO Accurate terakhir" : "isian Finance";
  const r = tipe === "reagen"
    ? await sql`UPDATE kso_reagent SET harga_beli = ${harga}, accurate_item_no = ${item}, harga_beli_sumber = ${sumber},
                       harga_beli_oleh = ${userId}, harga_beli_at = now(), updated_at = now() WHERE id = ${id} RETURNING id`
    : await sql`UPDATE kso_parameter SET harga_beli = ${harga}, accurate_item_no = ${item}, harga_beli_sumber = ${sumber},
                       harga_beli_oleh = ${userId}, harga_beli_at = now(), updated_at = now() WHERE id = ${id} RETURNING id`;
  if (r.length === 0) throw new GalatHargaBeli(404, "Barang tidak ada.");
  // 348: faktor kemasan (satuan beli Accurate per kemasan Simulator) — hanya bila dikirim
  if ("beli_faktor" in b) {
    const faktor = faktorDari(b.beli_faktor);
    if (tipe === "reagen") await sql`UPDATE kso_reagent SET beli_faktor = ${faktor} WHERE id = ${id}`;
    else await sql`UPDATE kso_parameter SET beli_faktor = ${faktor} WHERE id = ${id}`;
  }
  return { ok: true };
}
