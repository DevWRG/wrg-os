# F170 — Komite KSO: Rencana KSO, tujuh gerbang, forum & mandat

Setiap rencana KSO diajukan AM lewat WhatsApp (`#KSO`), dinilai tujuh gerbang berangka, lalu diputus
dalam waktu kurang dari 24 jam: oleh dua HOD bila semua gerbang hijau (jalur cepat), atau oleh Direksi
atas usulan forum Selasa/Kamis 16.00 (jalur forum). Penawaran hanya terbit setelah ada **mandat
negosiasi** dengan harga lantai.

- **Domain**: CRM · issue #1762 · sumber: Paket Komite KSO v1.0 (Direktur, 15 Okt 2026)
- **Menu**: `/kso-komite` — satu menu, tab per peran (lihat Izin)
- **WA**: `#KSO` (bot yang sudah ada, openclaw) — saklar `KSO_WA_ENABLED`
- **Jadwal**: scheduler API — saklar `KSO_JADWAL_ENABLED`
- **WA Komite**: agenda forum & "pendapat HOD belum masuk" ke grup `KSO_KOMITE_WA_TARGET` (JID `@g.us`). Kosong = DM per pemegang tab Agenda — diblokir openclaw prod (dmPolicy allowlist) bila nomor tak ada di `allowFrom`.
- **Migrasi**: 224–233, 242 (schema `kso` + `public.kso_komite_jabatan/_pemegang`; tidak menyentuh tabel OS yang sudah ada)
- **Uji**: `scripts/qa/kso-komite/jalankan_uji.sh` (Postgres sekali pakai) — 184 uji

## Tahapan

| Tahap | Isi | PR |
|---|---|---|
| T1 | schema `kso` (224–226 = rujukan apa adanya) + hak akses versi WRG-OS (227) | #1763 |
| T2 | isi referensi dari data OS — `kso.segarkan_referensi()` (228) | #1766 |
| T3 | intake WhatsApp `#KSO` + voice note, ekstraksi LLM tersaring (229) | #1769, #1770 |
| T4 | layar per peran dari Akses Grup (230) | #1775 |
| T5 | jadwal forum & notifikasi, batas HOD hari kerja (231) | #1778 |
| T6 | label sumber volume + KPI tanpa nol palsu (232); pemetaan KPI → NPK/insentif (dokumen ini) | — |
| T7 | siap pakai (daftar periksa di bawah) | — |
| S1 | tab Sekretariat + pencocokan PKS penuh + Susunan Komite dari UI (242) — deck orientasi Direktur 20 Okt | #1839 |

## Keputusan user

| Tgl | Keputusan |
|---|---|
| 16 Okt | Ikut infra & techstack WRG-OS, **bukan** Supabase/n8n/Refine/Metabase seperti asumsi paket |
| 16 Okt | Grup mitra (SK Pasal 14/16): dibiarkan kosong dulu, dilaporkan ke Direktur — OS tak punya data grup |
| 16 Okt | **SBY 1 = office**: tanpa HOD Area → usulan SBY 1 langsung forum, pendapat dari HOD Business IVD. `hod_territory` OS tidak diubah |
| 16 Okt | Nomor WA bot yang sekarang (bukan nomor baru); voice note diterima; **semua perintah lewat `#KSO`** (`#KSO kirim D12`, bukan balasan polos "kirim" — bentrok `#KIRIM` & "kirim R12") |
| 16 Okt | Peran Komite/Direksi/Admin Sales/Teknik diatur di **Akses Grup** (bukan daftar di `kso.pengguna`) |
| 16 Okt | **Aspek KSO NPK 2026 tetap kosong** sampai SK AM 2027 (lihat Pemetaan KPI) |
| 21 Okt | **Sekretaris Komite** menerbitkan penawaran, mencocokkan PKS, mencatat hasil; **tidak menilai** (tanpa tombol Usulkan). Catat PKS **pindah total** dari Direksi; tab Penawaran (admin_sales) tetap sebagai cadangan |
| 21 Okt | **Nama orang tidak di kode**: jabatan Komite & pemegangnya diisi dari panel Susunan Komite (izin `kso-komite-susunan`; role admin tidak otomatis) |
| 17 Okt | Akun HOD di prod tanpa `hod_key` → tautan khusus KSO `kso.hod_akun` (migrasi 233), **bukan** mengisi `app_user.hod_key` (yang ikut membatasi cakupan semua menu) |

## Beda dari paket rujukan (sengaja, semua diuji)

| # | Rujukan | WRG-OS | Alasan |
|---|---|---|---|
| 1 | `auth.uid()` Supabase, role anon/authenticated/service_role | GUC transaksi `wrg.kso_user/peran/ref` diisi API; `wrg_app`; `service_role` dihapus | stack WRG-OS; job pakai akun mesin `job-jadwal` |
| 2 | Register teknisi kosong → gerbang 3 **merah** "tidak ada teknisi" | **belum bisa dicek** | data belum ada ≠ klaim tak ada teknisi |
| 3 | `buat_draft` mengisi jumlah = 1; klausul `'{}'` = "tidak ada" (gerbang 7 hijau) | keduanya wajib **dinyatakan** AM sebelum `#KSO kirim` | aturan "tidak ada nilai bawaan" |
| 4 | Batas putusan HOD 24 jam | **1 hari kerja** (Sabtu/Minggu & `master_holiday` dilewati) | spesifikasi "maks. 1 hari kerja" |
| 5 | Jejak status mencatat label peran ("direksi") | + `oleh_user`/`oleh_peran` (siapa orangnya) | audit |
| 6 | Klausul khusus & ambang di data contoh | dimuat migrasi (aturan bisnis) | mesin tak jalan tanpa keduanya |

