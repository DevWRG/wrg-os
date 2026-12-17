import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listDir, readText, search, type Root } from "./konteks.js";
import { toJson, type ReadOnlyDb } from "./sql.js";

const INSTRUCTIONS = `Akses BACA-SAJA ke WRG-OS (PT Wahana Rizki Gemilang): database produksi Postgres
wrg_os_prod dan dokumen konteks (memory tim, handbook, CLAUDE.md, docs).

Sebelum menulis SQL untuk pertanyaan bisnis, baca dulu repo/CLAUDE.md dan konteks/memory/MEMORY.md
(pakai read_file) — di sana ada jebakan data yang membuat angka salah bila diabaikan, mis.:
- sales_plan memakai kolom am_id (bukan user_id); wa_message.sender_jid berisi JID grup.
- Orders/Shipments Accurate hanya mirror ~500 transaksi terbaru.
- Kolom mirror Accurate bisa string kosong, bukan NULL — pakai NULLIF(x,'').
- Nomor minggu WatchPoint = ISO-8601.
- Komite KSO ada di schema kso (kso.rencana_kso, kso.v_antrean, kso.putusan_direksi_catatan, …):
  status usulan = kso.rencana_kso.status; siapa membuka catatan putusan Direksi di dashboard =
  kso.catatan_direksi_log (user_id = public.app_user.id::text, at = waktu); tulis nama tabel lengkap dengan awalan kso.
Pakai search_files untuk mencari istilah di dokumen. Semua query dicatat (audit).
Tidak ada akses tulis: INSERT/UPDATE/DELETE/DDL ditolak database.`;

// schema yang terbaca wrg_readonly (kso sejak migrasi 350); nilai tetap, aman disisipkan ke SQL
const SCHEMAS = ["public", "kso"];
const SCHEMA_SQL = SCHEMAS.map((x) => `'${x}'`).join(",");

type Who = { authInfo?: { extra?: Record<string, unknown> } };
const whoOf = (extra: Who) => String(extra.authInfo?.extra?.email ?? "?");
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

export function buildServer(db: ReadOnlyDb, roots: Root[]): McpServer {
  const server = new McpServer({ name: "wrg-os", version: "0.1.0" }, { instructions: INSTRUCTIONS });
  const ro = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

  server.registerTool(
    "query_sql",
    {
      title: "Jalankan SQL (baca-saja)",
      description:
        "Jalankan SATU query SELECT/WITH/VALUES/TABLE/EXPLAIN/SHOW ke database produksi wrg_os_prod " +
        "(PostgreSQL 16, role wrg_readonly, timeout 60 detik). Hasil JSON {columns, rows, truncated}. " +
        "Agregasi di SQL (GROUP BY/SUM) lebih baik daripada menarik banyak baris.",
      inputSchema: {
        sql: z.string().min(1).describe("Satu statement SQL baca-saja"),
        max_rows: z.number().int().min(1).max(2000).optional().describe("Batas baris (default 200, maks 2000)"),
      },
      annotations: ro,
    },
    async ({ sql, max_rows }, extra) => {
      try {
        const r = await db.query(sql, max_rows ?? 200, whoOf(extra));
        const note = r.truncated ? `\n(dipotong di ${r.rows.length} baris — persempit query atau naikkan max_rows)` : "";
        return text(toJson({ columns: r.columns, row_count: r.rows.length, truncated: r.truncated, rows: r.rows }) + note);
      } catch (e) {
        return fail(`Query gagal: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "list_tables",
    {
      title: "Daftar tabel",
      description: "Daftar tabel/view schema public dan kso (Komite KSO, ditulis kso.<nama>) beserta estimasi jumlah baris dan komentar tabel.",
      inputSchema: { filter: z.string().optional().describe("Saring nama tabel (substring, opsional)") },
      annotations: ro,
    },
    async ({ filter }, extra) => {
      const like = (filter ?? "").replace(/[^A-Za-z0-9_]/g, "");
      const q = `SELECT CASE n.nspname WHEN 'public' THEN c.relname ELSE n.nspname || '.' || c.relname END AS name,
          CASE c.relkind WHEN 'r' THEN 'table' WHEN 'v' THEN 'view' WHEN 'm' THEN 'matview' WHEN 'p' THEN 'table' ELSE c.relkind::text END AS kind,
          GREATEST(c.reltuples, 0)::bigint AS est_rows, obj_description(c.oid, 'pg_class') AS comment
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN (${SCHEMA_SQL}) AND c.relkind IN ('r','v','m','p')
          AND has_table_privilege(c.oid, 'SELECT') ${like ? `AND c.relname ILIKE '%${like}%'` : ""}
        ORDER BY n.nspname <> 'public', n.nspname, c.relname`;
      try {
        const r = await db.query(q, 2000, whoOf(extra));
        return text(toJson(r.rows));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "describe_table",
    {
      title: "Struktur tabel",
      description: "Kolom (nama, tipe, nullable, default, komentar) dari satu tabel/view di schema public atau kso (tulis kso.<nama>).",
      inputSchema: { table: z.string().regex(/^([A-Za-z0-9_]+\.)?[A-Za-z0-9_]+$/).describe("Nama tabel, mis. deal atau kso.rencana_kso") },
      annotations: ro,
    },
    async ({ table: nama }, extra) => {
      const [schema, table] = nama.includes(".") ? nama.split(".") : ["public", nama];
      if (!SCHEMAS.includes(schema)) return fail(`Schema '${schema}' tidak tersedia (hanya ${SCHEMAS.join(", ")}).`);
      const q = `SELECT a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable,
          pg_get_expr(d.adbin, d.adrelid) AS "default", col_description(a.attrelid, a.attnum) AS comment
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = '${schema}' AND c.relname = '${table}' AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`;
      try {
        const r = await db.query(q, 1000, whoOf(extra));
        if (!r.rows.length) return fail(`Tabel '${table}' tidak ada di schema ${schema}.`);
        return text(toJson(r.rows));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "list_files",
    {
      title: "Daftar dokumen konteks",
      description:
        "Daftar isi folder dokumen konteks. Akar: konteks/ (memory tim + handbook) dan repo/ (CLAUDE.md, docs/). " +
        "Kosongkan path untuk melihat akar.",
      inputSchema: { path: z.string().optional().describe("Mis. konteks/memory atau repo/docs") },
      annotations: ro,
    },
    async ({ path }) => {
      try {
        return text(toJson(listDir(roots, path ?? "")));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "read_file",
    {
      title: "Baca dokumen konteks",
      description: "Baca isi satu dokumen (maks 200 KB per panggilan; pakai offset untuk lanjutan).",
      inputSchema: {
        path: z.string().describe("Mis. repo/CLAUDE.md atau konteks/memory/MEMORY.md"),
        offset: z.number().int().min(0).optional().describe("Byte awal (dari field next sebelumnya)"),
      },
      annotations: ro,
    },
    async ({ path, offset }) => {
      try {
        const r = readText(roots, path, offset ?? 0);
        const tail = r.next !== undefined ? `\n\n[… ${r.total} byte total; lanjut dengan offset=${r.next}]` : "";
        return text(r.text + tail);
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "search_files",
    {
      title: "Cari di dokumen konteks",
      description: "Cari teks (tidak peka huruf besar/kecil) di semua dokumen konteks; mengembalikan path + nomor baris.",
      inputSchema: { query: z.string().min(2).describe("Teks yang dicari") },
      annotations: ro,
    },
    async ({ query }) => {
      try {
        const hits = search(roots, query);
        return text(hits.length ? toJson(hits) : "Tidak ditemukan.");
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  return server;
}
