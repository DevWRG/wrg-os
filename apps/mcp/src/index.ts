import express from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./config.js";
import { makeRoots } from "./konteks.js";
import { WrgOAuthProvider, apiCredentialChecker } from "./oauth.js";
import { ReadOnlyDb } from "./sql.js";
import { buildServer } from "./tools.js";
import { accessLog, basicClientAuth } from "./httpmw.js";

// WRG-OS MCP — akses baca (DB + dokumen konteks) untuk connector Claude.
// Publik lewat Cloudflare Tunnel: https://mcp.wahanalifeline.co.id → 127.0.0.1:8787.

const cfg = loadConfig();
const publicHost = new URL(cfg.publicUrl).host;
const mcpUrl = new URL("/mcp", cfg.publicUrl);

const app = createMcpExpressApp({
  host: cfg.host,
  allowedHosts: [publicHost, `127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`, "127.0.0.1", "localhost"],
});
// cloudflared berjalan di mesin yang sama → percayai X-Forwarded-For dari loopback saja.
app.set("trust proxy", "loopback");
app.disable("x-powered-by");

const provider = new WrgOAuthProvider(cfg, apiCredentialChecker(cfg.authApiUrl));
const db = new ReadOnlyDb(cfg.databaseUrl, cfg.auditLog);
const roots = makeRoots(cfg.konteksDir, cfg.repoDir);

app.use(accessLog);
app.use(["/token", "/revoke"], basicClientAuth);
app.use(
  mcpAuthRouter({
    provider,
    issuerUrl: new URL(cfg.publicUrl),
    resourceServerUrl: mcpUrl,
    resourceName: "WRG-OS (baca-saja)",
  }),
);
app.post("/login", express.urlencoded({ extended: false, limit: "10kb" }), provider.login);

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, allowlist: cfg.allowedEmails.size });
});

const bearer = requireBearerAuth({
  verifier: provider,
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
});

// Stateless: server + transport baru per request (tanpa session id).
app.post("/mcp", bearer, async (req, res) => {
  const server = buildServer(db, roots);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error("[mcp] error:", (e as Error).message);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  }
});
const notAllowed = (_req: express.Request, res: express.Response) => {
  res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
};
app.get("/mcp", bearer, notAllowed);
app.delete("/mcp", bearer, notAllowed);

const srv = app.listen(cfg.port, cfg.host, () => {
  console.log(`[mcp] listen ${cfg.host}:${cfg.port} → ${mcpUrl.href} (allowlist ${cfg.allowedEmails.size} email)`);
  if (cfg.allowedEmails.size === 0) console.warn("[mcp] MCP_ALLOWED_EMAILS kosong — tidak ada yang bisa login.");
});

const stop = () => {
  srv.close();
  void db.end().finally(() => process.exit(0));
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
