#!/bin/bash
# sync-state.sh — Auto-update state/*.json dari live data (pm2, gh CLI)
# Path: ~/DevWRG/wrg-os/scripts/ops/sync-state.sh
#
# Triggers:
# - Cron daily 07:00 WIB (auto)
# - Manual: wrg-sync alias atau langsung run
# - GitHub Actions on-release (Fase 3 future)
#
# Author: Husni Mubarrak · 2026-06-20

set -e  # exit on error
set -u  # exit on unset var

# === CONFIG ===
# PROD_DIR = checkout yang dijalankan prod. Skrip ini TIDAK lagi memindah branch
# di sana: insiden 18 Des 2026 07:00 — checkout prod dipindah ke dev tepat saat
# auto-deploy jalan, deploy ikut membangun dev, build gagal, dashboard prod rusak
# ±3 jam. Semua kerja git dilakukan di worktree terpisah (REPO_DIR).
PROD_DIR="${SYNC_STATE_PROD_DIR:-$HOME/DevWRG/wrg-os}"
REPO_DIR="${SYNC_STATE_WT:-$HOME/DevWRG/.wrg-os-state-sync}"
STATE_DIR="$REPO_DIR/state"
LOG_DIR="$HOME/DevWRG/ops"
LOG_FILE="$LOG_DIR/sync-state.log"
BRANCH="state-sync-$(date +%Y%m%d-%H%M)"

mkdir -p "$LOG_DIR"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"; }

log "=== sync-state.sh START ==="

[ -d "$PROD_DIR/.git" ] || { log "ERROR: $PROD_DIR bukan repo git"; exit 1; }

# === SANITY CHECKS ===
command -v gh >/dev/null || { log "ERROR: gh CLI not installed"; exit 1; }
command -v pm2 >/dev/null || { log "ERROR: pm2 not installed"; exit 1; }
command -v jq >/dev/null || { log "ERROR: jq not installed (brew install jq)"; exit 1; }

# Base dari DEV (bukan main): state PR target dev, jadi branch-nya HARUS based-on
# dev biar merge bersih. Worktree ber-HEAD detached di origin/dev (bukan branch
# `dev`, supaya tak bentrok dengan worktree lain yang memegang branch itu).
git -C "$PROD_DIR" fetch origin dev --quiet
if [ ! -e "$REPO_DIR/.git" ]; then
  git -C "$PROD_DIR" worktree prune
  git -C "$PROD_DIR" worktree add --detach --quiet "$REPO_DIR" origin/dev
  log "worktree state-sync dibuat: $REPO_DIR"
fi
cd "$REPO_DIR"
git checkout --detach --force --quiet origin/dev
git clean -fdq -- state/

# === RE-EXEC dari versi dev (JANGAN dihapus) ===
# bash membaca badan skrip ini dari DISK saat run dimulai. Trap EXIT di atas
# memarkir repo di `main` tiap selesai, jadi run berikutnya selalu membaca versi
# `main` — perbaikan yang baru mendarat di `dev` TIDAK PERNAH jalan. Itu sebabnya
# katalog tetap 149/F1-F117 walau #1103 (29 Agu) & #1107 (30 Agu) sudah merge ke
# dev: run #1108 membalik 185->149 dan tiap run sesudahnya mengulanginya.
# Setelah reset di atas, file on-disk sudah versi dev → exec ulang diri sendiri
# SEKALI. Guard env mencegah loop. Versi yang dibaca sekarang ada di worktree,
# bukan di checkout prod.
if [ -z "${SYNC_STATE_REEXEC:-}" ]; then
  export SYNC_STATE_REEXEC=1
  log "re-exec dari versi dev: $REPO_DIR/scripts/ops/sync-state.sh"
  exec bash "$REPO_DIR/scripts/ops/sync-state.sh" "$@"
fi

mkdir -p "$STATE_DIR"

# === GENERATE dashboard-state.json ===
log "Generating dashboard-state.json..."

