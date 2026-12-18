import base64
import json
from typing import Optional
import os

from fastapi import FastAPI

from .collection import build_collection_system, build_collection_user, template_draft
from .compress import wrg_compress
from .executive import build_exec_system, build_exec_user, template_briefing
from .growth_levers import build_levers_system, build_levers_user, template_levers, parse_levers
from .extract import build_extract_system, parse_llm, rule_based
from .openrouter import (
    chat,
    chat_or_fallback,
    collection_models,
    exec_models,
    extract_models,
    ga_aduan_models,
    raport_models,
    rekap_models,
    resume_models,
    salesdoc_models,
    ticket_triage_models,
)
from .raport import build_raport_system, build_raport_user, parse_raport, template_raport
from .rekap import build_messages_block, build_rekap_system
from .resume import build_gabungan, build_resume_system
from .angka_berdasar import ganti_angka_tak_berdasar
from .senin import bersihkan_narasi, buang_kalimat_pelanggar, build_senin_system, build_senin_user, cek_pelanggaran
from .salesdoc import build_salesdoc_system, build_salesdoc_user, doc_title, template_doc
from .schemas import (
    AduanGaRequest,
    AduanGaResponse,
    CollectionDraftRequest,
    CollectionDraftResponse,
    CompetitorExtractRequest,
    CompetitorExtractResponse,
    CompetitorMention,
    DailySummaryRequest,
    DailySummaryResponse,
    DigestResponse,
    DraftedItem,
    ExecSynthesisRequest,
    ExecSynthesisResponse,
    GrowthLeversRequest,
    GrowthLeversResponse,
    ExtractRequest,
    ExtractResponse,
    KlaimOcrRequest,
    KlaimOcrResponse,
    LeaveDetectRequest,
    LeaveDetectResponse,
    RekapRequest,
    RekapResponse,
    ResumeRequest,
    ResumeResponse,
    PolaProfileRequest,
    PolaProfileResponse,
    RaportNarrativeRequest,
    RaportNarrativeResponse,
    SalesDocRequest,
    SalesDocResponse,
    SeninBriefRequest,
    SeninBriefResponse,
    SummarizeRequest,
    TicketTriageRequest,
    TicketTriageResponse,
    WeekendBriefingRequest,
    WeekendBriefingResponse,
)
from .executive import NAMA_PERUSAHAAN
from .klaim import ekstrak_klaim, jalankan_tesseract
from .aduan_ga import build_aduan_system, build_aduan_user, parse_aduan
from .koran import (
    apply_checksum,
    build_koran_ocr_system,
    build_koran_ocr_user,
    merge_ocr_pages,
    normalisasi_waktu,
    parse_ocr_json,
    rapikan_tanggal_ocr,
    parse_text_pdf,
    pdf_page_images,
)
from .openrouter import chat_vision, koran_models
from .schemas import KoranLine, KoranParseRequest, KoranParseResponse

# System prompt stabil (cache-friendly) — port dari legacy/crm wrg-daily SKILL.md.
DAILY_SYSTEM_PROMPT = """Kamu adalah WRG CRM Daily Summary Generator.
Buat ringkasan harian aktivitas tim sales PT Wahana Rizky Gumilang.

CRITICAL RULES:
- JANGAN mengarang nama, angka, atau fakta yg tidak ada di data input.
- Section 'Perhatian' & 'Ijin' TIDAK ditulis olehmu — sistem yang menempelkannya
  dari data DB. Berhenti setelah 'Highlight'.
- Angka overview 'anggota aktif dari N tim wajib' pakai anggota_aktif & wajib_total dari STATS
  (wajib_total sudah exclude yg ijin hari ini).
- Persentase sesuai plan pakai matched_pct dari STATS APA ADANYA. JANGAN hitung sendiri.
- Per Area hanya sebut area/cabang yg muncul di DATA INPUT.
- Rupiah pakai format Indonesia: Rp31.450.720 (titik), BUKAN Rp31,450,720.

ATURAN KETERBACAAN (pesan ini dibaca di layar HP — paragraf panjang tak terbaca):
- Per Area WAJIB berbentuk daftar, BUKAN paragraf. Satu baris per orang.
- Tiap area dibuka baris judulnya sendiri: _Nama Area_ (garis bawah, bukan bintang).
- Satu orang = satu baris '• Nama — aktivitas', maksimal 25 kata. Gabungkan semua
  aktivitas orang itu jadi satu baris; jangan pecah per transaksi.
- JANGAN menulis daftar nama panjang di dalam kalimat. Kalau >3 orang punya aktivitas
  sejenis, jadikan SATU baris kolektif: '• Tim admin (13 orang) — packing 8 station,
  rekap dokumen non-station, input 40+ transaksi finansial'.
- Highlight maksimal 3 baris, satu kalimat per baris. JANGAN mengulang angka yang
  sudah ada di Overview atau Perhatian (mis. jumlah yang belum submit).
- Perhatian dipecah dua baris berlabel + jumlahnya, bukan satu deret koma panjang.

FORMAT OUTPUT WAJIB (plain text, JANGAN pakai markdown header ##):
📊 *Daily Summary — {hari}, {tanggal}*

*Overview*
• {anggota_aktif} dari {wajib_total} tim wajib aktif lapor
• {total_report} laporan masuk
• {matched_pct}% sesuai plan · {unmatched} aktivitas di luar plan

*Per Area*
_Kediri_
• Nungky Hendarti — 9 tugas operasional: kiriman 6 faskes, input barang, laporan mingguan
• Rengga Marantika — proses pengiriman & tagihan, nominal signifikan

_Madiun_
• Miftahul Wildha — 6 kunjungan follow-up; peluang Hematology Zybio Z50, sosialisasi GCU AKD
[lanjutkan pola ini untuk SETIAP area di data]

*Highlight*
• [poin penting hari ini — deal hot, prospek baru, risiko]

BERHENTI setelah Highlight. Section 'Perhatian' dan 'Ijin' ditambahkan sistem
dari data DB — JANGAN kamu tulis, dan jangan sebut nama yang belum lapor di
Highlight (nanti kembar).

Gunakan Bahasa Indonesia. Singkat, informatif, eksekutif."""

app = FastAPI(title="WRG AI Service", version="0.0.1")


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "wrg-ai"}


@app.post("/summarize", response_model=DigestResponse)
def summarize(req: SummarizeRequest) -> DigestResponse:
    # TODO (Fase 4+): panggil OpenRouter (Claude Haiku 4.5 primary / DeepSeek
    # fallback) seperti legacy/crm wrg-daily.sh daily_summary & legacy/monitor
    # rekap.sh. Sekarang: ringkasan deterministik dari input, tanpa LLM.
    bullets = [item.strip() for item in req.items if item.strip()][:10]
    return DigestResponse(
        group_jid=req.group_jid,
        period_start=req.period_start,
        period_end=req.period_end,
        bullets=bullets,
        action_items=[],
        konfirmasi_items=[],
        model="stub",
    )