## Izin (Akses Grup)

| Tab | Kunci fitur | Peran DB | Gate lama (sebelum diatur di matriks) |
|---|---|---|---|
| Rencana Saya | `kso-komite` | am (am_id) | punya `am_id` |
| HOD | `kso-komite-hod` | hod (hod_key) | punya `hod_key` |
| Agenda Forum | `kso-komite-agenda` | komite | — tertutup |
| Putusan Direksi | `kso-komite-direksi` | direksi | role `direktur` |
| Sekretariat | `kso-komite-sekretariat` | sekretaris | — tertutup |
| Penawaran (cadangan) | `kso-komite-penawaran` | admin_sales | — tertutup |
| *(panel)* Susunan Komite — ubah | `kso-komite-susunan` | — (API, tabel public) | — tertutup; superuser lolos, role admin tidak |
| Jadwal Pasang | `kso-komite-teknik` | teknik | — tertutup |
| KPI AM | `kso-komite-kpi` | komite | — tertutup |

Izin diperiksa di BFF **dan** di API (`repo/kso-komite.ts` `putuskanIzin` = replika `canOrLegacy`), lalu
transaksi `SET LOCAL ROLE wrg_app` + GUC peran → RLS & `kso.wajib_peran` tetap berlaku. **Jebakan:** API dev
konek sebagai superuser (socket) — tanpa `SET LOCAL ROLE` pagar database terlewati di dev.

## Pemetaan KPI → NPK & insentif (Tahap 6)

Feed: `kso.v_kpi_am` (per AM per kuartal), tampil di tab **KPI AM**. Kosong = "belum ada data", bukan 0.

| Metrik (`v_kpi_am`) | Slot OS sekarang | Rencana |
|---|---|---|
| `capex_ditempatkan`, `capex_terverifikasi` | NPK aspek **KSO Penetration (15)** — SK/WRG/Sales/001/V/2026 Tabel 4 = **jumlah** KSO aktif ÷ target | **Tetap kosong di NPK 2026** (keputusan 16 Okt): target KSO per AM tak ada di OS, 61 kontrak "lewat" belum diverifikasi (penalti −10/kontrak = menghukum data kotor), dan paket minta basis capex — untuk SK AM 2027 |
| `akurasi_volume_median` (bulan-6) | — | SK AM 2027: komponen KSO 40% (usulan paket 9.5) + pengali insentif deal |
| `kelengkapan_pertama_persen` | — | SK AM 2027: 15% |
| `realisasi_harga_rata` (harga PKS ÷ lantai) | — | SK AM 2027: 15% + pengali harga insentif deal |
| Piutang KSO > 60 hari | NPK aspek **AR (10)** sudah menghitung AR > 45 hari | tidak dibuat metrik baru |
| `usulan_*`, `sumber_data_persen`, `flag_pemecahan_paket` | — | tampil saja, **tidak** diskor (anti mengejar jumlah / memecah paket) |
| — | Insentif reguler F67 (`is_kso` per faktur) | tidak diubah |
| — | Insentif deal (paket 9.6) | menunggu skema (butir C6); basis siap: `v_kpi_am` + `kso.verifikasi_bulan6` |

`sumber_data_persen` dari `volume_sumber_label` — label TURUNAN (`kso.tebak_label_sumber`, aturan kata
kunci; ragu → NULL), kalimat asli AM tak pernah ditimpa; koreksi manusia (`volume_sumber_label_manual`) tak
ditimpa mesin.

## Data yang belum ada di OS (gerbang → "belum bisa dicek" → forum)

| Data | Gerbang | Butir permintaan |
|---|---|---|
| Harga standar per test per kategori | 2 | C10 |
| Register sertifikasi teknisi per cabang × kategori | 3 | — |
| Grup mitra + rating + kelengkapan PKS | aturan SK 14/16 | — |
| HPP mesin untuk Wondfo CLIA, LIBO, RedCell, AH600pro, PT1000 | alat tak bisa diajukan | — |
| Kota 16 faskes tak ada di `area_kota` | 3 (di luar coverage) | — |

Selama C10 & register teknisi kosong, **semua** usulan masuk forum.

## WA ke Direksi (antrean "Direksi · Putusan")

Penerima: pemegang centang tab Direksi (`kso-komite-direksi`) + `app_user.role='direktur'` yang punya `wa_number`,
lewat DM — jadi nomornya WAJIB ada di `allowFrom` openclaw, kalau tidak pesan diblokir (log `kirim[].alasan`).

