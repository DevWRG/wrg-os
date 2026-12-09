from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

# Skema mirror dgn @wrg/types (packages/types) — kontrak lintas-tier dijaga selaras.


class SummarizeRequest(BaseModel):
    group_jid: str
    group_name: Optional[str] = None
    period_start: str  # ISO-8601
    period_end: str
    items: List[str] = Field(
        default_factory=list,
        description="Pesan/aktivitas mentah grup untuk diringkas",
    )


class DigestResponse(BaseModel):
    """Mirror DigestRekap (@wrg/types) + metadata model."""

    group_jid: str
    period_start: str
    period_end: str
    bullets: List[str]
    action_items: List[str]
    konfirmasi_items: List[str]
    model: str = "stub"


# === Daily Summary (port legacy/crm wrg-daily daily_summary) ===


class ActivityRow(BaseModel):
    nama: str
    area: Optional[str] = None
    customer: str
    hasil: str
    next_action: str = ""
    tujuan: Optional[str] = None
    is_unmatched: bool = False


class SummaryStats(BaseModel):
    anggota_aktif: int = 0
    total_report: int = 0
    matched: int = 0
    # Persen laporan yang sesuai plan — dihitung di apps/api, bukan oleh LLM.
    # Prompt lama menulis "{matched}%" padahal `matched` itu JUMLAH baris, jadi
    # persennya praktis diserahkan ke LLM untuk dikarang sendiri.
    matched_pct: int = 0
    unmatched: int = 0
    anggota_plan: int = 0
    wajib_total: int = 0  # total user wajib lapor (sudah exclude yg ijin hari ini)


class DailySummaryRequest(BaseModel):
    hari: str  # nama hari Indonesia, mis. "Kamis"
    tanggal: str  # mis. "21 Mei 2026"
    stats: SummaryStats
    rows: List[ActivityRow] = Field(default_factory=list)
    # List nama eksplisit untuk section Perhatian/Ijin — anti-halusinasi: LLM hanya
    # boleh pakai nama dari list ini, tidak mengarang.
    no_plan: List[str] = Field(default_factory=list)
    non_reporters: List[str] = Field(default_factory=list)
    on_leave: List[str] = Field(default_factory=list)
    dry_run: bool = False


class DailySummaryResponse(BaseModel):
    summary: str
    model: str
    tokens_in: Optional[int] = None
    tokens_out: Optional[int] = None
    dry_run: bool = False


# === Monitor Rekap (port legacy/monitor rekap.sh, mode "rekap") ===


class RekapMessage(BaseModel):
    jid: str  # group JID
    ts_ms: int  # timestamp ms
    sender: str  # sender_name atau nomor
    body: str
    media: Optional[str] = None  # media_type kalau ada


class RekapRequest(BaseModel):
    jam: str  # "14:00"
    tanggal: str  # "2026-05-21"
    window_label: str = "5 jam terakhir"
    messages: List[RekapMessage] = Field(default_factory=list)
    members: Optional[Dict[str, str]] = None  # nomor → nama
    groups: Optional[Dict[str, str]] = None  # JID → nama grup
    dry_run: bool = False


class RekapResponse(BaseModel):
    rekap: str
    model: str
    grup_aktif: int = 0
    jumlah_pesan: int = 0
    tokens_in: Optional[int] = None
    tokens_out: Optional[int] = None
    dry_run: bool = False


# === Monitor Resume (port legacy/monitor rekap.sh, mode "resume") ===


class RekapDoc(BaseModel):
    label: str  # header rekap, mis. "2026-05-21 1400"
    text: str  # isi rekap


class ResumeRequest(BaseModel):
    jam: str
    tanggal: str
    rekaps: List[RekapDoc] = Field(default_factory=list)
    window_label: str = "7 Jam Terakhir"
    nama_direktur: str = "Pak Gilang"
    members: Optional[Dict[str, str]] = None
    groups: Optional[Dict[str, str]] = None
    dry_run: bool = False


class ResumeResponse(BaseModel):
    resume: str
    model: str
    jumlah_rekap: int = 0
    tokens_in: Optional[int] = None
    tokens_out: Optional[int] = None
    dry_run: bool = False


# === A3 Sari Collection Drafter (draft pesan penagihan per invoice overdue) ===


class CollectionItem(BaseModel):
    customer_id: str
    customer_name: Optional[str] = None
    invoice_no: str
    amount: float = 0
    days_overdue: int = 0
    bucket: str = ""


class CollectionDraftRequest(BaseModel):
    items: List[CollectionItem] = Field(default_factory=list)
    draft_type: str = "whatsapp"  # whatsapp, email, formal_letter
    dry_run: bool = False


class DraftedItem(BaseModel):
    customer_id: str
    invoice_no: str
    draft_text: str