@app.post("/daily-summary", response_model=DailySummaryResponse)
def daily_summary(req: DailySummaryRequest) -> DailySummaryResponse:
    """Ringkasan harian: compress aktivitas → LLM (OpenRouter Haiku/DeepSeek).

    dry_run=true atau tanpa OPENROUTER_API_KEY → kembalikan prompt terkompres
    (tanpa panggil LLM) supaya bisa di-test tanpa kredensial.
    """
    compressed = wrg_compress(req.rows)
    s = req.stats
    # Nama pada ketiga list ini TIDAK dikirim ke LLM: section Perhatian & Ijin
    # ditempel apps/api dari data DB. Yang dikirim hanya jumlahnya, sebagai
    # konteks — nama di prompt cuma menambah peluang bocor ke Highlight.
    user_msg = (
        "============================================\n"
        "DATA INPUT (compressed):\n"
        f"{compressed}\n\n"
        "STATS:\n"
        f"anggota_aktif={s.anggota_aktif} | wajib_total={s.wajib_total} | "
        f"total_report={s.total_report} | matched={s.matched} | "
        f"matched_pct={s.matched_pct} | "
        f"unmatched={s.unmatched} | anggota_plan={s.anggota_plan}\n\n"
        f"JUMLAH (nama-namanya ditempel sistem, jangan kamu sebut):\n"
        f"belum_plan={len(req.no_plan)} | belum_report={len(req.non_reporters)} | "
        f"ijin={len(req.on_leave)}\n"
        "============================================"
    )
    system = DAILY_SYSTEM_PROMPT.replace("{hari}", req.hari).replace(
        "{tanggal}", req.tanggal
    )

    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user_msg}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return DailySummaryResponse(summary=fallback, model="dry-run", dry_run=True)

    # 4000, bukan default 1500: bentuk daftar per orang jauh lebih panjang dari
    # paragraf. Pada data 41 pelapor, 1500 token habis di tengah section Per Area
    # — sisanya terpotong diam-diam (tak ada error, pesan tetap terkirim).
    text, model, tin, tout = chat_or_fallback(system, user_msg, fallback, max_tokens=4000)
    return DailySummaryResponse(
        summary=text, model=model, tokens_in=tin, tokens_out=tout,
        dry_run=model == "dry-run-fallback",
    )


@app.post("/rekap", response_model=RekapResponse)
def rekap(req: RekapRequest) -> RekapResponse:
    """Monitor rekap (port legacy/monitor rekap.sh): pesan grup WA → REKAP terstruktur.

    dry_run / tanpa OPENROUTER_API_KEY → kembalikan prompt yang dirakit.
    """
    grup_aktif = len({m.jid for m in req.messages})
    system = build_rekap_system(
        jam=req.jam,
        tanggal=req.tanggal,
        grup_aktif=grup_aktif,
        members=req.members,
        groups=req.groups,
    )
    user = (
        f"Pesan dari {grup_aktif} grup WhatsApp WRG ({req.window_label}, urut waktu, "
        "format [grup_jid] [timestamp_ms] sender: body):\n\n"
        f"{build_messages_block(req.messages)}"
    )

    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return RekapResponse(
            rekap=fallback, model="dry-run", grup_aktif=grup_aktif,
            jumlah_pesan=len(req.messages), dry_run=True,
        )

    text, model, tin, tout = chat_or_fallback(
        system, user, fallback, max_tokens=2000, models=rekap_models()
    )
    return RekapResponse(
        rekap=text,
        model=model,
        grup_aktif=grup_aktif,
        jumlah_pesan=len(req.messages),
        tokens_in=tin,
        tokens_out=tout,
        dry_run=model == "dry-run-fallback",
    )


@app.post("/resume", response_model=ResumeResponse)
def resume(req: ResumeRequest) -> ResumeResponse:
    """Resume eksekutif (port legacy/monitor rekap.sh mode 'resume'): gabung rekap
    7-jam → 8-section + tracking konfirmasi lintas-rekap + routing Direktur/HOD.

    dry_run / tanpa OPENROUTER_API_KEY → kembalikan prompt yang dirakit.
    """
    jumlah = len(req.rekaps)
    system = build_resume_system(
        jam=req.jam,
        tanggal=req.tanggal,
        jumlah=jumlah,
        nama_direktur=req.nama_direktur,
        members=req.members,
        groups=req.groups,
    )
    user = (
        f"Berikut {jumlah} rekap WhatsApp WRG dari {req.window_label.lower()} "
        f"({req.tanggal}):\n\n{build_gabungan(req.rekaps)}"
    )

    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return ResumeResponse(
            resume=fallback, model="dry-run", jumlah_rekap=jumlah, dry_run=True,
        )

    text, model, tin, tout = chat_or_fallback(
        system, user, fallback, max_tokens=2500, models=resume_models()
    )
    return ResumeResponse(
        resume=text,
        model=model,
        jumlah_rekap=jumlah,
        tokens_in=tin,
        tokens_out=tout,
        dry_run=model == "dry-run-fallback",
    )


@app.post("/collection-draft", response_model=CollectionDraftResponse)
def collection_draft(req: CollectionDraftRequest) -> CollectionDraftResponse:
    """A3 Sari Collection Drafter: satu draft pesan penagihan per invoice overdue.

    dry_run / tanpa OPENROUTER_API_KEY → template deterministik (siap-pakai).
    Dengan LLM → satu panggilan per item (gaya 'Sari', sesuai draft_type).
    """
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    system = build_collection_system(req.draft_type)
    drafts = []
    model_used = "dry-run"
    for item in req.items:
        tmpl = template_draft(item, req.draft_type)
        if use_llm:
            text, model_used, _, _ = chat_or_fallback(
                system,
                build_collection_user(item),
                tmpl,
                max_tokens=600,
                models=collection_models(),
            )
        else:
            text = tmpl
        drafts.append(
            DraftedItem(
                customer_id=item.customer_id,
                invoice_no=item.invoice_no,
                draft_text=text,
            )
        )
    return CollectionDraftResponse(
        drafts=drafts,
        draft_type=req.draft_type,
        model=model_used,
        count=len(drafts),
        dry_run=not use_llm,
    )


@app.post("/sales-doc", response_model=SalesDocResponse)
def sales_doc(req: SalesDocRequest) -> SalesDocResponse:
    """A6 Sales Doc Drafter: dokumen penjualan (SPH/offering/presentation/MOU)
    dari konteks deal.

    dry_run / tanpa OPENROUTER_API_KEY → template deterministik (siap review).
    """
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    tmpl = template_doc(req)
    if use_llm:
        text, model_used, _, _ = chat_or_fallback(
            build_salesdoc_system(req.doc_type, req.has_final_pricing),
            build_salesdoc_user(req),
            tmpl,
            max_tokens=3000,
            models=salesdoc_models(),
        )
    else:
        text, model_used = tmpl, "dry-run"
    return SalesDocResponse(
        doc_type=req.doc_type,
        title=doc_title(req),
        draft_text=text,
        model=model_used,
        dry_run=not use_llm or model_used == "dry-run-fallback",
    )


