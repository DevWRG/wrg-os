import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareQuery, stripLiterals } from "./sql.js";
import { listDir, makeRoots, readText, resolveVirtual, search } from "./konteks.js";
import { sign, verify } from "./token.js";
import { parseEmails } from "./config.js";

test("prepareQuery: hanya baca, satu statement", () => {
  const ok = ["SELECT 1", "select * from deal;", "WITH x AS (SELECT 1) SELECT * FROM x", "(select 1)", "VALUES (1)", "table deal"];
  for (const q of ok) assert.equal(prepareQuery(q).ok, true, q);
  assert.deepEqual(prepareQuery("explain select 1"), { ok: true, sql: "explain select 1", cursor: false });

  const bad = [
    "DELETE FROM deal",
    "update deal set x=1",
    "insert into deal values (1)",
    "create table x(a int)",
    "drop table deal",
    "truncate deal",
    "grant select on deal to public",
    "set default_transaction_read_only = off",
    "select 1; delete from deal",
    "select 1; commit; create temp table x(a int)",
    "copy deal to '/tmp/x'",
    "",
    "select 'tak ditutup",
    "select 1 /* komentar terbuka",
  ];
  for (const q of bad) assert.equal(prepareQuery(q).ok, false, q);
});

test("stripLiterals: titik koma di dalam literal/komentar tidak dianggap pemisah", () => {
  for (const q of [
    "select ';' as a",
    "select 'it''s; fine'",
    `select ";" from deal`,
    "select $$a;b$$",
    "select $t$a;b$t$",
    "select E'\\'; x'",
    "select 1 -- ; komentar\n",
    "select 1 /* ; /* nested */ ; */",
  ]) {
    assert.equal(prepareQuery(q).ok, true, q);
  }
  assert.equal(stripLiterals("select 'a'"), "select  ");
  // E-string: backslash-quote tidak menutup string → titik koma sesudahnya tetap di dalam
  assert.equal(prepareQuery("select E'a\\'; delete from deal'").ok, true);
  assert.equal(prepareQuery("select E'a\\\\'; delete from deal").ok, false);
});

test("konteks: path dibatasi akar, anti .. & symlink & rahasia", () => {
  const base = mkdtempSync(join(tmpdir(), "mcp-konteks-"));
  const k = join(base, "konteks");
  const repo = join(base, "repo");
  mkdirSync(join(k, "memory"), { recursive: true });
  mkdirSync(join(repo, "docs"), { recursive: true });
  mkdirSync(join(repo, "apps"), { recursive: true });
  writeFileSync(join(k, "memory", "MEMORY.md"), "# indeks\nAR aging di sini\n");
  writeFileSync(join(repo, "CLAUDE.md"), "panduan");
  writeFileSync(join(repo, ".env.prod"), "SECRET=1");
  writeFileSync(join(repo, "apps", "x.ts"), "kode");
  writeFileSync(join(repo, "docs", "a.md"), "doc");
  writeFileSync(join(base, "luar.txt"), "rahasia luar");
  symlinkSync(join(base, "luar.txt"), join(k, "memory", "tautan.md"));
  const roots = makeRoots(k, repo);

  assert.equal(readText(roots, "repo/CLAUDE.md").text, "panduan");
  assert.equal(readText(roots, "konteks/memory/MEMORY.md").text.startsWith("# indeks"), true);
  assert.throws(() => readText(roots, "repo/.env.prod"));
  assert.throws(() => readText(roots, "repo/apps/x.ts"));
  assert.throws(() => readText(roots, "konteks/../luar.txt"));
  assert.throws(() => readText(roots, "konteks/memory/tautan.md"));
  assert.throws(() => resolveVirtual(roots, "/etc/passwd"));

  assert.deepEqual(
    listDir(roots, "repo").map((e) => e.path),
    ["repo/CLAUDE.md", "repo/docs/"],
  );
  assert.equal(listDir(roots, "").length, 2);
  const hits = search(roots, "ar aging");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, "konteks/memory/MEMORY.md");
});

test("token: tanda tangan, kedaluwarsa, salah kunci", () => {
  const s = "x".repeat(40);
  const t = sign({ k: "access", email: "a@b" }, s, 60);
  assert.equal(verify(t, s)?.email, "a@b");
  assert.equal(verify(t, "y".repeat(40)), null);
  assert.equal(verify(sign({ k: "access" }, s, -1), s), null);
  const [h, , sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ k: "access", email: "evil", exp: 9e9 })).toString("base64url");
  assert.equal(verify(`${h}.${forged}.${sig}`, s), null);
});

test("parseEmails: lowercase, trim, kosong = tak ada", () => {
  assert.deepEqual([...parseEmails(" A@x.com, b@y.com ,")], ["a@x.com", "b@y.com"]);
  assert.equal(parseEmails(undefined).size, 0);
});

test("decodeBasic: client_secret_basic (RFC 6749 §2.3.1)", async () => {
  const { decodeBasic } = await import("./httpmw.js");
  const h = "Basic " + Buffer.from("abc:s%3Acret").toString("base64");
  assert.deepEqual(decodeBasic(h), { id: "abc", secret: "s:cret" });
  assert.equal(decodeBasic("Bearer xyz"), null);
  assert.equal(decodeBasic(undefined), null);
  assert.equal(decodeBasic("Basic " + Buffer.from("tanpa-titik-dua").toString("base64")), null);
});

test("loginCsp: form-action mengizinkan origin redirect_uri (redirect sesudah submit)", async () => {
  const { loginCsp } = await import("./oauth.js");
  assert.match(loginCsp("https://claude.ai/api/mcp/auth_callback?x=1"), /form-action 'self' https:\/\/claude\.ai$/);
  assert.match(loginCsp(undefined), /form-action 'self'$/);
  assert.match(loginCsp("bukan url"), /form-action 'self'$/);
  assert.match(loginCsp("javascript:alert(1)"), /form-action 'self'$/);
  assert.match(loginCsp("http://localhost:6274/cb"), /form-action 'self' http:\/\/localhost:6274$/);
});
