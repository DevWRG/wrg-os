import assert from "node:assert/strict";
import { test } from "node:test";

import { buildRosterRow, EmployeeInputError } from "./employee-spine.js";

const emp = { nama: "Rina Contoh Saja", panggilan: "Rina", whatsapp: "081200000001", role: "Staff Admin Supply Chain", cabang: "Pusat" };

test("buildRosterRow: ambil data employee, normalisasi WA 08→62, posisi dari jabatan", () => {
  const r = buildRosterRow(emp, { role: "Supply Chain" });
  assert.deepEqual(r, {
    nama: "Rina Contoh Saja", panggilan: "Rina", wa_number: "6281200000001", role: "Supply Chain",
    posisi: "Staff Admin Supply Chain", cabang: "Pusat", wajib_plan_report: true,
  });
});

test("buildRosterRow: input form menimpa data employee", () => {
  const r = buildRosterRow(emp, { role: "Admin", panggilan: "  Bep ", wa_number: "+62 812-0000-1111", posisi: "Admin Gudang", wajib_plan_report: false });
  assert.equal(r.panggilan, "Bep");
  assert.equal(r.wa_number, "6281200001111");
  assert.equal(r.posisi, "Admin Gudang");
  assert.equal(r.wajib_plan_report, false);
});

test("buildRosterRow: panggilan wajib (kunci pengenal di grup)", () => {
  assert.throws(() => buildRosterRow({ ...emp, panggilan: null }, { role: "Admin" }), (e: unknown) => e instanceof EmployeeInputError && e.status === 400 && /panggilan wajib/.test(e.message));
  assert.throws(() => buildRosterRow(emp, { role: "Admin", panggilan: "123" }), /harus mengandung huruf/);
});

test("buildRosterRow: role harus salah satu role sistem", () => {
  assert.throws(() => buildRosterRow(emp, {}), /role bot wajib/);
  assert.throws(() => buildRosterRow(emp, { role: "Staff Admin Supply Chain" }), /role bot wajib/);
});

test("buildRosterRow: WA boleh kosong, tapi kalau diisi harus valid", () => {
  assert.equal(buildRosterRow({ ...emp, whatsapp: null }, { role: "Admin" }).wa_number, null);
  assert.throws(() => buildRosterRow(emp, { role: "Admin", wa_number: "12345" }), /nomor WA tidak valid/);
});