| Job | Jadwal | Isi |
|---|---|---|
| `kso-direksi-daftar` | tiap hari 17.30 | usulan yang batasnya malam ini (dulu Sel/Kam saja — rekomendasi yang dicatat di hari lain terlewat) |
| `kso-direksi-pengingat` | tiap hari 21.30 | belum diputus, batas 22.00 |
| `kso-direksi-lewat-batas` | hari kerja 08.00 (`KSO_DIREKSI_LEWAT_CRON`) | SUDAH lewat batas, diulang tiap pagi sampai diputus (19 Des 2026) |

## Tahap 7 — daftar periksa sebelum prod

- [ ] Direksi memutus 5 keputusan pemblokir + 9 lainnya (sheet Keputusan Direksi, RACI v1.0) → `UPDATE kso.parameter`
- [ ] Harga Z52/EXZ8000: HPP price book (83,5 / 334 jt) vs PO Direktur (77 / 267,2 jt) — pilih basis capex
- [ ] Promosi dev → main (migrasi 224–232 auto-apply di prod) — satu fitur per PR
- [ ] **Sync Fitur** di prod (7 kunci tab) → centang per grup di Akses Grup
- [ ] Nomor WA HOD terisi (`waHod`: app_user ber-hod_key atau master_user HOD) — di dev Mufid tanpa nomor
- [ ] Jalankan `select kso.segarkan_referensi()` sekali di prod (selanjutnya job `kso-segarkan-referensi` 01.30 tiap malam)
- [ ] `KSO_WA_ENABLED=true`, lalu `KSO_JADWAL_ENABLED=true` (prod)
- [ ] Forum pertama tidak membahas usulan baru (SK Pasal 17) — uji alur dengan 2–3 usulan nyata
- [ ] Data contoh (`scripts/qa/kso-komite/004`) TIDAK pernah dimuat ke prod

## Sekretariat & Susunan Komite (S1, migrasi 242)

**Pencocokan PKS** (`kso.cocokkan_pks`, pembungkus `kso.app_cocokkan_pks` peran `sekretaris`). Isian dari
naskah PKS — harga per test, tenor, volume minimum, klausul yang ada. Ditolak bila:

| Cek | Galat |
|---|---|
| tidak ada mandat / mandat kedaluwarsa | `TIDAK_ADA_MANDAT` / `MANDAT_KEDALUWARSA` |
| harga < batas bawah | `KELUAR_MANDAT` |
| tenor > `mandat.tenor_maks_bulan` | `PKS_TIDAK_COCOK: tenor …` |
| volume < `mandat.volume_minimum` | `PKS_TIDAK_COCOK: volume …` |
| salah satu `mandat.klausul_wajib` (kenaikan harga tahunan, lapor jumlah test, denda telat bayar) tak ada | `PKS_TIDAK_COCOK: perlindungan wajib hilang …` |
| ada klausul di `mandat.klausul_dilarang` | `PKS_TIDAK_COCOK: klausul dilarang mandat …` |
| ada klausul khusus RS yang tak pernah diusulkan (`rencana_klausul`) | `PKS_TIDAK_COCOK: klausul di luar usulan …` |

Pembungkus lama `kso.app_catat_pks` (harga saja) **dicabut** supaya tak ada jalan pintas. Isi PKS
disimpan di `rencana_kso.pks_tenor_bulan / pks_volume_minimum / pks_klausul`.

**Susunan Komite**: `public.kso_komite_jabatan` (6 jabatan awal, label saja) + `public.kso_komite_pemegang`
(satu pemegang aktif per jabatan — indeks unik `selesai is null`; ganti orang = tutup baris lama + baris baru).
Agenda WA 14.00 menulis Ketua (`ketua_kso`) & Sekretaris (`sekretaris_kso`) dari sini; jabatan kosong tidak
ditulis. Penawaran pagi dikirim ke pemegang centang Sekretariat **dan** Penawaran (satu pesan per nomor).

Setelah ke prod: **Sync Fitur** (2 kunci baru: `kso-komite-sekretariat`, `kso-komite-susunan`) → centang
per grup → isi Susunan Komite dari layar.

## Format WA sembilan isian + FEE + lampiran PDF Simulator (migrasi 302, 10 Nov 2026)

Keputusan product owner: usulan baru HANYA lewat format berlabel (pengurai deterministik `apps/api/src/repo/kso-format.ts`,
tanpa LLM). Jalur teks bebas (`/kso/ekstrak`) dan voice note dimatikan di API (audio ditandai `kso-suara-nonaktif`, tanpa balasan).

