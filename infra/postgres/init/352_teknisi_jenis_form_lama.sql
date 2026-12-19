-- 352 — F175 Plan & Report Teknisi: jenis kunjungan dari Google Form "Kegiatan Teknisi" yang belum punya padanan.
--
-- Laporan teknisi pindah dari Google Form ke WA #PLAN/#REPORT mulai 21 Des 2026 (keputusan Direktur 18 Des 2026).
-- Isian form Nov–Des 2026 memakai jenis Survey, Pendampingan (termasuk "Pantau after Service"), Kirim Mesin
-- (termasuk "Cek Alat Setelah Pengiriman"), Pindah Alat, dan Aplikasi Reagen (±5% isian); parser menolaknya
-- sehingga laporan tak tersimpan. Jenis baru ini dicatat apa adanya, tanpa efek otomatis ke jadwal/tiket/install.
-- Idempoten: aman dijalankan ulang.

ALTER TABLE teknisi_plan_item DROP CONSTRAINT IF EXISTS teknisi_plan_item_jenis_check;
ALTER TABLE teknisi_plan_item ADD CONSTRAINT teknisi_plan_item_jenis_check CHECK (jenis IN (
  'PM','Service','Install','Uji Fungsi','Tarik Alat','Training','Kalibrasi','Call','Prepare','Administrasi',
  'Survey','Pendampingan','Kirim Alat','Pindah Alat','Aplikasi Reagen'));
ALTER TABLE teknisi_kunjungan_alat DROP CONSTRAINT IF EXISTS teknisi_kunjungan_alat_jenis_check;
ALTER TABLE teknisi_kunjungan_alat ADD CONSTRAINT teknisi_kunjungan_alat_jenis_check CHECK (jenis IN (
  'PM','Service','Install','Uji Fungsi','Tarik Alat','Training','Kalibrasi','Call','Prepare','Administrasi',
  'Survey','Pendampingan','Kirim Alat','Pindah Alat','Aplikasi Reagen'));
