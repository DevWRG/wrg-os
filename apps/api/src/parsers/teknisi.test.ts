// Unit test parser F175 #PLAN/#REPORT Teknisi. Contoh pesan diambil persis dari
// docs/features/F175-plan-report-teknisi.md. Jalankan:
//   pnpm --filter @wrg/api exec node --import tsx --test src/parsers/teknisi.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeJenis, parseStatus, parseTeknisiPlan, parseTeknisiReport, pisahJenisTiket, pisahSnAlat, balasanPlanTeknisi, balasanReportTeknisi, balasanFormatSalah, CONTOH_PLAN_TEKNISI, CONTOH_REPORT_TEKNISI, bacaCaptionFoto, captionKurang } from "./teknisi.js";

// Tes format di bawah menguji cara parser MEMBACA pesan; isian wajib (Kegiatan / Jumlah Tes / Sparepart,
// 17 Nov 2026) diuji tersendiri di tes "isian wajib" — galat itu disaring di sini.
const galatFormat = (r: { errors: string[] }) => r.errors.filter((e) => !/wajib diisi \(tulis/.test(e));

const NOW = Date.parse("2026-11-07T01:00:00Z"); // 7 Nov 2026 08:00 WIB

test("plan: contoh spesifikasi — 4 item, SN vs nama alat, tiket", () => {
  const p = parseTeknisiPlan(
    "#PLAN 7 Nov\n1. RSUD Trenggalek | 0832 | PM\n2. RS PTP Jember | CM250 | Service T-123\n3. PKM Bakunase | Z360 | Install\n4. RS Al Irsyad | DxH 560 | Call",
    NOW,
  );
  assert.deepEqual(galatFormat(p), []);
  assert.equal(p.tanggal, "2026-11-07");
  assert.equal(p.items.length, 4);
  assert.deepEqual(p.items[0], { urut: 1, faskes: "RSUD Trenggalek", sn: "0832", alat: null, jenis: "PM", tiket: null });
  assert.deepEqual(p.items[1], { urut: 2, faskes: "RS PTP Jember", sn: null, alat: "CM250", jenis: "Service", tiket: "T-123" });
  assert.equal(p.items[3].alat, "DxH 560");
  assert.equal(p.items[3].jenis, "Call");
});

test("plan: alias jenis + galat yang jelas, item lain tetap jalan", () => {
  const p = parseTeknisiPlan("#plan\n1. RS A | 1234 | Maintenance\n2. RS B | 99 | Refresh Training\n3. RS C | 5555 | jalan-jalan\n4. RS D | 7777");
  assert.equal(p.tanggal, null);
  assert.deepEqual(p.items.map((i) => i.jenis), ["PM", "Training"]);
  assert.equal(p.items[1].alat, "99"); // 2 digit tak dianggap SN
  assert.equal(p.errors.length, 2);
  assert.match(p.errors[0], /Baris 3: jenis "jalan-jalan" tak dikenal/);
  assert.match(p.errors[1], /Baris 4: perlu 3 bagian/);
});

test("plan: nomor ganda ditolak", () => {
  const p = parseTeknisiPlan("#PLAN\n1. RS A | 1234 | PM\n1. RS B | 4321 | PM");
  assert.match(p.errors.join(" "), /Nomor ganda: 1/);
});

test("helper: jenis, tiket, SN", () => {
  assert.equal(normalizeJenis("uji fungsi"), "Uji Fungsi");
  assert.equal(normalizeJenis("Servis"), "Service");
  assert.equal(normalizeJenis("ngopi"), null);
  assert.deepEqual(pisahJenisTiket("Service #T123"), { jenis: "Service", tiket: "T-123" });
  assert.deepEqual(pisahJenisTiket("PM bulanan"), { jenis: "PM", tiket: null });
  assert.deepEqual(pisahSnAlat("SN 0832 Zybio EXC200"), { sn: "0832", alat: "Zybio EXC200" });
  assert.deepEqual(pisahSnAlat("BS-240"), { sn: null, alat: "BS-240" });
  assert.deepEqual(pisahSnAlat("-"), { sn: null, alat: null });
});

test("jenis form lama (Survey, Pendampingan, Kirim Mesin, Pindah Alat, Aplikasi Reagen) diterima", () => {
  assert.equal(normalizeJenis("Survey"), "Survey");
  assert.equal(normalizeJenis("Pantau after Service"), "Pendampingan");
  assert.equal(normalizeJenis("Kirim Mesin"), "Kirim Alat");
  assert.equal(normalizeJenis("Cek Alat Setelah Pengiriman"), "Kirim Alat");
  assert.equal(normalizeJenis("Pindah Alat"), "Pindah Alat");
  assert.equal(normalizeJenis("aplikasi reagen"), "Aplikasi Reagen");
  // "pantau after service" harus kalah panjang dari "service" → tetap Pendampingan.
  assert.deepEqual(pisahJenisTiket("Pantau after service"), { jenis: "Pendampingan", tiket: null });
  const p = parseTeknisiPlan("#PLAN\n1. RS A | 1234 | Survey\n2. RS B | Z50 | Kirim Mesin\n3. RS C | 5555 | Pendampingan");
  assert.equal(p.errors.length, 0);
  assert.deepEqual(p.items.map((i) => i.jenis), ["Survey", "Kirim Alat", "Pendampingan"]);
  const r = parseTeknisiReport("#REPORT\nRS: RS Al Irsyad\nAlat: DxH 560\nJenis: Survey\nStatus: Selesai\nKegiatan: survey lokasi\nJumlah Tes: -\nPergantian Sparepart: -");
  assert.deepEqual(r.errors, []);
  assert.equal(r.blok[0].jenis, "Survey");
});

test("status: kanonik + alasan", () => {
  assert.deepEqual(parseStatus("Done"), { status: "Selesai", alasan: null });
  assert.deepEqual(parseStatus("Pending sparepart"), { status: "Pending", alasan: "sparepart" });
  assert.deepEqual(parseStatus("Batal - user tidak ada"), { status: "Batal", alasan: "user tidak ada" });
  assert.deepEqual(parseStatus("Revisit"), { status: "Revisit", alasan: null });
  assert.deepEqual(parseStatus("aman"), { status: null, alasan: null });
});

test("report: satu alat merujuk plan (#REPORT 1)", () => {
  const r = parseTeknisiReport(
    "#REPORT 1\nStatus: Selesai\nKegiatan: bersihkan probe, kalibrasi\nJumlah Tes: 2.150\nPergantian Sparepart: lampu halogen 1\nCatatan: -",
  );
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok.length, 1);
  const b = r.blok[0];
  assert.equal(b.planNo, 1);
  assert.equal(b.status, "Selesai");
  assert.equal(b.kegiatan, "bersihkan probe, kalibrasi");
  assert.equal(b.jumlahTes, 2150);
  assert.equal(b.sparepart, "lampu halogen 1");
});

