import { test } from "node:test";
import assert from "node:assert/strict";
import { ringkasEstimasi, sembunyikanHargaBeli, terapkanBasis } from "./basis";
import { PANEL_CONSUMABLE } from "./model";
import type { KsoAnalyzer, KsoMaster, KsoParameter, KsoReagent } from "./types";

// angka FIKTIF (repo publik)
const reagen = (o: Partial<KsoReagent>): KsoReagent => ({ kode: "lyse", jenis: "reagent", nama: "Lyse", pack: null, vol: 1000, yieldTest: null, hargaDp: 500, hargaPl: 800, hargaBeli: null, flags: {}, ...o });
const alat = (o: Partial<KsoAnalyzer>): KsoAnalyzer => ({
  kategori: "HEMATO", kode: "Z1", label: "Z1", brand: null, defaultCapex: 100, defaultCapexPl: 120, defaultDisc: 5,
  defaultKsoBulan: 36, defaultMarkup: 0, defaultTests: 0, hppAlat: null, hppSumber: null, presets: [], meta: {}, reagents: [], ...o,
});
const param = (o: Partial<KsoParameter>): KsoParameter => ({ grup: "CC", no: 1, nama: "GLU", panel: null, pack: null, testsPerKit: 100, hargaDp: 300, hargaPl: 400, hargaBeli: null, flags: {}, ...o });
const M = (a: KsoAnalyzer[], p: KsoParameter[] = []): KsoMaster => ({ analyzers: a, parameters: p, panels: [] });

test("basis daftar = master apa adanya", () => {
  const m = M([alat({ hppAlat: 50, reagents: [reagen({ hargaBeli: 200 })] })]);
  assert.equal(terapkanBasis(m, "daftar"), m);
});

test("basis beli: harga beli menggantikan DP & PL; tanpa data apa pun → harga daftar tetap", () => {
  // tak ada satu pun pasangan beli/daftar → rasio tak bisa dihitung → harga daftar tak disentuh
  const m = terapkanBasis(M([alat({ reagents: [reagen({ kode: "dil" })] })], [param({ no: 2 })]), "beli");
  assert.deepEqual([m.analyzers[0].reagents[0].hargaDp, m.analyzers[0].reagents[0].estimasi], [500, undefined]);
  assert.deepEqual([m.parameters[0].hargaPl, m.parameters[0].estimasi], [400, undefined]);
  const n = terapkanBasis(M([alat({ reagents: [reagen({ hargaBeli: 200 })] })], [param({ hargaBeli: 150 })]), "beli");
  assert.deepEqual([n.analyzers[0].reagents[0].hargaDp, n.analyzers[0].reagents[0].hargaPl], [200, 200]);
  assert.deepEqual([n.parameters[0].hargaDp, n.parameters[0].hargaPl], [150, 150]);
});

test("348: barang tanpa harga beli = harga daftar × rasio median brand yang sama, berlabel estimasi", () => {
  // brand A: 3 pasangan rasio 0,25 / 0,5 / 0,5 → median 0,5; brand B: 1 pasangan (< MIN_PASANGAN) → rasio semua barang
  const m = terapkanBasis(M([
    alat({ brand: "A", reagents: [
      reagen({ kode: "a1", hargaPl: 800, hargaBeli: 200 }), reagen({ kode: "a2", hargaPl: 400, hargaBeli: 200 }),
      reagen({ kode: "a3", hargaPl: 100, hargaBeli: 50 }), reagen({ kode: "a4", hargaPl: 1000 })] }),
    alat({ kode: "Z2", brand: "B", reagents: [reagen({ kode: "b1", hargaPl: 100, hargaBeli: 10 }), reagen({ kode: "b2", hargaPl: 1000 })] }),
  ]), "beli");
  const a4 = m.analyzers[0].reagents[3], b2 = m.analyzers[1].reagents[1];
  assert.deepEqual([a4.hargaDp, a4.hargaPl, a4.estimasi], [500, 500, true]);
  assert.match(a4.hargaBeliSumber ?? "", /estimasi 50% .*rasio a, 3 barang/);
  // semua barang: 0,1 / 0,25 / 0,5 / 0,5 → median 0,375
  assert.deepEqual([b2.hargaDp, b2.estimasi], [375, true]);
  assert.match(b2.hargaBeliSumber ?? "", /rasio semua barang, 4 barang/);
  // harga beli asli tak diberi penanda
  assert.equal(m.analyzers[0].reagents[0].estimasi, undefined);
  assert.deepEqual(ringkasEstimasi(m, "HEMATO"), { barang: 2, alat: 0, total: 6 });
});

