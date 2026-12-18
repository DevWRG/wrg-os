"""rapikan_tanggal_ocr — F-CASHIN.

Regresi insiden 18 Des 2026: koran Bank Index 17/12 (PDF gambar → OCR) tersimpan
bertanggal 18 Des karena model memungut 'Tanggal Download 18-Dec-2026 / 09:04:02',
dan jam download itu ditulis ke setiap baris mutasi.

Dijalankan stdlib `unittest`, sama seperti test_koran_bni.py.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.koran import merge_ocr_pages, parse_ocr_json, rapikan_tanggal_ocr  # noqa: E402


def ocr(**kw):
    base = {"lines": [{"urut": 1, "waktu": "2026-12-18 09:04:02", "deskripsi": "LoanDropping SETOR", "debit": 0, "kredit": 511293179}]}
    base.update(kw)
    return base


class TestRapikanTanggalOcr(unittest.TestCase):
    def test_periode_satu_hari_menimpa_tanggal_download(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-18", periode_dari="2026-12-17", periode_sampai="2026-12-17",
                                    dicetak="2026-12-18 09:04:02"))
        self.assertEqual(r["tanggal"], "2026-12-17")
        self.assertIsNone(r["lines"][0]["waktu"])
        self.assertNotIn("parse_error", r)

    def test_tanpa_periode_tanggal_sama_dengan_cetak_ditolak(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-18", dicetak="2026-12-18 09:04:02"))
        self.assertIsNone(r["tanggal"])
        self.assertIn("tanggal download", r["parse_error"])

    def test_tanpa_periode_tanggal_beda_dari_cetak_dibiarkan(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-17", dicetak="2026-12-18 09:04:02"))
        self.assertEqual(r["tanggal"], "2026-12-17")

    def test_jam_mutasi_asli_tidak_dibuang(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-17", periode_dari="2026-12-17", periode_sampai="2026-12-17",
                                    dicetak="2026-12-18 09:04:02",
                                    lines=[{"urut": 1, "waktu": "2026-12-17 14:21:07", "debit": 1, "kredit": 0}]))
        self.assertEqual(r["lines"][0]["waktu"], "2026-12-17 14:21:07")

    def test_periode_multi_hari_baris_tersebar_ditolak(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-18", periode_dari="2026-12-16", periode_sampai="2026-12-17",
                                    lines=[{"urut": 1, "waktu": "2026-12-16 10:00:00"}, {"urut": 2, "waktu": "2026-12-17 10:00:00"}]))
        self.assertIsNone(r["tanggal"])
        self.assertIn("periode lebih dari satu hari", r["parse_error"])

    def test_tanpa_info_cetak_dan_periode_tak_berubah(self):
        r = rapikan_tanggal_ocr(ocr(tanggal="2026-12-17"))
        self.assertEqual(r["tanggal"], "2026-12-17")
        self.assertEqual(r["lines"][0]["waktu"], "2026-12-18 09:04:02")

    def test_field_baru_lolos_parse_dan_merge(self):
        p = parse_ocr_json('{"tanggal": "2026-12-18", "periode_dari": "2026-12-17", "periode_sampai": "2026-12-17", '
                           '"dicetak": "2026-12-18 09:04:02", "lines": []}')
        m = merge_ocr_pages([p, parse_ocr_json('{"lines": []}')])
        self.assertEqual((m["periode_dari"], m["periode_sampai"], m["dicetak"]), ("2026-12-17", "2026-12-17", "2026-12-18 09:04:02"))
        self.assertEqual(rapikan_tanggal_ocr(m)["tanggal"], "2026-12-17")


if __name__ == "__main__":
    unittest.main()
