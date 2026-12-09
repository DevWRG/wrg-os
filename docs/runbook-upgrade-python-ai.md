# Runbook — upgrade Python `services/ai` produksi (3.9.6 → 3.12)

Disiapkan 3 Des 2026.

**Status:**
- ✅ Tahap 0 (3 Des 2026): Python 3.12.16 via Homebrew; freeze prod (25 paket) di `~/DevWRG/ops/ai-lock-py39-20261203.txt`.
- ✅ Tahap 1a (3 Des 2026, ±11.55 WIB): dev `services/ai/.venv` = 3.12.16 dengan paket identik prod; venv lama di `.venv-py39`. Import app OK (juga dengan `-W error::DeprecationWarning`), unittest 148/148 (sama dengan baseline 3.9), `wrg-dev-ai` restart bersih, `/health` OK, jalur `pdf_page_images` (pypdfium2 → PNG) OK. Pantau ±1 hari kerja.
- ✅ Tahap 2 (3 Des 2026, #2548): CI matrix 3.9+3.12 + komentar.
- ✅ Tahap 1b (4 Des 2026, ±10.35 WIB): prod `.venv` = 3.12.16, paket identik, downtime ±2 dtk; venv lama `.venv-py39`. Smoke test + 5 hari tanpa error Python (restart hanya dari deploy).
- ✅ Tahap 2b (9 Des 2026): entri 3.9 dihapus dari CI; `ai-check` = 3.12 di `ubuntu-latest`.
- ⏳ Tahap 3: lepas pin 4 paket + ignore dependabot. Hapus `.venv-py39` prod ±11 Des.

## Kenapa

- `.venv` produksi dibangun dari Python bawaan Command Line Tools macOS
  (`/Library/Developer/CommandLineTools/usr/bin/python3`, **3.9.6**). Python 3.9
  end-of-life sejak Okt 2025.
- Empat paket tertahan karena itu (requirements.txt + aturan ignore di
  `.github/dependabot.yml`): fastapi (<0.129), uvicorn (<0.40), pydantic (<2.14),
  httpx (<0.29). Rilis berikutnya keempatnya menuntut Python ≥3.10.
- CI `services/ai` dikunci ke `python-version: "3.9"` dan `runs-on: ubuntu-24.04`
  karena 26.04 tak lagi menyediakan 3.9.

## Kenapa 3.12, bukan 3.10

- **3.10 sudah end-of-life (Okt 2026)** — naik ke sana berarti mengulang
  pekerjaan ini dalam waktu dekat. 3.12 mendapat patch keamanan sampai Okt 2028.
- `services/ai/Dockerfile` sudah memakai `python:3.12-slim`, jadi 3.12 membuat
  native dan container sama.
- Semua dependensi (pydantic-core, uvloop, httptools, watchfiles, pypdfium2)
  punya wheel arm64 untuk 3.12.

Kalau tetap memilih 3.10: ganti `python@3.12` → `python@3.10` dan `3.12` →
`3.10` di semua perintah di bawah. Langkahnya sama.

## Prinsip

1. **Satu variabel per langkah.** Tahap 1 hanya mengganti interpreter dengan
   versi paket yang PERSIS sama (`pip freeze` produksi). Menaikkan paket yang
   tertahan adalah Tahap 3, PR terpisah.
2. **Geladi di dev dulu.** `wrg-os-dev/services/ai/.venv` juga 3.9.6 dari CLT —
   pakai sebagai geladi bersih sebelum prod.
3. **Rollback = memindahkan folder kembali.** Venv lama tidak dihapus sampai
   prod stabil beberapa hari.

Yang TIDAK disentuh: `/usr/bin/python3` (dipakai `scripts/ops/*.py`, mis.
`resend-balasan.py`), layanan legacy 8090–8092, openclaw, wa-bridge.

## Tahap 0 — persiapan (tanpa downtime)

```bash
brew install python@3.12
/opt/homebrew/opt/python@3.12/bin/python3.12 --version   # harus 3.12.x

# Kunci versi paket produksi saat ini (25 paket per 3 Des 2026)
cd ~/DevWRG/wrg-os/services/ai
.venv/bin/pip freeze > ~/DevWRG/ops/ai-lock-py39-20261203.txt
```

Venv tidak bisa dipindah (shebang `bin/uvicorn` berisi path absolut), jadi
venv baru selalu dibuat langsung di path akhirnya.

## Tahap 1a — geladi di dev

```bash
cd ~/DevWRG/wrg-os-dev/services/ai
mv .venv .venv-py39
/opt/homebrew/opt/python@3.12/bin/python3.12 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r ~/DevWRG/ops/ai-lock-py39-20261203.txt

.venv/bin/python -c "import app.main; print('import ok')"
.venv/bin/python -m unittest discover -s tests -v

cd ~/DevWRG/wrg-os-dev && pm2 restart ecosystem.config.cjs --only wrg-dev-ai --update-env
curl -s localhost:8300/health
pm2 logs wrg-dev-ai --lines 50 --nostream
```

Biarkan dev berjalan ±1 hari kerja (rekap, briefing, ekstraksi koran, aduan GA
memakai layanan ini). Gagal → `rm -rf .venv && mv .venv-py39 .venv` lalu
restart.

## Tahap 1b — prod

Waktu: di luar jam kerja (layanan AI dipanggil scheduler: rekap/resume, briefing,
weekly report). Downtime yang diharapkan < 1 menit (hanya restart).

```bash
cd ~/DevWRG/wrg-os/services/ai
mv .venv .venv-py39            # proses yang berjalan tetap hidup (inode terbuka)
/opt/homebrew/opt/python@3.12/bin/python3.12 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r ~/DevWRG/ops/ai-lock-py39-20261203.txt

# Uji SEBELUM restart
.venv/bin/python -c "import app.main; print('import ok')"
.venv/bin/python -m unittest discover -s tests -v

# Restart — WAJIB bentuk ecosystem (memuat ulang .env.prod)
cd ~/DevWRG/wrg-os && pm2 restart ecosystem.config.cjs --only wrg-prod-ai --update-env
curl -s localhost:8100/health
.venv/bin/python --version     # (dari services/ai) harus 3.12.x
pm2 logs wrg-prod-ai --lines 50 --nostream
```

Jendela risiko: antara `mv` dan selesai `pip install`, kalau pm2 kebetulan
me-restart `wrg-prod-ai` ia akan gagal start. Kecil (proses lama tetap jalan),
tapi kerjakan langkah ini tanpa jeda.

### Rollback

```bash
cd ~/DevWRG/wrg-os/services/ai
mv .venv .venv-py312-gagal && mv .venv-py39 .venv
cd ~/DevWRG/wrg-os && pm2 restart ecosystem.config.cjs --only wrg-prod-ai --update-env
curl -s localhost:8100/health
```

### Verifikasi pasca-cutover (hari berikutnya)

- `pm2 jlist` → `wrg-prod-ai` online, restart count tidak bertambah.
- Job scheduler yang memanggil AI berjalan normal (rekap/resume harian,
  briefing) — cek `monitor_digest` / halaman `/briefings` terisi.
- Unggah satu rekening koran (#KORAN) → ekstraksi tetap jalan (pypdf/pypdfium2).
- Hapus `.venv-py39` setelah ±1 minggu stabil.

## Tahap 2 — repo (PR ke dev, port ke main)

Boleh di-merge **sebelum** Tahap 1b: requirements masih ber-batas atas, jadi
terpasang sama di 3.9 dan 3.12.

- `.github/workflows/ci.yml` (job `ai-check`): matrix `python: ["3.9", "3.12"]`
  selama transisi — 3.9 menjaga prod (pelajaran #952), 3.12 menguji target.
  Setelah 1b stabil: hapus "3.9" dan kembalikan `runs-on` ke `ubuntu-latest`
  (bisa sekalian di PR Tahap 3).
- `services/ai/requirements.txt`: header "PLAFON PYTHON 3.9" → catat runtime
  3.12; komentar "Diuji langsung di venv Python 3.9.6".
- `services/ai/app/koran.py:841`: komentar yang menyebut venv terpaku 3.9.
- `CLAUDE.md`: catatan `wrg-prod-ai` (uvicorn `.venv`) — sebut interpreter
  3.12 dari Homebrew.

## Tahap 3 — buka paket yang tertahan (PR terpisah, sesudah 1b stabil)

- `requirements.txt`: lepas batas atas fastapi/uvicorn/httpx; pydantic boleh 2.14+.
- `.github/dependabot.yml`: hapus aturan ignore uvicorn, fastapi, pydantic ≥2.14,
  httpx ≥0.29.
- Uji di dev dulu (CI + geladi seperti Tahap 1a), lalu di prod:
  `.venv/bin/pip install -r requirements.txt` + restart ecosystem (catatan
  `deploy-prod.sh` sudah memperingatkan bahwa install requirements itu manual).

## Ringkas urutan

| # | Langkah | Downtime | Bisa diulang/rollback |
|---|---|---|---|
| 0 | `brew install python@3.12`, simpan freeze | – | ya |
| 1a | Geladi venv 3.12 di dev, biarkan ±1 hari | dev saja | ya |
| 2 | PR CI → 3.12 + komentar | – | ya |
| 1b | Venv 3.12 di prod (paket identik), restart | < 1 menit | ya (mv balik) |
| 3 | Lepas pin 4 paket + ignore dependabot | restart | ya |