test("report: satu alat tanpa plan (RS/Alat/SN/Jenis)", () => {
  const r = parseTeknisiReport(
    "#REPORT\nRS: RS Al Irsyad\nAlat: DxH 560\nSN: 4471\nJenis: Service\nStatus: Selesai\nKegiatan: reset sensor",
  );
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.faskes, "RS Al Irsyad");
  const b = r.blok[0];
  assert.equal(b.planNo, null);
  assert.equal(b.alat, "DxH 560");
  assert.equal(b.sn, "4471");
  assert.equal(b.jenis, "Service");
  assert.equal(b.sparepart, null);
});

test("report: banyak alat satu faskes — blok bernomor, Catatan di luar blok", () => {
  const r = parseTeknisiReport(
    [
      "#REPORT",
      "RS: RSUD Trenggalek",
      "",
      "1) SN 0832 | Zybio EXC200 | PM",
      "Status: Selesai",
      "Kegiatan: bersihkan probe, kalibrasi",
      "Jumlah Tes: 2150",
      "Pergantian Sparepart: -",
      "",
      "2) #2",
      "Status: Pending sparepart",
      "Kegiatan: cek error tray, ganti rack sementara",
      "",
      "Catatan: analis Bu Rina",
    ].join("\n"),
  );
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.faskes, "RSUD Trenggalek");
  assert.equal(r.catatan, "analis Bu Rina");
  assert.equal(r.blok.length, 2);
  assert.deepEqual(
    [r.blok[0].sn, r.blok[0].alat, r.blok[0].jenis, r.blok[0].status, r.blok[0].jumlahTes, r.blok[0].sparepart],
    ["0832", "Zybio EXC200", "PM", "Selesai", 2150, null],
  );
  assert.equal(r.blok[1].planNo, 2);
  assert.equal(r.blok[1].status, "Pending");
  assert.equal(r.blok[1].alasan, "sparepart");
  assert.equal(r.blok[1].catatan, null);
});

