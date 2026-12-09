import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

import { db } from "../db.js";
import { aiDryRun, callAi } from "../ai.js";
import { namaAsliAman, tipeDariIsi } from "./kso-kontrak.js";

// PM & Kalibrasi — arsip sertifikat maintenance/kalibrasi dari upload PDF
// (issue #2566, migrasi 347). PDF diurai services/ai /kalibrasi/sertifikat
// TANPA LLM (pypdf + pola); di sini SN hasil urai dicocokkan ke Populasi Alat
// (kso_asset.sn_key) dan Instalasi Alat lewat alat_sn_key. Faskes & model
// diambil dari data alat bila cocok — teks sertifikat hanya cadangan.

export const KALIBRASI_UPLOAD_ROOT = resolve(process.env.KALIBRASI_UPLOAD_DIR ?? `${homedir()}/.wrg-os/uploads/kalibrasi`);
// 8 MB: middleware Next memotong body > 10 MB (lihat kso-kontrak.ts).
export const MAKS_SERTIFIKAT = 8 * 1024 * 1024;

export class KalibrasiError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 503 = 400) {
    super(message);
  }
}

export interface IsianSertifikat {
  nomor: string | null;
  tanggal: string | null;
  berlaku_mulai: string | null;
  berlaku_sampai: string | null;
  sn_kandidat: string[];
  faskes: string | null;
  kategori: string | null;
  model: string | null;
}

export interface SertifikatRow {
  id: string;
  nomor: string | null;
  tanggal: string | null;
  berlaku_mulai: string | null;
  berlaku_sampai: string | null;
  sn: string | null;
  kso_asset_id: string | null;
  installation_unit_id: string | null;
  account_id: string | null;
  faskes: string | null;
  kategori: string | null;
  model: string | null;
  perlu_cek: boolean;
  catatan_cocok: string | null;
  nama_asli: string;
  diunggah_oleh: string | null;
  created_at: string;
}

const tglOk = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const teksOk = (v: unknown, maks = 200): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, maks) : null;
};

interface HasilCocok {
  sn: string | null;
  sn_key: string | null;
  kso_asset_id: number | null;
  installation_unit_id: string | null;
  account_id: number | null;
  faskes: string | null;
  model: string | null;
}

// Coba tiap kandidat SN berurutan; yang pertama cocok ke kso_asset ATAU installation_unit menang.
async function cocokkanSn(kandidat: string[]): Promise<HasilCocok | null> {
  const sql = db();
  for (const sn of kandidat) {
    const [r] = await sql`
      WITH k AS (SELECT alat_sn_key(${sn}) AS key)
      SELECT k.key,
        (SELECT a.id FROM kso_asset a WHERE a.sn_key = k.key ORDER BY a.aktif DESC NULLS LAST, a.id DESC LIMIT 1) AS kso_asset_id,
        (SELECT iu.id::text FROM installation_unit iu WHERE alat_sn_key(iu.serial_number) = k.key ORDER BY iu.created_at DESC LIMIT 1) AS iu_id
      FROM k
    `;
    if (!r?.key || (!r.kso_asset_id && !r.iu_id)) continue;
    const [a] = r.kso_asset_id
      ? await sql`SELECT a.account_id, COALESCE(NULLIF(c.name, ''), a.customer_raw) AS faskes, a.nama_alat
                  FROM kso_asset a LEFT JOIN accurate_customer c ON c.id = a.account_id WHERE a.id = ${r.kso_asset_id}`
      : await sql`SELECT iu.account_id, iu.customer_name AS faskes, iu.alat_name AS nama_alat
                  FROM installation_unit iu WHERE iu.id = ${r.iu_id}::uuid`;
    return {
      sn,
      sn_key: String(r.key),
      kso_asset_id: r.kso_asset_id ? Number(r.kso_asset_id) : null,
      installation_unit_id: r.iu_id ? String(r.iu_id) : null,
      account_id: a?.account_id != null ? Number(a.account_id) : null,
      faskes: a?.faskes ? String(a.faskes) : null,
      model: a?.nama_alat ? String(a.nama_alat) : null,
    };
  }
  return null;
}

// Gabung hasil urai + hasil cocok → nilai kolom + penanda perlu_cek. Murni.
export function rakitIsian(isian: IsianSertifikat, cocok: HasilCocok | null) {
  const kurang: string[] = [];
  if (!isian.nomor) kurang.push("nomor");
  if (!isian.berlaku_sampai) kurang.push("masa berlaku");
  const catatan: string[] = [];
  if (!cocok) {
    catatan.push(
      isian.sn_kandidat.length
        ? `SN ${isian.sn_kandidat.join(" / ")} tak ditemukan di Populasi Alat / Instalasi`
        : "SN tak terbaca dari PDF",
    );
  }
  if (kurang.length) catatan.push(`tak terbaca: ${kurang.join(", ")}`);
  return {
    nomor: isian.nomor,
    tanggal: tglOk(isian.tanggal),
    berlaku_mulai: tglOk(isian.berlaku_mulai),
    berlaku_sampai: tglOk(isian.berlaku_sampai),
    sn_teks: cocok?.sn ?? isian.sn_kandidat[0] ?? null,
    sn_key: cocok?.sn_key ?? null,
    kso_asset_id: cocok?.kso_asset_id ?? null,
    installation_unit_id: cocok?.installation_unit_id ?? null,
    account_id: cocok?.account_id ?? null,
    faskes_teks: cocok?.faskes ?? teksOk(isian.faskes),
    kategori_teks: teksOk(isian.kategori),
    model_teks: cocok?.model ?? teksOk(isian.model),
    perlu_cek: !cocok || kurang.length > 0,
    catatan_cocok: catatan.length ? catatan.join("; ") : null,
  };
}

