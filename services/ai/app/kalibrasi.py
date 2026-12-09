import io
import re
from datetime import date
from typing import Dict, List, Optional

# PM & Kalibrasi — baca PDF sertifikat maintenance/kalibrasi alat TANPA LLM
# (keputusan user 9 Des 2026, issue #2566).
#
# Sertifikat dicetak dari template Word: lapisan teksnya utuh (pypdf cukup,
# tanpa OCR), tapi LABEL template ("No. Seri", "Lokasi", …) berupa grafik dan
# TIDAK ikut terbaca, dan URUTAN baris isian berbeda-beda per berkas. Jadi
# field dikenali dari BENTUKNYA, bukan dari label:
#   - nomor   : baris berawalan "NO." (mis. "NO. 0730/…/TEK/…")
#   - berlaku : satu-satunya rentang "tgl – tgl"
#   - tanggal : tanggal tunggal (boleh di ujung baris kalimat)
#   - SN      : baris berisi SATU token tanpa spasi, ≥6 karakter, ada angkanya
#   - faskes  : baris berawalan Klinik/RS/Puskesmas/Lab/…
#   - kategori/model alat : baris pendek sisanya (kategori = yang memuat
#     "Analyzer"/"POCT"/"Kimia Klinik"/…)
# Blok tanda tangan (nama + "( jabatan … )") dibuang. Pencocokan SN ke data
# alat dilakukan apps/api; di sini hanya teks.

_MAX_HALAMAN = 3
_MAX_TEKS = 8000

_BULAN = {
    "januari": 1, "jan": 1, "februari": 2, "pebruari": 2, "feb": 2, "maret": 3, "mar": 3,
    "april": 4, "apr": 4, "mei": 5, "juni": 6, "jun": 6, "juli": 7, "jul": 7,
    "agustus": 8, "agu": 8, "agt": 8, "september": 9, "sep": 9, "sept": 9,
    "oktober": 10, "okt": 10, "november": 11, "nopember": 11, "nov": 11,
    "desember": 12, "des": 12,
}
_TGL = r"(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})"
_RE_RENTANG = re.compile(_TGL + r"\s*(?:–|—|-|s\.?\s*d\.?|sampai)\s*" + _TGL, re.I)
_RE_TGL = re.compile(_TGL)
_RE_NOMOR = re.compile(r"^\s*NO\s*\.?\s*:?\s*(\S.*?)\s*$", re.I)
_RE_FASKES = re.compile(
    r"^(klinik|rs|rsu|rsud|rsia|rsau|rsal|rspad|rumah\s+sakit|puskesmas|pkm|lab|laboratorium|labkesda|"
    r"apotek|balai|upt|utd|pmi|pt|cv)\b",
    re.I,
)
_RE_KATEGORI = re.compile(r"analy[sz]er|poct|kimia\s+klinik|self\s+test|hematolog|imunolog|immunolog", re.I)
_RE_SN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\-/.]{5,39}$")
# Baris kalimat/checklist (bukan isian): penanda bullet, nomor urut, atau kata kerja laporan.
_RE_KALIMAT = re.compile(
    r"^[•➢\-*•➢]|^\d+\.\s|maintenance|quality|dinyatakan|dilakukan|meliputi|"
    r"pembersihan|pengecekan|kalibrasi|pergantian|penggantian|normal|hasil|operasional|siap",
    re.I,
)


_RE_PENUTUP = re.compile(r"dinyatakan|dioperasionalkan|beroperasional|^baik\.?$", re.I)


class GalatKalibrasi(Exception):
    def __init__(self, kode: str, pesan: str = ""):
        super().__init__(pesan or kode)
        self.kode = kode


def teks_pdf(pdf_bytes: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as e:  # pragma: no cover — requirements memuat pypdf
        raise GalatKalibrasi("pypdf-tidak-tersedia", str(e))
    try:
        r = PdfReader(io.BytesIO(pdf_bytes))
        bagian = [(p.extract_text() or "") for p in r.pages[:_MAX_HALAMAN]]
    except Exception as e:  # noqa: BLE001
        raise GalatKalibrasi("pdf-rusak", str(e))
    return "\n".join(bagian)[:_MAX_TEKS]


def _tgl(d: str, b: str, y: str) -> Optional[str]:
    bulan = _BULAN.get(b.lower().rstrip("."))
    if not bulan:
        return None
    try:
        return date(int(y), bulan, int(d)).isoformat()
    except ValueError:
        return None


def _bersih(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace(" ", " ")).strip()


def urai_sertifikat(teks: str) -> Dict[str, object]:
    """Teks PDF → isian. Field yang tak dikenali = None. Murni (tanpa I/O)."""
    baris = [_bersih(b) for b in teks.splitlines()]
    baris = [b for b in baris if b]

    # Blok tanda tangan: baris "( jabatan" beserta nama tepat di atasnya dan sisa di bawahnya.
    for i, b in enumerate(baris):
        if b.startswith("("):
            baris = baris[: max(0, i - 1)]
            break

    # Isian selalu SESUDAH kalimat penutup ("… dinyatakan siap … dengan baik.") di semua
    # contoh asli; checklist pekerjaan di atasnya tak pernah berisi isian. Tanpa kalimat
    # penutup, seluruh baris dipakai.
    penutup = max((i for i, b in enumerate(baris) if _RE_PENUTUP.search(b)), default=-1)

    nomor = None
    berlaku_mulai = berlaku_sampai = None
    tanggal = None
    sisa: List[str] = []
    for i, b in enumerate(baris):
        m = _RE_NOMOR.match(b)
        if nomor is None and m and "/" in m.group(1):
            nomor = re.sub(r"\s*/\s*", "/", m.group(1)).replace(" ", "")
            continue
        r = _RE_RENTANG.search(b)
        if r and berlaku_mulai is None:
            berlaku_mulai = _tgl(r.group(1), r.group(2), r.group(3))
            berlaku_sampai = _tgl(r.group(4), r.group(5), r.group(6))
            continue
        t = _RE_TGL.search(b)
        if t and _tgl(*t.groups()):
            if tanggal is None:
                tanggal = _tgl(*t.groups())
            continue
        if i > penutup:
            sisa.append(b)

    sn_kandidat: List[str] = []
    faskes = None
    kategori = None
    lain: List[str] = []
    for b in sisa:
        # Potongan kalimat yang terbungkus ke baris baru ("baik.") juga bukan isian.
        if (_RE_KALIMAT.search(b) or b.endswith(".") or b[0].islower()) and not _RE_FASKES.match(b):
            continue
        if " " not in b and _RE_SN.match(b) and re.search(r"\d", b):
            sn_kandidat.append(b)
        elif faskes is None and _RE_FASKES.match(b):
            faskes = b
        elif kategori is None and _RE_KATEGORI.search(b):
            kategori = b
        elif len(b) <= 60:
            lain.append(b)

    return {
        "nomor": nomor,
        "tanggal": tanggal,
        "berlaku_mulai": berlaku_mulai,
        "berlaku_sampai": berlaku_sampai,
        "sn_kandidat": sn_kandidat,
        "faskes": faskes,
        "kategori": kategori,
        "model": lain[0] if lain else None,
    }