test("report: label tak peka huruf + alias + kegiatan multi-baris", () => {
  const r = parseTeknisiReport("#report 2\nSTATUS: ok\ntindakan: ganti lampu\nlalu kalibrasi ulang\ntes: 1,200");
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok[0].kegiatan, "ganti lampu\nlalu kalibrasi ulang");
  assert.equal(r.blok[0].jumlahTes, 1200);
});

test("report: Pending tanpa alasan ditolak; alasan dari Catatan diterima", () => {
  const tolak = parseTeknisiReport("#REPORT 1\nStatus: Pending");
  assert.match(tolak.errors.join(" "), /status Pending perlu alasan/);
  const ok = parseTeknisiReport("#REPORT 1\nStatus: Pending\nCatatan: nunggu reagen");
  assert.deepEqual(galatFormat(ok), []);
  assert.equal(ok.blok[0].alasan, "nunggu reagen");
});

test("report: identitas & status wajib, tanpa plan RS wajib", () => {
  const r = parseTeknisiReport("#REPORT\nAlat: DxH 560\nKegiatan: cek");
  assert.match(r.errors.join(" "), /RS:` \(atau RS di judul blok\) wajib/);
  assert.match(r.errors.join(" "), /Status:` wajib/);
  const kosong = parseTeknisiReport("#REPORT\nRS: RS X\nStatus: Selesai");
  assert.match(kosong.errors.join(" "), /identitas alat kosong/);
});

test("report: Jumlah Tes bukan angka & label asing ditolak", () => {
  const r = parseTeknisiReport("#REPORT 1\nStatus: Selesai\nJumlah Tes: banyak\nKondisi: bagus");
  assert.match(r.errors.join(" "), /Jumlah Tes "banyak" harus angka/);
  assert.match(r.errors.join(" "), /Label "Kondisi" tak dikenal/);
});

test("report: header tanggal + nomor plan", () => {
  const r = parseTeknisiReport("#REPORT 3 7 Nov\nStatus: Selesai", NOW);
  assert.equal(r.tanggal, "2026-11-07");
  assert.equal(r.blok[0].planNo, 3);
});

test("balasan report: format spesifikasi, ekor SN, alasan, perlu cek", () => {
  const t = balasanReportTeknisi({
    faskes: "RSUD Trenggalek",
    alat: [
      { nomor: 1, alatLabel: "Zybio EXC200", sn: "0832", jenis: "PM", status: "Selesai", alasan: null, masalah: null },
      { nomor: 2, alatLabel: "Mindray BS-240", sn: "201911194", jenis: "Service", status: "Pending", alasan: "sparepart", masalah: "SN 99 tak ditemukan di faskes ini" },
    ],
  });
  assert.equal(
    t,
    "✅ RSUD Trenggalek — 2 alat tercatat\n1. Zybio EXC200 (…0832) · PM · Selesai\n2. Mindray BS-240 (…1194) · Service · Pending sparepart\n   ⚠️ perlu cek: SN 99 tak ditemukan di faskes ini",
  );
});

