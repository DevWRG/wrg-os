import type { Request, Response } from "express";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { Config } from "./config.js";
import { JsonStore } from "./store.js";
import { randomToken, sha256, sign, verify } from "./token.js";

// Server otorisasi OAuth 2.1 mini untuk connector Claude.
//
// Alur: claude.ai mendaftar sebagai client (DCR) → membuka /authorize → kita
// tampilkan form login → kredensial dicek ke API wrg-os (POST /auth/login,
// akun dashboard yang sama) → email harus ada di MCP_ALLOWED_EMAILS → kode
// otorisasi → token akses (1 jam) + refresh token (30 hari, bisa dicabut).
//
// Identitas Claude (akun pribadi/organisasi mana pun) tidak dipercaya sama
// sekali; satu-satunya gerbang adalah login wrg-os + allowlist.

const ACCESS_TTL = 60 * 60;
const REFRESH_TTL = 30 * 24 * 60 * 60;
const CODE_TTL = 5 * 60;
const TICKET_TTL = 10 * 60;

interface Identity {
  email: string;
  name: string;
  userId: string;
}

interface CodeEntry extends Identity {
  clientId: string;
  challenge: string;
  redirectUri: string;
  scopes: string[];
  resource?: string;
  exp: number;
}

interface RefreshEntry extends Identity {
  clientId: string;
  scopes: string[];
  resource?: string;
  exp: number;
}

/** Hasil cek kredensial ke API. Dipisah supaya bisa diuji tanpa jaringan. */
export type CredentialChecker = (identifier: string, password: string) => Promise<Identity | null>;

