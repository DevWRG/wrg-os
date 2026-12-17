# F170 Komite KSO — uji schema `kso`

Implementasi rujukan dari Paket Komite KSO v1.0 (Direktur, 15 Okt 2026), diterjemahkan ke stack WRG-OS.

| Berkas | Isi |
|---|---|
| `infra/postgres/init/224–226` | Skema, fungsi, view — salinan apa adanya dari paket (`001`–`003`) + ambang awal `kso.parameter` |
| `infra/postgres/init/227` | Hak akses versi WRG-OS (pengganti `005_akses_supabase.sql`) |
| `infra/postgres/init/242` | Peran Sekretaris (penawaran, pencocokan PKS penuh, kalah) + antrean Sekretariat + tabel Susunan Komite (`public.kso_komite_jabatan/_pemegang`) |
| `infra/postgres/init/233` | `kso.hod_akun`: akun login → kursi HOD khusus Komite KSO (tanpa mengubah `app_user.hod_key`/cakupan menu lain) |
| `infra/postgres/init/232` | Label sumber volume (`kso.tebak_label_sumber` + trigger, koreksi manusia tak ditimpa) + `v_kpi_am` tanpa nol palsu |
| `infra/postgres/init/231` | Jadwal: batas HOD 1 hari kerja (master_holiday), job idempoten `app_job_*` (akun mesin `job-jadwal`), notifikasi sekali kirim, verifikasi bulan ke-6 |
| `infra/postgres/init/230` | Peran pengguna web dari Akses Grup (GUC `wrg.kso_peran`/`wrg.kso_ref` diisi API sesudah cek izin tab) + jejak pelaku `oleh_user` |
| `infra/postgres/init/229` | `kso.lengkapi_draft` + pembungkus bot; jumlah & klausul wajib DINYATAKAN sebelum `#KSO kirim`; akun `bot-wa` |
| `infra/postgres/init/228` | `kso.segarkan_referensi()` — isi referensi dari tabel OS + klausul khusus + perbaikan gerbang 3 |
| `004_data_contoh.sql` | Data contoh untuk uji saja — angka FIKTIF, jangan dimuat ke dev/prod |
| `900_uji.sql` | 67 uji alur (dari paket, hanya harga Z3 diganti angka fiktif) |
| `901_uji_akses_wrg.sql` | 22 uji hak akses (terjemahan `901_uji_akses.sql` + 2 uji tanpa-identitas) |
| `902_uji_referensi.sql` | 13 uji pemetaan OS → kso dengan tabel OS tiruan (angka fiktif) |
| `903_uji_lengkapi_draft.sql` | 16 uji melengkapi draft lewat WA sebagai `bot_wa` |
| `907_uji_hod_akun.sql` | 4 uji tautan HOD: baca tanpa identitas, tulis hanya owner |
| `906_uji_label_kpi.sql` | 14 uji label sumber & KPI NULL bila belum ada data |
| `905_uji_jadwal.sql` | 17 uji hari kerja, idempotensi job, notifikasi sekali, verifikasi bulan-6 konservatif |
| `908_uji_sekretariat_susunan.sql` | 23 uji Sekretaris: penawaran, tiap ketidakcocokan PKS ditolak, PKS cocok tersimpan, Direksi/Admin Sales tak bisa catat PKS, satu pemegang aktif per jabatan |
| `928_uji_baca_readonly.sql` | Migrasi 350: wrg_readonly baca semua tabel/view kso (policy `baca_readonly`), tak bisa tulis, tak ada fungsi kso ber-EXECUTE PUBLIC; tabel kso ber-RLS baru WAJIB punya policy `baca_readonly` |
| `929_uji_catatan_direksi.sql` | Migrasi 351: catatan putusan Direksi hanya Direksi & Sekretaris KSO (per orang, bukan per tab), tiap pembukaan tercatat, syarat terpisah & terbaca semua |
| `904_uji_peran_akses_grup.sql` | 12 uji peran web dari GUC: tak bisa klaim bot_wa / peran karangan, AM & HOD dibatasi ref, jejak pelaku |

```bash
# Postgres sekali pakai, BUKAN server yang memuat wrg_os_dev/prod
PGHOST=127.0.0.1 PGPORT=5544 PGUSER=postgres bash scripts/qa/kso-komite/jalankan_uji.sh
# → Ringkasan: 184 LULUS, 0 GAGAL (galat SQL apa pun dihitung GAGAL)
```

## Padanan Supabase → WRG-OS

| Paket (Supabase) | WRG-OS |
|---|---|
| `auth.uid()` | `kso.uid_saya()` = GUC transaksi `wrg.kso_user`; API mengisinya dengan `set_config('wrg.kso_user', <JWT sub>, true)` |
| role `authenticated` | `wrg_app` |
| role `anon` | tak ada padanan; `wrg_demo_app` / PUBLIC tanpa hak. `wrg_readonly` sejak 350 = baca SEMUA (connector Direktur), tulis tetap nol |
| `service_role` lolos pagar peran | dihapus — job terjadwal diberi hak eksplisit (Tahap 5) |
| `kso.pengguna.auth_uid uuid` | `kso.pengguna.user_id text` (= `master_user.id`) |

Aplikasi tidak pernah `UPDATE` tabel `kso` langsung: `wrg_app` hanya punya `SELECT` (lewat RLS) dan `EXECUTE` pada pembungkus `kso.app_*`.
