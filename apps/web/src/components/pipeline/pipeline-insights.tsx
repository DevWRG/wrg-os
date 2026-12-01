"use client";

import { Fragment, useMemo, useState } from "react";
import { Bar, BarChart, Cell, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FilterCombo } from "@/components/ui/filter-select";
import { BAR_FILL, DORMANT_FILL, RESULT_FILL, stageFill, stageInk } from "@/lib/pipeline-viz";
import type { PipelineDeal } from "./pipeline-board";
import { fmtRpRingkas } from "@/lib/format";

// Infografis board /pipeline. Sumbernya `deals` = daftar yang SUDAH difilter
// toolbar board, jadi tiap grafik otomatis ikut filter (Kategori/Cabang/HOD/AM/
// Brand/Coop/Tahun + pencarian) tanpa state kedua — sama seperti Export Excel
// yang juga makan `filtered`. Jangan pernah dialihkan ke `allDeals`: begitu
// grafik dan kartu di bawahnya beda basis, angkanya bohong tanpa suara.

const rpC = (n: number) => fmtRpRingkas(n);
// Tick sumbu: tanpa spasi ("Rp 160jt"), kalau pakai spasi label 3 kata pecah dua
// baris di sumbu Y yang sempit dan ikut memotong tick sebelahnya.
const rpTick = (n: number) => {
  const v = n || 0;
  if (Math.abs(v) >= 1e9) return `Rp ${(v / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 })}M`;
  if (Math.abs(v) >= 1e6) return `Rp ${Math.round(v / 1e6)}jt`;
  if (Math.abs(v) >= 1e3) return `Rp ${Math.round(v / 1e3)}rb`;
  return `Rp ${v}`;
};
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const STAGE_SHORT: Record<string, string> = {
  Prospecting: "Prospek", Presentation: "Presentasi", Quotation: "Penawaran",
  Negotiation: "Negosiasi", Closing: "Closing", "Closing-Won": "Won", "Closing-Lost": "Lost",
};
const CLOSED = { won: "Closing-Won", lost: "Closing-Lost" };
// Dormant yang gugur (otomatis Lost) dalam jendela ini disorot sebagai "segera gugur".
const GUGUR_SEGERA_HARI = 7;

interface Row { key: string; label: string; count: number; value: number; weighted: number }

// Agregasi generik per dimensi; baris tanpa nilai dimensi dibuang (bukan
// dijadikan "" yang tampil sebagai bar tanpa nama).
function groupBy(deals: PipelineDeal[], pick: (d: PipelineDeal) => string | null): Row[] {
  const m = new Map<string, Row>();
  for (const d of deals) {
    const k = pick(d);
    if (!k) continue;
    const r = m.get(k) ?? { key: k, label: k, count: 0, value: 0, weighted: 0 };
    r.count += 1;
    r.value += d.estimate_amount ?? 0;
    r.weighted += d.weighted;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.weighted - a.weighted);
}

// Top-N + sisanya dilipat jadi satu baris "Lainnya" — jangan dipotong diam-diam,
// nanti total bar tak sama dengan total kartu KPI di atasnya.
function topN(rows: Row[], n: number): Row[] {
  if (rows.length <= n) return rows;
  const rest = rows.slice(n);
  return [
    ...rows.slice(0, n),
    {
      key: "__rest__",
      label: `Lainnya (${rest.length})`,
      count: rest.reduce((a, r) => a + r.count, 0),
      value: rest.reduce((a, r) => a + r.value, 0),
      weighted: rest.reduce((a, r) => a + r.weighted, 0),
    },
  ];
}

function RowTooltip({ active, payload, label }: {
  active?: boolean;
  label?: string | number;
  payload?: { payload: Row }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="bg-card border-border rounded-md border px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-semibold">{label ?? p.label}</div>
      <div>Jumlah deal: <span className="font-medium tabular-nums">{p.count}</span></div>
      <div>Perkiraan nilai: <span className="font-medium tabular-nums">{rpC(p.value)}</span></div>
      <div>Nilai × peluang: <span className="font-medium tabular-nums">{rpC(p.weighted)}</span></div>
    </div>
  );
}