test("balasan plan & format salah", () => {
  const t = balasanPlanTeknisi({
    nama: "Budi", tanggalTampil: "Sab, 7 Nov 2026", late: true, dilewati: [3],
    items: [{ urut: 1, faskes: "RS A", alatLabel: "EXC200", jenis: "PM", masalah: "faskes \"RS A\" tak dikenali" }],
  });
  assert.match(t, /^✅ Plan tercatat, Budi\n📅 Sab, 7 Nov 2026 · 1 alat\n⚠️ telat/);
  assert.match(t, /No\. 3 sudah dimulai\/dilaporkan/);
  assert.match(t, /⚠️ No\. 1: faskes "RS A" tak dikenali/);
  assert.doesNotMatch(t, /RS A · EXC200/); // daftar item tak diulang
  const bersih = balasanPlanTeknisi({
    nama: "Budi", tanggalTampil: "Sab, 7 Nov 2026", late: false, dilewati: [],
    items: [
      { urut: 1, faskes: "RS A", alatLabel: "EXC200", jenis: "PM", masalah: null },
      { urut: 2, faskes: "RS A", alatLabel: "Z3", jenis: "Service", masalah: null },
    ],
  });
  assert.equal(bersih, "✅ Plan tercatat, Budi\n📅 Sab, 7 Nov 2026 · 2 alat");
  const f = balasanFormatSalah("report", "Budi", ["Blok 1: `Status:` wajib"]);
  assert.match(f, /belum tersimpan, Budi:\n• Blok 1/);
  assert.match(f, /#REPORT 1\nStatus: Selesai/);
});

test("report: jenis default dari shortcut (#servis) bila blok tak menulis jenis", () => {
  const r = parseTeknisiReport("#REPORT\nRS: RS A\nSN: 1234\nStatus: Selesai", undefined, { jenisDefault: "Service" });
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok[0].jenis, "Service");
  const tulis = parseTeknisiReport("#REPORT\nRS: RS A\nSN: 1234\nJenis: PM\nStatus: Selesai", undefined, { jenisDefault: "Service" });
  assert.equal(tulis.blok[0].jenis, "PM");
});

test("balasan report: baris efek + jumlah foto", () => {
  const t = balasanReportTeknisi({
    faskes: "RS A", foto: 2,
    alat: [{ nomor: 1, alatLabel: "EXC200", sn: "0832", jenis: "PM", status: "Selesai", alasan: null, masalah: null, efek: "jadwal rutin bulan ini selesai" }],
  });
  assert.equal(t, "✅ RS A — 1 alat tercatat\n1. EXC200 (…0832) · PM · Selesai\n   ↳ jadwal rutin bulan ini selesai\n📷 2 foto terlampir");
});

test("teks galat tanpa kurung sudut — WhatsApp membuang <...>", () => {
  const r = parseTeknisiReport("#REPORT\nRS: RS A\n\n1) ??? | ???\nStatus: mantap\n\n2) SN 1234\nKegiatan: x");
  assert.ok(r.errors.length >= 2);
  for (const e of r.errors) assert.doesNotMatch(e, /<[^>]*>/, e);
  for (const t of [CONTOH_PLAN_TEKNISI, CONTOH_REPORT_TEKNISI]) assert.doesNotMatch(t, /<[^>]*>/);
});


test("report: label bertanda tebal WA (*Status:*) terbaca", () => {
  const r = parseTeknisiReport("#REPORT 1\n*Status:* Selesai\n*Kegiatan:* _cek_ tray\n~Catatan:~ -");
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok[0].status, "Selesai");
  assert.equal(r.blok[0].kegiatan, "cek tray");
  const p = parseTeknisiPlan("#PLAN\n1. *RSUD A* | 0832 | *PM*");
  assert.deepEqual(galatFormat(p), []);
  assert.deepEqual([p.items[0].faskes, p.items[0].jenis], ["RSUD A", "PM"]);
});

test("report: baris kosong antara judul blok dan isinya tak memutus blok", () => {
  const r = parseTeknisiReport(
    "#REPORT\nRS: RSUD A\n\n1) SN 0832 | EXC200 | PM\n\nStatus: Selesai\n\nKegiatan: bersihkan probe\n\n2) #2\n\nStatus: Pending reagen\n\nCatatan: analis Bu Rina",
  );
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok.length, 2);
  assert.deepEqual([r.blok[0].status, r.blok[0].kegiatan], ["Selesai", "bersihkan probe"]);
  assert.deepEqual([r.blok[1].planNo, r.blok[1].status, r.blok[1].alasan], [2, "Pending", "reagen"]);
  // Catatan sesudah baris kosong tetap milik kunjungan (bentuk spesifikasi).
  assert.equal(r.catatan, "analis Bu Rina");
  assert.equal(r.blok[1].catatan, null);
});

test("report: Catatan tepat di bawah isian blok = catatan alat itu", () => {
  const r = parseTeknisiReport("#REPORT\nRS: RSUD A\n\n1) SN 0832 | EXC200 | PM\nStatus: Selesai\nCatatan: tray retak");
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok[0].catatan, "tray retak");
  assert.equal(r.catatan, null);
});

