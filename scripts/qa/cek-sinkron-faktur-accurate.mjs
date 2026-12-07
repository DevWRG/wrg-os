#!/usr/bin/env node
// Cek sinkron faktur penjualan: Accurate (sumber) vs mirror accurate_invoice_semua. READ-ONLY.
// Mirror dibandingkan lewat tabel *_semua (migrasi 344): faktur fiktif ADA di mirror tapi sengaja
// dikeluarkan dari dashboard — dilaporkan terpisah, bukan dihitung "hilang".
//
// Kenapa ada: komplain "revenue bukan segitu". Skrip ini menjawab dengan fakta, bukan dugaan:
//   1. faktur yang ADA di Accurate tapi TIDAK ada di mirror  → revenue WRG-OS kekecilan
//   2. faktur yang ada di mirror tapi SUDAH TIDAK ada di Accurate (dihapus/input ulang)
//                                                            → revenue WRG-OS kegedean
//   3. faktur yang ada di keduanya tapi totalnya beda (diedit sesudah tersinkron)
//   4. retur penjualan di periode yang sama — WRG-OS tidak mengurangkannya sama sekali
//
// Jalankan di Mac mini (punya kredensial Accurate + DATABASE_URL prod):
//   node --env-file=.env.prod scripts/qa/cek-sinkron-faktur-accurate.mjs
//   node --env-file=.env.prod scripts/qa/cek-sinkron-faktur-accurate.mjs --dari 2026-11-01 --sampai 2026-11-30
// Default: awal bulan lalu s.d. hari ini. Token/secret/URL DB tidak pernah dicetak.
//
// Ongkos: list.do saja (≈ jumlah faktur periode ÷ 100 panggilan) + 1 halaman retur. Tanpa detail.do.

import { createRequire } from "node:module";
import { loadCreds, accGet, isOk, failMessage } from "./lib/accurate.mjs";

const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const wibToday = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const [ty, tm] = wibToday.split("-").map(Number);
const defDari = tm === 1 ? `${ty - 1}-12-01` : `${ty}-${String(tm - 1).padStart(2, "0")}-01`;
const DARI = arg("--dari") ?? defDari;
const SAMPAI = arg("--sampai") ?? wibToday;
if (!ISO.test(DARI) || !ISO.test(SAMPAI) || DARI > SAMPAI) {
  console.error("✗ --dari/--sampai harus YYYY-MM-DD dan dari ≤ sampai");
  process.exit(2);
}

const creds = loadCreds();
if (creds.err) {
  console.error(`✗ ${creds.err}`);
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("✗ DATABASE_URL tidak di-set (jalankan dengan --env-file=.env.prod)");
  process.exit(2);
}

// Sama dengan normalizeAccurateDate di apps/api/src/repo/ar.ts.
function tgl(s) {
  if (!s) return null;
  const iso = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = String(s).match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : null;
}
const rp = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const bulan = (d) => d.slice(0, 7);

// Tarik list.do terbaru-dulu sampai lewat batas DARI (pola sama syncAccurateInvoices).
async function tarik(path, fields) {
  const rows = [];
  for (let page = 1; page <= 400; page++) {
    const res = await accGet(creds, path, `sp.page=${page}&sp.pageSize=100&sp.sort=transDate|desc&fields=${fields}`);
    if (!isOk(res)) return { err: `${path} hal ${page}: HTTP ${res.httpStatus} ${failMessage(res.body) ?? ""}`, rows };
    const d = Array.isArray(res.body?.d) ? res.body.d : [];
    let lewat = false;
    for (const r of d) {
      const t = tgl(r.transDate);
      if (t && t < DARI) { lewat = true; break; }
      if (t && t <= SAMPAI) rows.push({ ...r, _tgl: t });
    }
    if (lewat || d.length < 100) return { rows, pages: page };
  }
  return { rows, capped: true };
}

console.log(`periode    : ${DARI} s.d. ${SAMPAI}`);
console.log(`kredensial : ${creds.from === "env" ? "env" : creds.from} · host ${creds.host}`);
console.log("mode       : READ-ONLY\n");

const acc = await tarik("/accurate/api/sales-invoice/list.do", "id,number,transDate,totalAmount");
if (acc.err) {
  console.error(`✗ gagal menarik faktur Accurate: ${acc.err}`);
  process.exit(1);
}
if (acc.capped) console.log("⚠️  list.do kena batas 400 halaman — hasil Accurate TIDAK lengkap, persempit periode.\n");
const totalTerbaca = acc.rows.some((r) => r.totalAmount != null);

const req = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { default: postgres } = await import(req.resolve("postgres"));
const sql = postgres(process.env.DATABASE_URL, { max: 2, idle_timeout: 5 });