class CollectionDraftResponse(BaseModel):
    drafts: List[DraftedItem] = Field(default_factory=list)
    draft_type: str
    model: str
    count: int = 0
    dry_run: bool = False


# === A6 Sales Doc Drafter (draft dokumen penjualan dari konteks deal) ===


class SalesDocRequest(BaseModel):
    customer_name: Optional[str] = None
    am_id: str = ""
    stage: str = ""
    estimated_value: float = 0
    product_ids: List[str] = Field(default_factory=list)
    notes: Optional[str] = None
    doc_type: str = "sph"  # sph, offering_letter, presentation, mou
    dry_run: bool = False
    # F15 (apps/api/src/repo/sph.ts) — True kalau pemanggil SUDAH punya tabel
    # harga final (per-SKU, tervalidasi) dan akan menempelnya sendiri setelah
    # teks ini. LLM/template TIDAK BOLEH ikut menggambar tabel/subtotal/PPN
    # sendiri kalau ini True — dua tabel (satu placeholder, satu benar) di 1
    # dokumen membingungkan customer. False (default) = jalur lama A6 batch,
    # tak ada tabel final tersedia, LLM/template tetap boleh gambar placeholder.
    has_final_pricing: bool = False


class SalesDocResponse(BaseModel):
    doc_type: str
    title: str
    draft_text: str
    model: str
    dry_run: bool = False


# === A8 Sentiment & Entity Extraction (anotasi per pesan WhatsApp) ===


class ExtractMessage(BaseModel):
    id: str
    sender: Optional[str] = None
    body: str = ""


class ExtractRequest(BaseModel):
    messages: List[ExtractMessage] = Field(default_factory=list)
    dry_run: bool = False


class Entity(BaseModel):
    type: str  # customer, product, person, amount, org
    value: str


class Annotation(BaseModel):
    id: str
    sentiment: str  # positive, neutral, negative
    sentiment_score: float = 0.0  # -1..1
    entities: List[Entity] = Field(default_factory=list)


class ExtractResponse(BaseModel):
    annotations: List[Annotation] = Field(default_factory=list)
    model: str
    count: int = 0
    dry_run: bool = False


# === A10 Executive Synthesis (briefing eksekutif lintas-domain) ===


class ExecSynthesisRequest(BaseModel):
    signals: dict = Field(default_factory=dict)
    period_label: str = "harian"
    dry_run: bool = False


class ExecSynthesisResponse(BaseModel):
    briefing: str
    model: str
    dry_run: bool = False


# (GrowthLevers schema di-export lewat schemas; endpoint di main.py)
class GrowthLeversRequest(BaseModel):
    signals: dict = Field(default_factory=dict)
    period_label: str = "minggu ini"
    dry_run: bool = False


class GrowthLeversResponse(BaseModel):
    levers: list = Field(default_factory=list)
    model: str
    dry_run: bool = False


# === detect_leave (deteksi izin/sakit/cuti dari grup HRD via LLM) ===


class LeaveDetectRequest(BaseModel):
    sender: str = ""  # nama tampilan pengirim
    body: str  # isi pesan WA
    msgdate: str  # tanggal pesan YYYY-MM-DD (untuk resolve "hari ini"/"besok")
    dry_run: bool = False


class LeaveDetectResponse(BaseModel):
    is_leave: bool = False
    nama: Optional[str] = None
    jenis: Optional[str] = None  # ijin | sakit | cuti
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    confidence: float = 0.0
    model: str = "dry-run"
    dry_run: bool = False


# === F26 ticket triage (klasifikasi severity komplain customer) ===


class TicketTriageRequest(BaseModel):
    complaint_text: str
    dry_run: bool = False


class AduanGaRequest(BaseModel):
    # Helpdesk GA — pilah pesan grup WA "Aduan GA" (repo/ga-aduan-wa.ts).
    pesan: List[Dict[str, Any]]  # {ref, waktu, pengirim, staf_ga, isi}
    konteks: List[Dict[str, Any]] = Field(default_factory=list)
    tiket: List[Dict[str, Any]] = Field(default_factory=list)  # {no, status, dibuka, pelapor, judul}
    kategori: List[str] = Field(default_factory=list)
    dry_run: bool = False


class AduanGaResponse(BaseModel):
    aksi: List[Dict[str, Any]] = Field(default_factory=list)
    model: str = "dry-run"
    dry_run: bool = False
    parse_gagal: bool = False
    tokens_in: Optional[int] = None
    tokens_out: Optional[int] = None


