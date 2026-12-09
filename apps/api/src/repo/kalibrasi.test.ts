import { test } from "node:test";
import assert from "node:assert/strict";

import { rakitIsian, type IsianSertifikat } from "./kalibrasi.js";

// Data FIKTIF (repo publik).
const isian: IsianSertifikat = {
  nomor: "0101/WRG/TEK/I-I/27",
  tanggal: "2026-01-05",
  berlaku_mulai: "2026-01-10",
  berlaku_sampai: "2026-12-31",
  sn_kandidat: ["HX990011223"],
  faskes: "Klinik Contoh",
  kategori: "Hematology Analyzer 3 Diff",
  model: "Merek H90",
};

test("SN cocok → faskes & model dari data alat, tak perlu cek", () => {
  const v = rakitIsian(isian, {
    sn: "HX990011223", sn_key: "HX990011223", kso_asset_id: 7, installation_unit_id: null,
    account_id: 42, faskes: "KLINIK CONTOH, PT", model: "Merek H90 Plus",
  });
  assert.equal(v.perlu_cek, false);
  assert.equal(v.catatan_cocok, null);
  assert.equal(v.faskes_teks, "KLINIK CONTOH, PT");
  assert.equal(v.model_teks, "Merek H90 Plus");
  assert.equal(v.kso_asset_id, 7);
  assert.equal(v.berlaku_sampai, "2026-12-31");
});

test("SN tak cocok → pakai teks sertifikat dan perlu cek", () => {
  const v = rakitIsian(isian, null);
  assert.equal(v.perlu_cek, true);
  assert.match(v.catatan_cocok ?? "", /tak ditemukan/);
  assert.equal(v.sn_teks, "HX990011223");
  assert.equal(v.faskes_teks, "Klinik Contoh");
  assert.equal(v.model_teks, "Merek H90");
});

test("nomor / masa berlaku tak terbaca → perlu cek walau SN cocok", () => {
  const v = rakitIsian({ ...isian, nomor: null, berlaku_sampai: null }, {
    sn: "HX990011223", sn_key: "HX990011223", kso_asset_id: 7, installation_unit_id: null,
    account_id: null, faskes: null, model: null,
  });
  assert.equal(v.perlu_cek, true);
  assert.match(v.catatan_cocok ?? "", /nomor, masa berlaku/);
});

test("tanggal tak sah dibuang, tanpa SN dicatat", () => {
  const v = rakitIsian({ ...isian, tanggal: "29 Okt 2026", sn_kandidat: [] }, null);
  assert.equal(v.tanggal, null);
  assert.equal(v.sn_teks, null);
  assert.match(v.catatan_cocok ?? "", /SN tak terbaca/);
});