@app.post("/ocr-klaim", response_model=KlaimOcrResponse)
def ocr_klaim(req: KlaimOcrRequest) -> KlaimOcrResponse:
    """DOC #KLAIM: baca foto nota dengan Tesseract LOKAL (tanpa token LLM —
    keputusan user 15 Okt 2026), lalu cari nomor/tanggal/nominal/pihak dengan
    pola (app/klaim.py). Field yang tak yakin = null, bukan tebakan.

    `dry_run` sengaja diabaikan: Tesseract gratis & lokal, tak ada biaya yang
    perlu dicegah. Gagal (binary tak ada / gambar rusak) → dry_run=True supaya
    apps/api tetap menyimpan fotonya untuk ditindaklanjuti manual."""
    ext = {"image/png": ".png", "image/webp": ".webp", "image/jpeg": ".jpg", "image/jpg": ".jpg"}.get(
        (req.mime_type or "").lower(), ".jpg"
    )
    try:
        image = base64.b64decode(req.image_base64)
        _, teks = jalankan_tesseract(image, ext)
        fields = ekstrak_klaim(teks)
    except Exception as e:  # noqa: BLE001 — degradasi ke dry-run, endpoint tetap 200
        print(f"[ocr-klaim] tesseract gagal, simpan sebagai dry-run: {e}", flush=True)
        return KlaimOcrResponse(model="tesseract-gagal", dry_run=True)
    if not fields["raw_text"]:
        return KlaimOcrResponse(model="tesseract", dry_run=False)
    return KlaimOcrResponse(
        raw_text=fields["raw_text"],
        nomor_dokumen=fields["nomor_dokumen"],
        tanggal_dokumen=fields["tanggal_dokumen"],
        nominal=fields["nominal"],
        pihak=fields["pihak"],
        model="tesseract",
        dry_run=False,
    )


def _koran_response(res: dict, **over) -> KoranParseResponse:
    # Satu pintu untuk semua jalur (parser teks, OCR, dry-run): waktu yang
    # formatnya tak bisa dibaca timestamptz di sini dinormalkan atau dibuang.
    tanggal = res.get("tanggal")
    lines = [
        KoranLine(**{**l, "waktu": normalisasi_waktu(l.get("waktu"), tanggal)})
        for l in (res.get("lines") or [])
    ]
    payload = {
        "bank_kode": res.get("bank_kode"),
        "no_rekening": res.get("no_rekening"),
        "nama_pemilik": res.get("nama_pemilik"),
        "cabang": res.get("cabang"),
        "tanggal": res.get("tanggal"),
        "dicetak_at": res.get("dicetak_at"),
        "saldo_awal": res.get("saldo_awal"),
        "saldo_akhir": res.get("saldo_akhir"),
        "total_debit_tercetak": res.get("total_debit_tercetak"),
        "total_kredit_tercetak": res.get("total_kredit_tercetak"),
        "jumlah_debit": res.get("jumlah_debit"),
        "jumlah_kredit": res.get("jumlah_kredit"),
        "sum_debit": res.get("sum_debit") or 0,
        "sum_kredit": res.get("sum_kredit") or 0,
        "checksum_ok": res.get("checksum_ok"),
        "metode": res.get("metode") or "parser",
        "parse_error": res.get("parse_error"),
        "raw_text": res.get("raw_text") or "",
        "lines": lines,
    }
    payload.update(over)
    return KoranParseResponse(**payload)


@app.post("/parse-koran", response_model=KoranParseResponse)
def parse_koran(req: KoranParseRequest) -> KoranParseResponse:
    """F-CASHIN: baca satu file rekening koran (PDF) jadi header + baris mutasi.

    Parser teks dicoba LEBIH DULU dan menang kalau checksum-nya lolos — 12 dari
    21 file contoh sampai di titik itu tanpa menyentuh LLM sama sekali. Sisanya
    (PDF hasil 'Print To PDF' yang tak punya teks) dirender jadi gambar lalu
    dibaca vision. HANA dan CIMB Niaga punya parser teks sejak Okt 2026 —
    sebelumnya keduanya selalu jatuh ke vision walau PDF-nya punya teks.

    Endpoint ini TIDAK mengklasifikasi apa pun — mana uang masuk riil, mana dana
    puteran WRG, itu urusan apps/api dgn aturan deterministik + triage manusia.

    Selalu balas 200: kegagalan dilaporkan lewat checksum_ok/parse_error supaya
    apps/api bisa menyimpan statement dgn status 'perlu_review' (jejaknya ada,
    tapi tak masuk resume) — bukan hilang jadi error 500.
    """
    import base64

    try:
        pdf_bytes = base64.b64decode(req.pdf_base64, validate=False)
    except Exception:  # noqa: BLE001
        return _koran_response({}, parse_error="pdf_base64 tidak bisa di-decode", checksum_ok=False)

    res, _ = parse_text_pdf(pdf_bytes)
    if not res.get("needs_ocr"):
        return _koran_response(res)

    # Jalur OCR. Alasan jatuh ke sini disimpan supaya tak hilang kalau OCR juga
    # gagal — tanpa ini, pesan akhirnya cuma "OCR gagal" tanpa sebab awal.
    alasan = res.get("parse_error") or "parser teks tidak bisa dipakai"
    if not req.allow_ocr:
        return _koran_response(res, checksum_ok=False,
                               parse_error="%s; OCR dimatikan (allow_ocr=false)" % alasan)

    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    if not use_llm:
        return _koran_response(res, metode="ocr", model="dry-run", dry_run=True,
                               checksum_ok=False,
                               parse_error="%s; OCR tidak dijalankan (dry-run / tanpa API key)" % alasan)

    try:
        images = pdf_page_images(pdf_bytes)
    except Exception as e:  # noqa: BLE001 — pypdfium2 belum terpasang di venv juga sampai sini
        return _koran_response(res, metode="ocr", checksum_ok=False,
                               parse_error="%s; render halaman gagal: %s" % (alasan, e))
    if not images:
        return _koran_response(res, metode="ocr", checksum_ok=False,
                               parse_error="%s; PDF tanpa halaman" % alasan)

    pages = []
    model_used = None
    for i, img in enumerate(images):
        try:
            text, model_used, _, _ = chat_vision(
                build_koran_ocr_system(),
                build_koran_ocr_user(req.file_nama, i + 1, len(images)),
                img,
                "image/png",
                max_tokens=4000,
                models=koran_models(),
            )
        except Exception as e:  # noqa: BLE001
            return _koran_response(res, metode="ocr", checksum_ok=False,
                                   parse_error="%s; OCR halaman %d gagal: %s" % (alasan, i + 1, e))
        pages.append(parse_ocr_json(text))

    merged = rapikan_tanggal_ocr(merge_ocr_pages(pages))
    merged["bank_kode"] = res.get("bank_kode")
    merged["raw_text"] = res.get("raw_text") or ""
    merged["metode"] = "ocr"
    merged = apply_checksum(merged)
    return _koran_response(merged, model=model_used, dry_run=False)


@app.post("/extract", response_model=ExtractResponse)
def extract(req: ExtractRequest) -> ExtractResponse:
    """A8 Sentiment & Entity Extraction: anotasi sentiment + entity per pesan.

    LLM (Haiku) per pesan, fallback rule-based bila gagal parse / tanpa key.
    """
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    system = build_extract_system()
    annotations = []
    model_used = "dry-run"
    for m in req.messages:
        if use_llm:
            try:
                raw, model_used, _, _ = chat(
                    system,
                    f"Pesan dari {m.sender or 'anon'}:\n{m.body}",
                    max_tokens=400,
                    models=extract_models(),
                )
                annotations.append(parse_llm(m.id, raw))
                continue
            except Exception:
                # fallback rule-based untuk pesan ini
                pass
        annotations.append(rule_based(m))
    return ExtractResponse(
        annotations=annotations,
        model=model_used if use_llm else "dry-run",
        count=len(annotations),
        dry_run=not use_llm,
    )


