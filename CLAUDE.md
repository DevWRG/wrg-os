# wrg-os — Panduan Proyek (CLAUDE.md)

Monorepo pnpm (pnpm@11.5.2, Node) yang mereplikasi & menggantikan stack legacy
wrg-crm / wrg-monitor (Python, ports 8090/8091/8092). Bahasa kerja: Indonesia, gaya
ringkas. Jangan sentuh proses legacy 8090/8091/8092.

## Arsitektur

```
apps/
  api/      Hono + TypeScript. Build: tsc → dist/index.js. Semua endpoint /report, /visits,
            /wa, /auth, admin. Scheduler cron in-process (apps/api/src/scheduler.ts).
  web/      Next.js (App Router). Dashboard. BFF proxy di src/app/api/* (gateway.ts inject
            x-service-token → api, bypass JWT). Auth gate via middleware + admin-guard.ts.
services/
  ai/       Python FastAPI (uvicorn, .venv). OpenRouter via openrouter.py. Model per-task
            via env (REKAP_MODEL_PRIMARY, EXEC_MODEL_PRIMARY, default haiku→deepseek-v3.2).
            chat_or_fallback menelan error secara senyap.
packages/   config, types, ui (shared).
infra/postgres/init/*.sql  Migrasi berurut (0xx_*.sql). Applied manual ke dev + prod.
legacy/     Referensi Python lama — JANGAN dijalankan.
docs/       CUTOVER.md.
```

**Data (Postgres `wrg_os_prod`, akses Tailscale):**
- `public.sales_plan` — kolom AM-key = **`am_id`** (TEXT, = legacy user_id::text). BUKAN `user_id`
  (info_schema tanpa filter schema memunculkan kolom duplikat dari schema lain — jebakan).
  Punya `visit_lat`/`visit_lon` (geo), `reported`, `is_late_plan`, `activity_id`, `seq`.
- `master_user` — roster 63 karyawan (`am_id`, `nama`, `panggilan`, `role`, `cabang`).
- `app_user` — login dashboard (email/password_hash scrypt/role/title/active/wa_number/
  force_change). Terpisah dari `master_user`. JWT HS256 (apps/api/src/auth.ts signJwt/verifyJwt).
  Cookie sesi web: `wrg_session`.
- `wa_message` — `sender_jid` = group_jid (jebakan). `message_type` **text** (dilebarkan
  dari varchar(20) di migrasi 038 — MIME openclaw panjang bikin INSERT gagal 22001),
  `body`. Backfill WAJIB set `processed_at` atau disapu `processUnprocessed`.
- `activity_log` — hasil/next_action kunjungan. `monitor_digest` — kind ∈ rekap|resume|daily|weekly|briefing, `waktu` varchar(8) (jangan overflow).
- **Klasifikasi produk** (migrasi 072, menu `/klasifikasi-produk`): `product_kategori` / `product_line` /
  `product_class` / `product_sub_class` + `product_code` (kode `KK.PP.CC.SSS.NNNN`) + `product_code_review`.
  Nomor id **berulang per induk** (product line & class per kategori, sub class per CLASS) → semua kunci
  komposit, resolusi WAJIB hirarkis. Jebakan: generator di spreadsheet sumber pakai VLOOKUP nama saja
  (nama Class/Sub Class kembar ambil id kategori lain), sub class 2 digit di satu sheet & 3 digit di sheet
  lain, dan nomor urut per-sheet — jangan direplikasi. Kode lama disimpan di `kode_legacy`/`kode_2025`;
  kode yang sudah terbit tidak pernah diubah (menempel di Accurate). Isi lewat
  `scripts/db/import_product_classification.py` (data tidak di repo).

## Accurate mirror + menu OPERATIONS & dashboards

Mirror Accurate Online (read-only puller di `apps/api/src/repo/accurateSync.ts`, auth Bearer + X-Api-Timestamp WIB + X-Api-Signature HMAC). Tabel `accurate_customer/_item/_branch/_vendor/_invoice/_invoice_item/_sales_order/_delivery_order` + `ar_aging_mv`.