function mapRow(r: Record<string, unknown>): SertifikatRow {
  const s = (v: unknown) => (v == null || v === "" ? null : String(v));
  return {
    id: String(r.id),
    nomor: s(r.nomor),
    tanggal: s(r.tanggal),
    berlaku_mulai: s(r.berlaku_mulai),
    berlaku_sampai: s(r.berlaku_sampai),
    sn: s(r.sn_teks),
    kso_asset_id: s(r.kso_asset_id),
    installation_unit_id: s(r.installation_unit_id),
    account_id: s(r.account_id),
    faskes: s(r.faskes_teks),
    kategori: s(r.kategori_teks),
    model: s(r.model_teks),
    perlu_cek: Boolean(r.perlu_cek),
    catatan_cocok: s(r.catatan_cocok),
    nama_asli: String(r.nama_asli),
    diunggah_oleh: s(r.diunggah_oleh),
    created_at: String(r.created_at),
  };
}

const KOLOM = `id, nomor, tanggal::text AS tanggal, berlaku_mulai::text AS berlaku_mulai, berlaku_sampai::text AS berlaku_sampai,
  sn_teks, kso_asset_id, installation_unit_id, account_id, faskes_teks, kategori_teks, model_teks, perlu_cek,
  catatan_cocok, nama_asli, diunggah_oleh, created_at::text AS created_at`;

export async function listSertifikat(): Promise<SertifikatRow[]> {
  const rows = await db().unsafe(`SELECT ${KOLOM} FROM kalibrasi_sertifikat ORDER BY berlaku_sampai NULLS FIRST, id DESC LIMIT 2000`);
  return rows.map(mapRow);
}

async function satu(id: number): Promise<SertifikatRow> {
  const [r] = await db().unsafe(`SELECT ${KOLOM} FROM kalibrasi_sertifikat WHERE id = $1`, [id]);
  if (!r) throw new KalibrasiError("sertifikat tidak ditemukan", 404);
  return mapRow(r);
}

const idAngka = (id: string): number => {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new KalibrasiError("sertifikat tidak ditemukan", 404);
  return n;
};

async function tolakNomorGanda(nomor: string | null, kecualiId: number | null): Promise<void> {
  if (!nomor) return;
  const [d] = await db()`
    SELECT id FROM kalibrasi_sertifikat
    WHERE upper(nomor) = upper(${nomor}) AND (${kecualiId}::bigint IS NULL OR id <> ${kecualiId}::bigint) LIMIT 1`;
  if (d) throw new KalibrasiError(`sertifikat nomor ${nomor} sudah pernah diunggah`, 409);
}

export async function unggahSertifikat(file: { nama: string; buf: Uint8Array }, oleh: string | null): Promise<SertifikatRow> {
  if (file.buf.length === 0) throw new KalibrasiError("file kosong");
  if (file.buf.length > MAKS_SERTIFIKAT) throw new KalibrasiError("file maksimal 8 MB");
  if (tipeDariIsi(file.buf) !== "application/pdf") throw new KalibrasiError("hanya file PDF");

  const { status, data } = await callAi("/kalibrasi/sertifikat", {
    pdf_base64: Buffer.from(file.buf).toString("base64"),
    dry_run: aiDryRun(),
  });
  if (status >= 400) throw new KalibrasiError(String(data.error ?? "services/ai tak terjangkau"), 503);
  const galat = typeof data.galat === "string" ? data.galat : null;
  if (galat === "tanpa-teks") throw new KalibrasiError("PDF tanpa lapisan teks (hasil scan?) — tak bisa dibaca tanpa OCR");
  if (galat === "pdf-rusak") throw new KalibrasiError("PDF rusak / tak bisa dibuka");
  const raw = (data.isian ?? {}) as Partial<IsianSertifikat>;
  const isian: IsianSertifikat = {
    nomor: teksOk(raw.nomor, 100),
    tanggal: raw.tanggal ?? null,
    berlaku_mulai: raw.berlaku_mulai ?? null,
    berlaku_sampai: raw.berlaku_sampai ?? null,
    sn_kandidat: Array.isArray(raw.sn_kandidat) ? raw.sn_kandidat.map(String).slice(0, 5) : [],
    faskes: raw.faskes ?? null,
    kategori: raw.kategori ?? null,
    model: raw.model ?? null,
  };
  await tolakNomorGanda(isian.nomor, null);
  const v = rakitIsian(isian, await cocokkanSn(isian.sn_kandidat));

  const namaSimpan = `${Date.now()}-${randomBytes(6).toString("hex")}.pdf`;
  await mkdir(KALIBRASI_UPLOAD_ROOT, { recursive: true });
  const abs = resolve(KALIBRASI_UPLOAD_ROOT, namaSimpan);
  await writeFile(abs, file.buf);
  try {
    const [r] = await db()`
      INSERT INTO kalibrasi_sertifikat
        (nomor, tanggal, berlaku_mulai, berlaku_sampai, sn_teks, sn_key, kso_asset_id, installation_unit_id, account_id,
         faskes_teks, kategori_teks, model_teks, perlu_cek, catatan_cocok, nama_asli, nama_simpan, ukuran, teks, diunggah_oleh)
      VALUES
        (${v.nomor}, ${v.tanggal}, ${v.berlaku_mulai}, ${v.berlaku_sampai}, ${v.sn_teks}, ${v.sn_key}, ${v.kso_asset_id},
         ${v.installation_unit_id}, ${v.account_id}, ${v.faskes_teks}, ${v.kategori_teks}, ${v.model_teks}, ${v.perlu_cek},
         ${v.catatan_cocok}, ${namaAsliAman(file.nama)}, ${namaSimpan}, ${file.buf.length},
         ${typeof data.teks === "string" ? data.teks.slice(0, 8000) : null}, ${oleh})
      RETURNING id`;
    return await satu(Number(r.id));
  } catch (e) {
    await unlink(abs).catch(() => {});
    if ((e as { code?: string }).code === "23505") throw new KalibrasiError(`sertifikat nomor ${v.nomor} sudah pernah diunggah`, 409);
    throw e;
  }
}