@app.post("/executive-synthesis", response_model=ExecSynthesisResponse)
def executive_synthesis(req: ExecSynthesisRequest) -> ExecSynthesisResponse:
    """A10 Executive Synthesis: briefing eksekutif lintas-domain dari sinyal.

    dry_run / tanpa OPENROUTER_API_KEY → template deterministik dari sinyal.
    """
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    tmpl = template_briefing(req.signals, req.period_label)
    if use_llm:
        text, model_used, _, _ = chat_or_fallback(
            build_exec_system(req.period_label),
            build_exec_user(req.signals),
            tmpl,
            max_tokens=2500,
            models=exec_models(),
        )
    else:
        text, model_used = tmpl, "dry-run"
    return ExecSynthesisResponse(
        briefing=text, model=model_used,
        dry_run=not use_llm or model_used == "dry-run-fallback",
    )


@app.post("/growth-levers", response_model=GrowthLeversResponse)
def growth_levers(req: GrowthLeversRequest) -> GrowthLeversResponse:
    """F76 View 4: 3-5 growth lever aksi Direktur dari sinyal lintas-domain.

    dry_run / tanpa OPENROUTER_API_KEY → template deterministik. LLM yang gagal
    parse → jatuh ke template (tetap 200).
    """
    tmpl = template_levers(req.signals)
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    if use_llm:
        text, model_used, _, _ = chat_or_fallback(
            build_levers_system(req.period_label),
            build_levers_user(req.signals),
            json.dumps({"levers": tmpl}, ensure_ascii=False),
            max_tokens=1500,
            models=exec_models(),
        )
        levers = parse_levers(text) or tmpl
    else:
        levers, model_used = tmpl, "dry-run"
    return GrowthLeversResponse(
        levers=levers, model=model_used,
        dry_run=not use_llm or model_used == "dry-run-fallback",
    )


# === detect_leave: deteksi izin/sakit/cuti individual dari grup HRD ===
LEAVE_SYSTEM_PROMPT = """You parse a single WhatsApp message from an Indonesian company HR group and decide if it announces that a SPECIFIC employee will be ABSENT from work for the whole day (izin/sakit/cuti).

CRITICAL: the word "izin"/"ijin" is usually just a POLITENESS particle in Indonesian business chat ("izin bertanya", "izin mengingatkan", "izin update", "mohon izin untuk...") — those are NOT leave. Only treat as leave when the message clearly says a person will NOT come to work / tidak masuk kerja / tidak bisa masuk / sedang sakit / mengajukan cuti.

PARTIAL-day absence is NOT leave → is_leave=false: izin telat / terlambat / berangkat siang, izin pulang cepat / pulang awal / pulang duluan, izin keluar sebentar, izin datang setelah ke dokter. Those people still work that day. Only a FULL-day (or multi-day) absence counts. But do NOT over-apply this: "saya ijin sakit, mau periksa ke klinik/dokter" without any telat/pulang-cepat wording IS a full-day absence — mentioning a doctor visit does not make it partial.

Also: ignore COMPANY-WIDE holiday announcements (libur nasional, Idul Adha, cuti bersama) — those are not individual leave. Ignore third-party mentions that are not a real absence.

=== WHO IS ABSENT: pemohon (absentee) vs penerima (addressee) ===
The input gives "Pengirim" (sender display name) and "Pesan" (body). Messages in this group are usually addressed TO an HR/HoD person and are ABOUT someone else. Getting this backwards records leave for the wrong person, so be strict:

1. A name is the ADDRESSEE (penerima — NOT absent) when it is being spoken to, i.e.:
   - it is an @mention, or
   - it opens the message as a greeting/vocative ("Mba ika, ...", "Pak yogi, ..."), or
   - the message ends with a vocative particle aimed at them ("... ya pak", "... nggih mba", "... hari ini pak"), or
   - the sentence is a request/report DIRECTED at them ("pak roky ijin hari ini pak" = the sender is telling Pak Roky that the SENDER is absent).
2. A name is the ABSENTEE (pemohon) when it is the subject of the absence clause and the message is NOT directed at that person ("Pak Boni hari ini tidak masuk karena sakit", "diana masih ijin sakit", "Nungky cuti 1hari tgl 14 Agustus 2026").
3. First-person message ("saya izin tidak masuk", "sya ijin sakit") → the absentee is the SENDER, not the person addressed.
4. Quoted/forwarded chat ("[31/7 06.26] Boni: ... sya ijin sakit pak") → the absentee is the QUOTED speaker (Boni), not the person they greet.

If the absentee is the sender, use the sender name ONLY when it is a real personal name. Display names that are group/role/company labels — e.g. "RG WG", "WG Group", "HRD Wahana Gumilang Group", "Admin Penjualan", "PT ..." — are NOT people: in that case return nama=null (keep is_leave as detected).

When you cannot tell with confidence WHICH person is absent, return nama=null. A null name is always better than the wrong name. Do NOT flip is_leave to false just because the person is unidentified: is_leave describes whether an absence was announced, nama describes who — "Pak roky ijin hari ini pak" is is_leave=true with nama=null.

NAME FORMAT: strip honorifics and company suffixes — "Pak Boni" → "Boni", "mba Baby" → "Baby", "Arif PT.Wahana" → "Arif". Keep multi-word real names ("Yugi Dwi bagus"). Tolerate typos (e.g. "todak"="tidak").

Worked examples (Pengirim → Pesan → nama):
- "RG WG" → "Pak roky ijin hari ini pak" → null (roky is the addressee; the absentee is the unnamed sender)
- "RG WG" → "Pak Boni hari ijin tidak masuk karena sakit" → "Boni" (subject of the absence, not addressed)
- "IKA" → "Mba ika, hari ini mba Baby izin ga masuk karena sakit" → "Baby" (ika is addressed)
- "Fafa" → "Mba fa @94270237192268 saya izin berangkat terlambat ya" → is_leave=false (terlambat = partial day)
- "RG WG" → "[31/7 06.26] Boni: pagi pak roky maaf sya ijin sakit pak, bdan blm enakan, mau priksa dara" → is_leave=true, nama="Boni" (quoted first-person absence; roky is only greeted)

Message date (for resolving "hari ini"/"besok"): {msgdate}

Return STRICT JSON (no markdown):
{"is_leave": true|false, "nama": "name of the ABSENT employee, or null", "jenis": "ijin"|"sakit"|"cuti"|null, "start_date": "YYYY-MM-DD" or null, "end_date": "YYYY-MM-DD" or null, "confidence": 0.0-1.0}
Rules: end_date = start_date if single day. If date unclear, use message date. confidence < 0.6 if unsure about the absence itself.
is_leave describes the ABSENCE, not the identification: when a full-day absence IS clearly stated but you cannot tell who is absent, still return is_leave=true with nama=null (do NOT downgrade to is_leave=false). Output JSON only."""