class TicketTriageResponse(BaseModel):
    severity: str = "sedang"  # rendah | sedang | tinggi | kritis
    area: Optional[str] = None
    model: str = "dry-run"
    dry_run: bool = False
    # True kalau LLM sukses respon TAPI severity-nya di luar 4 enum valid / JSON
    # gagal parse — severity di-default ke "sedang" tapi caller HARUS anggap ini
    # tidak pasti (needs_review), bukan hasil klasifikasi asli yang bisa dipercaya.
    severity_uncertain: bool = False


# === extract_competitor (ekstrak sebutan kompetitor dari activity_log.hasil) ===


class CompetitorMention(BaseModel):
    vendor: Optional[str] = None
    produk: Optional[str] = None
    produk_kategori: Optional[str] = None
    harga_text: Optional[str] = None
    harga_numeric: Optional[float] = None
    konteks: Optional[str] = None


class CompetitorExtractRequest(BaseModel):
    customer: str = ""
    tanggal: str = ""
    hasil: str
    dry_run: bool = False


class CompetitorExtractResponse(BaseModel):
    mentions: List[CompetitorMention] = Field(default_factory=list)
    model: str = "dry-run"
    dry_run: bool = False


# === briefing_weekend (briefing direktur akhir pekan dari resume 7 hari) ===


class PolaProfile(BaseModel):
    jid: str
    content: str


class WeekendBriefingRequest(BaseModel):
    tanggal: str
    minggu_label: str
    # "weekend" = briefing akhir pekan dari resume 7 hari (default, perilaku lama).
    # "senin"   = F63: briefing untuk MINGGU DEPAN dari rekap + resume minggu lalu.
    mode: str = "weekend"
    nama_direktur: str = "Pak Gilang"
    resumes: List[RekapDoc] = Field(default_factory=list)
    members: Optional[Dict[str, str]] = None
    groups: Optional[Dict[str, str]] = None
    pola: List[PolaProfile] = Field(default_factory=list)
    # F63: angka papan WatchPoint minggu dasar (teks siap pakai dari apps/api). Kosong = tanpa angka.
    angka: Optional[str] = None
    dry_run: bool = False


class WeekendBriefingResponse(BaseModel):
    briefing: str
    model: str = "dry-run"
    dry_run: bool = False


# === F85 Senin Morning Brief (narasi di atas status deterministik apps/api) ===


class SeninBriefRequest(BaseModel):
    minggu_label: str
    periode: str
    # Minggu rapat (minggu SESUDAH yang dievaluasi) — jangkar tenggat di narasi.
    minggu_rapat: str = ""
    health: str
    # Per HoD: {hod_key, nama, peran, status, checks[], watch_status, metrics[]}
    hods: List[Dict[str, Any]] = Field(default_factory=list)
    dry_run: bool = False


class SeninBriefResponse(BaseModel):
    narasi: str
    model: str = "dry-run"
    dry_run: bool = False


# === pola_komunikasi (profil pola komunikasi per grup) ===


class PolaProfileRequest(BaseModel):
    group_label: str
    group_name: str = ""
    window_days: int = 7
    count: int = 0
    stats_json: str = "{}"  # statistik lokal (top_senders/active_hours/media) sbg JSON string
    sample: str = ""        # sample pesan terakhir (urut waktu, body dipotong)
    timestamp: str = ""     # untuk baris "Generated:"
    dry_run: bool = False


class PolaProfileResponse(BaseModel):
    profile: str
    model: str = "dry-run"
    dry_run: bool = False


# Raport 360 — narasi penilaian kinerja (Fase 3)
class RaportNarrativeRequest(BaseModel):
    signals: Dict[str, object] = Field(default_factory=dict, description="Metrik+konteks raport 1 karyawan/periode")
    period_label: str = ""
    dry_run: bool = False


class RaportNarrativeResponse(BaseModel):
    verdict: str
    headline: str
    pantas_puas: List[str] = Field(default_factory=list)
    penahan: List[str] = Field(default_factory=list)
    bsc: Dict[str, str] = Field(default_factory=dict)
    akar_masalah: str = ""
    catatan_adil: str = ""
    ringkasan: str = ""
    predikat: str = ""
    model: str = "dry-run"
    dry_run: bool = False


# === DOC #KLAIM — Invoice Claim OCR (Fase A, Gemini Vision) ===


class KlaimOcrRequest(BaseModel):
    image_base64: str
    mime_type: str = "image/jpeg"
    caption: Optional[str] = None
    dry_run: bool = False


class KlaimOcrResponse(BaseModel):
    raw_text: str = ""
    nomor_dokumen: Optional[str] = None
    tanggal_dokumen: Optional[str] = None
    nominal: Optional[str] = None
    pihak: Optional[str] = None
    model: str = "dry-run"
    dry_run: bool = False


# === F-CASHIN — pembaca rekening koran harian (parser teks + OCR vision) ===