try {
  const mir = await sql`
    SELECT id::text, number, tanggal::text AS tanggal, total::float8 AS total,
           COALESCE(tax_amount,0)::float8 AS tax, last_synced_at, fiktif
      FROM accurate_invoice_semua WHERE tanggal BETWEEN ${DARI} AND ${SAMPAI}`;
  const state = await sql`
    SELECT entity, last_synced_at, last_run_ok FROM accurate_sync_state
     WHERE entity ILIKE '%invoice%' ORDER BY last_synced_at DESC NULLS LAST`;

  const accById = new Map(acc.rows.map((r) => [String(r.id), r]));
  const mirById = new Map(mir.map((r) => [r.id, r]));
  const hilangDiMirror = acc.rows.filter((r) => !mirById.has(String(r.id)));
  const lebihDiMirror = mir.filter((r) => !accById.has(r.id));
  const beda = totalTerbaca
    ? mir.filter((m) => {
        const a = accById.get(m.id);
        return a && a.totalAmount != null && Math.abs(Number(a.totalAmount) - m.total) >= 1;
      })
    : [];

  console.log("== Status job sync faktur");
  for (const s of state) console.log(`   ${s.entity.padEnd(22)} ${s.last_synced_at?.toISOString?.() ?? s.last_synced_at}  ok=${s.last_run_ok}`);

  console.log("\n== Per bulan (total = termasuk PPN, karena list.do tidak membawa PPN)");
  const bln = [...new Set([...acc.rows.map((r) => bulan(r._tgl)), ...mir.map((r) => bulan(r.tanggal))])].sort();
  console.log("   bulan    | faktur Acc | faktur WRG | total Accurate      | total WRG-OS        | selisih             | fiktif (keluar dashboard)");
  for (const b of bln) {
    const a = acc.rows.filter((r) => bulan(r._tgl) === b);
    const m = mir.filter((r) => bulan(r.tanggal) === b);
    const ta = a.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
    const tw = m.reduce((s, r) => s + r.total, 0);
    const tf = m.filter((r) => r.fiktif).reduce((s, r) => s + r.total, 0);
    console.log(`   ${b}  | ${String(a.length).padStart(10)} | ${String(m.length).padStart(10)} | ${(totalTerbaca ? rp(ta) : "n/a").padStart(19)} | ${rp(tw).padStart(19)} | ${(totalTerbaca ? rp(tw - ta) : "n/a").padStart(19)} | ${rp(tf)}`);
  }
  if (!totalTerbaca) console.log("   ⚠️  list.do tidak mengembalikan totalAmount — hanya jumlah faktur yang dibandingkan.");
  console.log("   Total WRG-OS = isi mirror termasuk fiktif. Angka dashboard = total WRG-OS − fiktif.");

  const daftar = (judul, arr, fmt) => {
    console.log(`\n== ${judul}: ${arr.length}`);
    for (const x of arr.slice(0, 25)) console.log("   " + fmt(x));
    if (arr.length > 25) console.log(`   … ${arr.length - 25} lagi`);
  };
  daftar("Ada di Accurate, TIDAK ada di WRG-OS (revenue WRG kekecilan)", hilangDiMirror,
    (r) => `${r._tgl}  ${r.number ?? "?"}  id=${r.id}  ${r.totalAmount != null ? rp(Number(r.totalAmount)) : ""}`);
  daftar("Ada di WRG-OS, sudah TIDAK ada di Accurate (dihapus/input ulang → revenue WRG kegedean)", lebihDiMirror,
    (r) => `${r.tanggal}  ${r.number ?? "?"}  id=${r.id}  ${rp(r.total)}  sinkron terakhir ${r.last_synced_at?.toISOString?.().slice(0, 10)}`);
  daftar("Total beda (diedit di Accurate sesudah tersinkron)", beda,
    (m) => `${m.tanggal}  ${m.number ?? "?"}  WRG ${rp(m.total)} vs Accurate ${rp(Number(accById.get(m.id).totalAmount))}`);

  const fiktif = mir.filter((r) => r.fiktif);
  daftar("Faktur fiktif (ada di Accurate & mirror, SENGAJA dikeluarkan dari dashboard — bukan selisih)", fiktif,
    (r) => `${r.tanggal}  ${r.number ?? "?"}  id=${r.id}  ${rp(r.total)}`);

  const sFiktif = fiktif.reduce((s, r) => s + r.total, 0);
  const sHilang = hilangDiMirror.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sLebih = lebihDiMirror.reduce((s, r) => s + r.total, 0);
  const sBeda = beda.reduce((s, m) => s + (m.total - Number(accById.get(m.id).totalAmount)), 0);

  // Retur: WRG-OS tidak me-mirror ini sama sekali.
  const ret = await tarik("/accurate/api/sales-return/list.do", "id,number,transDate,totalAmount");
  console.log("\n== Retur penjualan di periode (TIDAK dikurangkan di dashboard WRG-OS)");
  if (ret.err) console.log(`   tak terbaca: ${ret.err}`);
  else {
    const sRet = ret.rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
    console.log(`   ${ret.rows.length} retur, total ${rp(sRet)} (termasuk PPN)`);
    for (const r of ret.rows.slice(0, 10)) console.log(`   ${r._tgl}  ${r.number ?? "?"}  ${r.totalAmount != null ? rp(Number(r.totalAmount)) : ""}`);
  }

  console.log("\n== Ringkasan");
  console.log(`   faktur hilang di WRG-OS : ${hilangDiMirror.length} (${rp(sHilang)})`);
  console.log(`   faktur hantu di WRG-OS  : ${lebihDiMirror.length} (${rp(sLebih)})`);
  console.log(`   faktur beda nilai       : ${beda.length} (WRG − Accurate = ${rp(sBeda)})`);
  console.log(`   faktur fiktif           : ${fiktif.length} (${rp(sFiktif)}) — dashboard lebih kecil dari Accurate sebesar ini, disengaja`);
  const sinkron = hilangDiMirror.length === 0 && lebihDiMirror.length === 0 && beda.length === 0;
  console.log(sinkron ? "   ✓ mirror faktur SINKRON dengan Accurate untuk periode ini" : "   ✗ mirror faktur TIDAK sinkron");
  process.exitCode = sinkron ? 0 : 1;
} finally {
  await sql.end();
}
