import { test } from "node:test";
import assert from "node:assert/strict";
import { forumBerikutnya, grupKomite, hariForum, batasHariIni, lewatBatas, pesanLewatBatas, pesanAgenda, pesanDaftar, pesanHod, pesanPendapatForum, tanggalManusia, tanggalWib } from "./kso-jadwal.js";

const wib = (s: string) => new Date(`${s}+07:00`);

test("tanggal WIB tidak bergeser walau server UTC", () => {
  assert.equal(tanggalWib(wib("2026-10-20T23:30:00")), "2026-10-20");
  assert.equal(tanggalWib(wib("2026-10-21T00:30:00")), "2026-10-21");
});

test("hari forum = Selasa & Kamis saja", () => {
  assert.equal(hariForum("2026-10-20"), true); // Selasa
  assert.equal(hariForum("2026-10-22"), true); // Kamis
  assert.equal(hariForum("2026-10-21"), false);
  assert.equal(tanggalManusia("2026-10-20"), "Selasa 20 Okt");
});

test("forum berikutnya: batas data 14.00 hari forum", () => {
  assert.equal(forumBerikutnya(wib("2026-10-22T13:59:00")), "2026-10-22"); // Kamis sebelum 14.00 → Kamis ini
  assert.equal(forumBerikutnya(wib("2026-10-22T14:00:00")), "2026-10-27"); // Kamis sesudah 14.00 → Selasa depan
  assert.equal(forumBerikutnya(wib("2026-10-23T09:00:00")), "2026-10-27"); // Jumat → Selasa
  assert.equal(forumBerikutnya(wib("2026-10-19T09:00:00")), "2026-10-20"); // Senin → Selasa
  assert.equal(forumBerikutnya(wib("2026-10-20T15:00:00")), "2026-10-22"); // Selasa sore → Kamis
});

const it = (jenis: string, nomor: string) => ({ jenis, nomor, faskes_nama: "RS X", alat_nama: "Z3", capex: 53_400_000, gerbang_merah: jenis === "A" ? "1" : null, am_nama: "Budi" });

test("agenda tanpa usulan baru = tinjauan portofolio (forum tidak pernah batal)", () => {
  const t = pesanAgenda("2026-10-20", []);
  assert.match(t, /Selasa 20 Okt, 16\.00 WIB/);
  assert.match(t, /tinjauan portofolio/);
});

test("agenda memuat Agenda A (diuji) dan B (laporan jalur cepat) terpisah", () => {
  const t = pesanAgenda("2026-10-22", [it("A", "KSO-2026-0001"), it("B", "KSO-2026-0002")]);
  assert.match(t, /Agenda A \(1\)[\s\S]*KSO-2026-0001[\s\S]*gerbang tak hijau: 1/);
  assert.match(t, /Agenda B \(1\)[\s\S]*KSO-2026-0002/);
  assert.match(t, /sesudah 14\.00 = forum berikutnya/);
});

test("pesan HOD menyebut tab, kata kerja, dan batas", () => {
  const r = { nomor: "KSO-2026-0003", faskes_nama: "RS X", alat_nama: "Z3", capex: 53_400_000 };
  const p = pesanHod("putusan", "Yogi", r, "Jumat 23 Okt 15.00");
  assert.match(p, /perlu PUTUSAN/);
  assert.match(p, /"Putuskan"/);
  assert.match(p, /Lewat batas = dianggap setuju/);
  const q = pesanHod("pendapat", "Yogi", r, "Selasa 27 Okt 16.00 WIB");
  assert.match(q, /perlu PENDAPAT/);
  assert.match(q, /bukan putusan/);
  assert.doesNotMatch(q, /dianggap setuju/);
});

test("HOD forum: satu pesan berisi semua usulan yang menunggu pendapatnya", () => {
  const r = (n: string) => ({ nomor: n, faskes_nama: "RS X", alat_nama: "Z52", capex: 83_500_000 });
  const t = pesanPendapatForum("Yogi", "2026-10-20", [r("KSO-2026-0036"), r("KSO-2026-0037")]);
  assert.match(t, /\(2 usulan\)/);
  assert.match(t, /1\. KSO-2026-0036[\s\S]*2\. KSO-2026-0037/);
  assert.match(t, /bukan putusan/);
});

