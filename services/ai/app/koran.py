"""F-CASHIN — pembaca rekening koran harian (PDF) per bank.

Dipakai endpoint /parse-koran. Tugas modul ini MURNI membaca dokumen: keluaran
berupa header statement + daftar baris mutasi apa adanya. Klasifikasi bisnis
(mana uang masuk riil, mana dana puteran WRG) dikerjakan apps/api, bukan di
sini — pemisahan yang sama seperti DOC #KLAIM (LLM/OCR mengekstrak, aturan +
manusia yang memutuskan artinya).

Dua jalur baca, dan urutannya penting:

  1. PARSER TEKS (deterministik). 13 dari 21 file contoh punya teks digital
     presisi. Meng-OCR file semacam itu hanya menambah risiko salah digit
     tanpa manfaat, jadi parser selalu dicoba lebih dulu.

  2. OCR VISION (fallback). 8 file sisanya dicetak lewat "Microsoft Print To
     PDF" yang menggambar teks sebagai kurva — nol operator teks, tanpa objek
     /Font, jadi TIDAK ada apa pun yang bisa diekstrak (diperiksa langsung:
     INDEX 131 020926.pdf isinya 990 KB perintah kurva, Tj/TJ/BT = 0).
     Halaman dirender jadi gambar lalu dibaca model vision.

Sampai Okt 2026 HANA dan NIAGA selalu jatuh ke OCR vision padahal PDF-nya
punya teks — Hana tak punya parser, dan urutan-baca CIMB Niaga membocorkan
kolom ("0.00FD TR (CR) TO"). Keduanya kini punya parser teks (NIAGA lewat
mode tata letak), jadi OCR vision tinggal untuk PDF tanpa teks.

Tesseract (lokal, tanpa token) sudah diuji sebagai pengganti OCR vision dan
DITOLAK (1 Okt 2026, 45 koran prod dirender jadi gambar): nominal terbaca
benar setelah checksum + rantai saldo, tapi deskripsi rusak — 'WAHANA RIZ
03210186' terbaca 'MESSY', nomor rekening hilang. apps/api memakai digit
nomor rekening di deskripsi sebagai bukti dana puteran (berbauInternal),
jadi deskripsi yang salah membuat klasifikasi salah tanpa checksum apa pun
yang bisa menangkapnya.

Setiap statement bank mencetak totalnya sendiri (Total Credit / Total Amount
Credited / Total Kredit). Itu dipakai sebagai CHECKSUM: kalau jumlah baris
hasil baca tidak sama dengan total tercetak, hasilnya ditandai gagal supaya
apps/api menahannya dari resume Direktur. Angka yang salah tanpa peringatan
lebih buruk daripada tidak ada angka.
"""

from __future__ import annotations

import io
import json
import re
import struct
import zlib
from typing import Any, Dict, List, Optional, Tuple

# ── util angka ───────────────────────────────────────────────────────────────
# Dua format hidup berbarengan di dokumen yang sama-sama harus dibaca:
#   Bank Jatim / Mandiri / CIMB : 1,234,567.89  (koma ribuan, titik desimal)
#   Bank Index                  : 1.234.567,89  (titik ribuan, koma desimal)
# Karena itu TIDAK ada satu fungsi "parse angka" generik — pemanggil wajib
# memilih sesuai bank. Salah pilih menggeser nilai 100x tanpa error.

_NUM_US = re.compile(r"-?\d{1,3}(?:,\d{3})*\.\d{2}|-?\d+\.\d{2}")
_NUM_ID = re.compile(r"-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}")


def num_us(s: Optional[str]) -> Optional[float]:
    """'1,234,567.89' -> 1234567.89"""
    if s is None:
        return None
    t = s.strip().replace(",", "")
    try:
        return float(t)
    except ValueError:
        return None


def num_id(s: Optional[str]) -> Optional[float]:
    """'1.234.567,89' -> 1234567.89 (juga menangani '-12.978.687.120,99')"""
    if s is None:
        return None
    t = s.strip().replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def _flat(text: str) -> str:
    """Ratakan whitespace. Deskripsi transaksi sering terpotong ke baris baru di
    tengah kata-kata ('KU- RSUD SUKOWATI\\nTANGEN'), dan jam bisa terbelah
    ('23:59:\\n00'). Meratakan dulu membuat satu regex per baris transaksi
    cukup, tanpa logika penyambung baris yang rapuh."""
    return re.sub(r"[ \t]+", " ", text.replace("\r", "")).replace("\n", " ")


def _round2(x: float) -> float:
    return round(x + 0.0, 2)


def _sum_close(a: float, b: Optional[float], tol: float = 0.01) -> bool:
    """Bandingkan dua nominal rupiah. Toleransi 1 sen — pembulatan float, bukan
    kelonggaran terhadap selisih nyata."""
    if b is None:
        return False
    return abs(_round2(a) - _round2(b)) <= tol


_BULAN_EN = {
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "jun": 6, "jul": 7, "aug": 8,
    "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dec": 12,
}


def _iso_date(y: int, m: int, d: int) -> str:
    return "%04d-%02d-%02d" % (y, m, d)


_WAKTU_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$")
_WAKTU_DMY = re.compile(r"^(\d{2})[/-](\d{2})[/-](\d{4})(?:\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$")
_WAKTU_JAM = re.compile(r"^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$")