| Menu / fitur | Sumber | Endpoint | Catatan |
|---|---|---|---|
| Products / Inventory | `item/list.do` (+stok) | `/accurate/items`, sync `/accurate/sync/items` | full katalog (~5.8rb) |
| Suppliers | `vendor/list.do` (+detail on-demand) | `/accurate/vendors`, `/accurate/vendors/:id/detail` | full |
| Orders | `sales-order/list.do` | `/accurate/sales-orders`, item `/accurate/sales-orders/:id/items` | **recent-only ~500** (sort transDate desc) |
| Shipments | `delivery-order/list.do` | `/accurate/shipments`, item `/accurate/shipments/:id/items` | **recent-only ~500** |
| Sales Overview (OVERVIEW) | invoice/order/item/AR | `/dashboard/overview` | KPI+delta, tren, donut, best-selling, top customer/sales, AR aging |
| Customers (revenue monitor) | `accurate_invoice` | `/customers/revenue`, `/customers/:id/monthly` | per-customer total/bulan-ini/transaksi-terakhir + **dormant >60 hari** |
| Sales Performance | invoice | `/sales/revenue` | Per Sales pakai nama lengkap+cabang (resolve `accurate_salesman.master_user_id → master_user`) |

- Orders & Shipments **recent-only by design** (volume ~11.8rb/11.9rb) → di-mirror via `syncSalesOrders`/`syncDeliveryOrders`, ikut job `accurate-sync` (auto-refresh).
- Detail Orders/Shipments/Suppliers/Customers pakai komponen **Dialog** (modal center, `components/ui/dialog.tsx`), bukan Sheet samping.
- Resolusi nama: `COALESCE(NULLIF(name,''), raw->'customer'->>'name', …)` — kolom mirror bisa empty-string (bukan NULL), `COALESCE` saja tak cukup.

## Price Book keagenan (F142) — `/pricebook`

Katalog harga jual produk **keagenan** WRG hasil handover Direktur (tabel `product_pricelist`,
migrasi 071). Beda dari `pricelist` (043) yang kalkulator HPP→margin internal: ini price book
final yang dipakai sales. Repo API `apps/api/src/repo/pricebook.ts` → `/pricebook/{items,summary,outside,periode}`.

- **Data TIDAK di repo** (repo PUBLIC). Isi lewat `scripts/db/import_pricebook.py --file <CSV> --db <target> [--apply]`;
  CSV ada di Drive `16-Sales-PriceList-H2-2026/`. Idempoten by `(periode, row_no)`, dry-run default.
- `harga_nett` = lantai harga (di bawahnya butuh izin Direksi); `nett_ppn` = PPN 11% **dari nett**,
  bukan dari price list. Keduanya disimpan apa adanya dari sumber — **jangan** dihitung ulang.
  13 nilai beda Rp 1 karena sumber pakai pembulatan half-even (importer melaporkan, tidak menolak).
- Pencocokan ke Accurate hanya lewat **kode** (`accurate_item.no = product_pricelist.kode`); item
  Accurate tanpa pasangan = tab **Di Luar Keagenan**. Jebakan: 141 SKU keagenan sendiri tidak punya
  kode, jadi daftar "di luar keagenan" pasti kelebihan — jangan ditambal fuzzy-match nama (22 nama
  di price book dipakai berulang dengan harga beda).
- Gate: katalog = semua user berizin fitur `pricebook`; tab Ringkasan = Direktur/admin/superuser
  (`apps/web/src/lib/pricebook-access.ts`). HPP/margin/harga sub-dealer memang tidak ada di data.

## Workflow Git/Rilis (WAJIB diikuti)