// Koreksi manual. SN diganti → dicocokkan ulang; faskes/model ikut data alat bila cocok.
export async function ubahSertifikat(id: string, body: Record<string, unknown>, oleh: string | null): Promise<SertifikatRow> {
  const sid = idAngka(id);
  const lama = await satu(sid);
  const nomor = body.nomor !== undefined ? teksOk(body.nomor, 100) : lama.nomor;
  await tolakNomorGanda(nomor, sid);
  const sn = body.sn !== undefined ? teksOk(body.sn, 60) : lama.sn;
  const isian: IsianSertifikat = {
    nomor,
    tanggal: body.tanggal !== undefined ? tglOk(body.tanggal) : lama.tanggal,
    berlaku_mulai: body.berlaku_mulai !== undefined ? tglOk(body.berlaku_mulai) : lama.berlaku_mulai,
    berlaku_sampai: body.berlaku_sampai !== undefined ? tglOk(body.berlaku_sampai) : lama.berlaku_sampai,
    sn_kandidat: sn ? [sn] : [],
    faskes: body.faskes !== undefined ? teksOk(body.faskes) : lama.faskes,
    kategori: lama.kategori,
    model: body.model !== undefined ? teksOk(body.model) : lama.model,
  };
  const v = rakitIsian(isian, await cocokkanSn(isian.sn_kandidat));
  await db()`
    UPDATE kalibrasi_sertifikat SET
      nomor = ${v.nomor}, tanggal = ${v.tanggal}, berlaku_mulai = ${v.berlaku_mulai}, berlaku_sampai = ${v.berlaku_sampai},
      sn_teks = ${v.sn_teks}, sn_key = ${v.sn_key}, kso_asset_id = ${v.kso_asset_id},
      installation_unit_id = ${v.installation_unit_id}, account_id = ${v.account_id},
      faskes_teks = ${v.faskes_teks}, model_teks = ${v.model_teks}, perlu_cek = ${v.perlu_cek},
      catatan_cocok = ${v.catatan_cocok}, diubah_oleh = ${oleh}, updated_at = now()
    WHERE id = ${sid}`;
  return satu(sid);
}

export async function hapusSertifikat(id: string): Promise<{ ok: true }> {
  const sid = idAngka(id);
  const [r] = await db()`DELETE FROM kalibrasi_sertifikat WHERE id = ${sid} RETURNING nama_simpan`;
  if (!r) throw new KalibrasiError("sertifikat tidak ditemukan", 404);
  await unlink(resolve(KALIBRASI_UPLOAD_ROOT, String(r.nama_simpan))).catch(() => {});
  return { ok: true };
}

export async function bacaBerkasSertifikat(id: string): Promise<{ nama: string; buf: Buffer }> {
  const sid = idAngka(id);
  const [r] = await db()`SELECT nama_asli, nama_simpan FROM kalibrasi_sertifikat WHERE id = ${sid}`;
  if (!r) throw new KalibrasiError("sertifikat tidak ditemukan", 404);
  const abs = resolve(KALIBRASI_UPLOAD_ROOT, String(r.nama_simpan));
  const rel = relative(KALIBRASI_UPLOAD_ROOT, abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new KalibrasiError("berkas tidak ditemukan", 404);
  try {
    return { nama: String(r.nama_asli), buf: await readFile(abs) };
  } catch {
    throw new KalibrasiError("berkas tidak ditemukan di server", 404);
  }
}