export function apiCredentialChecker(authApiUrl: string): CredentialChecker {
  return async (identifier, password) => {
    const r = await fetch(`${authApiUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { user?: { id?: unknown; email?: unknown; name?: unknown } };
    const u = j.user;
    if (!u || typeof u.email !== "string") return null;
    return { email: u.email.toLowerCase(), name: String(u.name ?? u.email), userId: String(u.id ?? "") };
  };
}

/** Pembatas percobaan login gagal: maks 5 per 15 menit per kunci (IP / identifier). */
export class FailLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly max = 5,
    private readonly windowMs = 15 * 60 * 1000,
  ) {}
  blocked(key: string): boolean {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    return list.length >= this.max;
  }
  fail(key: string): void {
    const list = this.hits.get(key) ?? [];
    list.push(Date.now());
    this.hits.set(key, list);
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * CSP halaman login. `form-action` juga berlaku untuk REDIRECT sesudah form
 * di-submit (Chrome menegakkannya): dengan 'self' saja, 302 ke
 * https://claude.ai/api/mcp/auth_callback diblok browser — login "sukses" tapi
 * kode tak pernah sampai ke Claude, dan pengguna tertahan di halaman login
 * (insiden 14 Des 2026: 11× login OK, nol POST /token). Origin redirect_uri
 * berasal dari client terdaftar yang sudah divalidasi SDK / dari tiket bertanda tangan.
 */
export function loginCsp(redirectUri?: string): string {
  let target = "";
  try {
    if (redirectUri) {
      const u = new URL(redirectUri);
      if (u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1") target = ` ${u.origin}`;
    }
  } catch {
    /* redirect_uri tak valid → hanya 'self' */
  }
  return `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${target}`;
}

function loginPage(ticket: string, clientName: string, error?: string): string {
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Masuk — WRG-OS MCP</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;background:#f4f5f7;margin:0;display:grid;place-items:center;min-height:100vh;color:#1f2328}
form{background:#fff;padding:28px;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.08);width:min(360px,90vw)}
h1{font-size:18px;margin:0 0 4px}p{font-size:13px;color:#57606a;margin:0 0 18px}
label{font-size:13px;display:block;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #d0d7de;border-radius:8px;font-size:14px}
button{margin-top:18px;width:100%;padding:10px;border:0;border-radius:8px;background:#0b5cad;color:#fff;font-size:14px;cursor:pointer}
.err{background:#ffebe9;color:#a40e26;padding:8px 10px;border-radius:8px;font-size:13px;margin-bottom:8px}
</style></head><body>
<form method="post" action="/login">
<h1>WRG-OS — akses baca</h1>
<p>${esc(clientName)} meminta akses baca data WRG-OS. Masuk dengan akun dashboard WRG-OS Anda.</p>
${error ? `<div class="err">${esc(error)}</div>` : ""}
<input type="hidden" name="ticket" value="${esc(ticket)}">
<label for="u">Email / username</label><input id="u" name="identifier" autocomplete="username" required>
<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Masuk &amp; izinkan</button>
</form></body></html>`;
}

export class WrgOAuthProvider implements OAuthServerProvider {
  private readonly clients: JsonStore<OAuthClientInformationFull>;
  private readonly refresh: JsonStore<RefreshEntry>;
  private readonly codes = new Map<string, CodeEntry>();
  private readonly limiter = new FailLimiter();

  constructor(
    private readonly cfg: Config,
    private readonly checkCredentials: CredentialChecker,
  ) {
    this.clients = new JsonStore(cfg.stateDir, "clients");
    this.refresh = new JsonStore(cfg.stateDir, "refresh");
    const now = Math.floor(Date.now() / 1000);
    this.refresh.prune((r) => r.exp > now);
  }

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: (id) => this.clients.get(id),
      registerClient: (c) => {
        const full: OAuthClientInformationFull = {
          ...c,
          client_id: randomToken(16),
          client_id_issued_at: Math.floor(Date.now() / 1000),
        };
        this.clients.set(full.client_id, full);
        return full;
      },
    };
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const ticket = sign(
      {
        k: "ticket",
        cid: client.client_id,
        ru: params.redirectUri,
        cc: params.codeChallenge,
        st: params.state ?? null,
        sc: params.scopes ?? [],
        rs: params.resource?.href ?? null,
      },
      this.cfg.tokenSecret,
      TICKET_TTL,
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", loginCsp(params.redirectUri));
    res.type("html").send(loginPage(ticket, client.client_name ?? "Claude"));
  }

  /** Handler POST /login (form urlencoded). */
  login = async (req: Request, res: Response): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ticketRaw = String(body.ticket ?? "");
    const identifier = String(body.identifier ?? "").trim();
    const password = String(body.password ?? "");
    const t = verify(ticketRaw, this.cfg.tokenSecret);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", loginCsp(t?.k === "ticket" ? String(t.ru) : undefined));
    if (!t || t.k !== "ticket") {
      res.status(400).type("html").send("<p>Sesi login kedaluwarsa. Ulangi Connect dari Claude.</p>");
      return;
    }
    const client = this.clients.get(String(t.cid));
    if (!client) {
      res.status(400).type("html").send("<p>Client tidak dikenal. Ulangi Connect dari Claude.</p>");
      return;
    }
    const clientName = client.client_name ?? "Claude";
    const ip = String(req.headers["cf-connecting-ip"] ?? req.ip ?? "?");
    const idKey = `id:${identifier.toLowerCase()}`;
    if (this.limiter.blocked(`ip:${ip}`) || this.limiter.blocked(idKey)) {
      res.status(429).type("html").send(loginPage(ticketRaw, clientName, "Terlalu banyak percobaan. Coba lagi 15 menit lagi."));
      return;
    }
    let who: Identity | null = null;
    try {
      who = identifier && password ? await this.checkCredentials(identifier, password) : null;
    } catch {
      res.status(503).type("html").send(loginPage(ticketRaw, clientName, "Server login WRG-OS tidak bisa dihubungi."));
      return;
    }
    if (!who) {
      this.limiter.fail(`ip:${ip}`);
      this.limiter.fail(idKey);
      res.status(401).type("html").send(loginPage(ticketRaw, clientName, "Email/username atau password salah."));
      return;
    }
    if (!this.cfg.allowedEmails.has(who.email)) {
      console.warn(`[mcp] login ditolak (bukan allowlist): ${who.email}`);
      res.status(403).type("html").send(loginPage(ticketRaw, clientName, "Akun ini belum diberi akses MCP."));
      return;
    }
    const code = randomToken();
    this.codes.set(code, {
      ...who,
      clientId: client.client_id,
      challenge: String(t.cc),
      redirectUri: String(t.ru),
      scopes: Array.isArray(t.sc) ? (t.sc as string[]) : [],
      resource: t.rs ? String(t.rs) : undefined,
      exp: Math.floor(Date.now() / 1000) + CODE_TTL,
    });
    console.log(`[mcp] login OK: ${who.email} (client ${clientName})`);
    const target = new URL(String(t.ru));
    target.searchParams.set("code", code);
    if (t.st) target.searchParams.set("state", String(t.st));
    res.redirect(302, target.href);
  };

  private takeCode(client: OAuthClientInformationFull, code: string, consume: boolean): CodeEntry {
    const e = this.codes.get(code);
    if (!e || e.clientId !== client.client_id || e.exp < Math.floor(Date.now() / 1000)) {
      this.codes.delete(code);
      throw new InvalidGrantError("Kode otorisasi tidak valid atau kedaluwarsa");
    }
    if (consume) this.codes.delete(code);
    return e;
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    return this.takeCode(client, code, false).challenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _verifier?: string,
    redirectUri?: string,
  ): Promise<OAuthTokens> {
    const e = this.takeCode(client, code, true);
    if (redirectUri && redirectUri !== e.redirectUri) throw new InvalidGrantError("redirect_uri tidak cocok");
    return this.issue(e, client.client_id, e.scopes, e.resource);
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string): Promise<OAuthTokens> {
    const key = sha256(refreshToken);
    const e = this.refresh.get(key);
    if (!e || e.clientId !== client.client_id || e.exp < Math.floor(Date.now() / 1000)) {
      throw new InvalidGrantError("Refresh token tidak valid");
    }
    // Rotasi: token lama hangus. Allowlist dicek ulang supaya pencabutan akses
    // (hapus email dari MCP_ALLOWED_EMAILS + restart) berlaku ≤1 jam.
    this.refresh.delete(key);
    if (!this.cfg.allowedEmails.has(e.email)) throw new InvalidGrantError("Akses MCP sudah dicabut");
    return this.issue(e, client.client_id, e.scopes, e.resource);
  }

  private issue(who: Identity, clientId: string, scopes: string[], resource?: string): OAuthTokens {
    const access = sign(
      { k: "access", sub: who.userId, email: who.email, name: who.name, cid: clientId, sc: scopes, rs: resource ?? null },
      this.cfg.tokenSecret,
      ACCESS_TTL,
    );
    const refreshToken = randomToken();
    this.refresh.set(sha256(refreshToken), {
      email: who.email,
      name: who.name,
      userId: who.userId,
      clientId,
      scopes,
      resource,
      exp: Math.floor(Date.now() / 1000) + REFRESH_TTL,
    });
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: ACCESS_TTL,
      refresh_token: refreshToken,
      scope: scopes.join(" ") || undefined,
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const p = verify(token, this.cfg.tokenSecret);
    if (!p || p.k !== "access") throw new InvalidTokenError("Token tidak valid");
    const email = String(p.email ?? "");
    if (!this.cfg.allowedEmails.has(email)) throw new InvalidTokenError("Akses MCP sudah dicabut");
    return {
      token,
      clientId: String(p.cid),
      scopes: Array.isArray(p.sc) ? (p.sc as string[]) : [],
      expiresAt: Number(p.exp),
      resource: p.rs ? new URL(String(p.rs)) : undefined,
      extra: { email, name: String(p.name ?? email) },
    };
  }

  async revokeToken(_client: OAuthClientInformationFull, req: OAuthTokenRevocationRequest): Promise<void> {
    this.refresh.delete(sha256(req.token));
  }
}
