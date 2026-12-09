"""Pembaca PDF sertifikat maintenance/kalibrasi — app/kalibrasi.py.

Teks SINTETIS (repo publik — nomor, faskes, SN, dan nama FIKTIF), tapi bentuk
dan urutannya meniru keluaran pypdf pada sertifikat asli yang diuji 9 Des 2026:
label template tidak terbaca, urutan baris isian berbeda per berkas, tanggal
bisa menempel di ujung kalimat, kalimat terbungkus ke baris baru ("baik."),
dan blok tanda tangan di akhir. Dijalankan stdlib `unittest`.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.kalibrasi import urai_sertifikat  # noqa: E402

HEMATO = """NO. 0101/WRG/TEK/I-I/27
Dan setelah dilakukan service dan maintenance meliputi
1. Cleaning chamber
2. Pembersihan Apperture
3. Pengecekan Mechanic yang meliputi :
\uf0b7 Neddle Catridge
di kerjakan Quality control dengan hasil baik. Alat dinyatakan siap dan dapat
dioperasionalkan dengan baik. 05 Januari 2026
Hematology Analyzer 3 Diff
Merek H90
HX990011223
Klinik Contoh Sehat Sentosa
10 Januari 2026 – 31 Desember 2026
Budi Contoh, A.Md
( Jabatan Contoh
Divisi Contoh )
"""

URIN_ACAK = """NO.0102/WRG/TEK/ II-II/27
Setelah dilakukan maintenance dan dilakukan Quality Control, alat
dinyatakan siap dan dapat beroperasional dengan baik.
02 Pebruari 2026
RSUD Kabupaten Fiktif
11 Februari 2026 - 11 Agustus 2026
Urine Analyzer
U77K900
Strip R 10
Budi Contoh, A.Md
( Jabatan Contoh )
"""

KALIMAT_TERBUNGKUS = """NO. 0103/WRG/TEK/III-III/27
Dan setelah dilakukan service dan maintenance, di kerjakan sample
dengan hasil baik. Alat dinyatakan siap dan dapat dioperasionalkan dengan
baik.
03 Maret 2026
Self Test Analyzer A1c
Merek A1c Mini
AB12CD3400099
Puskesmas Contoh Barat
04 Maret 2026 – 04 Maret 2027
Budi Contoh
( Jabatan )
"""


class UraiSertifikat(unittest.TestCase):
    def test_bersih(self):
        r = urai_sertifikat(HEMATO)
        self.assertEqual(r["nomor"], "0101/WRG/TEK/I-I/27")
        self.assertEqual(r["tanggal"], "2026-01-05")
        self.assertEqual(r["berlaku_mulai"], "2026-01-10")
        self.assertEqual(r["berlaku_sampai"], "2026-12-31")
        self.assertEqual(r["sn_kandidat"], ["HX990011223"])
        self.assertEqual(r["faskes"], "Klinik Contoh Sehat Sentosa")
        self.assertEqual(r["kategori"], "Hematology Analyzer 3 Diff")
        self.assertEqual(r["model"], "Merek H90")

    def test_urutan_acak_dan_ejaan_bulan(self):
        r = urai_sertifikat(URIN_ACAK)
        self.assertEqual(r["nomor"], "0102/WRG/TEK/II-II/27")
        self.assertEqual(r["tanggal"], "2026-02-02")
        self.assertEqual((r["berlaku_mulai"], r["berlaku_sampai"]), ("2026-02-11", "2026-08-11"))
        self.assertEqual(r["faskes"], "RSUD Kabupaten Fiktif")
        self.assertEqual(r["kategori"], "Urine Analyzer")
        self.assertEqual(r["model"], "Strip R 10")
        self.assertEqual(r["sn_kandidat"], ["U77K900"])

    def test_kalimat_terbungkus_bukan_model(self):
        r = urai_sertifikat(KALIMAT_TERBUNGKUS)
        self.assertEqual(r["model"], "Merek A1c Mini")
        self.assertEqual(r["sn_kandidat"], ["AB12CD3400099"])
        self.assertEqual(r["faskes"], "Puskesmas Contoh Barat")

    def test_tanda_tangan_dibuang(self):
        r = urai_sertifikat(HEMATO)
        self.assertNotIn("Budi", str(r))

    def test_checklist_tanpa_bullet_bukan_model(self):
        r = urai_sertifikat(HEMATO.replace("\uf0b7 ", ""))
        self.assertEqual(r["model"], "Merek H90")

    def test_teks_kosong(self):
        r = urai_sertifikat("")
        self.assertIsNone(r["nomor"])
        self.assertEqual(r["sn_kandidat"], [])


if __name__ == "__main__":
    unittest.main()