```
#KSO BUDI                      ← nama pengirim sendiri (dicocokkan ke nama/panggilan master + pushname)
1. FASKES : RS CONTOH
2. ALAT : ZYBIO Z50            ← pencarian alat: kode utuh / O↔0 / "Z 50" / merek + angka / kategori → 1 pasti atau 3 saran
3. TES : 700 TEST/BULAN
4. MASA KSO : 36 BULAN
5. PERMINTAAN HARGA : 11.800/TEST
6. FEE : 5%                    ← GPM dari harga × (1 − fee); harga minimum per zona = harga kotor biaya÷(1−g)÷(1−fee)
7. KOMPETITOR : MEREK-MODEL-11.500
8. KLAUSUL : ADA - isinya      ← detail tak dikenali = kode 'lainnya' (gerbang 7 merah)
9. LAMPIRAN : ADA              ← PDF Simulator KSO di chat yang sama ±10 menit (pengirim sama, urutan bebas)
10. STATUS UNIT : RELOKASI IDLE ← templat: BARU / RELOKASI IDLE / EKS KSO / EKS DEMO / REFURBISH / PINJAMAN PRINCIPAL
11. BUKTI VOLUME : REKAP LIS 6 BULAN ← templat: REKAP LIS 6 BULAN / PEMBELIAN REAGEN / SURAT RS (label `data`, gerbang 2)
12. PENDUKUNG : dr. NAMA, JABATAN (mis. kepala instalasi lab)
```

- Sejak 10 Nov (kedua): templat bantuan (`KSO_FORMAT_ISIAN`/`KSO_BANTUAN`, `kso-intake.ts`) dan dialog web "Format #KSO"
  (`FORMAT_KSO`, salinan persis — diuji `kso-komite-daftar.test.ts`) memuat isian 10–12 supaya usulan bisa lengkap SATU pesan;
  tambahan opsional ringkas: `JUMLAH : 2` (> 1 unit), `HARI KERJA : 26` (beda dari default), `ALASAN : …` (hanya bila diminta bot).
  Nilai yang mendaftar beberapa pilihan (templat ditempel apa adanya, pemisah `/` `|` "atau") dan pendukung `dr. NAMA, JABATAN`
  dilaporkan "tidak terbaca", tidak dipilihkan. KOTA tidak ada di templat lagi (lihat migrasi 304 di bawah).

- Susulan: `#KSO D62 LABEL: isi` (PENDUKUNG, STATUS UNIT, ALASAN, KLAUSUL, HARI KERJA, JUMLAH, BUKTI VOLUME/SUMBER, atau salah satu dari 9 label).
- Alat tak pasti → draft BELUM dibuat (alat_kode NOT NULL + FK); isian disimpan di `kso.intake_tertunda`, AM memilih `#KSO ALAT 1` / `#KSO ALAT: Z50` (24 jam).
- PDF dibaca `services/ai /kso/ocr-cprr`, dicocokkan (sales, faskes, alat, tes/bulan, masa, merek kompetitor), disimpan di `kso.rencana_lampiran`.
  Cocok → hari kerja + sumber volume "Lampiran Simulator KSO <tanggal>" (label `data`; Sekretariat tetap verifikasi untuk Forum).
  Koreksi isian lewat WA memicu pencocokan ulang lampiran terakhir (tak perlu kirim PDF ulang).
- Wajib sebelum diajukan (satu daftar `daftarKurang`, dipakai WA + dashboard): 9 isian + pendukung ≥ 1 bertipe + status unit +
  bukti volume + alasan strategis (zona Direktur, kecuali HD) + detail klausul (bila ADA) + lampiran cocok.
  Lengkap → diajukan OTOMATIS (sama dengan `#KSO kirim`, termasuk notifikasi HOD). `#KSO kirim D62` menolak bila masih kurang.
- Dashboard API: `GET /kso-komite/:tab/daftar/belum-lengkap|lolos-tanpa-forum`, detail rencana memuat `fee_persen`, `harga_bersih`,
  `lampiran_terakhir`, `lampiran[]`, `kurang[]`; berkas PDF `GET /kso-komite/:tab/rencana/:id/lampiran/:lid` (izin tab + RLS).
- Uji: `scripts/qa/kso-komite/918_uji_fee_lampiran.sql`, `apps/api/src/repo/kso-format.test.ts`.

### PDF lampiran tidak disimpan (migrasi 305, 10 Nov 2026)

Keputusan product owner: *"PDF lampiran simulator gk perlu simpan, cukup baca aja pakai tesseract, dan tandai kalo
lampiran simulator udah di upload — biar server gk penuh."* Bridge openclaw menulis PDF WA ke `MEDIA_ROOT`
(`~/.openclaw/media/inbound/…`); sesudah dibaca `/kso/ocr-cprr` dan hasilnya TERSIMPAN (commit), API
(`kso-lampiran-berkas.ts`, dipanggil dari `selesaikan` di `kso-intake.ts`) memutuskan:

| Hasil baca | Berkas | DB |
|---|---|---|
| `ok = true` | dihapus | `dibaca_at` terisi (= sudah diunggah) → `berkas_dihapus_at` |
| `pdf-rusak` · `bukan-cprr` · `cprr-tidak-terbaca` (pasti tak terpakai) | dihapus | sama |
| `ocr-tidak-tersedia` · `render-tidak-tersedia` · `ocr-timeout` · `ocr-gagal` · `ai-tak-terjangkau` (HTTP/timeout) · `dry-run` · `berkas-tidak-ada` · galat tak dikenal | **disimpan** | baris tercatat, `dibaca_at` kosong — PDF yang sama boleh dipasangkan lagi oleh `#KSO D12` berikutnya (dibaca ulang) |