def normalisasi_waktu(raw: Any, tanggal: Optional[str]) -> Optional[str]:
    """Paksa waktu transaksi ke 'YYYY-MM-DD HH:MM:SS' (atau None).

    Kolom bank_statement_line.waktu bertipe timestamptz, dan driver Postgres di
    API mengubah string lewat new Date(). String yang tak dikenali JS — mis.
    '24/09/2026 18.25.14' seperti tercetak di koran BNI, yang disalin apa
    adanya oleh OCR — membuat SELURUH ingest melempar 'Invalid time value'
    (insiden 25 Sep 2026). Jam saja ('18:25:14') dilengkapi tanggal statement.
    Format lain dibuang jadi None: kehilangan jam jauh lebih murah daripada
    kehilangan seluruh file."""
    if not isinstance(raw, str):
        return None
    s = raw.strip()
    m = _WAKTU_ISO.match(s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        jam = m.group(4, 5, 6)
    elif _WAKTU_DMY.match(s):
        m = _WAKTU_DMY.match(s)
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        jam = m.group(4, 5, 6)
    else:
        m = _WAKTU_JAM.match(s)
        if not m or not tanggal or not re.match(r"^\d{4}-\d{2}-\d{2}$", tanggal):
            return None
        y, mo, d = (int(x) for x in tanggal.split("-"))
        jam = m.group(1, 2, 3)
    hh, mi, ss = int(jam[0] or 0), int(jam[1] or 0), int(jam[2] or 0)
    if not (1 <= mo <= 12 and 1 <= d <= 31 and hh < 24 and mi < 60 and ss < 60):
        return None
    return "%s %02d:%02d:%02d" % (_iso_date(y, mo, d), hh, mi, ss)


# ── deteksi bank ─────────────────────────────────────────────────────────────
# Sidik jari diambil dari teks header yang dicetak sistem e-banking masing-masing,
# BUKAN dari nama file. Nama file di folder sumber terbukti tidak bisa dipercaya:
# ada 'BNI 310823.pdf' (seharusnya 310826) dan 'BJTM 030926 pdf' (ekstensi rusak).

def detect_bank(text: str) -> Optional[str]:
    t = text.lower()
    if "transaction inquiry" in t and "account organization unit" in t:
        return "BJTM"
    # BNI memakai judul 'TRANSACTION INQUIRY' yang SAMA dengan Bank Jatim, jadi
    # urutannya penting: BJTM dinilai lebih dulu lewat penanda miliknya sendiri.
    # Pembeda BNI dipilih yang positif ('Journal No.' = nama kolomnya), bukan
    # "BJTM tapi tanpa account organization unit" — sidik jari negatif akan
    # menangkap bank lain mana pun yang kebetulan memakai judul itu.
    #
    # Kata 'BNI' sendiri TIDAK bisa dipakai: logonya gambar, tak pernah muncul
    # sebagai teks. Bukti transfer BNI ('TRANSACTION HISTORY') juga tidak cocok
    # di sini — memang tak boleh, itu bukan rekening koran.
    if "transaction inquiry" in t and "journal no" in t:
        return "BNI"
    if "kopra by mandiri" in t or ("account statement summary" in t and "opening balance" in t):
        return "MDR"
    if "mutasi rekening" in t and "saldo terblokir" in t:
        return "INDEX"
    if "daily statement of account" in t or "ledger balance" in t:
        return "NIAGA"
    # 'Transaction History' saja tidak cukup — bukti transfer BNI memakai judul
    # itu juga. Kolom 'Billing ID (VA)' khas ekspor Hana.
    if "account transaction history" in t and "billing id" in t:
        return "HANA"
    return None


# ── Bank Jatim ───────────────────────────────────────────────────────────────
# Baris: <no> <dd/mm/yyyy> <hh:mm:ss> <dd/mm/yyyy> <deskripsi> IDR <debit> <kredit> <saldo> <ref>
# Deskripsi non-greedy sampai penanda ' IDR ' — itu pemisah kolom yang stabil,
# jadi deskripsi boleh memuat spasi/angka/garis miring sebebasnya.
_BJTM_ROW = re.compile(
    r"(?P<no>\d{1,3})\s+(?P<post>\d{2}/\d{2}/\d{4})\s+(?P<jam>\d{2}:\s?\d{2}:\s?\d{2})\s+"
    r"(?P<eff>\d{2}/\d{2}/\d{4})\s+(?P<desc>.*?)\s+IDR\s+"
    r"(?P<debit>[\d,]+\.\d{2})\s+(?P<kredit>[\d,]+\.\d{2})\s+(?P<saldo>[\d,]+\.\d{2})\s+(?P<ref>\S+)"
)


def parse_bjtm(text: str) -> Dict[str, Any]:
    flat = _flat(text)
    out: Dict[str, Any] = {"bank_kode": "BJTM", "lines": []}

    m = re.search(r"Account\s*:\s*(\d+)\s*/", flat)
    out["no_rekening"] = m.group(1) if m else None
    m = re.search(r"Account\s*:\s*\d+\s*/\s*(.*?)\s*\(", flat)
    out["nama_pemilik"] = m.group(1).strip() if m else None
    m = re.search(r"Account Organization Unit\s*:\s*(.*?)\s+Period", flat)
    out["cabang"] = m.group(1).strip() if m else None

    m = re.search(r"Period\s*:\s*(\d{2})/(\d{2})/(\d{4})", flat)
    if m:
        out["tanggal"] = _iso_date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.search(r"Starting Balance\s*:\s*IDR\s*(-?[\d,]+\.\d{2})", flat)
    out["saldo_awal"] = num_us(m.group(1)) if m else None
    m = re.search(r"Ending Balance\s*:\s*IDR\s*(-?[\d,]+\.\d{2})", flat)
    out["saldo_akhir"] = num_us(m.group(1)) if m else None

    for r in _BJTM_ROW.finditer(flat):
        d = r.groupdict()
        dd, mm, yy = d["post"].split("/")
        jam = re.sub(r"\s+", "", d["jam"])
        out["lines"].append({
            "urut": int(d["no"]),
            "waktu": "%s %s" % (_iso_date(int(yy), int(mm), int(dd)), jam),
            "deskripsi": d["desc"].strip(),
            "debit": num_us(d["debit"]) or 0.0,
            "kredit": num_us(d["kredit"]) or 0.0,
            "saldo": num_us(d["saldo"]),
            "referensi": d["ref"],
        })

    # Baris total Bank Jatim = tiga angka terakhir sebelum 'Print Close', tanpa
    # label apa pun. Dicari dari belakang supaya tak tertukar dengan angka baris
    # transaksi.
    tail = flat.split("Print")[0]
    nums = _NUM_US.findall(tail)
    if len(nums) >= 3:
        out["total_debit_tercetak"] = num_us(nums[-3])
        out["total_kredit_tercetak"] = num_us(nums[-2])
    return out


# ── Bank Mandiri (Kopra) ─────────────────────────────────────────────────────
# Baris: <dd> <Month> <yyyy>, <hh:mm:ss> <remark ...> <ref|-> <debit> <kredit> <saldo>
# Kolom Reference No. dicetak '-' kalau kosong, jadi token terakhir sebelum tiga
# angka selalu kolom referensi — bukan bagian remark.
#
# Baris TIDAK di-anchor ke tanggal, melainkan ke tiga angka penutupnya. Alasannya
# konkret: kalau satu baris terbelah pergantian halaman, urutan ekstraksi jadi
# acak — '02 September' + potongan remark + kop halaman + '2026, 17:11:22' +
# sisa remark + angka. Regex yang menuntut '<dd> <Month> <yyyy>' berurutan
# melewatkan baris itu diam-diam (terbukti: debit 5.000,00 di Mandiri 2 Sep 2026
# hilang, selisih persis dengan total tercetak). Anchor ke angka penutup selalu
# utuh karena ketiganya dicetak berdampingan.
_MDR_AMOUNTS = re.compile(
    r"(?P<debit>[\d,]+\.\d{2})\s+(?P<kredit>[\d,]+\.\d{2})\s+(?P<saldo>[\d,]+\.\d{2})"
)
_MDR_YEAR_TIME = re.compile(r"(?P<y>\d{4}),?\s*(?P<jam>\d{2}:\s?\d{2}:\s?\d{2})")
_MDR_DAY_MON = re.compile(r"(?P<d>\d{1,2})\s+(?P<mon>[A-Za-z]{3,})")
# Tanggal LENGKAP dengan tahun yang dijangkarkan ke nama bulan ("15 October 2026").
#
# _MDR_YEAR_TIME menjangkarkan tahun ke JAM, bukan ke bulan. Normalnya aman karena
# Kopra mencetak "15 October 2026,\n15:00:29 <ref> <angka>" — tahun persis sebelum
# jam. Tapi saat PEMISAH HALAMAN jatuh di antara keduanya, kop halaman ikut masuk
# dan setelah dibuang sisanya jadi:
#
#   15 October 2026, UBP60212399902FFFFFF420026308000   16:00:07 99102 - 1,067,220.00
#                                              ^^^^
#
# nomor referensi kini bersebelahan dengan jam, dan 4 digit penutupnya terbaca
# sebagai tahun. MDR 038 15 Okt 2026 → tahun 8000; 2 Okt → 8521; 8 Okt → 5369.
# Dua yang terakhir masuk sebagai "terverifikasi" tanpa ada yang tahu.
#
# Tahun diambil dari sini bila ada, baru jatuh ke _MDR_YEAR_TIME sebagai cadangan.
_MDR_DAY_MON_YEAR = re.compile(r"(?P<d>\d{1,2})\s+(?P<mon>[A-Za-z]{3,})\s+(?P<y>\d{4})\b")


def parse_mandiri(text: str) -> Dict[str, Any]:
    flat = _flat(text)
    out: Dict[str, Any] = {"bank_kode": "MDR", "lines": []}

    m = re.search(r"Account No\.\s*(\d+)", flat)
    out["no_rekening"] = m.group(1) if m else None
    m = re.search(r"Account Name\s*(.*?)\s*Alias", flat)
    out["nama_pemilik"] = m.group(1).strip() if m else None
    m = re.search(r"Branch\s*(.*?)\s*Opening Balance", flat)
    out["cabang"] = m.group(1).strip() if m else None

    m = re.search(r"Period\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})", flat)
    if m and m.group(2).lower() in _BULAN_EN:
        out["tanggal"] = _iso_date(int(m.group(3)), _BULAN_EN[m.group(2).lower()], int(m.group(1)))
    m = re.search(r"Created\s+(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})\s+(\d{2}:\d{2}:\d{2})", flat)
    if m and m.group(2).lower() in _BULAN_EN:
        out["dicetak_at"] = "%s %s" % (
            _iso_date(int(m.group(3)), _BULAN_EN[m.group(2).lower()], int(m.group(1))), m.group(4)
        )

    m = re.search(r"Opening Balance\s*(-?[\d,]+\.\d{2})", flat)
    out["saldo_awal"] = num_us(m.group(1)) if m else None
    m = re.search(r"Closing Balance\s*(-?[\d,]+\.\d{2})", flat)
    out["saldo_akhir"] = num_us(m.group(1)) if m else None
    m = re.search(r"Total Amount Debited\s*(-?[\d,]+\.\d{2})", flat)
    out["total_debit_tercetak"] = num_us(m.group(1)) if m else None
    m = re.search(r"Total Amount Credited\s*(-?[\d,]+\.\d{2})", flat)
    out["total_kredit_tercetak"] = num_us(m.group(1)) if m else None
    m = re.search(r"No\. of Debit\s*(\d+)", flat)
    out["jumlah_debit"] = int(m.group(1)) if m else None
    m = re.search(r"No\. of Credit\s*(\d+)", flat)
    out["jumlah_kredit"] = int(m.group(1)) if m else None

    # Blok summary memuat pola tanggal+angka yang mirip baris transaksi; potong
    # dulu di 'Posting Date' (header tabel) supaya tidak terbaca sebagai mutasi.
    body = flat
    idx = body.find("Posting Date")
    if idx >= 0:
        body = body[idx + len("Posting Date"):]
    # Header tabel berulang di tiap halaman ('Account Statement Created ... Page
    # N of M ... Posting Date Remark ...') — buang teks kop halaman lanjutan.
    body = re.sub(r"Account Statement Created.*?(?:koprabymandiri\.com/help)", " ", body)
    body = re.sub(r"Remark Reference No\. Debit Credit Balance", " ", body)

    urut = 0
    pos = 0
    for r in _MDR_AMOUNTS.finditer(body):
        chunk = body[pos:r.start()]
        pos = r.end()

        waktu: Optional[str] = None
        mt = _MDR_YEAR_TIME.search(chunk)
        md = _MDR_DAY_MON.search(chunk)
        mdy = _MDR_DAY_MON_YEAR.search(chunk)
        if mt and md and md.group("mon").lower() in _BULAN_EN:
            # Tahun dari "DD Month YYYY" lebih dipercaya daripada 4 digit yang
            # kebetulan mendahului jam — lihat catatan di _MDR_DAY_MON_YEAR.
            tahun = (
                int(mdy.group("y"))
                if mdy and mdy.group("mon").lower() in _BULAN_EN
                else int(mt.group("y"))
            )
            waktu = "%s %s" % (
                _iso_date(tahun, _BULAN_EN[md.group("mon").lower()], int(md.group("d"))),
                re.sub(r"\s+", "", mt.group("jam")),
            )
        # Buang penanda tanggal/jam dari chunk supaya sisanya = remark + referensi.
        #
        # URUTAN PENTING: _MDR_YEAR_TIME dibuang DULU karena potongannya memuat
        # tahun + jam sekaligus ("2026, 02:15:05"). Kalau "15 October 2026"
        # dibuang lebih dulu, potongan itu tak lagi cocok dan sisa ", 02:15:05"
        # ikut jadi remark pada SEMUA baris — regresi yang sempat terjadi saat
        # perbaikan ini ditulis.
        sisa = chunk
        if mt:
            sisa = sisa.replace(mt.group(0), " ")
        if mdy:
            sisa = sisa.replace(mdy.group(0), " ", 1)
        if md:
            sisa = sisa.replace(md.group(0), " ", 1)
        sisa = re.sub(r"\s+", " ", sisa).strip()
        # Koma sisa pemisah "DD Month YYYY, <ref>" pada baris yang terpotong
        # pemisah halaman — bukan bagian dari remark.
        sisa = sisa.lstrip(", ").strip()

        ref: Optional[str] = None
        parts = sisa.rsplit(" ", 1)
        if sisa == "-":
            sisa = ""
        elif len(parts) == 2:
            if parts[1] == "-":
                sisa, ref = parts[0], None
            else:
                sisa, ref = parts[0], parts[1]

        urut += 1
        out["lines"].append({
            "urut": urut,
            "waktu": waktu,
            "deskripsi": sisa.strip(),
            "debit": num_us(r.group("debit")) or 0.0,
            "kredit": num_us(r.group("kredit")) or 0.0,
            "saldo": num_us(r.group("saldo")),
            "referensi": ref,
        })
    return out


# ── Bank Index ───────────────────────────────────────────────────────────────
# Format angka Indonesia (titik ribuan, koma desimal) dan kolom Status C/D
# menentukan arah — bukan dua kolom debit/kredit terpisah seperti bank lain.
# Rekening ini PRK (pinjaman): saldo normalnya NEGATIF, jadi tanda minus wajib
# ikut terbaca.
_INDEX_ROW = re.compile(
    r"(?P<tgl>\d{2}/\d{2}/\d{4})\s+(?P<desc>.*?)\s+(?P<status>[CD])\s+"
    r"(?P<nominal>-?[\d.]+,\d{2})\s+(?P<saldo>-?[\d.]+,\d{2})"
)


def parse_index(text: str) -> Dict[str, Any]:
    flat = _flat(text)
    out: Dict[str, Any] = {"bank_kode": "INDEX", "lines": []}

    m = re.search(r"Nomor Rekening\s*(\d+)", flat)
    out["no_rekening"] = m.group(1) if m else None
    m = re.search(r"Nama\s+(.*?)\s+Nomor Rekening", flat)
    out["nama_pemilik"] = m.group(1).strip() if m else None

    m = re.search(r"Periode\s*(\d{2})/(\d{2})/(\d{4})", flat)
    if m:
        out["tanggal"] = _iso_date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.search(r"Tanggal Download\s*(\d{2})-([A-Za-z]{3})-(\d{4})\s*/\s*(\d{2}:\d{2}:\d{2})", flat)
    if m and m.group(2).lower() in _BULAN_EN:
        out["dicetak_at"] = "%s %s" % (
            _iso_date(int(m.group(3)), _BULAN_EN[m.group(2).lower()], int(m.group(1))), m.group(4)
        )

    m = re.search(r"Saldo Awal\s*(-?[\d.]+,\d{2})", flat)
    out["saldo_awal"] = num_id(m.group(1)) if m else None
    m = re.search(r"Saldo Akhir\s*(-?[\d.]+,\d{2})", flat)
    out["saldo_akhir"] = num_id(m.group(1)) if m else None
    m = re.search(r"Total Kredit\s*(-?[\d.]+,\d{2})", flat)
    out["total_kredit_tercetak"] = num_id(m.group(1)) if m else None
    m = re.search(r"Total Debet\s*(-?[\d.]+,\d{2})", flat)
    out["total_debit_tercetak"] = num_id(m.group(1)) if m else None

    body = flat
    idx = body.find("Tanggal Deskripsi Transaksi Status Nominal Saldo")
    if idx >= 0:
        body = body[idx:]
    urut = 0
    for r in _INDEX_ROW.finditer(body):
        d = r.groupdict()
        dd, mm, yy = d["tgl"].split("/")
        nominal = num_id(d["nominal"]) or 0.0
        urut += 1
        out["lines"].append({
            "urut": urut,
            "waktu": None,  # Bank Index tidak mencetak jam transaksi
            "deskripsi": re.sub(r"\s+", " ", d["desc"]).strip(),
            "debit": nominal if d["status"] == "D" else 0.0,
            "kredit": nominal if d["status"] == "C" else 0.0,
            "saldo": num_id(d["saldo"]),
            "referensi": None,
        })
    return out


# ── BNI (TRANSACTION INQUIRY) ────────────────────────────────────────────────
# Dibaca dari teks TATA LETAK (pdf_text_layout), bukan teks urutan-baca.
#
# Kenapa beda sendiri: urutan-baca BNI acak total — header terbelah jadi
# 'Total Debit / Total Credit / : / : / : / :' lalu angkanya menyusul terpisah,
# dan satu baris mutasi keluar sebagai '237,353,207.001 C106,483,050.00'
# (saldo + nomor urut + Db/Cr + nominal MENEMPEL). Itu persis alasan CIMB Niaga
# tak punya parser teks. Bedanya: mode layout pypdf memulihkan kolomnya utuh,
# jadi di sini kita MEMBACA batas kolom, bukan menebaknya.
#
# Keterbatasan yang jujur: baru ada SATU contoh dokumen (24 Sep 2026, satu baris
# mutasi bertanda C). Yang menahan risikonya bukan keyakinan pada regex ini,
# melainkan checksum — parse_text_pdf menetapkan needs_ocr = checksum_ok is not
# True, jadi salah baca TIDAK pernah lolos jadi angka; ia jatuh ke OCR.
#
# BNI tidak mencetak 'Ending Balance', jadi saldo_akhir diambil dari kolom
# Balance baris TERAKHIR.
_BNI_ROW_HEAD = re.compile(r"^\s*(?P<no>\d{1,4})\s+(?P<tgl>\d{2}/\d{2}/\d{4})\s+(?P<sisa>.*)$")
_BNI_ROW_TAIL = re.compile(r"(?P<nominal>[\d,]+\.\d{2})\s+(?P<dbcr>[CD])\s+(?P<saldo>-?[\d,]+\.\d{2})\s*$")
# Journal No. = angka >=4 digit pertama sesudah kolom Branch. Cabang bisa dua
# kata ('INTERNET BANKING' terpotong kolom), jadi cabangnya non-greedy.
_BNI_JURNAL = re.compile(r"^(?P<cabang>.*?)\s+(?P<jurnal>\d{4,})\s+(?P<desc>.*)$")
# Jam dicetak di BAWAH tanggal (kolom Post Date), bukan di kolom sendiri.
_BNI_JAM = re.compile(r"\b(\d{2})\.(\d{2})\.(\d{2})\b")


def parse_bni(text: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {"bank_kode": "BNI", "lines": []}

    m = re.search(r"^Account\s*:\s*(\d+)\s*/\s*(.*?)\s*\(", text, re.M)
    if m:
        out["no_rekening"] = m.group(1)
        out["nama_pemilik"] = re.sub(r"\s+", " ", m.group(2)).strip()

    # Period dicetak sebagai RENTANG. Koran harian WRG satu tanggal per file,
    # jadi rentang >1 hari sengaja TIDAK dipadatkan jadi satu tanggal: semua
    # barisnya akan tersimpan di tanggal yang salah, diam-diam.
    m = re.search(
        r"^Period\s*:\s*(\d{2})-([A-Za-z]{3})-(\d{4})\s*-\s*(\d{2})-([A-Za-z]{3})-(\d{4})", text, re.M
    )
    if m and m.group(2).lower() in _BULAN_EN and m.group(5).lower() in _BULAN_EN:
        dari = _iso_date(int(m.group(3)), _BULAN_EN[m.group(2).lower()], int(m.group(1)))
        sampai = _iso_date(int(m.group(6)), _BULAN_EN[m.group(5).lower()], int(m.group(4)))
        if dari == sampai:
            out["tanggal"] = dari
        else:
            out["periode_dari"] = dari
            out["periode_sampai"] = sampai
            out["parse_error"] = (
                "periode BNI lebih dari satu hari (%s s/d %s) — ekspor ulang per tanggal" % (dari, sampai)
            )

    for label, key in (
        ("Beginning Balance", "saldo_awal"),
        ("Total Debit", "total_debit_tercetak"),
        ("Total Credit", "total_kredit_tercetak"),
    ):
        m = re.search(r"^%s\s*:\s*(-?[\d,]+\.\d{2})" % re.escape(label), text, re.M)
        if m:
            out[key] = num_us(m.group(1))

    body = text
    idx = body.find("Journal No.")
    if idx >= 0:
        body = body[idx:]

    urut = 0
    # Offset kolom Description, dikalibrasi dari baris pertama tiap mutasi.
    # TIDAK diambil dari posisi kata 'Description' di header: header dicetak
    # di TENGAH kolom, sementara datanya rata kiri — memotong di posisi header
    # akan memenggal deskripsi. Tanpa pemotongan kolom sama sekali, kolom
    # Branch ikut tertelan ('… PEMINDAHAN DARI BANKING 1420075012038 …').
    kolom_desc = None
    tgl_baris: Optional[str] = None
    for baris in body.splitlines()[1:]:
        h = _BNI_ROW_HEAD.match(baris)
        if h:
            dd, mm, yy = h.group("tgl").split("/")
            tgl_baris = _iso_date(int(yy), int(mm), int(dd))
            sisa = h.group("sisa")
            t = _BNI_ROW_TAIL.search(sisa)
            if not t:
                continue
            tengah = sisa[: t.start()].strip()
            j = _BNI_JURNAL.match(tengah)
            desc = (j.group("desc") if j else tengah).strip()
            if j:
                kolom_desc = h.start("sisa") + sisa.index(tengah) + j.start("desc")
            nominal = num_us(t.group("nominal")) or 0.0
            urut += 1
            out["lines"].append({
                "urut": urut,
                "waktu": None,
                "deskripsi": desc,
                "debit": nominal if t.group("dbcr") == "D" else 0.0,
                "kredit": nominal if t.group("dbcr") == "C" else 0.0,
                "saldo": num_us(t.group("saldo")),
                "referensi": j.group("jurnal") if j else None,
            })
        elif out["lines"]:
            last = out["lines"][-1]
            kepala = baris[:kolom_desc] if kolom_desc else baris
            jam = _BNI_JAM.search(kepala)
            if jam and last["waktu"] is None:
                # Jam dicetak di baris lanjutan, tanggalnya di baris kepala.
                # Jam tanpa tanggal ditolak kolom timestamptz — lihat
                # normalisasi_waktu.
                last["waktu"] = "%s %s:%s:%s" % ((tgl_baris,) + jam.groups())
            lanjut = (baris[kolom_desc:] if kolom_desc else baris).strip()
            if lanjut:
                last["deskripsi"] = (last["deskripsi"] + " " + lanjut).strip()

    if out["lines"]:
        out["saldo_akhir"] = out["lines"][-1]["saldo"]
    return out


# ── periode multi-hari & saldo awal (dipakai HANA dan NIAGA) ─────────────────

def _tanggal_periode(dari: Optional[str], sampai: Optional[str], tgl_baris: List[str]) -> Tuple[Optional[str], Optional[str]]:
    """Tentukan tanggal statement dari periode tercetak. Return (tanggal, error).

    Rentang satu hari → tanggal itu. Rentang >1 hari (Hana mengekspor Jumat
    s/d Minggu sekaligus: 'Periode 25/09/2026 - 27/09/2026') hanya diterima
    kalau SEMUA baris mutasinya jatuh di satu tanggal di dalam rentang — itu
    yang terjadi pada koran Hana 25 Sep 2026, dan tanggal itu pula yang dipilih
    OCR vision sebelumnya. Kalau barisnya tersebar ke beberapa tanggal, file
    ditolak: memadatkannya ke satu tanggal menaruh mutasi di hari yang salah
    tanpa peringatan (alasan yang sama dgn penolakan periode BNI).
    """
    if not dari or not sampai:
        return None, None
    if dari == sampai:
        return dari, None
    unik = sorted(set(tgl_baris))
    if len(unik) == 1 and dari <= unik[0] <= sampai:
        return unik[0], None
    return None, "periode lebih dari satu hari (%s s/d %s) dgn mutasi di %s — ekspor ulang per tanggal" % (
        dari, sampai, ", ".join(unik) if unik else "tak ada baris")


def _saldo_awal_konsisten(res: Dict[str, Any], tercetak: Optional[float]) -> Optional[float]:
    """Saldo awal yang tercetak dipakai HANYA kalau bersambung dengan saldo
    akhir lewat total tercetak; kalau tidak, diturunkan dari saldo akhir.

    CIMB Niaga mencetak 'Yesterday Balance 0.00' padahal saldo sebelum mutasi
    30 Sep 2026 adalah 13.136.454,74. Angka 0 itu ikut tersimpan lewat OCR
    vision dan membuat cek saldo bersambung (apps/api) gagal tanpa sebab yang
    terlihat. Turunan dari saldo akhir − kredit + debit memakai angka yang
    juga dicetak bank, dan checksum sudah menjamin barisnya lengkap.
    """
    akhir = res.get("saldo_akhir")
    td = res.get("total_debit_tercetak")
    tk = res.get("total_kredit_tercetak")
    if akhir is None or td is None or tk is None:
        return tercetak
    turunan = _round2(akhir - tk + td)
    if tercetak is not None and _sum_close(tercetak, turunan):
        return tercetak
    return turunan


# ── Bank KEB Hana (Account Transaction History) ──────────────────────────────
# Dibaca dari teks urutan-baca: tiap baris keluar sebagai
#   <dd/mm/yyyy> <remark ...> <debit> <kredit> IDR - <saldo>
# dengan nominal 'IDR 11,550,685' (desimal hanya kalau ada sen) dan sel kosong
# '-'. Rekening ini pinjaman: saldo dicetak 'IDR -' lalu angkanya di baris
# berikutnya, jadi tanda minus terpisah spasi dari angkanya.
#
# Baris di-anchor ke TIGA kolom angka penutupnya (pola Mandiri), bukan ke
# tanggal: remark Hana sendiri memuat tanggal ('BUNGA(20/08/20 26~19/09/2026)').
# Hana tak mencetak jam transaksi maupun referensi; kolom Billing ID (VA)
# kosong di semua contoh.
_HANA_NOM = r"IDR\s*[\d,]+(?:\.\d{1,2})?"
_HANA_TAIL = re.compile(
    r"(?P<debit>%s|-)\s+(?P<kredit>%s|-)\s+IDR\s*(?P<neg>-)?\s*(?P<saldo>[\d,]+(?:\.\d{1,2})?)"
    % (_HANA_NOM, _HANA_NOM)
)
_HANA_TGL = re.compile(r"^\s*(\d{2})/(\d{2})/(\d{4})\s*")


def _hana_num(s: Optional[str]) -> Optional[float]:
    """'IDR 11,550,685' -> 11550685.0, '-' -> 0.0, 'IDR -3,944.33' -> -3944.33"""
    if s is None:
        return None
    t = s.replace("IDR", "").replace(" ", "").strip()
    if t == "-":
        return 0.0
    return num_us(t)


def parse_hana(text: str) -> Dict[str, Any]:
    flat = _flat(text)
    out: Dict[str, Any] = {"bank_kode": "HANA", "lines": []}

    m = re.search(r"Account Number\s*:\s*(\d+)", flat)
    out["no_rekening"] = m.group(1) if m else None
    m = re.search(r"Company Name\s*:\s*(.*?)\s+Account Number", flat)
    out["nama_pemilik"] = m.group(1).strip() if m else None

    dari = sampai = None
    m = re.search(r"Periode\s*:\s*(\d{2})/(\d{2})/(\d{4})\s*-\s*(\d{2})/(\d{2})/(\d{4})", flat)
    if m:
        dari = _iso_date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        sampai = _iso_date(int(m.group(6)), int(m.group(5)), int(m.group(4)))

    # Blok total: empat label lalu empat nominal berurutan.
    m = re.search(
        r"Starting Balance\s+Total Debits\s+Total Credits\s+Ending Balance\s+"
        r"(IDR\s*-?\s*[\d,]+(?:\.\d{1,2})?)\s+(%s)\s+(%s)\s+(IDR\s*-?\s*[\d,]+(?:\.\d{1,2})?)"
        % (_HANA_NOM, _HANA_NOM),
        flat,
    )
    saldo_awal_cetak = None
    if m:
        saldo_awal_cetak = _hana_num(m.group(1))
        out["total_debit_tercetak"] = _hana_num(m.group(2))
        out["total_kredit_tercetak"] = _hana_num(m.group(3))
        out["saldo_akhir"] = _hana_num(m.group(4))

    body = flat
    idx = body.find("Billing ID (VA)")
    if idx >= 0:
        body = body[idx + len("Billing ID (VA)"):]
    idx = body.find("Starting Balance")
    if idx >= 0:
        body = body[:idx]

    tgl_baris: List[str] = []
    pos = 0
    for r in _HANA_TAIL.finditer(body):
        chunk = body[pos:r.start()]
        pos = r.end()
        t = _HANA_TGL.match(chunk)
        if not t:
            # Tanpa tanggal di depannya, ini bukan awal baris mutasi — biarkan
            # checksum yang menolak kalau memang ada baris yang terlewat.
            continue
        tgl_baris.append(_iso_date(int(t.group(3)), int(t.group(2)), int(t.group(1))))
        saldo = num_us(r.group("saldo"))
        if saldo is not None and r.group("neg"):
            saldo = -saldo
        out["lines"].append({
            "urut": len(out["lines"]) + 1,
            "waktu": None,  # Hana tidak mencetak jam transaksi
            "deskripsi": re.sub(r"\s+", " ", chunk[t.end():]).strip(),
            "debit": _hana_num(r.group("debit")) or 0.0,
            "kredit": _hana_num(r.group("kredit")) or 0.0,
            "saldo": saldo,
            "referensi": None,
        })

    out["tanggal"], err = _tanggal_periode(dari, sampai, tgl_baris)
    if err:
        out["periode_dari"], out["periode_sampai"], out["parse_error"] = dari, sampai, err
    out["saldo_awal"] = _saldo_awal_konsisten(out, saldo_awal_cetak)
    return out


# ── CIMB Niaga (BizChannel Daily Statement of Account) ───────────────────────
# Dibaca dari teks TATA LETAK, seperti BNI. Urutan-baca CIMB membocorkan kolom
# ('0.00FD TR (CR) TO', '11,210,958.90260902VG11...'), dan itulah alasan dulu
# NIAGA dilempar ke OCR vision. Mode layout memulihkan kolomnya utuh:
#   <post date jam> <payment date jam> <payment type> <ref...> <debit> <kredit> <saldo> <deskripsi> <cheque> <kode>
# Payment Type yang panjang terbelah ke baris berikutnya ('MONTHLY ADMIN' /
# 'FEE'), jadi baris lanjutan disambung ke deskripsi. Hanya baris yang
# indentasinya sejajar kolom Payment Type yang disambung — kop halaman
# berikutnya ('Company ID ...') mulai di kolom 1 dan tak ikut tertelan.
#
# Batas yang jujur: baru ada SATU contoh (30 Sep 2026, tiga baris). Yang
# menahan risikonya checksum Total Debit/Total Credit — salah baca jatuh ke OCR.
_TGL_EN = r"\d{1,2}\s+[A-Za-z]{3}\s+\d{4}"
_NIAGA_ROW = re.compile(
    r"^(?P<lead>\s*)(?P<post>%s)\s+(?P<jam>\d{2}:\d{2}:\d{2})\s+(?:%s\s+\d{2}:\d{2}:\d{2}\s+)?"
    r"(?P<tengah>.*?)\s+(?P<debit>[\d,]+\.\d{2})\s+(?P<kredit>[\d,]+\.\d{2})\s+(?P<saldo>-?[\d,]+\.\d{2})"
    r"(?P<ekor>.*)$" % (_TGL_EN, _TGL_EN)
)
# Referensi bank = satu token tanpa spasi yang memuat angka (DD4400074009120).
_NIAGA_REF = re.compile(r"^(?=.*\d)[A-Z0-9/-]{6,}$")


def _tgl_en(s: str) -> Optional[str]:
    m = re.match(r"(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})", s.strip())
    if not m or m.group(2).lower() not in _BULAN_EN:
        return None
    return _iso_date(int(m.group(3)), _BULAN_EN[m.group(2).lower()], int(m.group(1)))


def parse_niaga(text: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {"bank_kode": "NIAGA", "lines": []}

    m = re.search(r"Account No\.\s+(\d+)", text)
    out["no_rekening"] = m.group(1) if m else None
    m = re.search(r"Account Name\s+(.+?)(?:\s{2,}|$)", text, re.M)
    out["nama_pemilik"] = m.group(1).strip() if m else None
    for label, key in (("Total Debit", "total_debit_tercetak"), ("Total Credit", "total_kredit_tercetak"),
                       ("Ledger Balance", "saldo_akhir")):
        m = re.search(r"%s\s+(-?[\d,]+\.\d{2})" % label, text)
        if m:
            out[key] = num_us(m.group(1))
    m = re.search(r"Yesterday Balance\s+(-?[\d,]+\.\d{2})", text)
    saldo_awal_cetak = num_us(m.group(1)) if m else None

    dari = sampai = None
    m = re.search(r"Period\s+(%s)\s*-\s*(%s)" % (_TGL_EN, _TGL_EN), text)
    if m:
        dari, sampai = _tgl_en(m.group(1)), _tgl_en(m.group(2))
    m = re.search(r"Generated On\s+(%s)\s+(\d{2}:\d{2}:\d{2})" % _TGL_EN, text)
    if m and _tgl_en(m.group(1)):
        out["dicetak_at"] = "%s %s" % (_tgl_en(m.group(1)), m.group(2))

    body = text
    idx = body.find("Post Date")
    if idx >= 0:
        body = body[idx:]

    tgl_baris: List[str] = []
    kolom_tengah: Optional[int] = None
    for baris in body.splitlines()[1:]:
        r = _NIAGA_ROW.match(baris)
        if r:
            tgl = _tgl_en(r.group("post"))
            if tgl is None:
                continue
            tgl_baris.append(tgl)
            kolom_tengah = r.start("tengah")
            kata, refs = [], []
            for tok in re.split(r"\s{2,}", r.group("tengah").strip()):
                (refs if _NIAGA_REF.match(tok) else kata).append(tok)
            # Ekor = Description, Cheque no, Transaction. Dua kolom terakhir
            # angka kode; yang tersisa (kalau ada) adalah deskripsi bank.
            ekor = [t for t in re.split(r"\s{2,}", r.group("ekor").strip()) if t]
            while ekor and re.fullmatch(r"\d+", ekor[-1]):
                ekor.pop()
            out["lines"].append({
                "urut": len(out["lines"]) + 1,
                "waktu": "%s %s" % (tgl, r.group("jam")),
                "deskripsi": " ".join(kata + ekor).strip(),
                "debit": num_us(r.group("debit")) or 0.0,
                "kredit": num_us(r.group("kredit")) or 0.0,
                "saldo": num_us(r.group("saldo")),
                "referensi": refs[0] if refs else None,
            })
        elif out["lines"] and kolom_tengah is not None and baris.strip():
            if baris.lstrip().startswith(("Generated On", "Post Date")):
                continue
            indent = len(baris) - len(baris.lstrip())
            if indent >= kolom_tengah - 2:
                last = out["lines"][-1]
                last["deskripsi"] = (last["deskripsi"] + " " + re.sub(r"\s+", " ", baris.strip())).strip()

    out["tanggal"], err = _tanggal_periode(dari, sampai, tgl_baris)
    if err:
        out["periode_dari"], out["periode_sampai"], out["parse_error"] = dari, sampai, err
    out["saldo_awal"] = _saldo_awal_konsisten(out, saldo_awal_cetak)
    return out


_PARSERS = {
    "BJTM": parse_bjtm, "MDR": parse_mandiri, "INDEX": parse_index, "BNI": parse_bni,
    "HANA": parse_hana, "NIAGA": parse_niaga,
}

# Parser yang membaca teks TATA LETAK (kolom dipertahankan), bukan teks
# urutan-baca. Dipisah supaya tiga parser lama tak berubah masukannya.
_PARSERS_LAYOUT = {"BNI", "NIAGA"}


# ── ekstraksi teks & render halaman ──────────────────────────────────────────

def pdf_text(pdf_bytes: bytes) -> str:
    """Teks seluruh halaman. String kosong = PDF tanpa operator teks (hasil
    'Print To PDF' yang menggambar huruf sebagai kurva) → wajib OCR."""
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf_bytes))
    return "\n".join((p.extract_text() or "") for p in reader.pages)


def pdf_text_layout(pdf_bytes: bytes) -> str:
    """Teks dengan KOLOM dipertahankan (spasi sebagai pengganti posisi-x).

    Dipakai parser yang tabelnya cuma terbaca lewat batas kolom (BNI). Sengaja
    BUKAN pengganti pdf_text(): urutan-baca dan tata letak menghasilkan string
    yang berbeda, dan tiga parser lama sudah disetel ke urutan-baca. Mengganti
    pdf_text() secara global berarti mengubah masukan BJTM/MDR/INDEX sekaligus.
    """
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf_bytes))
    return "\n".join((p.extract_text(extraction_mode="layout") or "") for p in reader.pages)


