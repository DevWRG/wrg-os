# MCP baca-saja WRG-OS (connector Claude)

Server `apps/mcp` memberi akses **baca saja** ke WRG-OS dari Claude (claude.ai web,
desktop, HP) — termasuk akun Claude pribadi di luar organisasi. Cakupannya sama
dengan gerbang SSH `~/bin/wrg-ro-gate` (`sql` + `konteks`), hanya pintunya beda.

```
claude.ai ──HTTPS──► Cloudflare ──tunnel wrg-os──► 127.0.0.1:8787 (pm2 wrg-prod-mcp)
                                                    ├─ login: POST 127.0.0.1:4100/auth/login
                                                    ├─ DB   : role wrg_readonly @ wrg_os_prod
                                                    └─ file : ~/wrg-konteks, repo CLAUDE.md + docs/
```

## Tool

| Tool | Isi |
|---|---|
| `query_sql` | Satu SELECT/WITH/VALUES/TABLE/EXPLAIN/SHOW, maks 2000 baris, timeout 60 dtk |
| `list_tables`, `describe_table` | Skema `public` + `kso` (Komite KSO, sejak migrasi 350; nama ditulis `kso.<tabel>`) |
| `list_files`, `read_file`, `search_files` | `konteks/…` (memory + handbook) dan `repo/CLAUDE.md`, `repo/docs/…` |

Tidak ada tool tulis. Lapisan baca-saja, dari yang paling kuat:
1. Role `wrg_readonly` — hanya GRANT SELECT, `app_user` di-REVOKE, bukan superuser.
2. Tiap query di `BEGIN READ ONLY` + `SET LOCAL statement_timeout` (dipasang ulang tiap
   transaksi, jadi `set_config()` dari query sebelumnya tak menempel).
3. Validasi leksikal: hanya satu statement, hanya kata kunci baca.
4. Hasil lewat `DECLARE CURSOR` + `FETCH` — tabel besar tidak ditarik utuh.

File: realpath wajib di dalam akar (anti `..`/symlink); `.env*`, `.git`, `*secret*`,
`*token*`, `*credential*`, `*.pem`, `*.key` ditolak.

Semua query dicatat ke `~/DevWRG/ops/direktur-ro.log` (`[mcp <email>] …`), log yang sama
dengan gerbang SSH.

## Login & izin

OAuth 2.1 (DCR + PKCE) dilayani server ini sendiri. Halaman login meminta **akun
dashboard WRG-OS** (diverifikasi ke `/auth/login` API); email `app_user`-nya wajib ada di
`MCP_ALLOWED_EMAILS`. Identitas akun Claude tidak dipakai sama sekali.

- Access token 1 jam, refresh token 30 hari (dirotasi, disimpan sebagai hash di
  `~/.wrg-mcp/refresh.json`). Client terdaftar di `~/.wrg-mcp/clients.json`.
- Login gagal: maks 5 per 15 menit per IP dan per identifier.
- **Cabut akses**: hapus email dari `MCP_ALLOWED_EMAILS` → restart `wrg-prod-mcp`.
  Token akses langsung ditolak (allowlist dicek di setiap request).

## Pasang (sekali)

1. `.env.prod`: isi `MCP_TOKEN_SECRET` (`openssl rand -hex 32`) dan `MCP_ALLOWED_EMAILS`.
2. Ingress tunnel `mcp.wahanalifeline.co.id → http://localhost:8787` (sudah, 14 Des 2026).
3. Cloudflare dashboard → Security: rule **Skip** (bot fight / managed challenge) untuk
   hostname `mcp.wahanalifeline.co.id`. Tanpa ini connector claude.ai kena 403
   `cf-mitigated: challenge`.
4. Setelah merge ke main + deploy: `pm2 start ecosystem.config.cjs --only wrg-prod-mcp`
   lalu `pm2 save`. Deploy berikutnya ikut build + restart otomatis.
5. Cek: `curl -s http://127.0.0.1:8787/healthz` → `{"ok":true,"allowlist":N}`.

## Pakai (sisi pengguna)

claude.ai → Settings → Connectors → **Add custom connector** → URL
`https://mcp.wahanalifeline.co.id/mcp` → Connect → login akun dashboard WRG-OS.
Sarankan pengguna mematikan "Help improve Claude" (Settings → Privacy): hasil query
tersimpan di riwayat chat akun Claude-nya.