test("348: parameter imunologi memakai rasio brand grupnya; grup tanpa pasangan → rasio semua barang", () => {
  const ps = [1, 2, 3].map((no) => param({ grup: "SNIBE", no, hargaPl: 100 * no, hargaBeli: 35 * no }));
  const m = terapkanBasis(M([alat({ kategori: "CC", kode: "C1", brand: "Zybio" })],
    [...ps, param({ grup: "SNIBE", no: 9, hargaPl: 1000 }), param({ grup: "WONDFO", no: 1, hargaPl: 1000 })]), "beli");
  assert.deepEqual([m.parameters[3].hargaDp, m.parameters[3].estimasi], [350, true]);
  assert.equal(m.parameters[4].hargaDp, 350);
});

test("348: detergent KK di Simulator = baris reagen conc/probe_d (sama dengan Bottom Line)", () => {
  const cc = alat({ kategori: "CC", kode: "C1", brand: "Zybio", reagents: [reagen({ kode: "conc", hargaBeli: 70 }), reagen({ kode: "probe_d", hargaBeli: 9 })] });
  const m = terapkanBasis(M([cc], [
    param({ no: 20, panel: PANEL_CONSUMABLE, nama: "Conc", hargaPl: 1000, hargaBeli: 300 }),
    param({ no: 21, panel: PANEL_CONSUMABLE, nama: "Probe", hargaPl: 100 }),
  ]), "beli");
  assert.deepEqual(m.parameters.map((p) => [p.hargaDp, p.estimasi]), [[70, undefined], [9, undefined]]);
});

test("348: angka meta (kontrol/kalibrator/paket mode) ikut harga beli; mode cartridge Elektrolit = reagen cart_reagen", () => {
  const h = terapkanBasis(M([alat({ brand: "A", meta: { ctrlPl: 1000, calPl: 400 }, hargaBeliMeta: { ctrlPl: { harga: 300, sumber: "rata-rata beli 12 bln" } },
    reagents: [1, 2, 3].map((i) => reagen({ kode: `r${i}`, hargaPl: 100, hargaBeli: 50 })) })]), "beli").analyzers[0];
  // rasio brand A = median(0,5 ×3, 0,3) = 0,5 → kalibrator 400 × 0,5
  assert.deepEqual([h.meta.ctrlPl, h.meta.calPl, h.metaEstimasi], [300, 200, ["calPl"]]);
  const e = terapkanBasis(M([alat({ kategori: "ELEKTRO", kode: "E1",
    meta: { modes: { cartridge: { label: "C", calAVol: 650, price: 900 } } },
    reagents: [reagen({ kode: "cart_reagen", hargaPl: 900, hargaBeli: 333 })] })]), "beli").analyzers[0];
  assert.deepEqual([e.meta.modes?.cartridge.price, e.metaEstimasi], [333, []]);
});

test("348: alat tanpa HPP → estimasi rasio alat lain (HPP ÷ harga daftar), diskon nol", () => {
  const m = terapkanBasis(M([alat({ hppAlat: 60, defaultCapexPl: 120 }), alat({ kode: "Z2", defaultCapex: 100, defaultCapexPl: 200 })]), "beli");
  assert.deepEqual([m.analyzers[0].defaultCapex, m.analyzers[0].defaultDisc, m.analyzers[0].hppEstimasi], [60, 0, undefined]);
  assert.deepEqual([m.analyzers[1].defaultCapex, m.analyzers[1].defaultCapexPl, m.analyzers[1].defaultDisc, m.analyzers[1].hppEstimasi], [100, 100, 0, true]);
});

test("harga beli 0 tetap dipakai (barang gratis prinsipal), bukan dianggap kosong", () => {
  const m = terapkanBasis(M([alat({ reagents: [reagen({ hargaBeli: 0 })] })]), "beli");
  assert.equal(m.analyzers[0].reagents[0].hargaDp, 0);
});

test("sembunyikanHargaBeli: harga beli & HPP alat dibuang, harga daftar utuh", () => {
  const m = sembunyikanHargaBeli(M([alat({ hppAlat: 70, hppSumber: "standar", reagents: [reagen({ hargaBeli: 200 })] })], [param({ hargaBeli: 150 })]));
  const a = m.analyzers[0];
  assert.deepEqual([a.hppAlat, a.hppSumber, a.reagents[0].hargaBeli, m.parameters[0].hargaBeli], [null, null, null, null]);
  assert.deepEqual([a.defaultCapex, a.reagents[0].hargaDp, a.reagents[0].hargaPl, m.parameters[0].hargaPl], [100, 500, 800, 400]);
  // basis "beli" atas master yang sudah dibuang = harga daftar
  assert.equal(terapkanBasis(m, "beli").analyzers[0].defaultCapex, 100);
});
