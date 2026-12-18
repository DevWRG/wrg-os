import { test } from "node:test";
import assert from "node:assert/strict";

import { canViewDisiplinAm, FITUR_DISIPLIN_AM } from "./disiplin-am-access";
import { featureCatalog } from "./nav";
import type { SessionUserSrv } from "./admin-guard";

// F178 — rekap disiplin tidak untuk diedarkan ke AM. Grup AM memegang `dashboard`
// (menu induk), jadi tab ini wajib ber-kunci sendiri dan default tertutup.
const perm = (view: boolean) => ({ active: true, view, create: false, edit: false, delete: false });
const user = (o: Partial<SessionUserSrv>): SessionUserSrv =>
  ({ id: "u", email: "u@x", role: "user", rbac: true, groups: [], permissions: {}, ...o }) as SessionUserSrv;
const grup = [{ id: 1, key: "g", name: "Grup" }];

test("pemegang menu induk saja (grup AM) → tertutup", () => {
  assert.equal(canViewDisiplinAm(user({ groups: grup, permissions: { dashboard: perm(true) } })), false);
});

test("grup yang dicentang di Akses Grup → terbuka; dicabut → tertutup", () => {
  assert.equal(canViewDisiplinAm(user({ groups: grup, permissions: { [FITUR_DISIPLIN_AM.key]: perm(true) } })), true);
  assert.equal(canViewDisiplinAm(user({ groups: grup, permissions: { [FITUR_DISIPLIN_AM.key]: perm(false) } })), false);
});

test("admin / superuser → terbuka; tanpa login / tanpa grup → tertutup", () => {
  assert.equal(canViewDisiplinAm(user({ role: "admin" })), true);
  assert.equal(canViewDisiplinAm(user({ superuser: true })), true);
  assert.equal(canViewDisiplinAm(null), false);
  assert.equal(canViewDisiplinAm(user({})), false);
});

test("kunci tersemai ke katalog Akses Grup (Sync Fitur tak menganggapnya zombie)", () => {
  assert.ok(featureCatalog().some((r) => r.key === FITUR_DISIPLIN_AM.key && r.path === "/plan-report"));
});