function Panel({ title, hint, empty, children, wide }: {
  title: string;
  hint?: string;
  empty?: boolean;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Card className={wide ? "lg:col-span-2" : undefined}>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>
        {empty ? <div className="text-muted-foreground py-6 text-center text-sm">Belum ada data pada filter ini.</div> : children}
        {hint && !empty && <div className="text-muted-foreground mt-2 text-xs leading-snug">{hint}</div>}
      </CardContent>
    </Card>
  );
}

// Bar horizontal satu-hue: identitas dari label sumbu, panjang bar = besaran.
function HBar({ rows, height, fill = BAR_FILL }: { rows: Row[]; height?: number; fill?: string }) {
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(140, rows.length * 30)}>
      <BarChart data={rows} layout="vertical" margin={{ left: 4, right: 44, top: 4, bottom: 4 }} barCategoryGap={4}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.3} horizontal={false} />
        <XAxis type="number" tickFormatter={(v) => rpTick(Number(v))} fontSize={10} />
        <YAxis type="category" dataKey="label" fontSize={10} width={132} tickMargin={4} />
        <Tooltip content={<RowTooltip />} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
        {/* maxBarSize: tanpa ini satu-dua kategori bikin bar melebar setinggi
            seluruh plot — terbaca seperti blok warna, bukan bar. */}
        <Bar dataKey="weighted" fill={fill} radius={[0, 4, 4, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

// Matriks alat × tahap. Kunci baris = nama alat (deal.product) yang dinormalkan
// spasi/huruf besar, supaya "Wondfo OCG-102" dan "wondfo  ocg-102" tak pecah dua
// baris. Deal tanpa nama alat TETAP dihitung di baris sendiri — kalau dibuang,
// total kolom tak lagi sama dengan "Sebaran deal per tahap" di atasnya.
const NO_PRODUCT = "__none__";
const NO_BRAND = "__none__";
interface AlatCell { count: number; value: number; deals: PipelineDeal[] }
interface AlatRow {
  key: string;
  label: string;
  brand: string | null;
  byStage: Record<string, AlatCell>;
  total: number;
  open: number;
}

function alatMatrix(deals: PipelineDeal[], stages: string[]): AlatRow[] {
  const m = new Map<string, AlatRow & { brands: Map<string, number> }>();
  for (const d of deals) {
    const raw = (d.product ?? "").replace(/\s+/g, " ").trim();
    const key = raw ? raw.toLowerCase() : NO_PRODUCT;
    let r = m.get(key);
    if (!r) {
      r = {
        key, label: raw || "(nama alat belum diisi)", brand: null, total: 0, open: 0, brands: new Map(),
        byStage: Object.fromEntries(stages.map((s) => [s, { count: 0, value: 0, deals: [] }])),
      };
      m.set(key, r);
    }
    const cell = r.byStage[d.stage];
    if (!cell) continue; // tahap di luar daftar board → tak tampil di kolom mana pun
    cell.count += 1;
    cell.value += d.estimate_amount ?? 0;
    cell.deals.push(d);
    r.total += 1;
    if (d.stage !== CLOSED.won && d.stage !== CLOSED.lost) r.open += 1;
    if (d.brand) r.brands.set(d.brand, (r.brands.get(d.brand) ?? 0) + 1);
  }
  return [...m.values()]
    .filter((r) => r.total > 0)
    .map(({ brands, ...r }) => ({ ...r, brand: [...brands.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }))
    // Yang masih jalan dulu (itu yang bisa dikerjakan), lalu total; baris
    // "belum diisi" selalu paling bawah supaya tak menyerobot peringkat.
    .sort((a, b) => (a.key === NO_PRODUCT ? 1 : 0) - (b.key === NO_PRODUCT ? 1 : 0) || b.open - a.open || b.total - a.total || a.label.localeCompare(b.label));
}

const ALAT_PREVIEW = 15;

// Daftar faskes di balik satu sel (alat × tahap) atau satu baris alat (semua tahap).
function AlatDealList({ row, stage, stages }: { row: AlatRow; stage: string | null; stages: string[] }) {
  const list = (stage ? [stage] : stages)
    .flatMap((s) => row.byStage[s].deals)
    .sort((a, b) => stages.indexOf(a.stage) - stages.indexOf(b.stage) || (b.estimate_amount ?? 0) - (a.estimate_amount ?? 0));
  return (
    <div className="bg-card border-primary/30 rounded-md border p-2 shadow-sm">
      <div className="mb-1.5 text-xs font-medium">
        {row.label} · {stage ? (STAGE_SHORT[stage] ?? stage) : "semua tahap"} — {list.length} deal
      </div>
      <div className="max-h-72 overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="px-2 py-1 text-left font-medium">RS / Faskes</th>
              <th className="px-2 py-1 text-left font-medium">Kota</th>
              <th className="px-2 py-1 text-left font-medium">AM</th>
              {!stage && <th className="px-2 py-1 text-left font-medium">Tahap</th>}
              <th className="px-2 py-1 text-right font-medium">Perkiraan nilai</th>
            </tr>
          </thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.deal_id} className="border-t">
                <td className="px-2 py-1 font-medium">{d.facility_name || d.customer_name || "—"}</td>
                <td className="text-muted-foreground px-2 py-1">{d.city || d.cabang || "—"}</td>
                <td className="px-2 py-1">{d.am_name || d.am_id || "—"}</td>
                {!stage && (
                  <td className="px-2 py-1 whitespace-nowrap">
                    <span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: stageFill(d.stage) }} />
                    {STAGE_SHORT[d.stage] ?? d.stage}
                  </td>
                )}
                <td className="px-2 py-1 text-right tabular-nums">{d.estimate_amount ? rpC(d.estimate_amount) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AlatStageTable({ deals, stages }: { deals: PipelineDeal[]; stages: string[] }) {
  const [all, setAll] = useState(false);
  const [brand, setBrand] = useState("");
  // Sel yang dibuka: alat + tahap (null = klik nama alat → semua tahap).
  const [sel, setSel] = useState<{ key: string; stage: string | null } | null>(null);

  const brandOpts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of deals) m.set(d.brand || NO_BRAND, (m.get(d.brand || NO_BRAND) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === NO_BRAND ? 1 : 0) - (b[0] === NO_BRAND ? 1 : 0) || b[1] - a[1]);
  }, [deals]);
  // Brand terpilih bisa hilang saat filter board berubah → anggap "semua",
  // jangan sampai tabel kosong tanpa sebab yang terlihat.
  const brandAktif = brand && brandOpts.some(([b]) => b === brand) ? brand : "";
  const rows = useMemo(
    () => alatMatrix(brandAktif ? deals.filter((d) => (d.brand || NO_BRAND) === brandAktif) : deals, stages),
    [deals, stages, brandAktif],
  );
  const maxCell = Math.max(1, ...rows.flatMap((r) => stages.map((s) => r.byStage[s].count)));
  const colTotal = stages.map((s) => rows.reduce((a, r) => a + r.byStage[s].count, 0));
  const shown = all ? rows : rows.slice(0, ALAT_PREVIEW);
  const pilih = (key: string, stage: string | null) =>
    setSel((cur) => (cur && cur.key === key && cur.stage === stage ? null : { key, stage }));

  return (
    <Panel
      title={`Alat di pipeline per tahap (${rows.length} alat)`}
      wide
      empty={deals.length === 0}
      hint="Angka = jumlah deal; warna makin pekat = makin banyak. Klik angka untuk melihat RS/faskes di tahap itu, klik nama alat untuk semua tahapnya. Urut: deal yang masih jalan terbanyak dulu."
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <FilterCombo
          label="Brand"
          value={brandAktif}
          onChange={(v) => { setBrand(v); setSel(null); setAll(false); }}
          semua={`Semua (${brandOpts.length})`}
          options={brandOpts.map(([b, n]) => ({ value: b, label: `${b === NO_BRAND ? "(brand belum diisi)" : b} · ${n} deal` }))}
        />
        {brandAktif && (
          <button onClick={() => { setBrand(""); setSel(null); }} className="text-muted-foreground hover:text-foreground text-xs underline">
            hapus filter brand
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="bg-card sticky left-0 z-10 min-w-[180px] border-b px-2 py-1.5 text-left font-medium">Alat</th>
              {stages.map((s) => (
                <th key={s} className="border-b px-2 py-1.5 text-center font-medium whitespace-nowrap">
                  <span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: stageFill(s) }} />
                  {STAGE_SHORT[s] ?? s}
                </th>
              ))}
              <th className="border-b px-2 py-1.5 text-center font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const open = sel?.key === r.key;
              return (
                <Fragment key={r.key}>
                  <tr className={open ? "bg-primary/5" : "hover:bg-muted/40"}>
                    <td className="bg-card sticky left-0 z-10 border-b px-2 py-1.5">
                      <button onClick={() => pilih(r.key, null)} className="text-left hover:underline" title="Lihat semua RS/faskes untuk alat ini">
                        <div className={r.key === NO_PRODUCT ? "text-muted-foreground italic" : "font-medium"}>{r.label}</div>
                        {r.brand && <div className="text-muted-foreground text-[10px]">{r.brand}</div>}
                      </button>
                    </td>
                    {stages.map((s) => {
                      const c = r.byStage[s];
                      const aktif = open && sel?.stage === s;
                      // Isi sel = tint warna tahap, proporsional ke sel terbesar.
                      // Dibatasi 45% supaya teks normal tetap terbaca di terang & gelap.
                      const pct = c.count > 0 ? Math.round(12 + (c.count / maxCell) * 33) : 0;
                      return (
                        <td key={s} className="border-b px-1 py-1 text-center tabular-nums">
                          {c.count > 0 ? (
                            <button onClick={() => pilih(r.key, s)}
                              title={`${r.label} · ${STAGE_SHORT[s] ?? s}: ${c.count} deal · ${rpC(c.value)} — klik untuk lihat faskes`}
                              className={`block w-full cursor-pointer rounded px-1.5 py-0.5 font-medium hover:ring-2 hover:ring-ring/40 ${aktif ? "ring-2 ring-ring" : ""}`}
                              style={{ background: `color-mix(in srgb, ${stageFill(s)} ${pct}%, transparent)` }}>
                              {c.count}
                            </button>
                          ) : (
                            <span className="text-muted-foreground/50">·</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b px-2 py-1.5 text-center font-semibold tabular-nums">{r.total}</td>
                  </tr>
                  {open && sel && (
                    <tr>
                      <td colSpan={stages.length + 2} className="border-b px-1 py-2">
                        <AlatDealList row={r} stage={sel.stage} stages={stages} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="bg-card sticky left-0 z-10 px-2 py-1.5 font-semibold">Total</td>
              {colTotal.map((n, i) => <td key={stages[i]} className="px-2 py-1.5 text-center font-semibold tabular-nums">{n}</td>)}
              <td className="px-2 py-1.5 text-center font-semibold tabular-nums">{colTotal.reduce((a, n) => a + n, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {rows.length > ALAT_PREVIEW && (
        <button onClick={() => setAll((v) => !v)} className="text-muted-foreground hover:text-foreground mt-2 text-xs underline">
          {all ? `ringkas ke ${ALAT_PREVIEW} alat teratas` : `tampilkan semua ${rows.length} alat`}
        </button>
      )}
    </Panel>
  );
}

export function PipelineInsights({ deals, stages }: { deals: PipelineDeal[]; stages: string[] }) {
  const [open, setOpen] = useState(true);
  // "Sekarang" dibekukan saat komponen dipasang — render harus murni; cukup untuk
  // jendela hitungan hari.
  const [now] = useState(() => Date.now());

  const ins = useMemo(() => {
    const byStage = new Map<string, Row>();
    for (const s of stages) byStage.set(s, { key: s, label: STAGE_SHORT[s] ?? s, count: 0, value: 0, weighted: 0 });
    for (const d of deals) {
      const r = byStage.get(d.stage);
      if (!r) continue;
      r.count += 1;
      r.value += d.estimate_amount ?? 0;
      r.weighted += d.weighted;
    }
    const funnel = stages.map((s) => byStage.get(s)!);

    const won = byStage.get(CLOSED.won)?.count ?? 0;
    const lost = byStage.get(CLOSED.lost)?.count ?? 0;
    const openDeals = deals.filter((d) => d.stage !== CLOSED.won && d.stage !== CLOSED.lost);
    const decided = won + lost;
    // Dormant (F174) = deal masih jalan yang 45 hari tak bergerak. Ia TETAP bagian
    // dari "masih jalan" di grafik lain (estimasi closing, brand, AM) karena memang
    // belum diputus; di sini dipisah supaya kelihatan berapa yang terancam gugur.
    const dormantDeals = openDeals.filter((d) => d.dormant);
    const dormByStage = new Map<string, number>();
    for (const d of dormantDeals) dormByStage.set(d.stage, (dormByStage.get(d.stage) ?? 0) + 1);
    // Yang sudah gugur (Dormant → Lost otomatis) ditandai di bar Lost dengan strip
    // yang sama, supaya Lost karena diam terpisah dari Lost yang dipilih AM.
    const gugurDeals = deals.filter((d) => d.gugur_dormant);
    if (gugurDeals.length > 0) dormByStage.set(CLOSED.lost, gugurDeals.length);
    const batasSegera = now + GUGUR_SEGERA_HARI * 86_400_000;
    const gugurSegera = dormantDeals.filter((d) => d.gugur_at && new Date(d.gugur_at).getTime() <= batasSegera).length;

    // Estimasi closing: hanya deal yang masih jalan (Won/Lost sudah diputus,
    // memasukkannya bikin "beban bulan depan" kelihatan lebih besar dari nyata).
    const etaMap = new Map<string, Row>();
    let noEta = 0;
    for (const d of openDeals) {
      if (d.purchase_year == null || d.purchase_month == null || d.purchase_month < 1 || d.purchase_month > 12) { noEta += 1; continue; }
      const k = `${d.purchase_year}-${String(d.purchase_month).padStart(2, "0")}`;
      const r = etaMap.get(k) ?? { key: k, label: `${MONTH_SHORT[d.purchase_month - 1]} ${String(d.purchase_year).slice(-2)}`, count: 0, value: 0, weighted: 0 };
      r.count += 1;
      r.value += d.estimate_amount ?? 0;
      r.weighted += d.weighted;
      etaMap.set(k, r);
    }
    const eta = [...etaMap.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(0, 12);

    return {
      funnel,
      brands: topN(groupBy(openDeals, (d) => d.brand), 8),
      ams: topN(groupBy(openDeals, (d) => d.am_name), 8),
      result: [
        { key: "won", label: "Won", count: won, value: 0, weighted: 0 },
        { key: "lost", label: "Lost", count: lost, value: 0, weighted: 0 },
        { key: "open", label: "Masih jalan (aktif)", count: openDeals.length - dormantDeals.length, value: 0, weighted: 0 },
        { key: "dormant", label: "Dormant", count: dormantDeals.length, value: 0, weighted: 0 },
      ].filter((r) => r.count > 0),
      won, lost, openCount: openDeals.length - dormantDeals.length,
      dormByStage,
      dormant: {
        count: dormantDeals.length,
        value: dormantDeals.reduce((a, d) => a + (d.estimate_amount ?? 0), 0),
        weighted: dormantDeals.reduce((a, d) => a + d.weighted, 0),
        segera: gugurSegera,
        gugur: gugurDeals.length,
        gugurValue: gugurDeals.reduce((a, d) => a + (d.estimate_amount ?? 0), 0),
        share: openDeals.length > 0 ? dormantDeals.length / openDeals.length : 0,
        ams: topN(groupBy(dormantDeals, (d) => d.am_name), 8),
      },
      winRate: decided > 0 ? won / decided : null,
      openWeighted: openDeals.reduce((a, d) => a + d.weighted, 0),
      eta, noEta,
    };
  }, [deals, stages, now]);

  const maxFunnel = Math.max(1, ...ins.funnel.map((r) => r.count));

  return (
    <Card className="p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium">
          Infografis Pipeline
          <span className="text-muted-foreground ml-2 text-xs font-normal">
            {deals.length} deal terpilih · mengikuti filter aktif
          </span>
        </div>
        <button onClick={() => setOpen((v) => !v)}
          className="text-muted-foreground hover:text-foreground text-xs underline">
          {open ? "sembunyikan" : "tampilkan"}
        </button>
      </div>

      {open && (deals.length === 0 ? (
        <div className="text-muted-foreground py-6 text-center text-sm">
          Tidak ada deal pada filter ini — infografis ikut kosong.
        </div>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {/* Sebaran per tahap. BUKAN funnel konversi: ini potret posisi deal saat
              ini, bukan kohort yang diikuti antar tahap — persentase "konversi"
              dari angka ini akan menyesatkan, jadi sengaja tidak ditampilkan. */}
          <Panel
            title="Sebaran deal per tahap"
            wide
            hint="Panjang bar = jumlah deal; angka di kanan = nilai × peluang. Strip ungu di dasar bar (💤) = porsi deal Dormant di tahap itu; di bar Lost = yang gugur otomatis karena Dormant. Potret posisi saat ini, bukan laju konversi antar tahap."
          >
            <div className="space-y-1.5">
              {ins.funnel.map((r) => {
                const share = r.count / maxFunnel;
                const dorm = ins.dormByStage.get(r.key) ?? 0;
                // Label duduk di dalam bar hanya kalau barnya cukup lebar; bar
                // pendek labelnya ditaruh setelah ujung bar dengan tinta normal,
                // supaya tak pernah jadi teks putih di atas track kosong.
                const inside = share >= 0.18;
                return (
                  <div key={r.key} className="flex items-center gap-2">
                    <div className="w-[86px] shrink-0 text-xs">{r.label}</div>
                    <div className="bg-muted/50 relative h-6 flex-1 overflow-hidden rounded">
                      <div className="h-full rounded transition-all"
                        style={{ width: `${Math.max(r.count > 0 ? 2 : 0, share * 100)}%`, background: stageFill(r.key) }} />
                      {/* Porsi Dormant = strip tipis di dasar ujung kanan bar. Bukan
                          menutup seluruh tinggi bar: kalau Dormant dominan, warna
                          tahap dan label "n deal" di atasnya jadi tak terbaca. */}
                      {dorm > 0 && (
                        <div className="absolute bottom-0 h-1.5"
                          title={r.key === CLOSED.lost ? `${dorm} deal Lost karena gugur otomatis Dormant` : `${dorm} deal Dormant di tahap ini`}
                          style={{
                            left: `${((r.count - dorm) / maxFunnel) * 100}%`,
                            width: `${(dorm / maxFunnel) * 100}%`,
                            background: DORMANT_FILL,
                          }} />
                      )}
                      {r.count > 0 && (
                        <div className="absolute inset-y-0 flex items-center text-[11px] font-medium tabular-nums"
                          style={inside
                            ? { left: 8, color: stageInk(r.key) }
                            : { left: `calc(${share * 100}% + 8px)` }}>
                          {r.count} deal{dorm > 0 && <span className="ml-1">· 💤 {dorm}{r.key === CLOSED.lost ? " gugur" : ""}</span>}
                        </div>
                      )}
                    </div>
                    <div className="text-muted-foreground w-[76px] shrink-0 text-right text-xs tabular-nums">{rpC(r.weighted)}</div>
                  </div>
                );
              })}
            </div>
          </Panel>

          {/* Rincian sebaran di atas per alat — total kolomnya = angka bar di atas. */}
          <AlatStageTable deals={deals} stages={stages} />

          {/* Hasil deal — donut 3 irisan + win rate sebagai angka utama. */}
          <Panel
            title="Hasil deal"
            empty={ins.result.length === 0}
            hint={ins.winRate == null
              ? "Win rate belum bisa dihitung: belum ada deal yang diputus (Won/Lost) pada filter ini."
              : `Win rate = ${ins.won} Won ÷ ${ins.won + ins.lost} deal yang sudah diputus. Deal yang masih jalan (aktif maupun Dormant) tidak ikut menghitung.`}
          >
            <div className="flex items-center gap-4">
              <ResponsiveContainer width="55%" height={168}>
                <PieChart>
                  <Pie data={ins.result} dataKey="count" nameKey="label" innerRadius={46} outerRadius={72} paddingAngle={2} stroke="var(--card)" strokeWidth={2}>
                    {ins.result.map((r) => <Cell key={r.key} fill={RESULT_FILL[r.key as keyof typeof RESULT_FILL]} />)}
                  </Pie>
                  <Tooltip content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as Row;
                    return (
                      <div className="bg-card border-border rounded-md border px-3 py-2 text-xs shadow-md">
                        <div className="font-semibold">{p.label}</div>
                        <div className="tabular-nums">{p.count} deal</div>
                      </div>
                    );
                  }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-2">
                <div>
                  <div className="text-muted-foreground text-xs">Win Rate</div>
                  <div className="text-2xl font-bold tabular-nums">
                    {ins.winRate == null ? "—" : `${Math.round(ins.winRate * 1000) / 10}%`}
                  </div>
                </div>
                {/* Legend + label langsung: identitas irisan tak pernah cuma dari warna. */}
                <ul className="space-y-1 text-xs">
                  {[
                    { k: "won", label: "Won", n: ins.won },
                    { k: "lost", label: "Lost", n: ins.lost },
                    { k: "open", label: "Masih jalan (aktif)", n: ins.openCount },
                    { k: "dormant", label: "💤 Dormant", n: ins.dormant.count },
                  ].map((r) => (
                    <li key={r.k} className="flex items-center gap-2">
                      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RESULT_FILL[r.k as keyof typeof RESULT_FILL] }} />
                      <span className="text-muted-foreground">{r.label}</span>
                      <span className="font-medium tabular-nums">{r.n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Panel>

          {/* Estimasi closing per bulan (deal yang masih jalan). */}
          <Panel
            title="Estimasi closing per bulan"
            empty={ins.eta.length === 0}
            hint={`Nilai × peluang deal yang masih jalan, menurut estimasi bulan beli.${ins.noEta > 0 ? ` ${ins.noEta} deal belum mengisi bulan/tahun — tidak masuk grafik ini.` : ""}`}
          >
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={ins.eta} margin={{ left: 4, right: 8, top: 4, bottom: 4 }} barCategoryGap={4}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} />
                <XAxis dataKey="label" fontSize={10} interval={0} angle={-30} textAnchor="end" height={44} />
                {/* width 72: "Rp 220jt" masih pecah dua baris di 64. */}
                <YAxis tickFormatter={(v) => rpTick(Number(v))} fontSize={10} width={72} />
                <Tooltip content={<RowTooltip />} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
                <Bar dataKey="weighted" fill={BAR_FILL} radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>

          {/* Dormant — deal masih jalan yang 45 hari tanpa pergerakan (F174). */}
          <Panel
            title="💤 Deal Dormant"
            wide
            empty={ins.dormant.count === 0 && ins.dormant.gugur === 0}
            hint={`Dormant = 45 hari tanpa pergerakan; diam 15 hari lagi → otomatis Lost. Catatan follow-up di Riwayat deal melepas status ini. Deal Dormant tetap dihitung sebagai "masih jalan" di grafik lain.`}
          >
            <div className="grid gap-4 md:grid-cols-[220px_1fr]">
              <div className="space-y-3">
                <div>
                  <div className="text-muted-foreground text-xs">Jumlah deal Dormant</div>
                  <div className="text-2xl font-bold tabular-nums" style={{ color: DORMANT_FILL }}>{ins.dormant.count}</div>
                  <div className="text-muted-foreground text-xs">
                    {Math.round(ins.dormant.share * 1000) / 10}% dari deal yang masih jalan
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Perkiraan nilai · nilai × peluang</div>
                  <div className="text-sm font-medium tabular-nums">{rpC(ins.dormant.value)} · {rpC(ins.dormant.weighted)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Gugur ke Lost ≤ {GUGUR_SEGERA_HARI} hari (termasuk yang sudah jatuh tempo)</div>
                  <div className={`text-sm font-semibold tabular-nums ${ins.dormant.segera > 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                    {ins.dormant.segera} deal
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs">Sudah gugur ke Lost · perkiraan nilai</div>
                  <div className="text-sm font-medium tabular-nums">
                    {ins.dormant.gugur} deal · {rpC(ins.dormant.gugurValue)}
                  </div>
                  <div className="text-muted-foreground text-[11px]">Lihat daftarnya: filter Status → “Gugur (Dormant)”</div>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground mb-1 text-xs">Per AM (nilai × peluang)</div>
                <HBar rows={ins.dormant.ams} fill={DORMANT_FILL} />
              </div>
            </div>
          </Panel>

          <Panel
            title="Brand teratas (deal masih jalan)"
            empty={ins.brands.length === 0}
            hint="Panjang bar = nilai × peluang. Deal Won/Lost tidak dihitung."
          >
            <HBar rows={ins.brands} />
          </Panel>

          <Panel
            title="AM teratas (deal masih jalan)"
            empty={ins.ams.length === 0}
            hint="Panjang bar = nilai × peluang deal yang masih jalan per Account Manager."
          >
            <HBar rows={ins.ams} />
          </Panel>
        </div>
      ))}
    </Card>
  );
}