- Pagar hapus (semua wajib, kalau tidak berkas dibiarkan + peringatan log): ekstensi `.pdf`, bukan symlink, berkas biasa,
  `realpath` di dalam `realpath(MEDIA_ROOT)` (root sama dengan rute baca lampiran, `mediaRootWa()`), sha256 isi = sha256 yang
  barusan dibaca. ENOENT = sudah tak ada (ditandai). Tak pernah melempar ke alur balasan WA.
- `media_path` dibiarkan (jejak audit); "ada berkas" = `media_path is not null and berkas_dihapus_at is null`.
  `wa_message.media_path` juga dibiarkan: baris PDF sudah diproses (`processed_at`) dan satu PDF dicatat sekali per
  `wa_message_id`, jadi tak ada pengambilan ulang. `app_bot_catat_lampiran` tidak menimpa bacaan final dengan gagal teknis.
- Fungsi: `kso.lampiran_terbaca(jsonb)`, `kso.app_bot_catat_lampiran` (isi 302 + `dibaca_at`),
  `kso.app_bot_tandai_berkas_dihapus(lampiran, am)` (peran `bot_wa`, milik AM, hanya lampiran terbaca, idempoten).
- WA: PDF terbaca → baris "Lampiran simulator diterima ✅" di bawah hitungan gerbang (tanpa angka, tanpa kabar hapus).
- Dashboard: `lampiran[]` memuat `ada_berkas` (false sesudah dihapus), `berkas_dihapus`, `diunggah_at` (= `dibuat_at`),
  `dibaca_at`. Rute berkas → **410** + pesan ramah bila sudah dihapus. Layar: tombol "Buka PDF" hanya bila berkas masih ada;
  selain itu lencana "Lampiran simulator sudah diunggah · dibaca <tanggal jam>" + perbandingan PDF vs WA dari hasil baca.
- Bersih-bersih PDF lama (sekali jalan, di Mac mini): `bash scripts/ops/kso-hapus-berkas-lampiran.sh` (dry-run bawaan,
  daftar saja) → `--apply` (hapus + tandai lewat `kso.app_bot_tandai_berkas_dihapus`). Hanya baris `dibaca_at` terisi
  (diisi migrasi 305 dari `hasil_ocr`), pagar sama. Env `DB` (bawaan `wrg_os_prod`), `MEDIA_ROOT`.
- Uji: `scripts/qa/kso-komite/921_uji_lampiran_tanpa_simpan.sql`, `apps/api/src/repo/kso-lampiran-berkas.test.ts`.

## Balasan WA = 7 gerbang · margin & HPP tak terlihat di luar yang berhak (10 Nov 2026)

Keputusan product owner. **A.** Semua balasan WA ke AM yang menunjukkan keadaan draft (baru, susulan, lampiran
diproses, `#KSO D62`, `#KSO kirim` yang masih kurang) memakai SATU bentuk (`formatBalasanGerbang`, `kso-intake.ts`):

```
D63 · RS CONTOH · Z50 · 4/7 HIJAU

1. GPM deal              ❌ MERAH
2. Volume terbukti       ❌ MERAH (belum ada bukti)
3. Relokasi dulu         ✅ HIJAU
4. Coverage + teknisi    ❌ MERAH (belum ada data)
5. Piutang faskes        ✅ HIJAU
6. Tenor                 ✅ HIJAU
7. Klausul standar       ✅ HIJAU

Kurang: lampiran PDF, pendukung, status unit, alasan
(contoh: #KSO D63 lalu kirim PDF-nya dalam 10 menit)
```

Biner: `hijau` = ✅ HIJAU; `merah` dan `belum` = ❌ MERAH + alasan pendek TANPA angka (`alasanGerbang`, `kso-saring.ts`);
gerbang 1 merah tanpa alasan; KLAUSUL belum dijawab = gerbang 7 MERAH. Lengkap & diajukan otomatis → baris Kurang
diganti hasil jalur dalam kata (`teksHasilAjukan`: ZONA AM / ZONA 2 HOD / ZONA FORUM / ZONA DIREKTUR, tanpa GPM/harga).

**B.** Margin & HPP hanya untuk **HOD Business, Komite, Sekretariat, Direksi** (+ superuser, role admin/direktur,
Finance pengisi angka Bottom Line). TIDAK untuk **AM, HOD Sales, Admin Sales, Teknik**.

- WA ke AM: tanpa GPM %, biaya/tes, cicilan/HPP, harga minimum per zona, volume minimum Forum, dasar GPM, CPRR
  (baris "CPRR vs permintaan harga" dihapus dari `cocokkanLampiran`), harga mandat (zona AM, `#KSO D12 volume 900`).
- WA ke kursi HOD Sales (`kso.hod_untuk` jenis `area`) dan Admin Sales (pagi penawaran): tanpa capex.
  HOD Business & Sekretariat tetap menerima capex.