1. `feature/*` → PR → **dev**. Tunggu CI hijau (Lint·Typecheck·Build + services/ai import check), lalu merge.
2. Ke prod lewat **PR port**: branch `port/<topik>-main` dari `origin/main` (cherry-pick/port perubahan
   yang dibutuhkan) → PR ke **main**. **User yang merge.** Promotion penuh dev → main sudah tidak dipakai:
   per Des 2026 dev ±1.400 commit di depan main (promosi penuh terakhir, #1282, ditutup tanpa merge).
   Akibatnya fix yang sudah merge ke dev **belum tentu ada di prod** — sebelum bilang "sudah di prod",
   cek simbolnya di `origin/main`. Sebelum buka PR ke main: `gh pr list --base main --state open` (cegah PR kembar).
3. `release.yml` auto-tag semver di main: `BREAKING CHANGE`/`<type>!:` → major; `feat:` → minor;
   **selain itu → patch** — termasuk `docs:`/`chore:`/`style:`, jadi commit apa pun ke main bikin tag baru.
4. **Deploy otomatis**: LaunchAgent `com.wrg.autodeploy` (tiap 120 dtk) menjalankan `scripts/ops/auto-deploy.sh`
   → kalau `origin/main` maju: `scripts/ops/deploy-prod.sh --yes` (pull → build → migrasi auto-apply + backup →
   restart api/web/ai). Merge ke main mendarat ±2 menit kemudian **tanpa menunggu CI**. Setelah user konfirm
   merge: cek CI, konfirm tag, cek `~/DevWRG/ops/auto-deploy.log` — deploy manual hanya bila log tak
   menunjukkan sha merge itu. Detail: `docs/AUTO-DEPLOY.md`.

- **Branch protection main kosong** (per Des 2026: tanpa required review/status check) — GitHub TIDAK
  memblok merge saat CI merah. Tunggu CI hijau secara manual.
- `.github/workflows/sync-main-to-dev.yml` merge main → dev otomatis tiap push ke main; kalau konflik ia
  gagal **tanpa alarm** (`gh run list --workflow sync-main-to-dev.yml --limit 5`). Back-merge manual
  wajib merge commit (bukan squash), supaya main tetap leluhur dev.
- Checkout `~/DevWRG/wrg-os` = checkout yang dijalankan prod: jangan checkout branch/edit di sana. Kalau
  ia tertinggal di branch selain main, auto-deploy **berhenti diam-diam** (log "skip: bukan main").
  Kerja fitur pakai `git worktree add`.

- Commit message diakhiri: `Co-Authored-By: Claude ...`. PR body diakhiri tag Claude Code.
- **Jangan pernah** bypass pnpm `minimumReleaseAge` (no `--lockfile` hacks).
- `.env.prod` gitignored. **Jangan** print/log secret.

## Operasi / Deploy (native pm2 di Mac)

Proses pm2 (port): `wrg-prod-ai` (8100, uvicorn .venv — Python 3.9.6, sedang dipindah ke 3.12 Homebrew; lihat docs/runbook-upgrade-python-ai.md), `wrg-prod-api` (4100, dist/index.js),
`wrg-prod-web` (3100, next). Auto-boot via LaunchAgent
(`~/Library/LaunchAgents/pm2.development.plist`, Label com.PM2).

`wrg-prod-wabridge` **TIDAK lagi di pm2** (sejak 21 Sep 2026) — ia LaunchAgent sendiri,
`com.wrg.wabridge`, dijalankan lewat `~/DevWRG/ops/wa-bridge-standalone.sh`. Alasannya
di bawah (QoS). Jangan hidupkan ulang di pm2: dua pengelola akan berebut port 18080.

```bash
# Build sebelum restart:
pnpm --filter @wrg/api build      # tsc
pnpm --filter @wrg/web build

# Restart — WAJIB bentuk ecosystem (reload .env.prod). JANGAN `pm2 restart <name>`:
pm2 restart ecosystem.config.cjs --only wrg-prod-api,wrg-prod-web --update-env
```

Smoke test endpoint protected (butuh `x-service-token`, env `API_SERVICE_TOKEN`):
```bash
TOK=$(grep -E '^API_SERVICE_TOKEN=' .env.prod | cut -d= -f2-)
curl -s -H "x-service-token: $TOK" "http://localhost:4100/<path>"
```

### Layanan yang memanggil openclaw: WAJIB `ProcessType=Interactive`

Setiap LaunchAgent (atau proses pm2) yang menjalankan `openclaw` **harus** memuat tiga
baris ini di plist-nya:

```xml
<key>ProcessType</key><string>Interactive</string>
<key>LowPriorityIO</key><false/>
<key>LowPriorityBackgroundIO</key><false/>
```

**Kenapa.** macOS memberi QoS latar + I/O prioritas rendah pada proses keturunan daemon
(launchd MAUPUN pm2). openclaw sangat berat I/O (`~/.openclaw/agents/main/agent/openclaw-agent.sqlite`
sudah 52 MB per Sep 2026), jadi throttling itu melipatgandakan waktu kerjanya ~4x.
Terukur 21 Sep 2026:

| Perintah | Dari shell | Dari daemon |
|---|---|---|
| `openclaw --version` (tak sentuh disk) | 412 ms | 412 ms |
| `openclaw message send` | 13-21 detik | **62 detik** |
| startup gateway | 21 detik | **4 menit → crash-loop** |

**Gejalanya menyesatkan dan senyap.** Bukan error, melainkan lambat sampai melewati
timeout: `wa-bridge` mencatat `Command failed: openclaw message send ...` dengan
**stderr kosong** (proses dibunuh sinyal, bukan gagal sendiri), dan gateway gagal start
dengan `state lease heartbeat did not become ready (timeoutMs=5000)` — batas itu
konstanta di kode openclaw, tidak bisa dikonfigurasi. Dua gejala yang tampak tak
berhubungan, satu sebab.

**Insiden 21 Sep 2026**: balasan WA mati ~15 jam. Yang sudah disingkirkan lewat uji
bervariabel tunggal sebelum sebab sebenarnya ketemu — jangan ulangi jalan buntu ini:
`NODE_ENV`, cwd, `PATH`, biner openclaw, `NODE_CHANNEL_FD`, `TMPDIR`, `HOME`, seluruh env
(`env -i`), sesi proses (`setsid`), batas fd (256), `nice`, dan konektivitas ke gateway
(TCP 1 ms, HTTP 200 dalam 12 ms dari dalam pm2).

Layanan yang sudah memakai setelan ini: `com.wrg.wabridge`, `ai.openclaw.gateway`.


## Scheduler (apps/api/src/scheduler.ts)

Cron in-process, granular env-gate (`*_ENABLED=true` per job; `AGENT_SCHEDULE_ENABLED=false`
mematikan A1-12). 21 job live. Timezone WIB (wibDate/wibJam). Jadwal di-override via `*_CRON`.
Job: reminder-h/h-1, hod-reminder, plan-check, report-check, monitor rekap/resume,
accurate-sync, notif-tua, daily-summary, weekly-report, detect-leave, extract-competitor,
weekend-briefing, pola-komunikasi, list-members, notif-quota, watchpoint-snapshot,
stok-gudang-sync, insentif-compute.

- `accurate-sync` (weekday 6×) sekarang juga refresh mirror **sales-order + delivery-order** (recent) setelah pull invoice → menu Orders/Shipments auto-update.
- `insentif-compute` (harian 02:30, `INSENTIF_COMPUTE_ENABLED`) menghitung ulang insentif F67 bulan **berjalan + bulan lalu** (pelunasan Agustus bisa terjadi Oktober). Membaca Effort/Presales dari `insentif_effort` (184) dan **tidak menimpa** rekap yang sudah lewat tahap review.
- `stok-gudang-sync` (harian 02:00, `STOCK_BRANCH_SYNC_ENABLED`) menarik stok **per gudang** ke `item_stock_branch` lewat `item/detail.do` per SKU — jalur satu-satunya yang membawa saldo per gudang (#836). Berbatas per run (`STOCK_BRANCH_SYNC_LIMIT`, default 1500 dari ±5.900 SKU), melanjutkan dari yang paling lama tak tersegarkan. Flag TIDAK ikut `AGENT_SCHEDULE_ENABLED`: job ini menulis ke tabel yang juga diisi CSV opname tim gudang.
- `watchpoint-snapshot` (Senin 06:00, `WATCHPOINT_SNAPSHOT_ENABLED`) membekukan metric computed minggu lalu ke `watchpoint_weekly` — sumber riwayat tab **WatchPoint → Weekly** & deck PPTX. Tanpa job ini minggu lewat ikut berubah tiap dibuka.
- `senin-brief` — **NONAKTIF di prod sejak 1 Des 2026** (`SENIN_BRIEF_ENABLED=false`); jangan dinyalakan tanpa diminta user. (Senin 06:30, F85) Menilai kesiapan materi 8 HoD atas minggu yang baru tutup (5 cek deterministik → SIAP / PERLU KLARIFIKASI / TIDAK SIAP + Overall Health), simpan ke `senin_brief`, WA ke Direktur. LLM (`/senin-brief`) hanya menulis narasi — status tak pernah dari LLM. Generate ulang manual: `POST /senin-brief/run` (default tanpa WA).
- `weekly-briefing` (Senin 07:00, `WEEKLY_BRIEFING_ENABLED`, F63) membaca rekap+resume minggu lalu → LLM (`/weekend-briefing` mode `senin`) menyusun briefing minggu depan → simpan ke `briefing_mingguan` (tab **Briefing Mingguan** di `/briefings`) → WA ke Direktur berupa LINK saja (target `WEEKLY_BRIEFING_TARGET`, kosong = Direktur). Narasi gagal = tersimpan tanpa WA. Generate ulang manual: `POST /weekly-briefing/run` (default dry-run).
- `so-pacing` (hari kerja 14:10, `SO_PACING_ALERT_ENABLED`, F21) — pacing sales bulan berjalan per region (faktur netto via `periodAgg` + SO terbuka "Menunggu diproses", salesman dari item `raw->>'salesman1Id'`) vs target bulan `sales_region_target` diprorata hari kerja; WA ke grup HoD hanya bila ada region <50%. Endpoint `GET /sales/so-pacing`, `POST /sales/so-pacing/run` (default dry-run).

**Target broadcast WA harus ditentukan user, bukan diinferensi agent.** Crontab legacy
sudah cutover (dash-free file di-install user; sandbox blok edit crontab).

**Reminder "Daily Sales Update HoD"** (rotasi Yogi=ganjil/Rocky=genap ke grup Koord HoD, 20:00 Sen–Jum) BUKAN di sini — dikirim **agent openclaw**. Jun–Nov 2026 dipicu LaunchAgent `com.wrg.hod-reminder-guard` (`~/DevWRG/ops/hod-reminder-guard.sh` → `openclaw cron run <id>`). **Status per Des 2026: tidak berjalan** — plist guard di-rename `*.disabled-2026-11-16`, dan job-nya tidak ada lagi di `openclaw cron list`. openclaw ≥2026.9 menyimpan cron di SQLite (`~/.openclaw/cron/jobs.json` tinggal `jobs.json.migrated`), jadi baca lewat CLI, bukan file. Jangan dibuat ulang tanpa instruksi user; lihat memory `wrg-os-openclaw-hod-reminder`.

## Gotcha penting

- `/wa/messages` = store-only (aman). `/webhooks/wa` memicu reply — backfill lewat sini = spam.
- Recovery sales_plan: NOT EXISTS keyed (am_id, tanggal, customer_name, seq); set created_at dari legacy (hindari stamp hari-ini).
- Export dashboard: CSV `sep=,\n` + BOM UTF-8 (`﻿`) → buka mulus di Excel lokal apa pun, tanpa dependency.
- Admin-gate di layer WEB (admin-guard.ts requireAdmin role==admin), bukan di api.
- **Inbound foto**: balasan ack pakai cooldown in-memory per-AM (90 dtk, `lastPhotoReplyAt` di inbound.ts) — foto visit sering datang berurutan (bukan barengan) jadi debounce `pending_photos` saja tak cukup; tanpa cooldown bot bales tiap foto (spam).
- **`deal.brand` dinormalisasi TRIGGER** (`deal_brand_norm_trg`, migrasi 108): nilai tersimpan bisa **beda dari yang diketik** — `'ZYBIO'`/`'zybio'`/`'Zibio'` semuanya jadi `'Zybio'` lewat kamus `brand_alias` + `norm_brand()`. Merek yang belum terdaftar dibiarkan (cuma di-trim) supaya merek baru tak pernah hilang. Menambah/ubah pemetaan = INSERT ke `brand_alias`, bukan edit kode. Kalau ada tes yang menyangka brand tersimpan apa adanya, ini sebabnya.
- **WatchPoint Weekly**: nomor minggu = **ISO-8601** (Senin–Minggu). Deck HoD lama pakai penomoran sendiri (mis. "W24" = 6–12 Juni 2026) → nomor bisa selisih 1 dari deck lama; yang dipakai sistem adalah rentang tanggalnya. Snapshot `source='db'` wajib ikut di-INSERT (default kolom = `manual`), kalau tidak snapshot berikutnya tertolak oleh `WHERE source='db'` dan angka berhenti diperbarui.
