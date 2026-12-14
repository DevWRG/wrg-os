import express, { type NextFunction, type Request, type Response } from "express";

// Middleware HTTP kecil di depan router OAuth SDK.

/**
 * Dukung `client_secret_basic` (RFC 6749 §2.3.1) di /token dan /revoke.
 *
 * Handler SDK hanya membaca client_id/client_secret dari BODY. Klien yang mengirim
 * secret lewat header `Authorization: Basic …` lalu ditolak 401 invalid_client
 * ("Client secret is required") — login sukses tapi token tak pernah terbit,
 * dan Claude mengulang Connect terus. Di sini kredensial Basic dipindah ke body.
 */
export function decodeBasic(header: string | undefined): { id: string; secret: string } | null {
  if (!header || !/^Basic\s+/i.test(header)) return null;
  let raw: string;
  try {
    raw = Buffer.from(header.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
  } catch {
    return null;
  }
  const i = raw.indexOf(":");
  if (i < 0) return null;
  // RFC 6749 §2.3.1: id & secret di-form-urlencode sebelum di-base64.
  const dec = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, " "));
    } catch {
      return s;
    }
  };
  return { id: dec(raw.slice(0, i)), secret: dec(raw.slice(i + 1)) };
}

const parseForm = express.urlencoded({ extended: false, limit: "100kb" });
const parseJson = express.json({ limit: "100kb" });

export function basicClientAuth(req: Request, res: Response, next: NextFunction): void {
  const creds = decodeBasic(req.headers.authorization);
  if (req.method !== "POST" || !creds) {
    next();
    return;
  }
  parseForm(req, res, (e1?: unknown) => {
    if (e1) return next(e1);
    parseJson(req, res, (e2?: unknown) => {
      if (e2) return next(e2);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.client_id !== undefined && body.client_id !== creds.id) {
        res.status(401).json({ error: "invalid_client", error_description: "client_id body ≠ header Basic" });
        return;
      }
      body.client_id = creds.id;
      if (body.client_secret === undefined) body.client_secret = creds.secret;
      req.body = body;
      next();
    });
  });
}

const LOGGED = /^\/(register|authorize|token|revoke|login|mcp)(\/|$)|^\/\.well-known\//;

/** Access log satu baris per request penting. Tanpa token/secret/body. */
export function accessLog(req: Request, res: Response, next: NextFunction): void {
  if (!LOGGED.test(req.path)) {
    next();
    return;
  }
  const t0 = Date.now();
  const path = req.path; // ambil sekarang — router SDK mengubah req.path sebelum 'finish'
  let oauthError: string | undefined;
  const json = res.json.bind(res);
  res.json = (b: unknown) => {
    if (b && typeof b === "object" && "error" in b) {
      const e = (b as { error: unknown; error_description?: unknown }).error;
      const d = (b as { error_description?: unknown }).error_description;
      oauthError = typeof e === "string" ? `${e}${d ? `: ${String(d)}` : ""}` : "jsonrpc-error";
    }
    return json(b);
  };
  res.on("finish", () => {
    const authz = req.headers.authorization;
    const scheme = authz ? authz.split(/\s+/)[0] : "-";
    const ray = req.headers["cf-ray"] ?? "-";
    const line = `[http] ${req.method} ${path} ${res.statusCode} ${Date.now() - t0}ms auth=${scheme} ray=${String(ray)}${oauthError ? ` err="${oauthError}"` : ""}`;
    (res.statusCode >= 400 ? console.warn : console.log)(line);
  });
  next();
}