- API (bukan hanya layar) — `modeSaringTab` (`kso-komite.ts`) + penyaring murni `kso-saring.ts`, untuk
  `GET /kso-komite/:tab`, `/:tab/rencana/:id`, `/:tab/daftar/:filter`:
  - tab `saya` (AM): selalu disaring;
  - tab `hod`, `penawaran`, `teknik`: disaring kecuali akunnya berhak (`bolehLihatAngka`);
  - kolom dibuang: `capex`, `capex_disetujui`, `payback_bulan`, `biaya_instalasi`, `gpm_deal`, `zona_dasar`, `harga_bersih`,
    `angka_gpm` (→ null), harga mandat (`harga_pembuka`/`harga_target`/`harga_lantai`/`capex_maks`; Admin Sales tetap
    menerima `harga_pembuka` = harga di penawaran yang mereka terbitkan), `usulan[].mandat_usulan`, isian OCR biaya
    (`capex_total`, `capex_per_test`, `reagen_per_test`, `qc_per_test`, `base_cost_per_test`, `cprr_per_test`, `markup_persen`),
    peringatan OCR yang menyebut biaya; nilai gerbang 1 → "Memenuhi" / "Belum memenuhi …". Respons diberi `tanpa_angka: true`.
  - berkas PDF Simulator (`/:tab/rencana/:id/lampiran/:lid`) → 403 untuk tab yang disaring (PDF memuat capex/reagen/CPRR).
- Bottom Line Alat & Tinjauan Portofolio: `izinBottomLine(u, eff, konteks)` menolak AM, HOD Sales, Admin Sales walau
  grupnya dicentang `kso-komite-bottomline` lihat (ditegakkan di kode).
- **Jenis HOD** = `kso.hod.jenis` (`bisnis` = HOD Business, `area` = HOD Sales), diisi malam oleh `kso.segarkan_referensi()`
  dari `master_hod.peran` ("Business …" / "Sales …"). Kursi akun = `app_user.hod_key` **dan** `kso.hod_akun.hod_id`
  (keduanya dibaca; memegang kursi Business = boleh). Kursi tak dikenal = disaring (tertutup).
- Uji: `apps/api/src/repo/kso-saring.test.ts`, `kso-intake.test.ts` (penjaga `polaTerlarang`), `kso-jadwal.test.ts`.

## Faskes baru (calon customer) dari #KSO (migrasi 303, 10 Nov 2026)

Keputusan product owner: nama faskes di `#KSO` tidak harus faskes yang sudah ada — bisa customer/faskes baru.
Keputusan faskes untuk usulan baru (`putuskanFaskes`, `kso-format.ts`; dipanggil `cariFaskesBot`, `kso-intake.ts`):

| Hasil pencarian | Tindakan |
|---|---|
| Pasti ke satu faskes master (`cariAkun` → satu `kso.faskes`), atau nama persis sama dengan faskes baru yang belum ditautkan | dipakai |
| Mirip tapi tidak pasti (salah ketik / ambigu; skor ≥ `SKOR_FASKES_MIRIP` 0,5 atau nama yang disebut `cariAkun` ambigu) | draft BELUM dibuat; isian disimpan di `kso.intake_tertunda` (24 jam); balasan maks 3 pilihan + `#KSO FASKES 1` / `#KSO FASKES BARU` / `#KSO FASKES: NAMA` |
| Tidak ada yang mirip | faskes SEMENTARA dibuat langsung, draft jalan |

- Faskes sementara: `kso.faskes` id `BARU-<n>`, `baru = true`, cabang = cabang AM, piutang/tagihan 0 (gerbang 5 hijau
  "Faskes baru — belum ada tagihan"), `kota` dari label opsional `KOTA:` (atau `#KSO D64 KOTA: …`) atau dari PDF Simulator,
  `dibuat_oleh_am`, `dibuat_at`. Nama sama (tanpa beda huruf besar/spasi) dipakai ulang, tidak digandakan. Tulis hanya lewat
  `kso.app_bot_buat_faskes_baru` / `kso.app_bot_isi_kota_faskes` (peran bot_wa, pola 227).
- Isian tertunda menampung alat DAN faskes: `faskes_id` kosong + `faskes_saran` berisi = faskes ditanya; `faskes_id` kosong tanpa
  pilihan = faskes baru dibuat saat draft jadi; `alat_kode` kosong = alat ditanya. Urutan: faskes dulu, lalu alat
  (`pertanyaanTertunda`). PDF yang dikirim bersama pesan asli disimpan (`lampiran_wa`/`lampiran_path`) dan diproses saat draft jadi.
- Balasan: `D64 · RS UJI COBA (faskes baru) · Z3 · 5/7 HIJAU` + catatan "dicatat sebagai FASKES BARU (calon customer)". PDF:
  nama faskes PDF dicocokkan ke nama yang ditulis AM (= nama faskes sementara); kota kosong diisi dari PDF.
- `kso.segarkan_referensi()` tidak diubah: hanya meng-upsert id = `crm_account.account_id`, tak pernah menghapus → baris `BARU-…`
  tak tersentuh. CHECK `faskes_baru_id_ck` (`baru ⇔ id 'BARU-%'`). Konsumen `faskes_id` lain (231 bulan-6, 280 mandat untuk
  deal) membandingkan teks → faskes sementara tak cocok ke akun mana pun sampai ditautkan.
