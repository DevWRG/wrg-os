import { appendFileSync } from "node:fs";
import postgres from "postgres";

// Eksekusi SQL baca-saja untuk tool MCP. Lapisan pengaman (dari yang paling kuat):
//  1. Role `wrg_readonly`: hanya GRANT SELECT, app_user di-REVOKE, bukan superuser
//     (lihat migrasi 039 + gerbang SSH ~/bin/wrg-ro-gate — cakupan sama persis).
//  2. Transaksi `BEGIN READ ONLY` + default_transaction_read_only + statement_timeout.
//  3. Satu statement saja: postgres.js tanpa parameter memakai simple protocol yang
//     menerima banyak statement, jadi `;` di tengah ditolak secara leksikal.
//  4. Hasil diambil lewat DECLARE CURSOR + FETCH, jadi baris yang dibaca dibatasi
//     (SELECT * FROM tabel besar tidak memenuhi memori).

/** Buang komentar & literal (string, identifier berkutip, dollar-quote). null = tak terminasi. */
export function stripLiterals(q: string): string | null {
  let out = "";
  let i = 0;
  while (i < q.length) {
    const c = q[i];
    const n = q[i + 1];
    if (c === "-" && n === "-") {
      const e = q.indexOf("\n", i);
      i = e < 0 ? q.length : e;
      continue;
    }
    if (c === "/" && n === "*") {
      let depth = 1;
      i += 2;
      while (i < q.length && depth > 0) {
        if (q[i] === "/" && q[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (q[i] === "*" && q[i + 1] === "/") {
          depth--;
          i += 2;
        } else i++;
      }
      if (depth > 0) return null;
      out += " ";
      continue;
    }
    if (c === "'" || c === '"') {
      // E'..' memakai backslash-escape; string biasa memakai '' (standard_conforming_strings).
      const escBackslash = c === "'" && /[eE]$/.test(out) && !/[A-Za-z0-9_]$/.test(out.slice(0, -1));
      i++;
      let closed = false;
      while (i < q.length) {
        if (escBackslash && q[i] === "\\") {
          i += 2;
          continue;
        }
        if (q[i] === c) {
          if (q[i + 1] === c) {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) return null;
      out += " ";
      continue;
    }
    if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(q.slice(i));
      if (m && !/[A-Za-z0-9_]$/.test(out)) {
        const tag = m[0];
        const end = q.indexOf(tag, i + tag.length);
        if (end < 0) return null;
        i = end + tag.length;
        out += " ";
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

export type Prepared = { ok: true; sql: string; cursor: boolean } | { ok: false; error: string };

/** Validasi & normalisasi query masukan. */
export function prepareQuery(raw: string): Prepared {
  const q = raw.trim().replace(/;\s*$/, "").trim();
  if (!q) return { ok: false, error: "Query kosong." };
  const bare = stripLiterals(q);
  if (bare === null) return { ok: false, error: "Query tidak lengkap (string/komentar tidak ditutup)." };
  if (bare.includes(";")) return { ok: false, error: "Hanya satu statement per panggilan (hapus ';' di tengah)." };
  const first = (/^\s*\(?\s*([A-Za-z]+)/.exec(bare)?.[1] ?? "").toLowerCase();
  if (["select", "with", "values", "table"].includes(first)) return { ok: true, sql: q, cursor: true };
  if (["explain", "show"].includes(first)) return { ok: true, sql: q, cursor: false };
  return { ok: false, error: "Hanya SELECT / WITH / VALUES / TABLE / EXPLAIN / SHOW yang diizinkan (akses baca-saja)." };
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
}

export class ReadOnlyDb {
  private readonly sql: postgres.Sql;

  constructor(
    url: string,
    private readonly auditLog: string,
  ) {
    this.sql = postgres(url, {
      max: 3,
      idle_timeout: 60,
      connect_timeout: 10,
      prepare: false,
      connection: {
        default_transaction_read_only: true,
        statement_timeout: 60_000,
        idle_in_transaction_session_timeout: 90_000,
        application_name: "wrg-mcp",
      },
      types: {
        bigint: postgres.BigInt,
        // date/timestamp/timestamptz dikembalikan sebagai teks Postgres apa adanya —
        // konversi ke Date JS menggeser tanggal WIB ke UTC (mis. 2026-12-14 jadi 13 Des 17:00Z).
        rawDate: { to: 1082, from: [1082, 1114, 1184], serialize: (x: unknown) => String(x), parse: (x: string) => x },
      },
    });
  }

  async query(raw: string, maxRows: number, who: string): Promise<QueryResult> {
    const p = prepareQuery(raw);
    this.audit(who, raw, p.ok ? "" : ` [DITOLAK: ${p.error}]`);
    if (!p.ok) throw new Error(p.error);
    return this.sql.begin("read only", async (tx) => {
      // set_config(..., false) dari query sebelumnya bisa menempel di koneksi pool —
      // pasang ulang batas waktu di tiap transaksi.
      await tx.unsafe("SET LOCAL statement_timeout = '60s'");
      let r: postgres.RowList<postgres.Row[]>;
      if (p.cursor) {
        await tx.unsafe(`DECLARE mcp_c NO SCROLL CURSOR FOR ${p.sql}`);
        r = await tx.unsafe(`FETCH FORWARD ${maxRows + 1} FROM mcp_c`);
      } else {
        r = await tx.unsafe(p.sql);
      }
      const rows = [...r] as Record<string, unknown>[];
      const truncated = rows.length > maxRows;
      return {
        columns: (r.columns ?? []).map((c) => c.name),
        rows: truncated ? rows.slice(0, maxRows) : rows,
        truncated,
      };
    }) as Promise<QueryResult>;
  }

  private audit(who: string, q: string, note: string): void {
    const ts = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" });
    const flat = q.replace(/[\n\t]+/g, " ").slice(0, 500);
    try {
      appendFileSync(this.auditLog, `${ts}\t[mcp ${who}] ${flat}${note}\n`);
    } catch (e) {
      console.error("[mcp] gagal menulis audit log:", (e as Error).message);
    }
  }

  end(): Promise<void> {
    return this.sql.end({ timeout: 5 });
  }
}

/** JSON aman untuk BigInt/Date/Buffer. */
export function toJson(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => {
    if (typeof x === "bigint") return x.toString();
    if (x instanceof Uint8Array) return `<bytea ${x.length} byte>`;
    return x;
  });
}