class KoranParseRequest(BaseModel):
    pdf_base64: str
    file_nama: Optional[str] = None
    # allow_ocr=False memaksa hanya jalur parser teks. Dipakai kalau pemanggil
    # ingin memastikan angka datang dari teks digital (tanpa risiko OCR), mis.
    # saat re-ingest massal statement lama.
    allow_ocr: bool = True
    dry_run: bool = False


class KoranLine(BaseModel):
    urut: int
    waktu: Optional[str] = None
    deskripsi: str = ""
    debit: float = 0
    kredit: float = 0
    saldo: Optional[float] = None
    referensi: Optional[str] = None


class KoranParseResponse(BaseModel):
    bank_kode: Optional[str] = None
    no_rekening: Optional[str] = None
    nama_pemilik: Optional[str] = None
    cabang: Optional[str] = None
    tanggal: Optional[str] = None
    dicetak_at: Optional[str] = None
    saldo_awal: Optional[float] = None
    saldo_akhir: Optional[float] = None
    total_debit_tercetak: Optional[float] = None
    total_kredit_tercetak: Optional[float] = None
    jumlah_debit: Optional[int] = None
    jumlah_kredit: Optional[int] = None
    sum_debit: float = 0
    sum_kredit: float = 0
    # None = bank tak mencetak total sama sekali (tak bisa dinilai); False =
    # dinilai dan TIDAK cocok. Keduanya menahan statement dari resume, tapi
    # pesannya beda dan itu penting saat menelusuri masalah.
    checksum_ok: Optional[bool] = None
    metode: str = "parser"
    model: Optional[str] = None
    dry_run: bool = False
    parse_error: Optional[str] = None
    raw_text: str = ""
    lines: List[KoranLine] = []


# === F170 Komite KSO: intake WhatsApp #KSO ===
class KsoEkstrakRequest(BaseModel):
    teks: str
    dry_run: bool = False


class KsoEkstrakResponse(BaseModel):
    isian: Dict[str, Any] = {}
    model: str
    dry_run: bool = False
    galat: Optional[str] = None


class TranskripRequest(BaseModel):
    audio_b64: str
    format: str = "ogg"
    dry_run: bool = False


class TranskripResponse(BaseModel):
    teks: str = ""
    model: str
    dry_run: bool = False
    galat: Optional[str] = None


# === F170 Komite KSO: baca lampiran PDF "KSO CPRR" (OCR lokal, tanpa LLM) ===


class KsoCprrIsian(BaseModel):
    judul: Optional[str] = None
    tanggal: Optional[str] = None
    nama_sales: Optional[str] = None
    nama_faskes: Optional[str] = None
    kota: Optional[str] = None
    # Baris nilai header apa adanya + apakah pemisahan 3 kolomnya pasti
    # (celah lebar terbaca). False = tebakan → bandingkan longgar.
    header_mentah: Optional[str] = None
    header_pasti: bool = False
    analyzer: Optional[str] = None
    capex_total: Optional[int] = None
    masa_bulan: Optional[int] = None
    test_per_bulan: Optional[int] = None
    total_target_test: Optional[int] = None
    hari_kerja: Optional[int] = None
    markup_persen: Optional[float] = None
    capex_per_test: Optional[int] = None
    reagen_per_test: Optional[int] = None
    qc_per_test: Optional[int] = None
    base_cost_per_test: Optional[int] = None
    cprr_per_test: Optional[int] = None
    kompetitor_teks: Optional[str] = None


class KsoOcrCprrRequest(BaseModel):
    pdf_base64: str
    dry_run: bool = False


class KsoOcrCprrResponse(BaseModel):
    ok: bool = False
    galat: Optional[str] = None
    halaman: int = 0
    teks_ocr: str = ""
    isian: KsoCprrIsian = Field(default_factory=KsoCprrIsian)
    # Cek silang angka (mis. capex/test ≠ capex ÷ total test) — penanda salah
    # baca, bukan penolak.
    peringatan: List[str] = []


# === PM & Kalibrasi: baca PDF sertifikat (tanpa LLM, issue #2566) ===
class KalibrasiSertifikatRequest(BaseModel):
    pdf_base64: str
    dry_run: bool = False


class KalibrasiSertifikatIsian(BaseModel):
    nomor: Optional[str] = None
    tanggal: Optional[str] = None
    berlaku_mulai: Optional[str] = None
    berlaku_sampai: Optional[str] = None
    sn_kandidat: List[str] = []
    faskes: Optional[str] = None
    kategori: Optional[str] = None
    model: Optional[str] = None


class KalibrasiSertifikatResponse(BaseModel):
    ok: bool = False
    galat: Optional[str] = None
    teks: str = ""
    isian: KalibrasiSertifikatIsian = Field(default_factory=KalibrasiSertifikatIsian)
