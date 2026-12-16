import { test } from "node:test";
import assert from "node:assert/strict";
import { keteranganLost } from "./loss-note";

test("keteranganLost: buang awalan kategori, sisakan tulisan pengaju", () => {
  assert.equal(keteranganLost("loss: harga | kalah harga dari vendor lain"), "kalah harga dari vendor lain");
  assert.equal(keteranganLost("loss: harga | opsi A | opsi B\nbaris dua "), "opsi A | opsi B\nbaris dua");
  assert.equal(keteranganLost("format lain"), "format lain");
});

test("keteranganLost: tanpa tulisan → null", () => {
  for (const v of ["loss: komitmen", "loss: komitmen | ", "", null, undefined]) assert.equal(keteranganLost(v), null);
});