test("10 Nov: kursi HOD Sales & Admin Sales tanpa capex (HPP alat); HOD Business & Sekretariat tetap", () => {
  const r = { nomor: "KSO-2026-0003", faskes_nama: "RS X", alat_nama: "Z3", capex: 53_400_000 };
  assert.match(pesanHod("putusan", "HOD Uji", r, "Jumat 23 Okt 15.00"), /Z3 · Rp 53,4 jt/);
  for (const t of [pesanHod("putusan", "HOD Uji", r, "Jumat", false), pesanHod("pendapat", "HOD Uji", r, "Selasa", false),
    pesanPendapatForum("HOD Uji", "2026-10-20", [r], false), pesanDaftar("Penawaran KSO siap", [r], "Penutup", false)]) {
    assert.doesNotMatch(t, /Rp|jt/, t);
    assert.match(t, /KSO-2026-0003 · RS X · Z3\n/);
  }
  assert.match(pesanDaftar("Penawaran KSO siap", [r], "Penutup"), /Rp 53,4 jt/);
});

test("agenda menampilkan Ketua & Sekretaris dari Susunan Komite; jabatan kosong tidak ditulis", () => {
  const isi = pesanAgenda("2026-10-20", [], { ketua: "Ketua Uji", sekretaris: "Sekretaris Uji" });
  assert.match(isi, /^\*Agenda Forum Komite KSO — .*\*\nKetua: Ketua Uji · Sekretaris: Sekretaris Uji\n/);
  assert.doesNotMatch(pesanAgenda("2026-10-20", [], { ketua: null }), /Ketua:|Sekretaris:/);
});

test("grup Komite: hanya JID grup yang dipakai; kosong/nomor pribadi = DM lama", () => {
  assert.equal(grupKomite("120363000000000001@g.us"), "120363000000000001@g.us");
  assert.equal(grupKomite("  120363000000000001@g.us \n"), "120363000000000001@g.us");
  assert.equal(grupKomite(""), null);
  assert.equal(grupKomite(undefined), null);
  assert.equal(grupKomite("6281200000000"), null);
  assert.equal(grupKomite("6281200000000@s.whatsapp.net"), null);
});

test("15 Des: CAPEX 0 (alat baru / harga PO kosong) ditulis 'belum diketahui', bukan 'Rp 0 jt'", () => {
  const r = { nomor: "KSO-2026-0009", faskes_nama: "RS X", alat_nama: "ALAT BARU", capex: 0 };
  for (const t of [pesanDaftar("Usulan menunggu putusan Direksi", [r], "Penutup"), pesanHod("putusan", "HOD Uji", r, "Jumat"),
    pesanPendapatForum("HOD Uji", "2026-10-20", [r]), pesanAgenda("2026-10-20", [{ ...r, jenis: "A", gerbang_merah: "1", am_nama: "AM Uji" }])]) {
    assert.doesNotMatch(t, /Rp 0 jt/, t);
    assert.match(t, /ALAT BARU · CAPEX belum diketahui \(harga alat belum di katalog\)/, t);
  }
  // tanpa hak lihat angka: tetap tak menyebut CAPEX sama sekali
  assert.doesNotMatch(pesanDaftar("X", [r], "P", false), /CAPEX/);
});

test("19 Des: usulan lewat batas 22.00 tetap diingatkan ke Direksi esok paginya", () => {
  const r = { nomor: "KSO-2026-0036", faskes_nama: "RS Y", alat_nama: "Z50", capex: 91_900_000 };
  const baris = [{ ...r, batas: "2026-12-18T15:00:00Z" }, { ...r, nomor: "KSO-2026-0040", batas: "2026-12-22T15:00:00Z" }, { ...r, nomor: "X", batas: null }];
  assert.deepEqual(lewatBatas(baris, wib("2026-12-18T21:30:00")).map((b) => b.nomor), []); // sebelum batas: urusan pengingat 21.30
  // Jumat (bukan hari forum) tetap diingatkan 17.30/21.30 karena batasnya malam itu; esoknya bukan lagi "hari ini"
  assert.deepEqual(batasHariIni(baris, wib("2026-12-18T17:30:00")).map((b) => b.nomor), ["KSO-2026-0036"]);
  assert.deepEqual(batasHariIni(baris, wib("2026-12-19T17:30:00")).map((b) => b.nomor), []);
  const lewat = lewatBatas(baris, wib("2026-12-19T08:00:00"));
  assert.deepEqual(lewat.map((b) => b.nomor), ["KSO-2026-0036"]);
  const t = pesanLewatBatas(lewat);
  assert.match(t, /LEWAT BATAS putusan Direksi\* \(1\)/);
  assert.match(t, /KSO-2026-0036 · RS Y · Z50 · Rp 91,9 jt · batas Jumat 18 Des 22\.00/);
});