@app.post("/detect-leave", response_model=LeaveDetectResponse)
def detect_leave(req: LeaveDetectRequest) -> LeaveDetectResponse:
    """Ekstrak pengumuman izin/sakit/cuti dari satu pesan grup HRD via LLM.

    dry_run / tanpa OPENROUTER_API_KEY → is_leave=False (tak bisa deteksi tanpa LLM).
    """
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return LeaveDetectResponse(is_leave=False, model="dry-run", dry_run=True)
    system = LEAVE_SYSTEM_PROMPT.replace("{msgdate}", req.msgdate)
    user_msg = f"Pengirim: {req.sender or '?'}\nPesan:\n{req.body}"
    text, model, _, _ = chat_or_fallback(system, user_msg, "", max_tokens=500)
    if not text:
        return LeaveDetectResponse(is_leave=False, model=model, dry_run=model == "dry-run-fallback")
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = "\n".join(ln for ln in cleaned.splitlines() if not ln.strip().startswith("```"))
    cleaned = cleaned.strip()
    if cleaned.lower().startswith("json"):
        cleaned = cleaned[4:].strip()
    try:
        d = json.loads(cleaned)
    except (ValueError, TypeError):
        return LeaveDetectResponse(is_leave=False, model=model, dry_run=model == "dry-run-fallback")
    jenis = (d.get("jenis") or "").lower() or None
    if jenis == "izin":
        jenis = "ijin"
    if jenis not in (None, "ijin", "sakit", "cuti"):
        jenis = "ijin"
    return LeaveDetectResponse(
        is_leave=bool(d.get("is_leave")),
        nama=(d.get("nama") or None),
        jenis=jenis,
        start_date=(d.get("start_date") or None),
        end_date=(d.get("end_date") or None),
        confidence=float(d.get("confidence") or 0.0),
        model=model,
        dry_run=model == "dry-run-fallback",
    )


# === F26: ticket triage (klasifikasi severity + ekstrak area dari komplain) ===
TICKET_TRIAGE_SYSTEM_PROMPT = """Kamu mesin triage komplain customer utk distributor alat kesehatan B2B (Wahana Lifeline). Baca SATU pesan komplain WhatsApp dari customer soal alat/produk yang sudah terinstal.

Klasifikasikan severity:
- "kritis": alat TOTAL tidak berfungsi & berdampak langsung ke operasional/pasien (darurat).
- "tinggi": alat rusak signifikan, mengganggu operasional, tapi bukan darurat.
- "sedang": gangguan minor, alat masih bisa dipakai sebagian.
- "rendah": pertanyaan/permintaan info, bukan laporan kerusakan.

Kalau pesan menyebut nama kota/cabang/lokasi, ekstrak ke field "area" (mis. "Surabaya", "Bandung"). Kalau tidak disebut, area = null.

Return STRICT JSON (no markdown): {"severity": "rendah|sedang|tinggi|kritis", "area": "<nama lokasi>" or null}"""


@app.post("/triage-ticket", response_model=TicketTriageResponse)
def triage_ticket(req: TicketTriageRequest) -> TicketTriageResponse:
    """F26 — klasifikasi severity + ekstrak area dari 1 pesan komplain via LLM.

    dry_run / tanpa OPENROUTER_API_KEY → severity="sedang" (fallback aman, BUKAN error).
    """
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return TicketTriageResponse(severity="sedang", area=None, model="dry-run", dry_run=True)
    text, model, _, _ = chat_or_fallback(
        TICKET_TRIAGE_SYSTEM_PROMPT, req.complaint_text, "", max_tokens=300, models=ticket_triage_models(),
    )
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = "\n".join(ln for ln in cleaned.splitlines() if not ln.strip().startswith("```"))
    cleaned = cleaned.strip()
    if cleaned.lower().startswith("json"):
        cleaned = cleaned[4:].strip()
    try:
        d = json.loads(cleaned)
    except (ValueError, TypeError):
        d = {}
    raw_severity = str(d.get("severity") or "").lower()
    severity_uncertain = raw_severity not in ("rendah", "sedang", "tinggi", "kritis")
    severity = "sedang" if severity_uncertain else raw_severity
    return TicketTriageResponse(
        severity=severity,
        area=(d.get("area") or None),
        model=model,
        dry_run=model == "dry-run-fallback",
        severity_uncertain=severity_uncertain,
    )


# === Aduan GA: pilah pesan grup WA "Aduan GA" jadi aksi tiket Helpdesk ===
@app.post("/triage-aduan-ga", response_model=AduanGaResponse)
def triage_aduan_ga(req: AduanGaRequest) -> AduanGaResponse:
    """Putus tiap pesan baru grup Aduan GA: aduan_baru/progres/selesai/komentar/abaikan.

    dry_run / tanpa OPENROUTER_API_KEY → aksi kosong + dry_run=True; apps/api
    tidak menandai pesan apa pun dan mencoba lagi nanti (tak ada putusan tanpa LLM).
    """
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return AduanGaResponse(model="dry-run", dry_run=True)
    refs = [str(p.get("ref")) for p in req.pesan]
    text, model, tin, tout = chat_or_fallback(
        build_aduan_system(req.kategori),
        build_aduan_user(req.pesan, req.konteks, req.tiket),
        "",
        max_tokens=200 + 120 * len(refs),
        models=ga_aduan_models(),
    )
    if model == "dry-run-fallback":
        return AduanGaResponse(model=model, dry_run=True)
    aksi = parse_aduan(text, refs, req.kategori)
    return AduanGaResponse(
        aksi=aksi or [], model=model, parse_gagal=aksi is None, tokens_in=tin, tokens_out=tout,
    )


# === extract_competitor: ekstrak sebutan kompetitor dari hasil kunjungan ===
COMPETITOR_SYSTEM_PROMPT = """You extract competitor intelligence from Indonesian sales-visit reports for a medical/lab equipment distributor (Wahana Lifeline).

Given a `hasil` (visit narrative), extract mentions of COMPETITOR vendors, products, and prices. A competitor is any OTHER vendor/PT/distributor or product brand the customer mentioned using, comparing, or buying from — NOT Wahana itself.

Return STRICT JSON array. Each item:
{"vendor": "PT name OR brand (e.g., PT Dexa, Mindray)", "produk": "specific product (e.g., HBA1C, Hematologi analyzer)", "produk_kategori": "Hematologi | Kimia Klinik | POCT | BMHP | BGA | Imunologi | Mikrobiologi | Alkes | Reagen | Other", "harga_text": "raw price text or null", "harga_numeric": numeric IDR value or null, "konteks": "short 1-sentence snippet (<=120 chars)"}

Rules:
- Output JSON array only — no preamble, no markdown fence.
- Empty array [] if no competitor mention.
- Skip generic "vendor lain" tanpa nama spesifik.
- Skip Wahana own brand (Family Dr, Lysun, Snibe Maglumi, Clover, Wahana, WGI).
- One row per distinct (vendor, produk) pair.
- harga_numeric: parse "50 ribu" -> 50000, "1.5 jt" -> 1500000. null if unclear."""