test("report: Kegiatan berupa daftar bernomor + paragraf kedua", () => {
  const r = parseTeknisiReport("#REPORT 1\nStatus: Selesai\nKegiatan:\n1. bersihkan probe\n2. kalibrasi\n\nlanjut cek QC");
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok.length, 1);
  assert.equal(r.blok[0].kegiatan, "1. bersihkan probe\n2. kalibrasi\nlanjut cek QC");
});

test("report: daftar kegiatan di blok, lalu blok berikutnya tetap terbaca", () => {
  const r = parseTeknisiReport(
    "#REPORT\nRS: RSUD A\n\n1) SN 0832 | EXC200 | PM\nStatus: Selesai\nKegiatan:\n1. bersihkan probe\n2. kalibrasi\n2) SN 1194 | BS-240 | Service\nStatus: Selesai\nPergantian Sparepart: -\n\n3) Z360\nStatus: Revisit",
  );
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.blok.length, 3);
  assert.equal(r.blok[0].kegiatan, "1. bersihkan probe\n2. kalibrasi");
  assert.deepEqual([r.blok[1].sn, r.blok[1].jenis], ["1194", "Service"]);
  // Sesudah baris kosong, "3) Z360" (tanpa `|`) tetap blok baru, bukan isi sparepart.
  assert.deepEqual([r.blok[2].alat, r.blok[2].status, r.blok[1].sparepart], ["Z360", "Revisit", null]);
});

test("contoh balasan memuat bentuk banyak alat, tanpa nomor tiket", () => {
  assert.match(CONTOH_REPORT_TEKNISI, /RS: RSUD Trenggalek\n1\) SN 0832 \| EXC200 \| PM/);
  assert.doesNotMatch(CONTOH_PLAN_TEKNISI, /T-\d/);
  // Contoh banyak alat harus lolos parser sendiri.
  const multi = CONTOH_REPORT_TEKNISI.split("beberapa alat di satu RS:\n")[1];
  assert.deepEqual(parseTeknisiReport(multi).errors, []);
});

test("report: judul blok format #PLAN (RS | SN), nomor tanpa titik, label kecil — pesan uji user 16 Nov", () => {
  const body = [
    "#REPORT",
    "RS: RS Ujif175 Alfa",
    "",
    "1. ⁠RS Ujif175 Alfa | A101",
    "Status: Selesai",
    "Kegiatan: bersihkan probe",
    "",
    "2 RS Ujif175 Alfa | A202",
    "Status: Selesai",
    "Kegiatan: ganti sensor",
    "",
    "3. RSUD Ujif175 Beta | B303",
    "status : selesai",
  ].join("\n");
  const r = parseTeknisiReport(body);
  assert.deepEqual(galatFormat(r), []);
  assert.equal(r.faskes, "RS Ujif175 Alfa");
  assert.equal(r.blok.length, 3);
  assert.deepEqual(r.blok.map((b) => [b.faskes, b.sn ?? b.alat, b.status]), [
    ["RS Ujif175 Alfa", "A101", "Selesai"],
    ["RS Ujif175 Alfa", "A202", "Selesai"],
    ["RSUD Ujif175 Beta", "B303", "Selesai"],
  ]);
  assert.equal(r.blok[1].kegiatan, "ganti sensor");
});

test("report: judul RS | alat | jenis → faskes + jenis; format SN | alat | jenis tetap jalan", () => {
  const a = parseTeknisiReport("#REPORT\n1) PKM Bakunase | Z360 | Install\nStatus: Selesai");
  assert.deepEqual(galatFormat(a), []);
  assert.equal(a.blok[0].faskes, "PKM Bakunase");
  assert.equal(a.blok[0].jenis, "Install");
  const b = parseTeknisiReport("#REPORT\nRS: RS A\n1) SN 0832 | Zybio EXC200 | PM\nStatus: Selesai");
  assert.deepEqual(galatFormat(b), []);
  assert.equal(b.blok[0].faskes ?? null, null);
  assert.equal(b.blok[0].sn, "0832");
  assert.equal(b.blok[0].jenis, "PM");
});