def _png_bytes(buffer: Any, width: int, height: int, stride: int, mode: str) -> bytes:
    """Bungkus bitmap mentah pypdfium2 jadi PNG memakai stdlib (zlib + struct).

    Sengaja TIDAK memakai bitmap.to_pil(): itu menyeret Pillow sebagai
    dependensi biner ketiga ke venv produksi (lihat requirements.txt). Tetap
    berlaku setelah upgrade ke Python 3.12: Pillow memang tidak dipasang. Encoder di bawah ~15 baris, filter 0 per baris, dan sudah
    diuji pada halaman 1224x1584 → PNG 183 KB dalam 0,04 detik.
    """
    per_pixel = {"RGB": 3, "RGBA": 4, "L": 1}.get(mode)
    color_type = {"RGB": 2, "RGBA": 6, "L": 0}.get(mode)
    if per_pixel is None or color_type is None:
        raise RuntimeError("mode bitmap tak didukung: %s" % mode)

    mv = memoryview(buffer)
    row_bytes = width * per_pixel
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0 (None) per baris
        raw += mv[y * stride: y * stride + row_bytes]

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data)) + tag + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )


def pdf_page_images(pdf_bytes: bytes, scale: float = 2.0, max_pages: int = 4) -> List[str]:
    """Render halaman jadi PNG base64 untuk dibaca model vision.

    scale 2.0 (~144 dpi) — sudah terbukti cukup membaca angka rekening koran
    (diperiksa langsung pada statement Bank Index/Hana/BNI) tanpa membuat
    payload base64 membengkak. max_pages menahan statement panjang (Mandiri
    bisa 3 halaman) supaya satu permintaan tidak meledak.

    rev_byteorder=True membuat pypdfium2 mengembalikan RGB, bukan BGR bawaannya
    — tanpa itu warna tertukar dan tak ada gunanya menukar byte di Python.
    """
    import base64

    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf_bytes)
    out: List[str] = []
    for i in range(min(len(doc), max_pages)):
        bitmap = doc[i].render(scale=scale, rev_byteorder=True)
        png = _png_bytes(bitmap.buffer, bitmap.width, bitmap.height, bitmap.stride, bitmap.mode)
        out.append(base64.b64encode(png).decode("ascii"))
    return out