@app.post("/extract-competitor", response_model=CompetitorExtractResponse)
def extract_competitor(req: CompetitorExtractRequest) -> CompetitorExtractResponse:
    """Ekstrak sebutan kompetitor dari satu narasi hasil kunjungan via LLM.

    dry_run / tanpa OPENROUTER_API_KEY → mentions=[] (tak bisa ekstrak tanpa LLM).
    """
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return CompetitorExtractResponse(mentions=[], model="dry-run", dry_run=True)
    user_msg = f"Customer: {req.customer or '?'}\nTanggal: {req.tanggal}\n\nHasil:\n{req.hasil}"
    text, model, _, _ = chat_or_fallback(COMPETITOR_SYSTEM_PROMPT, user_msg, "[]", max_tokens=2000)
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = "\n".join(ln for ln in cleaned.splitlines() if not ln.strip().startswith("```"))
    cleaned = cleaned.strip()
    if cleaned.lower().startswith("json"):
        cleaned = cleaned[4:].strip()
    try:
        arr = json.loads(cleaned)
        if not isinstance(arr, list):
            arr = []
    except (ValueError, TypeError):
        arr = []
    mentions = []
    for m in arr:
        if not isinstance(m, dict):
            continue
        hn = m.get("harga_numeric")
        try:
            hn = float(hn) if hn not in (None, "", "null") else None
        except (ValueError, TypeError):
            hn = None
        mentions.append(CompetitorMention(
            vendor=(m.get("vendor") or None), produk=(m.get("produk") or None),
            produk_kategori=(m.get("produk_kategori") or None),
            harga_text=(m.get("harga_text") or None), harga_numeric=hn,
            konteks=(m.get("konteks") or None),
        ))
    return CompetitorExtractResponse(mentions=mentions, model=model, dry_run=model == "dry-run-fallback")


# === briefing_weekend: briefing direktur akhir pekan (port briefing_weekend.sh) ===
WEEKEND_BRIEFING_FORMAT = """Tugas: Buat BRIEFING KOMPREHENSIF dan TERSTRUKTUR untuk sesi meeting {nama_direktur} di akhir pekan, dari resume harian seminggu terakhir. Briefing harus cukup lengkap sehingga direktur bisa langsung berdiskusi tanpa membaca chat mentah.

Format output (plain text, ikuti EKSAK; ganti placeholder [..] dengan isi nyata dari data):

BRIEFING DIREKTUR — {perusahaan}
**{minggu_label}**
Disiapkan: {tanggal}
============================================

A. RINGKASAN EKSEKUTIF
[4-5 kalimat: situasi bisnis minggu ini, tone keseluruhan, highlight utama]

============================================
B. UPDATE SALES & PIPELINE
Prospek Baru Minggu Ini:
• [nama prospek — tahap — PIC]
Deal yang Maju:
• [detail]
Deal Perlu Perhatian / Stuck:
• [detail + alasan + rekomendasi aksi]

============================================
C. OPERASIONAL
Koordinasi Berjalan Baik:
• [item]
Bottleneck / Kendala:
• [masalah — resolved? — butuh eskalasi?]

============================================
D. ACTION ITEMS CARRY-OVER
• [PIC] → [tugas] | Deadline: [waktu] | Status: [on track/at risk/terlambat]

============================================
E. AGENDA MEETING DENGAN {nama_direktur} (urut prioritas)
1. [TOPIK] — Konteks: [..] — Data: [..] — Butuh dari direktur: [keputusan/arahan]

============================================
F. PROYEKSI & ANTISIPASI MINGGU DEPAN
• [hal yang perlu disiapkan/diantisipasi]

============================================
G. KEPUTUSAN YANG PERLU DARI DIREKTUR
Tabel markdown: | # | Item | Decision Needed | Recommended Decision | dengan rekomendasi pre-marked ✅ APPROVE / 🔴 HOLD. Target 5-10 item, urut prioritas.

============================================
H. EXECUTIVE SUMMARY (ringkas, time-pressed)
**WRG Status:** 📊 [sales] 📦 [delivery] ⚠️ [supply risk] 🚨 [approval bottleneck] ✅ [ops] 💰 [finance]
**Key Asks:** 1. ✅ [..] 2. ✅ [..] (3-5 item)
**Tone:** [1-2 kalimat outlook]

ATURAN ANGKA (KERAS): setiap angka — Rupiah, persen, jumlah, tenggat — WAJIB ada di data input. DILARANG membuat angka anggaran, insentif, budget, target baru, estimasi, atau proyeksi yang tidak tertulis di data. Bila rekomendasi butuh besaran, tulis "besaran diusulkan [PIC]" TANPA angka. Bila datanya tidak ada, tulis "belum ada data". Angka tanpa sumber akan diganti otomatis dengan penanda.
ATURAN: JANGAN mengarang nama/angka yg tak ada di resume. Substitusi JID grup → nama grup & nomor → nama member bila ada di direktori. Gunakan label periode EKSAK '{minggu_label}' — JANGAN tulis 'Minggu N'. Bahasa Indonesia."""


def _dir_block(title: str, d: Optional[dict]) -> str:
    if not d:
        return f"{title}: (belum ada)"
    lines = "\n".join(f"• {k} → {v}" for k, v in d.items() if v)
    return f"{title}:\n{lines or '(kosong)'}"


@app.post("/weekend-briefing", response_model=WeekendBriefingResponse)
def weekend_briefing(req: WeekendBriefingRequest) -> WeekendBriefingResponse:
    """Briefing direktur akhir pekan dari resume 7 hari → LLM (token tier HIGH).

    dry_run / tanpa OPENROUTER_API_KEY → kembalikan prompt yang dirakit.
    """
    system = WEEKEND_BRIEFING_FORMAT.format(
        nama_direktur=req.nama_direktur, perusahaan=NAMA_PERUSAHAAN,
        minggu_label=req.minggu_label, tanggal=req.tanggal,
    )
    senin = req.mode == "senin"
    if senin:
        # F63: arah briefing = minggu yang baru mulai; dasar = rekap + resume minggu lalu.
        system = system.replace(
            "untuk sesi meeting " + req.nama_direktur + " di akhir pekan, dari resume harian seminggu terakhir.",
            "untuk " + req.nama_direktur + " di awal minggu (Senin pagi), dari rekap dan resume harian MINGGU LALU, "
            "sebagai bekal memimpin MINGGU DEPAN (minggu yang baru mulai). Soroti apa yang harus dikejar, "
            "diputuskan, dan diantisipasi minggu ini.",
            1,
        )
        # F63 dibaca sebagai PDF; dulu jawaban terpotong di batas token sebelum F–H
        # (uji 11 Nov 2026 berhenti di tengah E). Semua bagian WAJIB ada, panjang dijaga.
        system += (
            "\n\nPANJANG: tulis SEMUA bagian A sampai H — bagian F, G, H tidak boleh hilang. "
            "Total sekitar 1.800-2.200 kata. Per bagian maksimal 6 butir; satu butir maksimal 2 kalimat. "
            "Bila bahan banyak, ringkas dan gabungkan — jangan memotong bagian akhir."
        )
    pola_block = "\n\n".join(f"=== POLA GRUP {p.jid} ===\n{p.content}" for p in req.pola) or "(belum ada profile pola)"
    resume_block = "\n\n".join(f"====== {r.label} ======\n{r.text}" for r in req.resumes) or "(tak ada resume)"
    if senin and req.angka:
        # F63: angka sistem jadi bahan — dikutip apa adanya, tak dihitung ulang/ditebak.
        system += (
            "\n\nANGKA SISTEM: user menyertakan blok 'DATA ANGKA SISTEM' (papan WatchPoint minggu lalu). "
            "Di bagian A, B, F, dan H rujuk angka itu bila relevan dan KUTIP APA ADANYA (nilai, target, status). "
            "Jangan menghitung ulang, membulatkan ulang, atau menambah angka yang tak ada di data. "
            "Bila percakapan grup bertentangan dengan angka sistem, sebutkan keduanya dan tandai perlu dicek."
        )
    data_label = "rekap & resume harian minggu lalu" if senin else "resume harian seminggu terakhir"
    user = (
        f"{_dir_block('DIREKTORI GRUP (substitusi JID → nama)', req.groups)}\n\n"
        f"{_dir_block('DIREKTORI MEMBER (substitusi nomor → nama; jangan tebak)', req.members)}\n\n"
        f"PROFILE POLA KOMUNIKASI per-grup:\n{pola_block}\n\n"
        "============================================\n"
        f"DATA INPUT — {data_label} ({req.minggu_label}):\n\n{resume_block}"
    )
    if senin and req.angka:
        user = f"DATA ANGKA SISTEM (WatchPoint, akurat — kutip apa adanya):\n{req.angka}\n\n============================================\n{user}"
    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user[:2000]}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return WeekendBriefingResponse(briefing=fallback, model="dry-run", dry_run=True)
    text, model, _, _ = chat_or_fallback(system, user, fallback, max_tokens=8000 if senin else 4000, models=exec_models())
    if model == "dry-run-fallback":
        return WeekendBriefingResponse(briefing=text, model=model, dry_run=True)
    # Angka tanpa sumber di data input diganti penanda (aturan user 11 Nov 2026). Tanpa
    # percobaan ulang: satu generasi F63 ±45 dtk, mengulang bisa melewati batas apps/api.
    text, diganti = ganti_angka_tak_berdasar(text, f"{system}\n{user}")
    if diganti:
        print(f"[weekend-briefing] {len(diganti)} angka tanpa sumber diganti penanda: {diganti[:12]}", flush=True)
    return WeekendBriefingResponse(briefing=text, model=model, dry_run=False)


