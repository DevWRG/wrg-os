import { test } from "node:test";
import assert from "node:assert/strict";
import { canApprove } from "./deal.js";
import { FULL_SCOPE, type DataScope } from "./access-scope.js";

const scope = (s: Partial<DataScope>): DataScope => ({ ...FULL_SCOPE, userId: "u1", ...s });
const deal = { cabang: "MADIUN" };

test("canApprove: staf kantor hanya-Lihat (scope penuh) tidak boleh memutus Lost", () => {
  assert.equal(canApprove(scope({}), deal, false), false);
  assert.equal(canApprove(scope({}), deal, true), true); // Direktur/Komite: izin Ubah
});

test("canApprove: HoD butuh izin Ubah DAN cabang yang cocok", () => {
  const hod = scope({ cabangScope: ["MADIUN"] });
  assert.equal(canApprove(hod, deal, true), true);
  assert.equal(canApprove(hod, deal, false), false);
  assert.equal(canApprove(hod, { cabang: "JEMBER" }, true), false);
});

test("canApprove: AM & tanpa identitas ditolak walau punya Ubah; superuser lolos", () => {
  assert.equal(canApprove(scope({ amOnly: true, amId: "1" }), deal, true), false);
  assert.equal(canApprove(scope({ userId: null }), deal, true), false);
  assert.equal(canApprove(scope({ superuser: true }), deal, false), true);
});