test("report: Kegiatan, Jumlah Tes, Pergantian Sparepart wajib (\"-\" boleh), kecuali Batal", () => {
  const kurang = parseTeknisiReport("#REPORT 1\nStatus: Selesai\nKegiatan: cek");
  assert.match(kurang.errors.join(" "), /Blok 1: `Jumlah Tes:`, `Pergantian Sparepart:` wajib diisi/);
  const kosong = parseTeknisiReport("#REPORT 1\nStatus: Selesai\nKegiatan:\nJumlah Tes: -\nPergantian Sparepart: -");
  assert.match(kosong.errors.join(" "), /Blok 1: `Kegiatan:` wajib diisi/);
  const lengkap = parseTeknisiReport("#REPORT 1\nStatus: Pending sparepart\nKegiatan: cek tray\nJumlah Tes: -\nPergantian Sparepart: tidak ada");
  assert.deepEqual(lengkap.errors, []);
  assert.equal(lengkap.blok[0].jumlahTes, null);
  assert.equal(lengkap.blok[0].sparepart, null);
  const batal = parseTeknisiReport("#REPORT 1\nStatus: Batal customer tutup");
  assert.deepEqual(batal.errors, []);
  const blok = parseTeknisiReport("#REPORT\nRS: RS A\n1) #1\nStatus: Selesai\nKegiatan: PM\nJumlah Tes: 10\nPergantian Sparepart: -\n2) #2\nStatus: Selesai\nKegiatan: PM");
  assert.deepEqual(blok.errors, ["Blok 2: `Jumlah Tes:`, `Pergantian Sparepart:` wajib diisi (tulis `-` bila tidak ada)."]);
});

test("contoh #REPORT di balasan bot sendiri lolos validasi", () => {
  const blokContoh = CONTOH_REPORT_TEKNISI.split("\n\n").filter((x) => x.includes("#REPORT"));
  for (const t of blokContoh) {
    const teks = t.slice(t.indexOf("#REPORT"));
    assert.deepEqual(parseTeknisiReport(teks).errors.filter((e) => !/RS:|identitas/.test(e)), [], teks);
  }
});


test("report: judul blok hanya nama faskes (\"1. RSUD Trenggalek\") + Note — 18 Nov 2026", () => {
  const r = parseTeknisiReport(
    "#REPORT\n1. RSUD Trenggalek\nStatus: Selesai\nKegiatan: PM bulanan\nJumlah Tes: 1200\nPergantian Sparepart: -\nNote: analis minta cek ulang"
    + "\n2. RS PTP Jember\nStatus: Pending sparepart\nKegiatan: cek tray\nJumlah Tes: -\nPergantian Sparepart: -",
  );
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.blok.map((b) => [b.nomor, b.faskes, b.planNo, b.sn, b.alat, b.status]),
    [[1, "RSUD Trenggalek", null, null, null, "Selesai"], [2, "RS PTP Jember", null, null, null, "Pending"]]);
  assert.equal(r.blok[0].catatan, "analis minta cek ulang");
  // Angka tulisan disimpan terpisah dari urutan blok: "5. RS A" sebagai blok pertama → nomor 1, nomorTulis 5.
  const lima = parseTeknisiReport("#REPORT\n5. RS A\nStatus: Batal tutup");
  assert.deepEqual([lima.blok[0].nomor, lima.blok[0].nomorTulis], [1, 5]);
  assert.equal(r.blok[0].jumlahTes, 1200);
  // Judul bukan faskes & tanpa identitas tetap dibaca sebagai alat (perilaku lama).
  assert.equal(parseTeknisiReport("#REPORT\nRS: RS A\n1) Mindray BS-240\nStatus: Batal tutup").blok[0].alat, "Mindray BS-240");
});


