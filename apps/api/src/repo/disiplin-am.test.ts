// F178 — rekap disiplin AM. Data rekaan; batas nilai = dokumen Evaluasi Disiplin AM.
import test from "node:test";
import assert from "node:assert/strict";
import { alasanPemicu, hariKecualiDariEnv, mingguLalu, nilaiDisiplin, pesanMingguan, rekapAm, type HariAm } from "./disiplin-am.js";

const h = (tanggal: string, status: HariAm["status"], plan_tepat = true, plan_bareng = false): HariAm =>
  ({ tanggal, status, plan_tepat, plan_bareng });

test("nilai: Baik butuh ketiga syarat sekaligus", () => {
  assert.equal(nilaiDisiplin({ hari_kerja: 100, bolong: 5, sama: 60, plan_tepat: 75 }), "Baik");
  // plan tepat 74% → turun ke Perlu perhatian walau bolong & lapor bagus
  assert.equal(nilaiDisiplin({ hari_kerja: 100, bolong: 0, sama: 90, plan_tepat: 74 }), "Perlu perhatian");
});

test("nilai: batas 5% memakai rasio mentah, bukan persen bulat", () => {
  // 6/117 = 5,13% → tampil 5,1% tapi gagal "maks. 5%"
  assert.equal(nilaiDisiplin({ hari_kerja: 117, bolong: 6, sama: 80, plan_tepat: 100 }), "Perlu perhatian");
});

test("nilai: Kritis bila bolong >20% ATAU lapor hari sama <30%", () => {
  assert.equal(nilaiDisiplin({ hari_kerja: 100, bolong: 21, sama: 70, plan_tepat: 90 }), "Kritis");
  assert.equal(nilaiDisiplin({ hari_kerja: 100, bolong: 0, sama: 29, plan_tepat: 90 }), "Kritis");
  // tepat 20% dan tepat 30% belum Kritis
  assert.equal(nilaiDisiplin({ hari_kerja: 100, bolong: 20, sama: 30, plan_tepat: 90 }), "Perlu perhatian");
  assert.equal(nilaiDisiplin({ hari_kerja: 0, bolong: 0, sama: 0, plan_tepat: 0 }), null);
});

test("rekapAm: hitung status, plan, dan bolong beruntun", () => {
  const r = rekapAm([
    h("2026-01-05", "sama"),
    h("2026-01-06", "bolong", false),
    h("2026-01-07", "bolong"),
    h("2026-01-08", "telat", true, true),
    h("2026-01-09", "bolong"),
  ]);
  assert.equal(r.hari_kerja, 5);
  assert.equal(r.bolong, 3);
  assert.equal(r.sama, 1);
  assert.equal(r.telat, 1);
  assert.equal(r.plan_tepat, 4);
  assert.equal(r.plan_bareng, 1);
  assert.equal(r.bolong_beruntun_max, 2);
  assert.equal(r.bolong_beruntun_kini, 1);
  assert.deepEqual(r.tanggal_bolong, ["2026-01-06", "2026-01-07", "2026-01-09"]);
  assert.equal(r.bolong_pct, 60);
  assert.equal(r.nilai, "Kritis");
});

test("rekapAm: tanpa hari kerja (cuti penuh) → nilai kosong", () => {
  const r = rekapAm([]);
  assert.equal(r.hari_kerja, 0);
  assert.equal(r.nilai, null);
  assert.equal(r.bolong_pct, null);
});

test("hariKecualiDariEnv: buang entri bukan tanggal ISO", () => {
  assert.deepEqual(hariKecualiDariEnv(" 2026-08-10, ,2026-11-26,26-11-2026,abc"), ["2026-08-10", "2026-11-26"]);
  assert.deepEqual(hariKecualiDariEnv(""), []);
});

test("mingguLalu: Senin–Jumat minggu sebelumnya dari hari apa pun", () => {
  assert.deepEqual(mingguLalu("2026-12-21"), { from: "2026-12-14", to: "2026-12-18" }); // Senin
  assert.deepEqual(mingguLalu("2026-12-23"), { from: "2026-12-14", to: "2026-12-18" }); // Rabu
  assert.deepEqual(mingguLalu("2026-12-27"), { from: "2026-12-14", to: "2026-12-18" }); // Minggu
  assert.deepEqual(mingguLalu("2027-01-04"), { from: "2026-12-28", to: "2027-01-01" }); // lintas tahun
});

test("alasanPemicu: tiap ambang dari dokumen evaluasi", () => {
  assert.deepEqual(alasanPemicu({ bolong: 1, telat: 2, plan_bareng: 0 }, 1), []);
  assert.deepEqual(alasanPemicu({ bolong: 2, telat: 0, plan_bareng: 0 }, 2), ["bolong 2 hari"]);
  assert.deepEqual(alasanPemicu({ bolong: 0, telat: 3, plan_bareng: 0 }, 0), ["telat 3 hari"]);
  assert.deepEqual(alasanPemicu({ bolong: 0, telat: 0, plan_bareng: 1 }, 0), ["plan bareng report 1 hari"]);
  assert.deepEqual(alasanPemicu({ bolong: 5, telat: 0, plan_bareng: 0 }, 12),
    ["bolong 12 hari kerja berturut-turut", "bolong 5 hari"]);
});

test("pesanMingguan: tanpa kurung sudut, sebut jumlah tanpa catatan", () => {
  const msg = pesanMingguan(
    { from: "2026-12-14", to: "2026-12-18" },
    [{ nama: "Budi", alasan: ["bolong 3 hari"] }, { nama: "Sari", alasan: [] }],
    2,
    "https://contoh.local/plan-report?tab=disiplin",
  );
  assert.match(msg, /Perlu dihubungi HRD \+ HoD minggu ini \(1\)/);
  assert.match(msg, /Budi — bolong 3 hari/);
  assert.doesNotMatch(msg, /Sari/);
  assert.match(msg, /Tanpa catatan: 1 AM/);
  assert.match(msg, /Rincian: https:\/\/contoh\.local/);
  assert.doesNotMatch(msg, /[<>]/);
});

test("pesanMingguan: minggu bersih", () => {
  const msg = pesanMingguan({ from: "2026-12-14", to: "2026-12-18" }, [{ nama: "Sari", alasan: [] }], 1, null);
  assert.match(msg, /Tidak ada AM yang memenuhi pemicu/);
  assert.doesNotMatch(msg, /Rincian:/);
});
