import { homedir } from "node:os";
import { join } from "node:path";

// Semua konfigurasi dari env (pm2 menyuntik dari .env.prod). Tak ada rahasia di repo.
export interface Config {
  port: number;
  host: string;
  /** URL publik (tanpa slash akhir), mis. https://mcp.wahanalifeline.co.id */
  publicUrl: string;
  /** Kunci HMAC token akses — wajib ≥32 karakter. */
  tokenSecret: string;
  /** API wrg-os untuk verifikasi login (POST /auth/login). */
  authApiUrl: string;
  /** Email app_user yang boleh login. Kosong = tak ada yang boleh (fail closed). */
  allowedEmails: Set<string>;
  /** Koneksi DB baca-saja (role wrg_readonly). */
  databaseUrl: string;
  /** Folder status (client OAuth terdaftar, refresh token). */
  stateDir: string;
  /** Akar konteks yang boleh dibaca. */
  konteksDir: string;
  repoDir: string;
  /** Log audit query (sama dengan gerbang SSH wrg-ro-gate). */
  auditLog: string;
}

export function parseEmails(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const home = homedir();
  const tokenSecret = env.MCP_TOKEN_SECRET ?? "";
  if (tokenSecret.length < 32) {
    throw new Error("MCP_TOKEN_SECRET wajib di-set (≥32 karakter).");
  }
  return {
    port: Number(env.MCP_PORT ?? 8787),
    host: env.MCP_HOST ?? "127.0.0.1",
    publicUrl: (env.MCP_PUBLIC_URL ?? "https://mcp.wahanalifeline.co.id").replace(/\/+$/, ""),
    tokenSecret,
    authApiUrl: (env.MCP_AUTH_API_URL ?? "http://127.0.0.1:4100").replace(/\/+$/, ""),
    allowedEmails: parseEmails(env.MCP_ALLOWED_EMAILS),
    databaseUrl: env.MCP_DATABASE_URL ?? "postgres://wrg_readonly@127.0.0.1:5432/wrg_os_prod",
    stateDir: env.MCP_STATE_DIR ?? join(home, ".wrg-mcp"),
    konteksDir: env.MCP_KONTEKS_DIR ?? join(home, "wrg-konteks"),
    repoDir: env.MCP_REPO_DIR ?? join(home, "DevWRG", "wrg-os"),
    auditLog: env.MCP_AUDIT_LOG ?? join(home, "DevWRG", "ops", "direktur-ro.log"),
  };
}