- Tautkan ke akun master (Sekretariat / Komite, tab `sekretariat`/`agenda`): `POST /kso-komite/rencana/:id/tautkan-faskes {akun}`
  → `kso.app_tautkan_faskes`: semua usulan + isian tertunda pindah ke akun master, baris sementara menyimpan `ditautkan_ke/at/oleh`,
  gerbang draft terbuka dihitung ulang (usulan yang sudah diajukan tidak). Akun master harus sudah ada di `kso.faskes`
  (customer baru masuk sesudah penyegaran malam). Detail rencana memuat `faskes_saran_master` (5 akun termirip) untuk tab itu.
- Dashboard: `faskes_baru` + `faskes_kota` di antrean, daftar belum-lengkap/lolos, detail → lencana "Faskes baru".
- Uji: `scripts/qa/kso-komite/919_uji_faskes_baru.sql`, `apps/api/src/repo/kso-faskes-baru.test.ts`.
- **Kota tidak ditanyakan (migrasi 304, 10 Nov 2026)** — keputusan product owner: "kota bisa dicek dari kota customer ataupun
  area AM". Faskes master: kota/cabang dari master customer (`area_customer`, 228), tak ada perubahan. Faskes sementara tanpa
  label KOTA: `kota` = `kso.am.cabang` pengusul (area AM — sumber yang sama dengan `faskes.cabang`), `kso.faskes.kota_dari_area
  = true`. Kota dari PDF Simulator atau label `KOTA:` (masih diterima diam-diam) mengganti default itu; kota tertulis tak pernah
  ditimpa. Baris balasan "Kota faskes belum ada — tulis #KSO Dxx KOTA" dihapus; KOTA untuk faskes master diabaikan tanpa balasan.
  Uji: `scripts/qa/kso-komite/920_uji_kota_area_am.sql`.

## SPH KSO dari "Terbitkan penawaran" (migrasi 312, issue #2297, 12 Nov 2026)

Keputusan product owner: setiap penawaran yang terbit — mandat Direksi, zona AM, zona HOD — langsung menghasilkan **Surat
Penawaran Harga KSO** bernomor, **ditandatangani Direktur**, **berlaku 30 hari**, harga per test **belum termasuk PPN 11%**.

- Aksi `penawaran` (Sekretariat / Admin Sales cadangan): `POST /kso-komite/rencana/:id/penawaran {harga, ttd_user_id?}` →
  `kso.app_terbitkan_penawaran` lalu, di transaksi yang sama, nomor diambil dari penghitung SPH bersama
  (`public.sph_pengaturan`, `lib/sph-cetak.ts ambilNomor` — satu urutan surat penawaran perusahaan) dan dicatat lewat
  `kso.app_catat_sph`. Gagal mencatat SPH = penawaran ikut batal.
- Penanda tangan: akun aktif grup `direktur` (atau role `direktur`); default = Direktur yang memutus rencana
  (`kso.putusan_direksi_catatan.oleh_user`), selain itu yang pertama. Nama dari `app_user` (tak bisa diketik bebas); jabatan
  kosong → "Direktur". Tanpa akun Direktur → penawaran ditolak dengan pesan jelas.
- `kso.sph` = **snapshot** isi surat: harga/test, jumlah unit, masa KSO (tenor usulan, dibatasi tenor maks mandat), volume
  minimum & klausul wajib dari mandat, nama faskes/kota/alat, berlaku_sampai = hari ini + 30, penanda tangan. Nomor unik.
  RLS baca = `kso.boleh_lihat(rencana_id)`; tulis hanya lewat fungsi (pola 227/302).
- PDF dibuat server (pdfkit, `repo/kso-sph-pdf.ts`, kop & gaya sama dengan SPH penjualan): perihal Penawaran KSO, tabel alat ·
  jumlah · masa KSO · harga per test + terbilang, ketentuan (PPN, masa KSO sejak serah terima, volume minimum, kalimat untuk
  `eskalasi_tahunan`/`lapor_test`/`denda_telat`, PKS, masa berlaku), tanda tangan Direktur. Tak ada angka internal (HPP,
  margin, batas bawah). `GET /kso-komite/:tab/rencana/:id/sph/:sid` (BFF meneruskan biner, pola lampiran 302).
- Layar: form "Terbitkan penawaran + SPH KSO" (harga + pilihan Direktur), bagian "SPH KSO" di detail (nomor, harga, masa,
  penanda tangan, berlaku/kedaluwarsa, tombol Unduh SPH) untuk semua tab yang boleh melihat rencananya.
- Uji: `scripts/qa/kso-komite/923_uji_sph.sql`, `apps/api/src/repo/kso-sph.test.ts`.

## Loloskan usulan belum lengkap ke agenda forum (migrasi 329, issue #2383, 17 Nov 2026)

Putusan Direktur: kelengkapan data usulan #KSO boleh dilengkapi saat forum, jadi draft yang isiannya belum lengkap tidak perlu
tertahan di "Belum lengkap".