test("report: kegiatan KANTOR — Jenis wajib & terbatas, tanpa plan/alat, isian wajib tetap (18 Nov 2026)", () => {
  const r = parseTeknisiReport(
    "#REPORT\n1. KANTOR Surabaya\nJenis: Prepare\nStatus: Selesai\nKegiatan: siapkan kit install\nJumlah Tes: -\nPergantian Sparepart: -"
    + "\n2. KANTOR Surabaya\nJenis: Maintenance\nSN: 0832\nStatus: Selesai\nKegiatan: ganti pompa\nJumlah Tes: 50\nPergantian Sparepart: pompa reagen"
    + "\n3. RSUD Trenggalek\nStatus: Selesai\nKegiatan: PM\nJumlah Tes: 10\nPergantian Sparepart: -",
  );
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.blok.map((b) => [b.kantor, b.jenis, b.faskes]),
    [[true, "Prepare", "KANTOR Surabaya"], [true, "PM", "KANTOR Surabaya"], [false, null, "RSUD Trenggalek"]]);
  // `RS: Kantor` di tingkat kunjungan + alias admin.
  const rs = parseTeknisiReport("#REPORT\nRS: Kantor Malang\nJenis: admin\nStatus: Selesai\nKegiatan: rekap bon sparepart\nJumlah Tes: -\nPergantian Sparepart: -");
  assert.deepEqual(rs.errors, []);
  assert.deepEqual([rs.blok[0].kantor, rs.blok[0].jenis], [true, "Administrasi"]);
  // Tanpa Jenis / jenis lapangan → ditolak; isian wajib tetap berlaku.
  const tanpa = parseTeknisiReport("#REPORT\n1. KANTOR\nStatus: Selesai\nKegiatan: x\nJumlah Tes: -\nPergantian Sparepart: -");
  assert.match(tanpa.errors.join(" "), /kegiatan kantor wajib `Jenis:`/);
  const lapangan = parseTeknisiReport("#REPORT\n1. KANTOR\nJenis: Install\nStatus: Selesai\nKegiatan: x\nJumlah Tes: -\nPergantian Sparepart: -");
  assert.match(lapangan.errors.join(" "), /bukan kegiatan kantor/);
  const kurang = parseTeknisiReport("#REPORT\n1. KANTOR\nJenis: Training\nStatus: Selesai\nKegiatan: training Zybio");
  assert.match(kurang.errors.join(" "), /`Jumlah Tes:`, `Pergantian Sparepart:` wajib diisi/);
});


test("balasan report: kegiatan kantor tanpa alat — bukan \"alat ?\"", () => {
  const t = balasanReportTeknisi({
    faskes: "KANTOR Surabaya",
    alat: [{ nomor: 1, alatLabel: null, sn: null, jenis: "Prepare", status: "Selesai", alasan: null, masalah: null, kantor: true }],
  });
  assert.equal(t, "✅ KANTOR Surabaya — 1 kegiatan tercatat\n1. Kegiatan kantor · Prepare · Selesai");
});


test("caption foto #REPORT: nomor/SN + jenis (tes / kondisi), default kondisi (336)", () => {
  const c = (x: string) => { const r = bacaCaptionFoto(x); return `${r.ref ?? "-"}/${r.jenis}`; };
  assert.equal(c("1 tes"), "1/tes");
  assert.equal(c("tes 1"), "1/tes");
  assert.equal(c("1t"), "1/tes");
  assert.equal(c("2 kondisi"), "2/kondisi");
  assert.equal(c("2k"), "2/kondisi");
  assert.equal(c("0832 tes"), "0832/tes");
  assert.equal(c("SN 0832 counter"), "0832/tes");
  assert.equal(c("jumlah tes 3"), "3/tes");
  assert.equal(c("kondisi"), "-/kondisi");
  assert.equal(c("2"), "2/kondisi");
  assert.equal(c(""), "-/kondisi");
  assert.equal(c("*1 tes*"), "1/tes");
  assert.equal(captionKurang([{ nomor: 1, tes: true, kondisi: true }, { nomor: 2, tes: false, kondisi: true }]), "1 tes · 1 kondisi · 2 kondisi");
});

test("balasan #REPORT menyebut foto wajib yang belum ada; lengkap → konfirmasi (336)", () => {
  const alat = [{ nomor: 1, alatLabel: "EXC200", sn: "0832", jenis: "PM", status: "Selesai", alasan: null, masalah: null }];
  const kurang = balasanReportTeknisi({ faskes: "RS A", alat, lokasi: "tanpa-foto", fotoKurang: [{ nomor: 1, tes: true, kondisi: true }] });
  assert.match(kurang, /📷 Kirim foto \(Geo-Tagging Camera\), caption nomor \+ jenis: 1 tes · 1 kondisi$/);
  assert.doesNotMatch(kurang, /boleh menyusul/);
  const lengkap = balasanReportTeknisi({ faskes: "RS A", alat, foto: 2, lokasi: "ada", fotoKurang: [] });
  assert.match(lengkap, /📷 Foto jumlah tes & kondisi alat lengkap$/);
});