# ── prompt OCR ───────────────────────────────────────────────────────────────

_OCR_SYSTEM = (
    "Kamu adalah pembaca rekening koran (mutasi rekening) bank Indonesia untuk "
    "PT Wahana Rizky Gumilang. Baca gambar halaman rekening koran yang diberikan "
    "dan salin isi tabel mutasinya apa adanya.\n"
    "Balas HANYA dengan JSON valid (tanpa markdown code-fence, tanpa penjelasan), "
    "bentuk persis:\n"
    '{"no_rekening": string|null, "nama_pemilik": string|null, '
    '"tanggal": "YYYY-MM-DD"|null, "periode_dari": "YYYY-MM-DD"|null, '
    '"periode_sampai": "YYYY-MM-DD"|null, "dicetak": "YYYY-MM-DD HH:MM:SS"|null, '
    '"saldo_awal": number|null, "saldo_akhir": number|null, '
    '"total_debit_tercetak": number|null, "total_kredit_tercetak": number|null, '
    '"lines": [{"waktu": string|null, "deskripsi": string, "debit": number, '
    '"kredit": number, "saldo": number|null, "referensi": string|null}]}\n'
    "Aturan yang TIDAK boleh dilanggar:\n"
    "- Semua nominal ditulis sebagai angka JSON polos: 1234567.89 (titik desimal, "
    "TANPA pemisah ribuan, TANPA 'Rp'). Dokumen bank Indonesia sering memakai "
    "titik sebagai pemisah ribuan dan koma sebagai desimal — konversi dengan benar.\n"
    "- Baris yang tidak ada nilainya di kolom debit atau kredit diisi 0, bukan null.\n"
    "- Saldo rekening pinjaman/PRK bisa NEGATIF — pertahankan tanda minusnya.\n"
    "- deskripsi disalin apa adanya seperti tercetak, termasuk singkatan dan salah "
    "ejaan bank. JANGAN dirapikan, diterjemahkan, atau ditafsirkan.\n"
    "- total_debit_tercetak / total_kredit_tercetak diambil dari angka TOTAL yang "
    "dicetak di dokumen (Total Debit / Total Credit / Total Amount Credited / "
    "Total Kredit / Total Debet). JANGAN dihitung sendiri dari penjumlahan baris — "
    "angka itu dipakai untuk memeriksa hasil bacaanmu.\n"
    "- tanggal = tanggal MUTASI: tanggal di Periode / kolom tanggal transaksi. "
    "periode_dari/periode_sampai = rentang Periode yang tercetak. dicetak = "
    "Tanggal Download / Tanggal Cetak / Print Date. JANGAN pernah mengisi tanggal "
    "atau waktu baris dari Tanggal Download/Cetak — koran pagi diunduh SEHARI "
    "SESUDAH tanggal mutasinya.\n"
    "- waktu baris diisi HANYA kalau jam dicetak di baris itu sendiri; kalau "
    "baris hanya mencetak tanggal (tanpa jam), isi waktu null.\n"
    "- Kalau sebuah nilai tidak terbaca, isi null. JANGAN mengarang angka."
)


