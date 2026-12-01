"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRightLeft, BarChart3, Columns3 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { httpErrorMessage } from "@/lib/http-error";
import { DealFormModal, type DealFormInit } from "./deal-form-modal";
import { TambahDemoTrialDialog, type DariDeal } from "@/components/demo-trial/dialogs";
import { PipelineExportButton } from "./pipeline-export-button";
import { PipelineInsights } from "./pipeline-insights";
import { fmtRpRingkas } from "@/lib/format";

// F1-SPT kanban interaktif (tahap B): board 8-stage + filter + ringkasan weighted +
// deal detail + DRAG pindah stage (PATCH /api/deals/:id/stage, write-guard di backend).
// Drop ke Closing-Lost → wajib pilih loss_reason (gate approval HoD, loss_status=pending).
//
// DUA MUKA sebagai TAB (permintaan user 2026-09-02): tab 1 = board kanban, tab 2 =
// infografis. Sebelumnya infografis menempel di atas board sehingga tiap kali membuka
// /pipeline user harus menggulir melewati grafik untuk sampai ke kartu.
//
// Kartu ringkasan + toolbar filter sengaja di LUAR panel tab: tab memilih MUKA, filter
// memilih IRISAN. Karena keduanya dipakai berdua, berpindah tab mempertahankan
// penyaringan dan angka di dua muka dijamin dari irisan yang sama (`filtered`).

export interface PipelineDeal {
  deal_id: string;
  customer_name: string;
  facility_name: string | null;
  instansi_type: string | null;
  am_id: string | null;
  am_name: string | null;
  brand: string | null;
  product: string | null;
  product_category: string | null;
  prospect_category: string | null;
  stage: string;
  probability: number | null;
  forecast_category: string | null;
  estimate_amount: number | null;
  qty_num: number | null;
  unit_price: number | null;
  /** F170 (280): mandat Komite KSO aktif untuk faskes + alat deal KSO — harga per tes tak boleh di bawah lantai. */
  mandat_kso: { nomor: string; lantai: number; berlaku_sampai: string } | null;
  weighted: number;
  pic_hod: string | null;
  cabang: string | null;
  coop_model: string | null;
  sumber_lead: string | null;
  city: string | null;
  province: string | null;
  purchase_month: number | null;
  purchase_year: number | null;
  days_in_stage: number | null;
  stale: boolean;
  // Dormant (migrasi 273): 45 hari tanpa pergerakan; gugur_at = otomatis Lost.
  dormant: boolean;
  dormant_at: string | null;
  gugur_at: string | null;
  // Lost karena gugur otomatis Dormant (loss_reason 'tidak-bergerak').
  gugur_dormant: boolean;
  days_idle: number | null;
  notes: string | null;
  updated_at: string;
  // Multi-Opsi (274): opsi_utama = dihitung di nilai pipeline (deal tunggal selalu true).
  opsi_grup: string | null;
  opsi_no: number | null;
  opsi_utama: boolean;
  opsi_jumlah: number;
}
export interface PipelineStage {
  stage: string;
  count: number;
  total_value: number;
  weighted_value: number;
  deals: PipelineDeal[];
}
export interface PipelineData {
  stages: PipelineStage[];
  summary: {
    total_deals: number;
    total_value: number;
    weighted_value: number;
    stale_count: number;
    dormant_count: number;
    by_forecast: { forecast: string; count: number; value: number }[];
  };
}

// 7 tahap kanonik (migrasi 069). Nilai DB 'Closing-Won'/'Closing-Lost' tetap —
// di board ditampilkan sebagai "Won"/"Lost" lewat STAGE_LABEL.
const STAGES = [
  "Prospecting", "Presentation", "Quotation",
  "Negotiation", "Closing", "Closing-Won", "Closing-Lost",
];
const STAGE_LABEL: Record<string, string> = {
  "Closing-Won": "Won", "Closing-Lost": "Lost",
};
const stageLabel = (s: string) => STAGE_LABEL[s] ?? s;
// Tahap final: deal sudah diputus (Won/Lost). Detailnya jadi catatan riwayat —
// tombol Edit & Hapus disembunyikan supaya angka yang sudah dilaporkan tidak
// diubah belakangan. Pembetulan Lost tetap lewat jalur Persetujuan Lost.
// Hot/Warm/Cold juga tidak berlaku lagi untuk deal final — badge-nya disembunyikan.
const CLOSED_STAGES = new Set(["Closing-Won", "Closing-Lost"]);
// Definisi tahap (SPT) — dipajang di header kolom biar AM seragam menilai.
const STAGE_DESC: Record<string, string> = {
  Prospecting: "Sudah kunjungan pertama, ada interest atau setidaknya mau diajak bicara",
  Presentation: "Sudah demo atau presentasi produk formal",
  Quotation: "Sudah kirim proposal / quotation tertulis",
  Negotiation: "Sedang diskusi harga, term, atau kondisi kontrak",
  Closing: "Menunggu tanda tangan / PO — semua isu sudah resolved",
  "Closing-Won": "Deal selesai, PO atau kontrak sudah ada",
  "Closing-Lost": "Gagal — catat alasannya (spesifikasi / harga / populasi / komitmen)",
};
const STAGE_COLOR: Record<string, string> = {
  Prospecting: "border-t-slate-400", Presentation: "border-t-sky-400",
  Quotation: "border-t-violet-400", Negotiation: "border-t-amber-500",
  Closing: "border-t-orange-500",
  "Closing-Won": "border-t-emerald-500", "Closing-Lost": "border-t-rose-500",
};
const PCAT_COLOR: Record<string, string> = { Cold: "bg-sky-100 text-sky-700", Warm: "bg-amber-100 text-amber-700", Hot: "bg-rose-100 text-rose-700" };
// enum deal_loss_reason (migrasi 057) — wajib saat drag ke Closing-Lost.
const LOSS_REASONS: { val: string; label: string }[] = [
  { val: "spesifikasi", label: "Spesifikasi" },
  { val: "harga", label: "Harga" },
  { val: "populasi", label: "Populasi" },
  { val: "komitmen", label: "Komitmen" },
];