LATEST_VERSION=$(gh release view --json tagName -q .tagName 2>/dev/null || echo "unknown")
LATEST_DATE=$(gh release view --json publishedAt -q .publishedAt 2>/dev/null || echo "")
TOTAL_RELEASES=$(gh release list --exclude-drafts --limit 5000 --json tagName -q '. | length' 2>/dev/null || echo 0)

# Count services LIVE dari pm2
SERVICES_JSON=$(pm2 jlist 2>/dev/null | jq -c '
  [.[] | select(.name | startswith("wrg-prod-")) |
   {name: .name,
    port: (.pm2_env.PORT // null),
    status: (if .pm2_env.status == "online" then "LIVE" else "DOWN" end),
    uptime_sec: (.pm2_env.pm_uptime // 0 | (now * 1000 - .) / 1000 | floor)
   }]')
SERVICES_LIVE=$(echo "$SERVICES_JSON" | jq '[.[] | select(.status == "LIVE")] | length')

# Count scheduler ENABLED dari .env.prod (hanya ada di checkout prod)
ENV_FILE="$PROD_DIR/.env.prod"
SCHEDULER_JOBS=0
if [ -f "$ENV_FILE" ]; then
  SCHEDULER_JOBS=$(grep -cE '^[A-Z_]+_ENABLED=true' "$ENV_FILE" 2>/dev/null || echo 0)
fi

# Generate JSON
cat > "$STATE_DIR/dashboard-state.json" <<JSON
{
  "schemaVersion": "1.0.0",
  "lastUpdate": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "generatedBy": "sync-state.sh (Warp cron/manual)",
  "production": {
    "version": "$LATEST_VERSION",
    "releasedAt": "$LATEST_DATE",
    "totalReleases": $TOTAL_RELEASES,
    "goLiveDate": "2026-06-15"
  },
  "infrastructure": {
    "stack": "Next.js 16 + Hono + FastAPI (3-tier)",
    "deployment": "Native pm2 Mac (BUKAN Docker)",
    "services": $SERVICES_JSON,
    "servicesLive": $SERVICES_LIVE,
    "schedulerJobs": $SCHEDULER_JOBS,
    "cutoverMarkers": 22,
    "cutoverStatus": "TUNTAS"
  },
  "access": {
    "internal": "https://mac-mini-development.tail88405f.ts.net/",
    "public": "https://os.wahanalifeline.co.id",
    "publicSince": "2026-06-17",
    "githubRepo": "https://github.com/DevWRG/wrg-os"
  },
  "catalog": {
    "totalFeatures": 218,
    "range": "F1-F176",
    "built": 163,
    "builtDev": 0,
    "comment": "Angka disalin manual dari array FEATURES di WRG-OS-Sprint-Dashboard.html (SoT katalog, di Drive). Terakhir dicocokkan 2026-11-23 (v1.359.4): 218 entri, 161 BUILT + 2 PROD-LIVE-WRGCRM = 163 di main, 0 BUILT-DEV menunggu promosi (F52 6 Okt + F55 Cuti & Backup PIC #1548 v1.242.0: BUILT-DEV -> BUILT; F168 dikoreksi ke BUILT — sudah di main sejak 3 Sep via #1151; #OVERTIME Pengajuan Lembur #1552 v1.243.0: PENDING -> BUILT; #LEAVE dikoreksi PENDING -> BUILT — sudah jalan di main lewat deteksi cuti WA + approval F98/F113; F85 Senin Morning Brief #1560 v1.244.0: WIP -> BUILT; F60 Audit Findings #1563 v1.245.0 dan F91 #FAKTUR #1564 v1.246.0: BUILT-DEV -> BUILT; F17 Customer Health Cards #1571 v1.247.0: DRAFT-SB3 -> BUILT; F21 Pacing Sales per Region #1579 v1.248.0: DRAFT-SB1 -> BUILT; F44 Spesifikasi Cetak #1590 v1.249.0: BUILT-DEV -> BUILT; F47 Kontrak KSO fase 1 #1592 v1.250.0: DRAFT-CRM-JULI -> BUILT; F34 Aset Tetap fase 1 cermin Accurate #1611 v1.252.0: DRAFT-Y2 -> BUILT; F37 Stok Gudang + F38 ED & Kedaluwarsa #1629 v1.253.0 dan F13 PO Tracker + F36 Inbound Receiving cermin Accurate #1630 v1.254.0: BUILT-DEV -> BUILT; F166 Importer Pameran + F167 Cabut Akses #1636 v1.254.2 dan F148 Environment Demo #1639 v1.255.0: BUILT-DEV -> BUILT; F95 Interaction Log #CALL/#NOTE + Timeline Accounts #1645 v1.256.0: DRAFT-KMP -> BUILT; F65 Leads Capture & Qualification #1654 v1.258.0: DRAFT-SB1 -> BUILT; F12 Tracking Pengiriman + F43 Kurir Performance #1649 v1.257.0: BUILT-DEV -> BUILT; F18 Demo & Trial #1662 v1.259.0: DRAFT-SB2 -> BUILT; F72 E-Catalog Recovery Watch #1674 v1.261.0: DRAFT-CRM-JULI -> BUILT; F40 dirombak jadi Relokasi Aset GA #1669 v1.260.0: BUILT-DEV -> BUILT; F74 Campaign Tracker #1689 v1.262.0: DRAFT -> BUILT (F46 digabung, MERGED); F131 Customer Intel #1701 v1.264.0: DRAFT -> BUILT; F130 Brosur & Video #1716 v1.265.0: DRAFT -> BUILT; F73 Kesehatan KSO #1727 v1.267.0: DRAFT -> BUILT; F169 Riwayat Penempatan Alat KSO #1726 v1.266.0: entri baru BUILT (katalog 210, F1-F169); F56 Onboarding Checklist #1736 v1.269.0: DRAFT-Y2 -> BUILT; F27 Faktur Pajak: DRAFT-SB2 -> SKIP-TIDAK-DILANJUTKAN, ditangani Accurate; F45 Jadwal Kirim-Tagih #1741 v1.270.0: BUILT-DEV -> BUILT; KSO Lifecycle tab Suplai Reagen #1745 v1.271.0: DRAFT-SB2 -> BUILT; Product Performance Scorecard #1781 v1.272.0: DIREKTUR -> BUILT; F170 Komite KSO #1783 v1.272.1: entri baru, BUILT; F48/F59/F110: DRAFT -> BUILT-DEV (merged ke dev 16-17 Okt); Pipeline Authenticity (F4 SXR) tab Keaslian Pipeline #1790 v1.274.0: DIREKTUR -> BUILT; F34 fase 2 #1808 v1.275.0: tetap BUILT; F31/F33/F70/F151/F154: DRAFT -> BUILT-DEV (merged ke dev 17-18 Okt); F58 Adopsi Fitur: DRAFT -> SKIP-TIDAK-DILANJUTKAN, dibuang dari dev #1811; F154 Jadwal Kunjungan Rutin Teknisi #1813 v1.276.0: BUILT-DEV -> BUILT; F171 Permintaan Produk Non-Master #1853 v1.279.0: entri baru, BUILT (katalog 212, F1-F171); F63 Weekly Briefing Direktur: DRAFT-SB2 -> BUILT-DEV (merged ke dev 25 Okt, #1856); F173 Pameran #1900/#1903/#1905 v1.280.0-v1.282.0: entri baru, BUILT; F172 Bottom Line Alat KSO #1908 v1.283.0: entri baru, BUILT (katalog 214, F1-F173); rekonsiliasi 1 Nov: F42 SJ-BAST + F93 Bukti Kirim BUILT-DEV -> BUILT (sudah di main sejak #1649 v1.257.0); F41: BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (dibuang dari dev #1675); F96 #1874, F155 #1876, QW2 #1878, F150 #1884, Document Tracker #1886: -> BUILT-DEV (merged ke dev 26-29 Okt); 3 Nov malam: F90 Sales Order Entry via WA #ORDER #1951 v1.292.0: DRAFT-KMP -> BUILT (port #1824 + fix SO dobel #1949, migrasi 239/271); F174 Pipeline Dormant + catatan follow-up #1958 v1.294.0: entri baru, BUILT (katalog 215, F1-F174); Multi-Opsi Pipeline (Opsi 1/2/3) #1966 v1.295.0: FOLD-IN -> BUILT; Sales Command Center (cockpit HoD per region) #1981 v1.296.0: OPEN -> BUILT; rapikan kartu ERP Accurate 4 Nov: App registration + API Token dan Accurate API integration (polling-primary) DIREKTUR -> BUILT, 3 webhook subscription + Quote->SO (ERP & CRM) + data cleanup Fafa -> SKIP-TIDAK-DILANJUTKAN; 6 Nov: F156 Arsip Dokumen Digital Terpusat #2033 v1.301.0: DRAFT-SOP -> BUILT (port #2030, migrasi 279); F23 RFID/Cartridge Claim: BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (dibuang dari dev #2043); F175 Plan & Report Teknisi: entri baru OPEN (spesifikasi #2042, katalog 216, F1-F175); 7 Nov: F149 Fakturis dipersempit jadi DO Belum Difaktur #2059 v1.305.0: DRAFT-SOP -> BUILT (port #2055 + #2056, migrasi 283); F31 Tukar Faktur Tracker: BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (dibuang dari dev #2075); rekonsiliasi 7 Nov larut: F32 Bukti Pembayaran #1821 dan F92 Report Library #1818: DRAFT -> BUILT-DEV (merged ke dev 19 Okt, lingkup dipersempit rapat Direktur 19 Okt); F94 #MEET: DRAFT-KMP -> SKIP-TIDAK-DILANJUTKAN (ditolak 5 Nov); HRIS 31 HoD OKR import: FOLD-IN -> SKIP-TIDAK-DILANJUTKAN (tergantikan F157); 8 Nov: F150 Profitabilitas Area #2100 v1.314.0: BUILT-DEV -> BUILT; F61 Tutup Buku Countdown #2108 v1.315.0: DRAFT-SB1 -> BUILT; F10 Finance Ops Resilience (#2101/#2106) dan F175 Plan & Report Teknisi (#2102/#2107): -> BUILT-DEV; F29: -> MERGED ke F10; F152 3-Way Match AP: DRAFT-SOP -> BUILT-DEV (merge dev 20 Okt #1833, baru tercatat lewat audit menu dev-only); F10 Finance Ops Resilience #2116 v1.317.0: BUILT-DEV -> BUILT; F151 CN Lifecycle #2115 v1.319.0 dan F32 Bukti Pembayaran #2125 v1.320.0: BUILT-DEV -> BUILT; Document Tracker #2135 v1.322.0 dan F92 Report Library #2141 v1.323.1: BUILT-DEV -> BUILT). Perbarui di SINI kalau blueprint berubah — file state ditulis ulang tiap run, jadi edit manual di dashboard-state.json pasti hilang.; 9 Nov: F20 LPSE, F25 Uji Profisiensi, F39 Supplier ETA BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (di-skip pemilik 13 Okt; issue & kartu board sudah closed); 9 Nov: F15 SPH #2155 v1.323.4 dan F33 Kas Station #2146 v1.323.5: BUILT-DEV -> BUILT; 9 Nov: F11 Approval Engine, #CEK Faktur/SO/SJ, QW3 #BAST/#TTF BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (keputusan pemilik; issue & kartu board closed); F152 3-Way Match AP #2165 v1.324.0: BUILT-DEV -> BUILT; 9 Nov: F153 Buffer Stock BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (bergantung F11 yang ditutup; issue #1440 & kartu board closed); 9 Nov: F48 PMF Scorecard #2171 v1.325.0: BUILT-DEV -> BUILT; 9 Nov: F35 PO Approval BUILT-DEV -> BUILT (ternyata sudah di main: migrasi 146, route approvals, po-approval-access identik main = dev); 9 Nov: F96 Kohort & Lead Source #2182 v1.325.4: BUILT-DEV -> BUILT; 10–11 Nov: port F70 PIP (v1.332.0), F9 Hygiene (v1.332.1), klaster Aftersales F8/F22/F24/F26 (v1.331.0), F52→F139 Helpdesk GA (v1.332.5), F155 Bon Sparepart (v1.332.7), #STOK (v1.332.10), F63 Briefing Mingguan (v1.333.2), F110 Pre-Meeting (v1.333.3), F59 Direktur Inbox (v1.333.6): BUILT-DEV -> BUILT; sisa BUILT-DEV hanya F175 Plan & Report Teknisi; 13–14 Nov: F175 #2309 v1.340.0: BUILT-DEV -> BUILT; Proyek HD (issue #2310, dev #2311-#2313): entri baru tanpa F-number, BUILT-DEV (katalog 217); #TRAINING/#FEEDBACK/#ANNOUNCE: PENDING -> SKIP-TIDAK-DILANJUTKAN; 16 Nov: F11 Approval Engine, #KLAIM, F20 LPSE, F25 Uji Profisiensi, F39 Supplier ETA SKIP-TIDAK-DILANJUTKAN -> BUILT-DEV (skip dibatalkan pemilik: masih diuji di dev untuk dinaikkan ke main; F19 sudah dikoreksi sebelumnya); 16 Nov malam: F19 Forecast Submission #2367 v1.342.1: BUILT-DEV -> BUILT (review HoD Sales wilayah, tanpa F11); 16 Nov larut: F20 LPSE, F25 Uji Profisiensi, F39 Supplier ETA ditutup + F11 Approval Engine dan #KLAIM ditunda: BUILT-DEV -> SKIP-TIDAK-DILANJUTKAN (kode tetap hanya di dev; sisa BUILT-DEV hanya Proyek HD); 17 Nov: F176 Riwayat Alat v1.344.0: entri baru BUILT (katalog 218, F1-F176); 19 Nov: Proyek HD #2431 v1.357.0: BUILT-DEV -> BUILT (antrean BUILT-DEV kosong)"
  },
  "_meta": {
    "source": "Auto-generated dari pm2 jlist + gh CLI + .env.prod",
    "syncedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
    "host": "$(hostname)"
  }
}
JSON

# === MERGE tooling.* dari warp-tooling.json (idempotent) ===
# dashboard-state.json ditulis ULANG dari heredoc di atas tiap run, dan script ini
# diawali `git reset --hard origin/dev` — jadi apa pun yang ditambah manual ke file
# ini pasti hilang tiap 07:00 WIB. Sumber kebenaran tooling = state/warp-tooling.json
# (di-maintain via Cowork/Drive, di-push lewat 14-Plugins/wrg-os-toolkit/scripts/
# push-to-github.sh). Di-merge balik ke sini biar widget Live Status cukup baca 1 file.
# No-op kalau warp-tooling.json belum ada.
if [ -f "$STATE_DIR/warp-tooling.json" ]; then
  TMP_DS="$(mktemp)"
  if jq --slurpfile t "$STATE_DIR/warp-tooling.json" '
        . + {tooling: {
              sourceFile: "state/warp-tooling.json",
              lastUpdate: ($t[0].lastUpdate // null),
              claudePlugins: ($t[0].claudeCodePlugins // []),
              mcpServers: ($t[0].mcpServers // {})
            }}' "$STATE_DIR/dashboard-state.json" > "$TMP_DS" 2>/dev/null; then
    mv "$TMP_DS" "$STATE_DIR/dashboard-state.json"
    TOOLING_N=$(jq '.tooling.claudePlugins | length' "$STATE_DIR/dashboard-state.json")
    log "✓ tooling.* di-merge dari warp-tooling.json ($TOOLING_N plugin)"
  else
    rm -f "$TMP_DS"
    log "⚠ merge tooling GAGAL (warp-tooling.json invalid?) — dashboard-state.json dibiarkan apa adanya"
  fi
else
  log "· warp-tooling.json belum ada — skip merge tooling"
fi

log "✓ dashboard-state.json: version=$LATEST_VERSION, releases=$TOTAL_RELEASES, services=$SERVICES_LIVE LIVE, scheduler=$SCHEDULER_JOBS"

# === GENERATE release-log.json (20 latest) ===
log "Generating release-log.json..."

RELEASES_JSON=$(gh release list --exclude-drafts --limit 20 --json tagName,publishedAt,name 2>/dev/null | jq -c '
  [.[] | {
    tag: .tagName,
    date: (.publishedAt | split("T")[0]),
    summary: .name
  }]')

cat > "$STATE_DIR/release-log.json" <<JSON
{
  "schemaVersion": "1.0.0",
  "lastUpdate": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "totalReleases": $TOTAL_RELEASES,
  "latest": "$LATEST_VERSION",
  "releases": $RELEASES_JSON,
  "_meta": {
    "fullList": "https://github.com/DevWRG/wrg-os/releases",
    "openPRs": "https://github.com/DevWRG/wrg-os/pulls?state=open"
  }
}
JSON

log "✓ release-log.json: 20 latest releases"

# === current-sprint.json TIDAK auto-update (manual via Cowork prompt per Senin) ===
# Skip — leave as is. Husni atau Cowork agent update tiap Senin.
log "ℹ current-sprint.json SKIPPED (manual update tiap Senin via Cowork)"

# === GIT COMMIT + PUSH ke branch state-sync ===
cd "$REPO_DIR"

# Check kalau ada perubahan
if git diff --quiet state/ ; then
  log "ℹ No changes detected — skip commit."
  log "=== sync-state.sh END (no-op) ==="
  exit 0
fi

log "Changes detected — commit + push ke branch $BRANCH..."

git checkout -b "$BRANCH" --quiet
git add state/
git commit -m "chore(state): auto-sync dashboard state ($(date '+%Y-%m-%d %H:%M'))

Auto-generated dari sync-state.sh:
- production.version: $LATEST_VERSION
- totalReleases: $TOTAL_RELEASES
- servicesLive: $SERVICES_LIVE/5
- schedulerJobs: $SCHEDULER_JOBS

Trigger: ${SYNC_TRIGGER:-manual/cron}" --quiet

git push origin "$BRANCH" --quiet

# Buka PR auto-merge ke dev (main merge gate Husni — jangan auto promote ke main!)
PR_URL=$(gh pr create \
  --base dev \
  --head "$BRANCH" \
  --title "chore(state): auto-sync $(date '+%Y-%m-%d %H:%M')" \
  --body "Automated state sync. Version $LATEST_VERSION · $TOTAL_RELEASES releases · $SERVICES_LIVE/5 services LIVE · $SCHEDULER_JOBS scheduler jobs.

**Auto-merge to dev OK** (state file only, no code).
**Manual gate to main:** Husni promote dev→main sesuai aturan." 2>&1 | tail -1)

log "✓ PR created: $PR_URL"

# Auto-merge langsung ke dev (state file only, no code → aman skip CI; dev tak
# protected). Cegah PR state numpuk yg bikin konflik antar-hari (PR belakangan
# nabrak PR sebelumnya yg merge telat). Squash + hapus branch.
PR_NUM="$(printf '%s' "$PR_URL" | grep -oE '[0-9]+$')"
if [ -n "$PR_NUM" ]; then
  if gh pr merge "$PR_NUM" --squash --delete-branch >/dev/null 2>&1; then
    log "✓ auto-merged PR #$PR_NUM ke dev"
  else
    log "⚠️ auto-merge PR #$PR_NUM gagal — merge manual (mungkin konflik/CI)"
  fi
fi

# Lepas branch lokal supaya tidak menumpuk (branch remote sudah dihapus saat merge).
git checkout --detach --quiet
git branch -D "$BRANCH" --quiet 2>/dev/null || true

log "=== sync-state.sh END ==="