- Tombol **Loloskan ke agenda forum** di jendela usulan (termasuk yang dibuka dari daftar Belum lengkap) untuk status
  **DRAFT** dan **DITAHAN**; aksi `POST /kso-komite/rencana/:id/loloskan-forum {alasan?}` — tab Agenda (Komite), Sekretariat,
  Direksi (`kso.app_loloskan_ke_forum`, peran komite/sekretaris/direksi). Catatan opsional (≤ 500 huruf), terisi otomatis.
- `kso.loloskan_ke_forum`: DRAFT/DITAHAN → DIAJUKAN → **JALUR_FORUM** tanpa syarat kelengkapan `kso.ajukan` (volume, harga,
  tenor, pendukung, alasan strategis). Nomor KSO terbit; gerbang & zona dihitung sebisanya (galat diabaikan), zona minimal
  **Forum**; jejak `diloloskan_at/oleh/alasan` + `alasan_forum`. Detail usulan menampilkan kotak "Diloloskan ke forum".
- `kso.susun_agenda`: usulan yang diloloskan **didahulukan** di Agenda A dan **tidak tertahan** aturan 285 (bukti volume
  belum diverifikasi). Batas `agenda_a_maks` per forum tetap berlaku; batas jam 14.00 hari forum tetap.
- Data yang masih kurang di forum: Komite memilih **Ditahan** + data kurang → AM melengkapi (`lengkapi_draft` terbuka di
  DITAHAN) → diajukan biasa atau diloloskan lagi.
- Uji: `scripts/qa/kso-komite/924_uji_loloskan_forum.sql`, `apps/api/src/repo/kso-komite.test.ts`.

## Editor WYSIWYG untuk isian teks (issue #2388, 17 Nov 2026)

Permintaan user: isian teks bebas di jendela usulan Komite KSO memakai editor WYSIWYG. Format lengkap (keputusan user): tebal,
miring, coret, judul/subjudul, daftar berbutir & bernomor, kutipan, tautan, tabel (tambah/hapus baris & kolom).

- Komponen `components/kso-komite/editor-teks.tsx`: `EditorTeks` (TipTap v3 + `@tiptap/markdown`, `immediatelyRender: false`
  untuk SSR) dan `TeksKaya` (react-markdown + remark-gfm; HTML mentah tidak dirender, tautan di tab baru). Isian tautan lewat
  `usePrompt` (bukan popup browser).
- Disimpan sebagai **markdown** di kolom teks yang sama — tanpa ubah skema; teks polos lama terbaca apa adanya.
- Dipakai di: alasan/catatan, syarat, dan data kurang (Usulan Komite) · catatan/syarat/alasan Putusan Direksi · putusan &
  pendapat HOD · tarik ke forum · catat kalah · verifikasi bukti Sekretariat · loloskan ke forum. Tampilan di detail usulan
  (HOD, usulan komite, putusan Direksi, kotak diloloskan) memakai `TeksKaya`; peringatan satu baris dan balasan WhatsApp
  (`alasan_forum`) memakai `teksPolos` (`apps/web/src/lib/teks-polos.ts` ↔ `apps/api/src/lib/teks-polos.ts`).
- Isian pendek tetap kotak biasa: siapa melengkapi, tanggal, nomor seri, catatan Bottom Line, nama jabatan.
- Migrasi 331: batas catatan "loloskan ke forum" 500 → 5.000 huruf (markdown bertabel).

## Catatan putusan Direksi terbatas + log pembuka (migrasi 351, mandat Direktur Des 2026)

- **Pembaca catatan** (`putusan_direksi_catatan.catatan`, `pengecualian_pks.catatan_direksi`): akun aktif ber-role `direktur` dan
  pemegang aktif jabatan `sekretaris_kso` di Susunan Komite. Admin, superuser, Ketua, dan Cadangan Sekretaris tidak termasuk.
  Yang lain melihat status, putusan, waktunya, dan **Syarat**.
- **Memutus di tab Putusan Direksi = Direktur saja** (atau centang eksplisit di Akses Grup). Superuser hanya melihat tab itu.
- **Ditegakkan database**: `wrg_app` tak punya hak SELECT pada kedua kolom itu; satu-satunya jalan = `kso.app_catatan_direksi`.
  Jangan `grant select on all tables in schema kso to wrg_app` (membuka lagi; dijaga uji 929).
- **Kolom `syarat`** (wajib untuk putusan Bersyarat) terpisah dari catatan. Putusan Bersyarat sebelum 351 disalin sekali oleh
  Direksi/Sekretaris lewat form di detail usulan (aksi `isi-syarat`); tak bisa ditimpa.
- **Log pembuka** `kso.catatan_direksi_log`: satu baris tiap detail usulan bercatatan dibuka pembaca di dashboard. Cek:
  `select l.at, l.nama, r.nomor, l.peran from kso.catatan_direksi_log l join kso.rencana_kso r on r.id = l.rencana_id order by l.at desc`
  (nama disalin ke log karena connector/`wrg_readonly` tak boleh membaca `app_user`)
- **Di luar log**: pembacaan lewat `wrg_readonly` (connector Direktur) — jejaknya di log audit connector — dan akses langsung ke server.
- Uji: `scripts/qa/kso-komite/929_uji_catatan_direksi.sql`, `apps/api/src/repo/kso-komite.test.ts`.