const jt = (n: number | null) => fmtRpRingkas(n);
const uniq = (arr: (string | null)[]) => [...new Set(arr.filter((x): x is string => !!x))].sort();
// Coop model → bahasa awam: KSO tetap KSO; SALE/Sale → "Beli Putus".
// Jaring pengaman: sejak migrasi 110 nilai tersimpan cuma KSO/BELI, tapi baris
// lama yg belum ter-normalisasi (mis. dari backup) tetap tampil seragam.
const coopLabel = (c: string | null) => (c == null ? c : /sale/i.test(c) ? "BELI" : c);
const SUMBER_LABEL: Record<string, string> = {
  tender: "Tender", referensi: "Referensi customer", vendor: "Vendor", pameran: "Trade show", cold_call: "Cold call",
};
const sumberLabel = (s: string | null) => (s ? SUMBER_LABEL[s] ?? s : "Lainnya");
const MONTH_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
// Estimasi bulan beli: "September 2026" / "September" (tahun kosong) / "2026" (bulan kosong).
const buyEta = (m: number | null, y: number | null) => {
  const mn = m != null && m >= 1 && m <= 12 ? MONTH_ID[m - 1] : null;
  return [mn, y != null ? String(y) : null].filter(Boolean).join(" ") || null;
};
const fmtDateTime = (iso: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

interface TimelineEntry {
  id: string;
  from_stage: string | null;
  to_stage: string;
  changed_by: string | null;
  changed_by_name: string | null;
  reason: string | null;
  occurred_at: string;
}

// Baris Riwayat lama menyimpan reason ber-awalan "stage A→B | keterangan" —
// pengulangan baris judul di atasnya. Awalan itu tak ditulis lagi sejak
// moveStage dirapikan; yang terlanjur ada dibuang saat render. Nama stage bisa
// mengandung spasi ("First Contact"), jadi pola dibatasi sampai pemisah "|".
const stripStagePrefix = (s: string) => s.replace(/^stage\s+[^|]*→[^|]*?(?:\s*\|\s*|$)/, "").trim();

// Jenis entri Riwayat yang tahapnya TETAP — tanpa label, catatan follow-up,
// laporan #REPORT, dan penanda sistem tampak sama persis (judulnya cuma nama tahap).
// follow-up: awalan DEAL_NOTE_PREFIX dari apps/api addDealNote.
// #REPORT: recordReportTouch menulis "hasil | next: aksi".
type JenisRiwayat = { label: string; cls: string; teks: string } | null;
const jenisRiwayat = (t: TimelineEntry, teks: string): JenisRiwayat => {
  if (t.from_stage && t.from_stage !== t.to_stage) return null;
  if (/^follow-up:\s*/i.test(teks)) return { label: "📝 Follow-up", cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200", teks: teks.replace(/^follow-up:\s*/i, "") };
  if (t.changed_by === "system:dormant") return { label: "💤 Dormant", cls: DORMANT_BADGE_TL, teks };
  if (/\|\s*next:/i.test(teks)) return { label: "#REPORT", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200", teks };
  return null;
};

// UUID mentah tak berarti apa-apa buat user. Kalau nama tak berhasil di-resolve
// dan nilainya cuma UUID, baris "oleh …" disembunyikan sekalian.
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const actorLabel = (t: TimelineEntry): string | null => {
  if (t.changed_by_name) return t.changed_by_name;
  if (!t.changed_by) return null;
  if (t.changed_by === "system:dormant") return "Sistem (Dormant)";
  return isUuid(t.changed_by) ? null : t.changed_by;
};

function Sel({ label, val, set, options }: { label: string; val: string; set: (v: string) => void; options: string[] }) {
  return (
    <select value={val} onChange={(e) => set(e.target.value)}
      className="h-9 rounded-md border border-input bg-muted px-3 text-sm shadow-sm cursor-pointer basis-[calc(50%-0.25rem)] min-w-0 sm:basis-auto hover:bg-muted/80 focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring">
      <option value="">{label}: semua</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

// Pipeline Dormant — cermin DORMANT_HARI / GUGUR_HARI di apps/api/src/repo/deal.ts
// (yang menentukan tetap API & job; angka di sini cuma untuk teks).
const DORMANT_HARI = 45;
const GUGUR_HARI = 15;
const STATUS_DORMANT = "Dormant";
const STATUS_MANGKRAK = "Mangkrak >2mg";
const STATUS_GUGUR = "Gugur (Dormant)";
const F_KOSONG = { pcat: "", cabang: "", hod: "", am: "", brand: "", coop: "", year: "", status: "", q: "" };
const DORMANT_BADGE_TL = "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200";
const DORMANT_BADGE = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200";
const tglPendek = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "—";
// Sisa hari sampai gugur. ≤0 = jatuh tempo; job hari kerja berikutnya yang memindahkannya.
const sisaHari = (iso: string | null) => {
  if (!iso) return "—";
  const n = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return n > 0 ? `${n} hr lagi` : "gugur hari ini";
};

const TAB_BOARD = "board";
const TAB_INFO = "infografis";

export function PipelineBoard({ data, isAdmin = false, bolehDemo = false }: { data: PipelineData; isAdmin?: boolean; bolehDemo?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const allDeals = useMemo(() => data.stages.flatMap((s) => s.deals), [data]);
  const [f, setF] = useState(F_KOSONG);
  // ?deal=<id> membuka detail deal itu langsung (tautan dari Sales Command Center →
  // Kualitas data pipeline). Hanya saat muat awal; deal di luar scope pengguna tak ada
  // di allDeals sehingga diabaikan.
  const [sel, setSel] = useState<PipelineDeal | null>(() => {
    const id = params.get("deal");
    return id ? allDeals.find((d) => d.deal_id === id) ?? null : null;
  });
  const [formModal, setFormModal] = useState<{ mode: "create" } | { mode: "edit" | "opsi"; deal: DealFormInit } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDel, setConfirmDel] = useState<PipelineDeal | null>(null);
  // F18 — catat demo/trial langsung dari kartu deal (tertaut ke deal itu).
  const [demoDeal, setDemoDeal] = useState<DariDeal | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  // Modal loss_reason saat drop ke Closing-Lost: {deal, from}.
  const [lossModal, setLossModal] = useState<{ deal: PipelineDeal; reason: string; note: string } | null>(null);
  // Modal keterangan WAJIB untuk setiap pemindahan stage non-Lost: {deal, toStage, note}.
  const [moveModal, setMoveModal] = useState<{ deal: PipelineDeal; toStage: string; note: string } | null>(null);
  // Picker tujuan stage (tombol Move di kartu — alternatif drag, ramah mobile).
  const [movePicker, setMovePicker] = useState<PipelineDeal | null>(null);
  // Simpan bareng dealId → loading & stale-guard bisa DITURUNKAN (derived), jadi
  // effect gak perlu setState sync (react-hooks/set-state-in-effect). Semua setState
  // setelah await + guard alive.
  const [timeline, setTimeline] = useState<{ dealId: string; entries: TimelineEntry[] } | null>(null);

  useEffect(() => {
    if (!sel) return;
    const dealId = sel.deal_id;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}/timeline`, { cache: "no-store" });
        const data = res.ok ? await res.json() : { entries: [] };
        if (alive) setTimeline({ dealId, entries: Array.isArray(data?.entries) ? data.entries : [] });
      } catch {
        if (alive) setTimeline({ dealId, entries: [] });
      }
    })();
    return () => { alive = false; };
  }, [sel]);
  // Timeline utk deal yg sedang dibuka (abaikan data deal lain yg belum ke-refresh).
  const tl = sel && timeline && timeline.dealId === sel.deal_id ? timeline.entries : null;
  const tlLoading = !!sel && tl === null;

  // Kirim transisi stage ke backend, lalu refresh data server-rendered.
  async function patchStage(dealId: string, toStage: string, extra?: { loss_reason?: string; note?: string }) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}/stage`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to_stage: toStage, ...extra }),
      });
      if (!res.ok) {
        setMsg({ kind: "err", text: await httpErrorMessage(res) });
        return false;
      }
      setMsg({ kind: "ok", text: `Dipindah ke ${stageLabel(toStage)}${toStage === "Closing-Lost" ? " — menunggu approval HoD" : ""}` });
      router.refresh();
      return true;
    } catch {
      setMsg({ kind: "err", text: "koneksi gagal" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Catatan follow-up tanpa pindah tahap (F174). Draft disimpan bareng dealId →
  // ganti deal = draft lama tak ikut terbawa, tanpa effect reset.
  const [noteDraft, setNoteDraft] = useState<{ dealId: string; text: string; err?: string } | null>(null);
  const [noteBusy, setNoteBusy] = useState(false);
  const noteText = sel && noteDraft?.dealId === sel.deal_id ? noteDraft.text : "";
  const noteErr = sel && noteDraft?.dealId === sel.deal_id ? noteDraft.err : undefined;
  async function addNote(deal: PipelineDeal, text: string) {
    setNoteBusy(true);
    try {
      const res = await fetch(`/api/deals/${encodeURIComponent(deal.deal_id)}/notes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note: text }),
      });
      if (!res.ok) { setNoteDraft({ dealId: deal.deal_id, text, err: await httpErrorMessage(res) }); return; }
      setNoteDraft(null);
      setMsg({ kind: "ok", text: deal.dormant ? "Catatan tersimpan — status Dormant lepas" : "Catatan tersimpan di Riwayat" });
      // Objek sel baru → effect timeline memuat ulang; Dormant lepas seketika di
      // panel (server menghitung hal yang sama begitu router.refresh selesai).
      setSel({ ...deal, dormant: false, dormant_at: null, gugur_at: null, days_idle: 0 });
      router.refresh();
    } catch {
      setNoteDraft({ dealId: deal.deal_id, text, err: "koneksi gagal" });
    } finally {
      setNoteBusy(false);
    }
  }

  // Hapus deal (admin) setelah konfirmasi modal; refresh + tutup modal.
  // Multi-Opsi: pilih opsi utama (satu-satunya yang dihitung di nilai pipeline).
  async function jadikanUtama(d: PipelineDeal) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/deals/${encodeURIComponent(d.deal_id)}/opsi-utama`, { method: "POST" });
      if (!res.ok) { setMsg({ kind: "err", text: await httpErrorMessage(res) }); return; }
      setSel(null);
      setMsg({ kind: "ok", text: `Opsi ${d.opsi_no} sekarang utama — nilainya yang dihitung di pipeline` });
      router.refresh();
    } catch {
      setMsg({ kind: "err", text: "koneksi gagal" });
    } finally {
      setBusy(false);
    }
  }

  async function deleteDeal(dealId: string) {
    setDeleting(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, { method: "DELETE" });
      if (!res.ok) { setMsg({ kind: "err", text: await httpErrorMessage(res) }); return; }
      setMsg({ kind: "ok", text: "Deal dihapus" });
      setSel(null);
      router.refresh();
    } catch {
      setMsg({ kind: "err", text: "koneksi gagal" });
    } finally {
      setDeleting(false);
      setConfirmDel(null);
    }
  }

  // Mulai pemindahan (dipakai drag & tombol Move). Closing-Lost → modal alasan;
  // selain itu → modal keterangan wajib. Keduanya tercatat di Riwayat (spt_state_log).
  function startMove(deal: PipelineDeal | undefined, toStage: string) {
    if (!deal || deal.stage === toStage) return;
    if (toStage === "Closing-Lost") { setLossModal({ deal, reason: "", note: "" }); return; }
    setMoveModal({ deal, toStage, note: "" });
  }
  // Drop kartu ke kolom stage.
  function onDropStage(toStage: string) {
    const id = dragId;
    setDragId(null);
    setOverStage(null);
    if (!id) return;
    startMove(allDeals.find((d) => d.deal_id === id), toStage);
  }

  const opts = useMemo(() => ({
    pcat: uniq(allDeals.map((d) => d.product_category)),
    cabang: uniq(allDeals.map((d) => d.cabang)),
    hod: uniq(allDeals.map((d) => d.pic_hod)),
    am: uniq(allDeals.map((d) => d.am_name)),
    brand: uniq(allDeals.map((d) => d.brand)),
    coop: uniq(allDeals.map((d) => d.coop_model)),
    year: uniq(allDeals.map((d) => (d.purchase_year ? String(d.purchase_year) : null))),
  }), [allDeals]);

  const filtered = useMemo(() => allDeals.filter((d) =>
    (!f.pcat || d.product_category === f.pcat) &&
    (!f.cabang || d.cabang === f.cabang) &&
    (!f.hod || d.pic_hod === f.hod) &&
    (!f.am || d.am_name === f.am) &&
    (!f.brand || d.brand === f.brand) &&
    (!f.coop || d.coop_model === f.coop) &&
    (!f.year || String(d.purchase_year) === f.year) &&
    (!f.status || (f.status === STATUS_DORMANT ? d.dormant : f.status === STATUS_GUGUR ? d.gugur_dormant : d.stale)) &&
    (!f.q || `${d.facility_name ?? ""} ${d.customer_name} ${d.product ?? ""}`.toLowerCase().includes(f.q.toLowerCase()))
  ), [allDeals, f]);

  const byStage = useMemo(() => {
    const m = new Map<string, PipelineDeal[]>();
    for (const s of STAGES) m.set(s, []);
    for (const d of filtered) (m.get(d.stage) ?? m.set(d.stage, []).get(d.stage)!).push(d);
    return m;
  }, [filtered]);

  // Nilai: opsi utama saja — opsi alternatif tampil sebagai kartu tapi tak menambah total.
  const dihitung = useMemo(() => filtered.filter((d) => d.opsi_utama), [filtered]);
  const sumVal = dihitung.reduce((a, d) => a + (d.estimate_amount ?? 0), 0);
  const sumW = dihitung.reduce((a, d) => a + d.weighted, 0);
  const staleN = filtered.filter((d) => d.stale).length;
  const dormantN = filtered.filter((d) => d.dormant).length;

  // Tab disimpan di URL (?tab=), bukan useState: tautan /pipeline sering dikirim lewat
  // WA, jadi "lihat infografisnya" bisa dikirim sebagai ?tab=infografis. Board = default,
  // sehingga URL lama tanpa query tetap membuka muka yang sama seperti sebelumnya.
  const tab = params.get("tab") === TAB_INFO ? TAB_INFO : TAB_BOARD;
  const pindah = useCallback((v: string) => {
    const q = new URLSearchParams(params.toString());
    if (v === TAB_BOARD) q.delete("tab"); else q.set("tab", v);
    const s = q.toString();
    // replace + scroll:false: berganti muka bukan navigasi yang layak menumpuk di
    // riwayat, dan posisi baca tak perlu melompat ke atas.
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  return (
    <Tabs value={tab} onValueChange={(v) => pindah(String(v))} className="gap-4">
      {/* Tab strip di kartunya sendiri, terpisah dari toolbar filter. */}
      <Card className="py-0">
        <CardContent className="px-3 py-2.5">
          <TabsList>
            <TabsTrigger value={TAB_BOARD} className="gap-1.5">
              <Columns3 className="size-4" /> Pipeline
            </TabsTrigger>
            <TabsTrigger value={TAB_INFO} className="gap-1.5">
              <BarChart3 className="size-4" /> Infografis
            </TabsTrigger>
          </TabsList>
        </CardContent>
      </Card>

      {/* Ringkasan */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Total Deal</div><div className="text-xl font-semibold tabular-nums">{filtered.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Total Nilai</div><div className="text-xl font-semibold tabular-nums">{jt(sumVal)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Nilai × Peluang</div><div className="text-xl font-semibold tabular-nums text-primary">{jt(sumW)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Mangkrak &gt;2mg</div><div className="text-xl font-semibold tabular-nums text-rose-600">{staleN}</div></Card>
        {/* Klik = saring board ke deal Dormant (klik lagi = lepas). */}
        <button type="button" onClick={() => setF({ ...f, status: f.status === STATUS_DORMANT ? "" : STATUS_DORMANT })}
          title={`${DORMANT_HARI} hari tanpa pergerakan. Tetap diam ${GUGUR_HARI} hari lagi → otomatis Lost. Klik untuk menyaring.`}
          className="text-left">
          <Card className={`h-full p-3 transition-colors hover:border-violet-400 ${f.status === STATUS_DORMANT ? "border-violet-500 ring-2 ring-violet-500/30" : ""}`}>
            <div className="text-xs text-muted-foreground">Dormant {DORMANT_HARI}h+</div>
            <div className="text-xl font-semibold tabular-nums text-violet-700 dark:text-violet-300">{dormantN}</div>
          </Card>
        </button>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3 shadow-[var(--shadow-card)]">
        <input placeholder="Cari faskes/produk…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })}
          className="h-9 rounded-md border border-input bg-muted px-3 text-sm w-full sm:w-auto sm:min-w-[200px] shadow-sm focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring" />
        <Sel label="Kategori" val={f.pcat} set={(v) => setF({ ...f, pcat: v })} options={opts.pcat} />
        <Sel label="Cabang" val={f.cabang} set={(v) => setF({ ...f, cabang: v })} options={opts.cabang} />
        <Sel label="HOD" val={f.hod} set={(v) => setF({ ...f, hod: v })} options={opts.hod} />
        <Sel label="AM" val={f.am} set={(v) => setF({ ...f, am: v })} options={opts.am} />
        <Sel label="Brand" val={f.brand} set={(v) => setF({ ...f, brand: v })} options={opts.brand} />
        <Sel label="Coop" val={f.coop} set={(v) => setF({ ...f, coop: v })} options={opts.coop} />
        <Sel label="Tahun" val={f.year} set={(v) => setF({ ...f, year: v })} options={opts.year} />
        <Sel label="Status" val={f.status} set={(v) => setF({ ...f, status: v })} options={[STATUS_DORMANT, STATUS_GUGUR, STATUS_MANGKRAK]} />
        {(f.pcat || f.cabang || f.hod || f.am || f.brand || f.coop || f.year || f.status || f.q) && (
          <button onClick={() => setF(F_KOSONG)}
            className="text-sm text-muted-foreground hover:text-foreground underline">reset</button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {/* Export mengikuti filter aktif — yang tampil = yang terunduh. */}
          <PipelineExportButton deals={filtered} stages={STAGES} />
          <button onClick={() => setFormModal({ mode: "create" })}
            className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm hover:opacity-90">
            + Deal Baru
          </button>
        </div>
      </div>

      <TabsContent value={TAB_BOARD} className="space-y-4">
      {/* Hint + status */}
      <div className="flex items-center gap-3 text-xs">
        <span className="text-muted-foreground">💡 Seret kartu <b>atau</b> pakai tombol ⇄ di kartu untuk pindah stage — tiap perpindahan minta <b>keterangan</b>. Ke <b>Lost</b> minta alasan.</span>
        {busy && <span className="text-muted-foreground animate-pulse">menyimpan…</span>}
        {msg && (
          <span className={`px-2 py-0.5 rounded ${msg.kind === "ok" ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
            {msg.text}
          </span>
        )}
      </div>

      {/* Board kanban */}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {STAGES.map((stage) => {
          const deals = byStage.get(stage) ?? [];
          const w = deals.reduce((a, d) => a + (d.opsi_utama ? d.weighted : 0), 0);
          const isOver = overStage === stage && dragId !== null;
          const isTarget = dragId !== null && !isOver;
          return (
            <div key={stage}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); if (overStage !== stage) setOverStage(stage); } }}
              onDragLeave={(e) => { if (overStage === stage && !e.currentTarget.contains(e.relatedTarget as Node)) setOverStage(null); }}
              onDrop={(e) => { e.preventDefault(); onDropStage(stage); }}
              className={`min-w-[240px] max-w-[240px] flex-shrink-0 rounded-lg border border-t-4 bg-card transition-colors ${STAGE_COLOR[stage] ?? "border-t-slate-300"} ${isOver ? "ring-2 ring-primary bg-primary/5" : isTarget ? "border-dashed" : ""}`}>
              <div className="p-2 border-b">
                <div className="font-medium text-sm">{stageLabel(stage)}</div>
                {STAGE_DESC[stage] && (
                  <div className="text-[11px] leading-snug text-muted-foreground mt-0.5">{STAGE_DESC[stage]}</div>
                )}
                <div className="text-xs text-muted-foreground mt-1">{deals.length} deal · {jt(w)} weighted</div>
              </div>
              <div className="p-2 space-y-2 max-h-[65vh] overflow-y-auto">
                {deals.length === 0 && <div className="text-xs text-muted-foreground italic py-2">{isTarget ? "drop di sini" : "—"}</div>}
                {deals.map((d) => (
                  <div key={d.deal_id} className="relative">
                    <button onClick={() => setSel(d)}
                      draggable={!busy}
                      onDragStart={(e) => { setDragId(d.deal_id); e.dataTransfer.effectAllowed = "move"; }}
                      onDragEnd={() => { setDragId(null); setOverStage(null); }}
                      className={`w-full text-left rounded-md border bg-background p-2 pr-9 hover:border-primary transition-colors cursor-grab active:cursor-grabbing ${dragId === d.deal_id ? "opacity-40" : ""}`}>
                      <div className="flex items-start justify-between gap-1">
                        <div className="text-sm font-medium leading-tight line-clamp-2">{d.facility_name || d.customer_name}</div>
                        {d.dormant
                          ? <span title={`Dormant ${d.days_idle ?? "?"} hari tanpa pergerakan — otomatis Lost ${tglPendek(d.gugur_at)}`} className={`${DORMANT_BADGE} shrink-0`}>💤 {sisaHari(d.gugur_at)}</span>
                          : d.stale && <span title="Mangkrak >2 minggu" className="text-rose-500 text-xs shrink-0">●</span>}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 line-clamp-1">{[d.brand, d.product].filter(Boolean).join(" · ") || "—"}</div>
                      {d.mandat_kso && (
                        <div className="mt-1">
                          <span title={`Mandat Komite KSO ${d.mandat_kso.nomor} — harga di bawah batas bawah ditolak`}
                            className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-medium">
                            Mandat {d.mandat_kso.nomor} · ≥ Rp {Math.round(d.mandat_kso.lantai).toLocaleString("id-ID")}/tes
                          </span>
                        </div>
                      )}
                      {d.opsi_grup && (
                        <div className="mt-1">
                          <span title={d.opsi_utama ? "Opsi utama — nilainya dihitung di pipeline" : "Opsi alternatif — nilainya tidak dihitung"}
                            className={`text-[10px] px-1.5 py-0.5 rounded border ${d.opsi_utama ? "border-primary text-primary font-medium" : "border-border text-muted-foreground"}`}>
                            Opsi {d.opsi_no}/{d.opsi_jumlah}{d.opsi_utama ? " · utama" : ""}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between mt-1.5">
                        <span className={`text-xs tabular-nums ${d.opsi_utama ? "" : "text-muted-foreground line-through decoration-muted-foreground/50"}`}>{jt(d.estimate_amount)}</span>
                        {d.prospect_category && !CLOSED_STAGES.has(d.stage) && <span className={`text-[10px] px-1.5 py-0.5 rounded ${PCAT_COLOR[d.prospect_category] ?? "bg-muted"}`}>{d.prospect_category}</span>}
                      </div>
                    </button>
                    <button type="button" onClick={() => setMovePicker(d)} title="Pindahkan stage" aria-label="Pindahkan stage"
                      className="absolute top-1.5 right-1.5 rounded-md border bg-card p-1 text-muted-foreground shadow-sm hover:text-primary hover:border-primary">
                      <ArrowRightLeft className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      </TabsContent>

      {/* Infografis — basisnya `filtered`, sama dengan board & Export Excel, jadi
          grafik selalu bercerita tentang deal yang sedang tampil. */}
      <TabsContent value={TAB_INFO}>
        <PipelineInsights deals={dihitung} stages={STAGES} />
      </TabsContent>

      {/* Picker tujuan stage (tombol ⇄ di kartu — alternatif drag, ramah mobile) */}
      {movePicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setMovePicker(null)}>
          <Card className="max-w-xs w-full max-h-[85vh] overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-semibold leading-tight">Pindahkan kartu</h2>
              <button onClick={() => setMovePicker(null)} className="text-muted-foreground hover:text-foreground text-xl leading-none">×</button>
            </div>
            <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{movePicker.facility_name || movePicker.customer_name}</div>
            <div className="text-xs text-muted-foreground mt-2">Dari <b>{stageLabel(movePicker.stage)}</b> → pilih tujuan:</div>
            <div className="mt-2 grid gap-1.5">
              {STAGES.filter((s) => s !== movePicker.stage).map((s) => (
                <button key={s} onClick={() => { const d = movePicker; setMovePicker(null); startMove(d, s); }}
                  className={`rounded-md border border-t-4 bg-background p-2 text-sm text-left hover:border-primary hover:bg-primary/5 ${STAGE_COLOR[s] ?? "border-t-slate-300"}`}>
                  {stageLabel(s)}
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Deal detail modal (read-only) */}
      {sel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSel(null)}>
          <Card className="max-w-lg w-full max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-semibold leading-tight">{sel.facility_name || sel.customer_name}</h2>
              <button onClick={() => setSel(null)} className="text-muted-foreground hover:text-foreground text-xl leading-none">×</button>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <Badge>{stageLabel(sel.stage)}</Badge>
              {sel.product_category && <Badge variant="secondary">{sel.product_category}</Badge>}
              {sel.prospect_category && !CLOSED_STAGES.has(sel.stage) && <Badge variant="outline">{sel.prospect_category}</Badge>}
              {sel.forecast_category && <Badge variant="outline">{sel.forecast_category}</Badge>}
              {sel.stale && <Badge variant="destructive">Mangkrak {sel.days_in_stage}h</Badge>}
              {sel.dormant && <span className={DORMANT_BADGE}>💤 Dormant — otomatis Lost {tglPendek(sel.gugur_at)} ({sisaHari(sel.gugur_at)})</span>}
            </div>
            {sel.dormant && (
              <div className="mt-2 rounded-md border border-violet-300 px-3 py-2 text-xs text-violet-900 dark:border-violet-500/40 dark:text-violet-200">
                {sel.days_idle ?? DORMANT_HARI} hari tanpa pergerakan. Status Dormant lepas sendiri begitu ada catatan follow-up (kolom di Riwayat bawah),
                #REPORT untuk faskes ini, tahapnya dipindah, atau deal diedit. Tetap diam sampai {tglPendek(sel.gugur_at)} → otomatis <b>Lost</b> (alasan: tidak bergerak).
              </div>
            )}
            {sel.mandat_kso && (
              <div className="mt-4 rounded-md border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
                <b>Mandat Komite KSO {sel.mandat_kso.nomor}</b> — batas bawah Rp {Math.round(sel.mandat_kso.lantai).toLocaleString("id-ID")}/tes,
                berlaku s/d {tglPendek(sel.mandat_kso.berlaku_sampai)}. Harga deal di bawah batas bawah ditolak; minta kelonggaran lewat
                WhatsApp <code>#KSO kelonggaran {sel.mandat_kso.nomor} &lt;alasan&gt;</code>.
              </div>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 mt-4 text-sm">
              {([
                ["Brand", sel.brand], ["Produk", sel.product], ["Kerja Sama", coopLabel(sel.coop_model)], ["Sumber Lead", sumberLabel(sel.sumber_lead)],
                ["Perkiraan Nilai", jt(sel.estimate_amount)], ["Nilai × Peluang", jt(sel.weighted)],
                ["Peluang", sel.probability != null ? `${Math.round(sel.probability * 100)}%` : "—"],
                ["Cabang", sel.cabang], ["HOD", sel.pic_hod], ["AM", sel.am_name ?? sel.am_id],
                ["Kota", sel.city], ["Provinsi", sel.province],
                ["Estimasi bulan beli", buyEta(sel.purchase_month, sel.purchase_year)],
                ["Hari di tahap ini", sel.days_in_stage],
                ["Hari tanpa pergerakan", sel.days_idle],
              ] as [string, string | number | null][]).map(([k, v]) => (
                <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="tabular-nums">{v ?? "—"}</dd></div>
              ))}
            </dl>
            {sel.notes && <div className="mt-4"><div className="text-xs text-muted-foreground">Catatan</div><div className="text-sm whitespace-pre-wrap mt-1">{sel.notes}</div></div>}

            {/* Multi-Opsi: alternatif tawaran untuk kebutuhan yang sama (#1964). */}
            {(sel.opsi_grup || !CLOSED_STAGES.has(sel.stage)) && (() => {
              const saudara = sel.opsi_grup
                ? allDeals.filter((d) => d.opsi_grup === sel.opsi_grup).sort((a, b) => (a.opsi_no ?? 0) - (b.opsi_no ?? 0))
                : [];
              const adaWon = saudara.some((d) => d.stage === "Closing-Won");
              const bolehTambah = !CLOSED_STAGES.has(sel.stage) && !adaWon && sel.opsi_jumlah < 3;
              return (
                <div className="mt-4 border-t pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-muted-foreground">Opsi penawaran</div>
                    {bolehTambah && (
                      <button disabled={busy} onClick={() => { const d = sel; setSel(null); setFormModal({ mode: "opsi", deal: d as DealFormInit }); }}
                        className="text-xs px-2 py-1 rounded-md border hover:bg-muted disabled:opacity-50">+ Tambah opsi</button>
                    )}
                  </div>
                  {saudara.length === 0 ? (
                    <p className="text-xs text-muted-foreground mt-1 leading-snug">
                      Tawarkan beberapa alternatif (brand/skema berbeda) untuk kebutuhan ini sebagai Opsi 1/2/3. Hanya opsi utama yang
                      dihitung di nilai pipeline; begitu satu opsi Won, opsi lain otomatis di-drop (bukan Lost).
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {saudara.map((d) => (
                        <li key={d.deal_id} className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm ${d.deal_id === sel.deal_id ? "border-primary" : ""}`}>
                          <span className="font-medium shrink-0">Opsi {d.opsi_no}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {[d.brand, d.product, coopLabel(d.coop_model)].filter(Boolean).join(" · ") || "—"} · {stageLabel(d.stage)}
                          </span>
                          <span className="tabular-nums text-xs shrink-0">{jt(d.estimate_amount)}</span>
                          {d.opsi_utama ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-primary text-primary font-medium shrink-0">utama</span>
                          ) : !CLOSED_STAGES.has(d.stage) && !adaWon ? (
                            <button disabled={busy} onClick={() => jadikanUtama(d)}
                              className="text-[11px] px-1.5 py-0.5 rounded border hover:bg-muted disabled:opacity-50 shrink-0">jadikan utama</button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })()}

            {/* Riwayat perpindahan stage + approval (spt_state_log) */}
            <div className="mt-4 border-t pt-3">
              <div className="text-xs text-muted-foreground mb-2">Riwayat</div>
              {!CLOSED_STAGES.has(sel.stage) && (
                <form className="mb-3 space-y-1.5"
                  onSubmit={(e) => { e.preventDefault(); if (noteText.trim().length >= 3 && !noteBusy) addNote(sel, noteText.trim()); }}>
                  <textarea value={noteText} rows={2} maxLength={1000}
                    onChange={(e) => setNoteDraft({ dealId: sel.deal_id, text: e.target.value })}
                    placeholder={`Catat follow-up di tahap ${stageLabel(sel.stage)} — mis. sudah telepon dr. Andi, nunggu anggaran 2027`}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground leading-snug">
                      Tercatat di Riwayat tanpa pindah tahap, dan dihitung sebagai pergerakan{sel.dormant ? " — status Dormant langsung lepas" : ""}.
                    </span>
                    <button type="submit" disabled={noteBusy || noteText.trim().length < 3}
                      className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                      {noteBusy ? "menyimpan…" : "Catat follow-up"}
                    </button>
                  </div>
                  {noteErr && <div className="text-xs text-rose-600">{noteErr}</div>}
                </form>
              )}
              {tlLoading && <div className="text-sm text-muted-foreground italic">memuat…</div>}
              {!tlLoading && tl && tl.length === 0 && (
                <div className="text-sm text-muted-foreground italic">Belum ada riwayat tercatat.</div>
              )}
              {!tlLoading && tl && tl.length > 0 && (
                <ol className="space-y-2">
                  {tl.map((t) => {
                    const moved = t.from_stage && t.from_stage !== t.to_stage;
                    const raw = t.reason ? stripStagePrefix(t.reason) : "";
                    const jenis = jenisRiwayat(t, raw);
                    const note = jenis ? jenis.teks : raw;
                    const actor = actorLabel(t);
                    return (
                      <li key={t.id} className="text-sm flex gap-2">
                        <span className="text-muted-foreground shrink-0 mt-0.5">•</span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {moved ? (
                              <span className="font-medium">{stageLabel(t.from_stage!)} → {stageLabel(t.to_stage)}</span>
                            ) : (
                              <span className="font-medium">{stageLabel(t.to_stage)}</span>
                            )}
                            {jenis && <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${jenis.cls}`}>{jenis.label}</span>}
                            <span className="text-xs text-muted-foreground">{fmtDateTime(t.occurred_at)}</span>
                          </div>
                          {note && <div className="text-xs text-muted-foreground mt-0.5 break-words">{note}</div>}
                          {actor && <div className="text-[11px] text-muted-foreground/70 mt-0.5">oleh {actor}</div>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
            <div className="mt-4 flex items-center gap-2 border-t pt-3">
              <span className="text-xs text-muted-foreground">Seret kartu di board untuk pindah stage (isi keterangan tiap perpindahan).</span>
              {/* ml-auto pindah ke pembungkus: di stage final Edit/Hapus hilang,
                  kalau ml-auto menempel di Edit maka Tutup ikut lompat ke kiri. */}
              <div className="ml-auto flex items-center gap-2">
                {!CLOSED_STAGES.has(sel.stage) && (
                  <>
                    {bolehDemo && (
                      <button onClick={() => { const d = sel; setSel(null); setDemoDeal({ deal_id: d.deal_id, facility_name: d.facility_name || d.customer_name, brand: d.brand, product: d.product }); }}
                        className="text-sm px-3 py-1 rounded-md border hover:bg-muted">Catat demo/trial</button>
                    )}
                    <button onClick={() => { const d = sel; setSel(null); setFormModal({ mode: "edit", deal: d as DealFormInit }); }}
                      className="text-sm px-3 py-1 rounded-md border hover:bg-muted">Edit</button>
                    {isAdmin && (
                      <button onClick={() => setConfirmDel(sel)}
                        className="text-sm px-3 py-1 rounded-md border border-rose-300 text-rose-700 hover:bg-rose-50">
                        Hapus
                      </button>
                    )}
                  </>
                )}
                <button onClick={() => setSel(null)}
                  className="text-sm px-3 py-1 rounded-md bg-primary text-primary-foreground font-medium hover:opacity-90">Tutup</button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Modal loss_reason (drop ke Closing-Lost) */}
      {lossModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setLossModal(null)}>
          <Card className="max-w-sm w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Tandai Lost</h2>
            <p className="text-sm text-muted-foreground mt-1 leading-snug">
              {lossModal.deal.facility_name || lossModal.deal.customer_name} → <b>Lost</b>. Pilih alasan (wajib, menunggu approval HoD).
            </p>
            <div className="mt-3 space-y-2">
              {LOSS_REASONS.map((r) => (
                <label key={r.val} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="radio" name="loss-reason" value={r.val}
                    checked={lossModal.reason === r.val}
                    onChange={() => setLossModal({ ...lossModal, reason: r.val })} />
                  {r.label}
                </label>
              ))}
            </div>
            <textarea placeholder="Catatan (opsional)…" value={lossModal.note}
              onChange={(e) => setLossModal({ ...lossModal, note: e.target.value })}
              className="mt-3 w-full rounded-md border border-input bg-background px-2 py-1 text-sm" rows={2} />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setLossModal(null)}
                className="text-sm px-3 py-1.5 rounded-md border hover:bg-muted">Batal</button>
              <button disabled={!lossModal.reason || busy}
                onClick={async () => {
                  const ok = await patchStage(lossModal.deal.deal_id, "Closing-Lost", {
                    loss_reason: lossModal.reason, note: lossModal.note || undefined,
                  });
                  if (ok) setLossModal(null);
                }}
                className="text-sm px-3 py-1.5 rounded-md bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50">
                Tandai Lost
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Modal keterangan wajib tiap pemindahan stage (non-Lost) → tercatat di Riwayat */}
      {moveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setMoveModal(null)}>
          <Card className="max-w-sm w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Pindah stage</h2>
            <p className="text-sm text-muted-foreground mt-1 leading-snug">
              {moveModal.deal.facility_name || moveModal.deal.customer_name}: <b>{stageLabel(moveModal.deal.stage)}</b> → <b>{stageLabel(moveModal.toStage)}</b>. Isi keterangan (wajib) — tercatat di Riwayat.
            </p>
            <textarea placeholder="Keterangan perpindahan… (mis. hasil follow-up / alasan pindah)" value={moveModal.note}
              onChange={(e) => setMoveModal({ ...moveModal, note: e.target.value })}
              autoFocus rows={3}
              className="mt-3 w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setMoveModal(null)}
                className="text-sm px-3 py-1.5 rounded-md border hover:bg-muted">Batal</button>
              <button disabled={!moveModal.note.trim() || busy}
                onClick={async () => {
                  const ok = await patchStage(moveModal.deal.deal_id, moveModal.toStage, { note: moveModal.note.trim() });
                  if (ok) setMoveModal(null);
                }}
                className="text-sm px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50">
                Pindah
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Form deal (create / edit) */}
      {formModal && (
        <DealFormModal
          mode={formModal.mode}
          deal={formModal.mode === "edit" ? formModal.deal : undefined}
          brands={opts.brand}
          cabangs={opts.cabang}
          hods={opts.hod}
          onClose={() => setFormModal(null)}
        />
      )}

      {demoDeal && (
        <TambahDemoTrialDialog open dariDeal={demoDeal} onClose={() => setDemoDeal(null)}
          onSelesai={(r) => setMsg({ kind: "ok", text: `${r.kode} tercatat untuk ${r.facility_name}.` })} />
      )}

      {/* Modal konfirmasi hapus deal */}
      {confirmDel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => !deleting && setConfirmDel(null)}>
          <Card className="max-w-sm w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Hapus deal?</h2>
            <p className="text-sm text-muted-foreground mt-1 leading-snug">
              <b>{confirmDel.facility_name || confirmDel.customer_name}</b> akan dihapus permanen termasuk riwayatnya. Tindakan ini tidak bisa dibatalkan.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button disabled={deleting} onClick={() => setConfirmDel(null)}
                className="text-sm px-3 py-1.5 rounded-md border hover:bg-muted disabled:opacity-50">Batal</button>
              <button disabled={deleting} onClick={() => deleteDeal(confirmDel.deal_id)}
                className="text-sm px-3 py-1.5 rounded-md bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50">
                {deleting ? "menghapus…" : "Hapus"}
              </button>
            </div>
          </Card>
        </div>
      )}
    </Tabs>
  );
}