def build_koran_ocr_system() -> str:
    return _OCR_SYSTEM


def build_koran_ocr_user(file_nama: Optional[str], halaman: int, total_halaman: int) -> str:
    ket = "Halaman %d dari %d." % (halaman, total_halaman)
    if file_nama:
        # Nama file diberikan sebagai KONTEKS bank saja. Model diminta eksplisit
        # tidak memungut tanggal dari sana: nama file di folder sumber terbukti
        # salah ('BNI 310823.pdf' untuk mutasi 31 Agustus 2026).
        return (
            "%s Nama file: \"%s\" (petunjuk bank saja — JANGAN ambil tanggal dari "
            "nama file, pakai tanggal yang tercetak di dokumen). Baca tabel mutasi "
            "di gambar ini." % (ket, file_nama)
        )
    return "%s Baca tabel mutasi di gambar ini." % ket


def parse_ocr_json(text: str) -> Dict[str, Any]:
    """Parse respons LLM. Gagal parse -> dict kosong (bukan exception): pemanggil
    menandainya gagal checksum sehingga statement masuk 'perlu_review', bukan
    diam-diam dianggap nol transaksi."""
    try:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
        data = json.loads(cleaned)
    except (json.JSONDecodeError, AttributeError, TypeError):
        return {"lines": [], "parse_error": "respons OCR bukan JSON valid"}
    if not isinstance(data, dict):
        return {"lines": [], "parse_error": "respons OCR bukan objek JSON"}

    lines: List[Dict[str, Any]] = []
    for i, raw in enumerate(data.get("lines") or []):
        if not isinstance(raw, dict):
            continue
        lines.append({
            "urut": i + 1,
            "waktu": raw.get("waktu"),
            "deskripsi": str(raw.get("deskripsi") or "").strip(),
            "debit": _as_float(raw.get("debit")) or 0.0,
            "kredit": _as_float(raw.get("kredit")) or 0.0,
            "saldo": _as_float(raw.get("saldo")),
            "referensi": raw.get("referensi"),
        })
    return {
        "no_rekening": data.get("no_rekening"),
        "nama_pemilik": data.get("nama_pemilik"),
        "tanggal": data.get("tanggal"),
        "periode_dari": data.get("periode_dari"),
        "periode_sampai": data.get("periode_sampai"),
        "dicetak": data.get("dicetak"),
        "saldo_awal": _as_float(data.get("saldo_awal")),
        "saldo_akhir": _as_float(data.get("saldo_akhir")),
        "total_debit_tercetak": _as_float(data.get("total_debit_tercetak")),
        "total_kredit_tercetak": _as_float(data.get("total_kredit_tercetak")),
        "lines": lines,
    }