@app.post("/senin-brief", response_model=SeninBriefResponse)
def senin_brief(req: SeninBriefRequest) -> SeninBriefResponse:
    """F85 — narasi brief Senin (gap, urutan bahasan, pertanyaan kritis,
    keputusan). Status & health sudah final dari apps/api; ini hanya narasi.

    dry_run / tanpa OPENROUTER_API_KEY → kembalikan prompt yang dirakit.
    """
    system = build_senin_system(req.minggu_label, req.periode, req.health, req.minggu_rapat)
    user = build_senin_user(req.hods)
    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user[:2000]}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return SeninBriefResponse(narasi=fallback, model="dry-run", dry_run=True)
    # 8 HoD × (≤3 gap + 2 pertanyaan) + urutan + keputusan ≈ 2–3 rb token;
    # 4000 memberi ruang tanpa memotong senyap bagian terakhir.
    text, model, _, _ = chat_or_fallback(system, user, fallback, max_tokens=4000, models=exec_models())
    if model == "dry-run-fallback":
        return SeninBriefResponse(narasi=text, model=model, dry_run=True)
    narasi = bersihkan_narasi(text)
    langgar = cek_pelanggaran(narasi)
    if langgar:
        # Satu percobaan ulang dengan daftar pelanggarannya; pakai hasil yang
        # pelanggarannya lebih sedikit, lalu buang kalimat yang masih tersisa.
        koreksi = (
            user + "\n\nDRAF SEBELUMNYA MELANGGAR ATURAN KERAS — tulis ulang seluruh brief "
            "tanpa pelanggaran ini:\n" + "\n".join(f"- {x}" for x in langgar)
        )
        text2, model2, _, _ = chat_or_fallback(system, koreksi, fallback, max_tokens=4000, models=exec_models())
        narasi2 = bersihkan_narasi(text2) if model2 != "dry-run-fallback" else ""
        if narasi2 and len(cek_pelanggaran(narasi2)) < len(langgar):
            narasi, model = narasi2, model2
        print(f"[senin-brief] {len(langgar)} pelanggaran di draf pertama → {len(cek_pelanggaran(narasi))} sesudah ulang: {langgar}", flush=True)
        narasi = buang_kalimat_pelanggar(narasi)
    return SeninBriefResponse(narasi=narasi, model=model, dry_run=False)


# === pola_komunikasi: profil pola komunikasi per grup (port pola_komunikasi.sh) ===
@app.post("/pola-profile", response_model=PolaProfileResponse)
def pola_profile(req: PolaProfileRequest) -> PolaProfileResponse:
    """Profil pola komunikasi 1 grup dari statistik + sample → LLM (markdown).

    dry_run / tanpa OPENROUTER_API_KEY → kembalikan prompt yang dirakit.
    """
    system = (
        f"Kamu adalah analis komunikasi internal {NAMA_PERUSAHAAN}. Buat PROFILE POLA "
        "KOMUNIKASI satu grup WhatsApp dari statistik & sample pesan. Output markdown EKSAK "
        "dengan section: # Pola Komunikasi: <label>, ## Identitas Grup (Nama, Tipe, Total pesan, "
        f"Generated: {req.timestamp or '?'}), ## Jam Aktif, ## Top Senders, ## Topik Dominan, "
        "## Tone & Style Komunikasi, ## Distribusi Tipe Pesan, ## Karakter Khusus / Pola Operasional, "
        "## Rekomendasi untuk Rekap AI (3-5 bullet spesifik: apa yang HARUS di-flag asisten saat "
        "merekap grup ini). JANGAN mengarang nama/angka di luar data. Bahasa Indonesia."
    )
    user = (
        f"Grup: {req.group_label}\nTotal pesan ({req.window_days} hari): {req.count}\n\n"
        f"Statistik (JSON):\n{req.stats_json}\n\n"
        f"Sample pesan terakhir (urut waktu, body dipotong):\n{req.sample}"
    )
    fallback = f"[DRY RUN — tanpa LLM]\n\nSYSTEM:\n{system}\n\nUSER:\n{user[:1500]}"
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return PolaProfileResponse(profile=fallback, model="dry-run", dry_run=True)
    text, model, _, _ = chat_or_fallback(system, user, fallback, max_tokens=2000, models=exec_models())
    return PolaProfileResponse(profile=text, model=model, dry_run=model == "dry-run-fallback")


@app.post("/raport-narrative", response_model=RaportNarrativeResponse)
def raport_narrative(req: RaportNarrativeRequest) -> RaportNarrativeResponse:
    """Narasi penilaian kinerja Raport 360 (Fase 3). Fallback deterministik dari
    angka bila dry-run / LLM gagal — narasi selalu ada & tak mengarang."""
    sig = dict(req.signals or {})
    sig.setdefault("period_label", req.period_label)
    fallback = template_raport(sig)
    use_llm = not req.dry_run and bool(os.environ.get("OPENROUTER_API_KEY"))
    if not use_llm:
        return RaportNarrativeResponse(**fallback, model="dry-run", dry_run=True)
    text, model, _, _ = chat_or_fallback(
        build_raport_system(req.period_label),
        build_raport_user(sig),
        json.dumps(fallback, ensure_ascii=False),
        max_tokens=2000,
        models=raport_models(),
    )
    data = parse_raport(text, fallback)
    return RaportNarrativeResponse(**data, model=model, dry_run=model == "dry-run-fallback")


# === F170 Komite KSO: intake WhatsApp #KSO ===
from .kso_intake import KSO_SYSTEM_PROMPT, bersihkan, parse_json_llm  # noqa: E402
from .openrouter import chat, chat_audio, kso_models  # noqa: E402
from .schemas import KsoEkstrakRequest, KsoEkstrakResponse, TranskripRequest, TranskripResponse  # noqa: E402

TRANSKRIP_SYSTEM_PROMPT = """Transkripsikan voice note WhatsApp berbahasa Indonesia (boleh campur Jawa/Inggris) KATA DEMI KATA.
Jangan merangkum, jangan merapikan, jangan menambah tanda baca yang mengubah makna, jangan menerjemahkan.
Angka tulis seperti diucapkan dalam angka (mis. "sembilan ratus" → 900). Bagian yang tidak jelas tulis [tidak jelas].
Kembalikan transkrip saja, tanpa pengantar."""


@app.post("/kso/ekstrak", response_model=KsoEkstrakResponse)
def kso_ekstrak(req: KsoEkstrakRequest) -> KsoEkstrakResponse:
    """Ekstrak rencana KSO dari pesan AM. Hasil LLM disaring `bersihkan` terhadap teks asli —
    kolom yang tak bisa dilacak ke ucapan AM jadi null. Gagal LLM/JSON → galat (API membalas
    "coba lagi"), BUKAN isian kosong yang terlihat sah."""
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return KsoEkstrakResponse(model="dry-run", dry_run=True, galat="dry-run")
    try:
        # 3000: ruang untuk model fallback yang berpikir (Gemini) tanpa memotong JSON
        text, model, _, _ = chat(KSO_SYSTEM_PROMPT, req.teks, max_tokens=3000, models=kso_models())
    except Exception as e:  # noqa: BLE001
        return KsoEkstrakResponse(model="dry-run-fallback", dry_run=True, galat=f"llm: {e}"[:300])
    d = parse_json_llm(text)
    if d is None:
        return KsoEkstrakResponse(model=model, galat="json-tidak-sah")
    return KsoEkstrakResponse(isian=bersihkan(d, req.teks), model=model)


@app.post("/transkrip", response_model=TranskripResponse)
def transkrip(req: TranskripRequest) -> TranskripResponse:
    """Transkrip voice note (base64). Dipakai #KSO; transkripnya DIBACAKAN BALIK ke AM."""
    if req.dry_run or not os.environ.get("OPENROUTER_API_KEY"):
        return TranskripResponse(model="dry-run", dry_run=True, galat="dry-run")
    try:
        text, model, _, _ = chat_audio(TRANSKRIP_SYSTEM_PROMPT, "Transkripsikan voice note ini.", req.audio_b64, req.format)
    except Exception as e:  # noqa: BLE001
        return TranskripResponse(model="dry-run-fallback", dry_run=True, galat=f"llm: {e}"[:300])
    return TranskripResponse(teks=(text or "").strip(), model=model)


# === F170 Komite KSO: baca lampiran PDF "KSO CPRR" hasil Simulator KSO ===
from .kso_cprr import GalatCprr, adalah_cprr, baca_cprr  # noqa: E402
from .schemas import KsoCprrIsian, KsoOcrCprrRequest, KsoOcrCprrResponse  # noqa: E402


@app.post("/kso/ocr-cprr", response_model=KsoOcrCprrResponse)
def kso_ocr_cprr(req: KsoOcrCprrRequest) -> KsoOcrCprrResponse:
    """Baca PDF "KSO CPRR — <KATEGORI>" (cetak Simulator KSO) dengan render +
    Tesseract LOKAL, lalu ambil field dengan pola label (app/kso_cprr.py).
    Deterministik, tanpa LLM. Selalu 200; kegagalan lewat `galat`:
    dry-run · pdf-rusak · ocr-tidak-tersedia · render-tidak-tersedia ·
    ocr-gagal · ocr-timeout · bukan-cprr · cprr-tidak-terbaca.
    ok=True hanya kalau dokumen CPRR dan harga CPRR/test terbaca; field lain
    boleh null (isian parsial tetap dikirim)."""
    if req.dry_run:
        return KsoOcrCprrResponse(galat="dry-run")
    try:
        pdf_bytes = base64.b64decode(req.pdf_base64, validate=False)
    except Exception:  # noqa: BLE001
        return KsoOcrCprrResponse(galat="pdf-rusak")
    try:
        res = baca_cprr(pdf_bytes)
    except GalatCprr as e:
        print(f"[kso/ocr-cprr] {e}", flush=True)
        return KsoOcrCprrResponse(galat=e.kode)
    except Exception as e:  # noqa: BLE001 — endpoint tetap 200
        print(f"[kso/ocr-cprr] gagal tak terduga: {e}", flush=True)
        return KsoOcrCprrResponse(galat="ocr-gagal")
    isian = KsoCprrIsian(**res["isian"])
    galat = None
    if not adalah_cprr(res["teks_ocr"]):
        galat = "bukan-cprr"
    elif isian.cprr_per_test is None:
        galat = "cprr-tidak-terbaca"
    return KsoOcrCprrResponse(
        ok=galat is None,
        galat=galat,
        halaman=res["halaman"],
        teks_ocr=res["teks_ocr"],
        isian=isian,
        peringatan=res["peringatan"],
    )


# === PM & Kalibrasi: baca PDF sertifikat maintenance/kalibrasi (issue #2566) ===
from .kalibrasi import GalatKalibrasi, teks_pdf, urai_sertifikat  # noqa: E402
from .schemas import (  # noqa: E402
    KalibrasiSertifikatIsian,
    KalibrasiSertifikatRequest,
    KalibrasiSertifikatResponse,
)


@app.post("/kalibrasi/sertifikat", response_model=KalibrasiSertifikatResponse)
def kalibrasi_sertifikat(req: KalibrasiSertifikatRequest) -> KalibrasiSertifikatResponse:
    """Baca lapisan teks PDF sertifikat (pypdf) lalu kenali isian dari bentuknya
    (app/kalibrasi.py). Deterministik, TANPA LLM. Selalu 200; kegagalan lewat
    `galat`: dry-run · pdf-rusak · tanpa-teks (hasil scan) · pypdf-tidak-tersedia.
    ok=True bila teks ada dan minimal satu kandidat SN ditemukan."""
    if req.dry_run:
        return KalibrasiSertifikatResponse(galat="dry-run")
    try:
        pdf_bytes = base64.b64decode(req.pdf_base64, validate=False)
        teks = teks_pdf(pdf_bytes)
    except GalatKalibrasi as e:
        return KalibrasiSertifikatResponse(galat=e.kode)
    except Exception:  # noqa: BLE001 — endpoint tetap 200
        return KalibrasiSertifikatResponse(galat="pdf-rusak")
    if not teks.strip():
        return KalibrasiSertifikatResponse(galat="tanpa-teks")
    isian = KalibrasiSertifikatIsian(**urai_sertifikat(teks))
    return KalibrasiSertifikatResponse(ok=bool(isian.sn_kandidat), teks=teks, isian=isian)