def merge_ocr_pages(pages: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Gabungkan hasil OCR beberapa halaman jadi satu statement.

    Field header (no_rekening, tanggal, saldo_awal) diambil dari halaman
    PERTAMA yang punya nilainya — biasanya halaman 1. Total tercetak diambil
    dari halaman TERAKHIR yang punya nilainya: blok ringkasan dicetak di akhir
    dokumen, dan halaman lanjutan sering mengulang kop tanpa total.
    """
    out: Dict[str, Any] = {"lines": []}
    head_keys = ("no_rekening", "nama_pemilik", "tanggal", "periode_dari", "periode_sampai", "dicetak", "saldo_awal")
    tail_keys = ("saldo_akhir", "total_debit_tercetak", "total_kredit_tercetak")
    for p in pages:
        for kk in head_keys:
            if out.get(kk) is None and p.get(kk) is not None:
                out[kk] = p.get(kk)
        for kk in tail_keys:
            if p.get(kk) is not None:
                out[kk] = p.get(kk)
        for line in p.get("lines") or []:
            item = dict(line)
            item["urut"] = len(out["lines"]) + 1
            out["lines"].append(item)
    errs = [p["parse_error"] for p in pages if p.get("parse_error")]
    if errs:
        out["parse_error"] = "; ".join(errs)
    return out


_TGL_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_JAM = re.compile(r"(\d{1,2})[:.](\d{2})[:.](\d{2})")


def _tgl(x: Any) -> Optional[str]:
    s = str(x or "").strip()[:10]
    return s if _TGL_ISO.match(s) else None


def rapikan_tanggal_ocr(res: Dict[str, Any]) -> Dict[str, Any]:
    """Tanggal statement hasil OCR ditentukan dari PERIODE tercetak, bukan
    dari tebakan model; jam download tidak boleh menjadi jam mutasi.

    Insiden 18 Des 2026: koran Bank Index 17/12 berupa PDF gambar dibaca OCR
    sebagai tanggal 18 Des (dari 'Tanggal Download 18-Dec-2026 / 09:04:02'),
    dan jam 09:04:02 itu ditulis ke setiap baris. Puteran Rp 511 jt INDEX 131
    → 890 kehilangan pasangannya dan resume dua hari ikut salah.

    - Periode satu hari → itulah tanggalnya (menimpa jawaban model).
    - Periode >1 hari → aturan yang sama dgn parser HANA/NIAGA (_tanggal_periode).
    - Tanpa periode, tanggal == tanggal cetak → ditolak (tanggal None +
      parse_error): itu persis bentuk salah baca di atas, dan apps/api menolak
      statement tanpa tanggal alih-alih menyimpannya di hari yang salah.
    - Jam baris yang sama dengan jam cetak dibuang (waktu → None).
    """
    dari, sampai = _tgl(res.get("periode_dari")), _tgl(res.get("periode_sampai"))
    cetak = str(res.get("dicetak") or "").strip()
    tgl_cetak = _tgl(cetak)
    jam_cetak = _JAM.search(cetak)

    if jam_cetak:
        kunci = tuple(int(g) for g in jam_cetak.groups())
        for line in res.get("lines") or []:
            m = _JAM.search(str(line.get("waktu") or ""))
            if m and tuple(int(g) for g in m.groups()) == kunci:
                line["waktu"] = None

    if dari and sampai:
        tgl_baris = [t for t in (_tgl(l.get("waktu")) for l in res.get("lines") or []) if t]
        tanggal, err = _tanggal_periode(dari, sampai, tgl_baris)
        res["tanggal"] = tanggal
        if err:
            res["parse_error"] = "; ".join(x for x in (res.get("parse_error"), err) if x)
    elif tgl_cetak and _tgl(res.get("tanggal")) == tgl_cetak:
        res["tanggal"] = None
        res["parse_error"] = "; ".join(x for x in (
            res.get("parse_error"),
            "periode tak terbaca dan tanggal OCR sama dengan tanggal download (%s) — kirim ulang PDF teks" % tgl_cetak,
        ) if x)
    return res


def _as_float(x: Any) -> Optional[float]:
    if x is None or isinstance(x, bool):
        return None
    if isinstance(x, (int, float)):
        return float(x)
    if isinstance(x, str):
        # Model kadang tetap mengirim '1.234.567,89' walau diminta angka polos.
        s = x.strip().replace("Rp", "").replace(" ", "")
        if not s:
            return None
        if re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+,\d{1,2}", s):
            return num_id(s)
        return num_us(s.replace(",", ""))
    return None


# ── checksum ─────────────────────────────────────────────────────────────────

def apply_checksum(res: Dict[str, Any]) -> Dict[str, Any]:
    """Bandingkan jumlah baris dengan total yang DICETAK bank.

    checksum_ok=None kalau bank tidak mencetak total sama sekali (tak bisa
    dinilai) — dibedakan dari False (dinilai dan TIDAK cocok). apps/api
    memperlakukan keduanya sebagai 'belum terverifikasi', tapi pesan ke
    penggunanya beda dan itu penting saat menelusuri masalah.
    """
    lines = res.get("lines") or []
    sum_debit = _round2(sum(float(l.get("debit") or 0) for l in lines))
    sum_kredit = _round2(sum(float(l.get("kredit") or 0) for l in lines))
    res["jumlah_baris"] = len(lines)
    res["sum_debit"] = sum_debit
    res["sum_kredit"] = sum_kredit

    td = res.get("total_debit_tercetak")
    tk = res.get("total_kredit_tercetak")
    if td is None and tk is None:
        res["checksum_ok"] = None
        return res

    ok_d = td is None or _sum_close(sum_debit, td)
    ok_k = tk is None or _sum_close(sum_kredit, tk)
    res["checksum_ok"] = bool(ok_d and ok_k)
    if not res["checksum_ok"]:
        bagian = []
        if not ok_d:
            bagian.append("debit baris %.2f != total tercetak %.2f" % (sum_debit, td))
        if not ok_k:
            bagian.append("kredit baris %.2f != total tercetak %.2f" % (sum_kredit, tk))
        res["parse_error"] = "checksum gagal: " + "; ".join(bagian)
    return res


# ── entry point parser teks ──────────────────────────────────────────────────

def parse_text_pdf(pdf_bytes: bytes) -> Tuple[Dict[str, Any], str]:
    """Coba baca lewat parser teks.

    Mengembalikan (hasil, teks_mentah). hasil["needs_ocr"]=True berarti jalur
    teks tidak bisa dipakai (tanpa teks, bank tak dikenali, bank tanpa parser,
    atau checksum gagal) dan pemanggil harus lanjut ke OCR.
    """
    try:
        text = pdf_text(pdf_bytes)
    except Exception as e:  # noqa: BLE001 — PDF rusak/terenkripsi tetap harus dilaporkan, bukan 500
        return ({"needs_ocr": True, "lines": [], "parse_error": "gagal baca PDF: %s" % e}, "")

    if not text.strip():
        return ({"needs_ocr": True, "lines": [],
                 "parse_error": "PDF tanpa teks (kemungkinan hasil Print To PDF / scan)"}, "")

    bank = detect_bank(text)
    if bank is None:
        return ({"needs_ocr": True, "lines": [], "raw_text": text,
                 "parse_error": "bank tidak dikenali dari isi dokumen"}, text)

    parser = _PARSERS.get(bank)
    if parser is None:
        return ({"needs_ocr": True, "lines": [], "bank_kode": bank, "raw_text": text,
                 "parse_error": "bank %s belum punya parser teks (tata kolomnya bocor saat diekstrak)" % bank},
                text)

    # Sebagian bank hanya terbaca lewat tata letak kolom. Ekstraksi keduanya
    # dipisah supaya parser lama tetap menerima teks urutan-baca yang sama.
    sumber = text
    if bank in _PARSERS_LAYOUT:
        try:
            sumber = pdf_text_layout(pdf_bytes)
        except Exception as e:  # noqa: BLE001
            return ({"needs_ocr": True, "lines": [], "bank_kode": bank, "raw_text": text,
                     "parse_error": "ekstraksi tata letak %s gagal: %s" % (bank, e)}, text)

    try:
        res = parser(sumber)
    except Exception as e:  # noqa: BLE001
        return ({"needs_ocr": True, "lines": [], "bank_kode": bank, "raw_text": text,
                 "parse_error": "parser %s gagal: %s" % (bank, e)}, text)

    res["raw_text"] = text
    res["metode"] = "parser"
    res = apply_checksum(res)
    res["needs_ocr"] = res.get("checksum_ok") is not True
    return (res, text)
