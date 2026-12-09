import { db } from "../db.js";
import { sendViaWaGateway } from "../wasend.js";
import { FULL_SCOPE, scopeOnClause, type DataScope } from "./access-scope.js";

// Replikasi metrik dashboard Plan & Report WRG-CRM (port wrg_queries.py).
// Sumber: sales_plan (AM), sales_todo (+report_data, non-AM), activity_log,
// master_user, master_territory, master_holiday. KPI yang ditampilkan adalah
// gabungan komponen plan (AM) + todo (non-AM); pemecahan komponen dipertahankan
// supaya per-orang bisa branch sesuai role (AM pakai plan, non-AM pakai todo).

// Rentang default = Senin minggu berjalan → min(Minggu, hari ini).
export function defaultRange(): { from: string; to: string; today: string } {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const dow = now.getUTCDay(); // 0=Min..6=Sab
  const monOffset = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(now);
  mon.setUTCDate(now.getUTCDate() + monOffset);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  const from = mon.toISOString().slice(0, 10);
  const to = (sun < now ? sun : now).toISOString().slice(0, 10);
  return { from, to, today };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function parseRange(from?: string, to?: string): { from: string; to: string } {
  const d = defaultRange();
  let f = from && ISO.test(from) ? from : d.from;
  let t = to && ISO.test(to) ? to : d.to;
  if (f > t) [f, t] = [t, f];
  return { from: f, to: t };
}

// ── Summary: 7 KPI (raw components + gabungan) ──
export async function reportSummary(from: string, to: string) {
  const sql = db();
  const [r] = await sql`
    WITH wd AS (
      SELECT count(*)::int AS working_days
      FROM generate_series(${from}::date, ${to}::date, '1 day') g(d)
      WHERE EXTRACT(DOW FROM g.d) NOT IN (0,6)
        AND NOT EXISTS (SELECT 1 FROM master_holiday h WHERE h.tanggal = g.d::date)
    ),
    uc AS (
      SELECT count(*) FILTER (WHERE aktif)::int AS users_aktif,
             count(*) FILTER (WHERE aktif AND wajib_plan_report)::int AS users_wajib
      FROM master_user
    ),
    pl AS (
      SELECT count(*)::int AS total_plan_visits,
             count(*) FILTER (WHERE reported)::int AS plan_reported,
             count(*) FILTER (WHERE is_late_plan)::int AS plan_late
      FROM sales_plan WHERE tanggal BETWEEN ${from} AND ${to}
    ),
    td AS (
      SELECT COALESCE(sum(total_items),0)::int AS total_todo_items,
             count(*) FILTER (WHERE is_late_plan)::int AS todo_late,
             COALESCE(sum((SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(report_data)='array' THEN report_data ELSE '[]'::jsonb END) e WHERE e->>'status'='matched')),0)::int AS todo_matched,
             COALESCE(sum((SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(report_data)='array' THEN report_data ELSE '[]'::jsonb END) e WHERE e->>'status' IN ('ambiguous','unmatched'))),0)::int AS todo_unmatched
      FROM sales_todo WHERE tanggal BETWEEN ${from} AND ${to}
    ),
    ac AS (
      SELECT count(*)::int AS total_activity,
             count(*) FILTER (WHERE is_unmatched)::int AS unmatched_activity
      FROM activity_log WHERE tanggal BETWEEN ${from} AND ${to}
    ),
    -- F175: plan per alat Teknisi (#PLAN/#REPORT) — sejajar sales_plan (AM) & sales_todo (non-AM).
    tk AS (
      SELECT count(*)::int AS total_teknisi_items,
             count(*) FILTER (WHERE reported_at IS NOT NULL)::int AS teknisi_reported,
             count(*) FILTER (WHERE is_late)::int AS teknisi_late
      FROM teknisi_plan_item WHERE tanggal BETWEEN ${from} AND ${to}
    )
    SELECT * FROM wd, uc, pl, td, ac, tk
  `;
  const c = {
    working_days: Number(r.working_days),
    users_aktif: Number(r.users_aktif),
    users_wajib: Number(r.users_wajib),
    total_plan_visits: Number(r.total_plan_visits),
    plan_reported: Number(r.plan_reported),
    plan_late: Number(r.plan_late),
    total_todo_items: Number(r.total_todo_items),
    todo_late: Number(r.todo_late),
    todo_matched: Number(r.todo_matched),
    todo_unmatched: Number(r.todo_unmatched),
    total_activity: Number(r.total_activity),
    unmatched_activity: Number(r.unmatched_activity),
    total_teknisi_items: Number(r.total_teknisi_items),
    teknisi_reported: Number(r.teknisi_reported),
    teknisi_late: Number(r.teknisi_late),
  };
  const total_plan = c.total_plan_visits + c.total_todo_items + c.total_teknisi_items;
  const reported = c.plan_reported + c.todo_matched + c.teknisi_reported;
  const late = c.plan_late + c.todo_late + c.teknisi_late;
  const aktivitas = c.total_activity + c.todo_matched + c.todo_unmatched;
  const unmatched = c.unmatched_activity + c.todo_unmatched;
  return {
    from,
    to,
    kpi: {
      working_days: c.working_days,
      users_wajib: c.users_wajib,
      users_aktif: c.users_aktif,
      total_plan,
      total_plan_visits: c.total_plan_visits,
      total_todo_items: c.total_todo_items,
      total_teknisi_items: c.total_teknisi_items,
      reported,
      completion: total_plan > 0 ? Math.round((reported / total_plan) * 100) : 0,
      late,
      aktivitas,
      unmatched,
    },
    components: c,
  };
}

export interface OrangRow {
  am_id: string;
  panggilan: string | null;
  nama: string;
  role: string;
  cabang: string | null;
  active_days: number;
  plan_count: number;
  report_count: number;
  late: number;
  unmatched: number;
  completion: number | null;
  is_am: boolean;
}

// Komponen per-user (plan & todo & activity & active_days), lalu di-branch role.
export async function reportPerOrang(from: string, to: string): Promise<OrangRow[]> {
  const sql = db();
  const rows = await sql`
    SELECT mu.am_id, mu.panggilan, mu.nama, mu.role, mu.cabang,
      COALESCE(sp.plan_visits,0)::int   AS plan_visits,
      COALESCE(sp.plan_reported,0)::int AS plan_reported,
      COALESCE(sp.plan_late,0)::int     AS plan_late,
      COALESCE(st.todo_items,0)::int    AS todo_items,
      COALESCE(st.todo_matched,0)::int  AS todo_matched,
      COALESCE(st.todo_unmatched,0)::int AS todo_unmatched,
      COALESCE(st.todo_late,0)::int     AS todo_late,
      COALESCE(act.unmatched_activity,0)::int AS unmatched_activity,
      COALESCE(tp.tek_items,0)::int     AS tek_items,
      COALESCE(tp.tek_reported,0)::int  AS tek_reported,
      COALESCE(tp.tek_late,0)::int      AS tek_late,
      COALESCE(tp.tek_perlu_cek,0)::int AS tek_perlu_cek,
      COALESCE(d.active_days,0)::int    AS active_days
    FROM master_user mu
    LEFT JOIN LATERAL (
      SELECT count(*) AS plan_visits,
             count(*) FILTER (WHERE reported) AS plan_reported,
             count(*) FILTER (WHERE is_late_plan) AS plan_late
      FROM sales_plan WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
    ) sp ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(sum(total_items),0) AS todo_items,
             count(*) FILTER (WHERE is_late_plan) AS todo_late,
             -- report_data punya DUA bentuk. Yang ditulis markReported() sekarang:
             -- {task, score, matched:boolean}. Yang lama (legacy): {task, result,
             -- status, idx, match_score, ...}. Filter di sini dulu HANYA mengenali
             -- kolom status, jadi seluruh item bentuk baru tak terhitung — dan karena
             -- non-AM memakai todo_matched sebagai report_count, kepatuhan mereka
             -- dirender 0% tanpa error. Terukur: 'status' 2.785 item vs 'matched'
             -- 11.888 item; cabang PUSAT 0% padahal 95%.
             -- Bentuk lama TETAP dihitung supaya angka historis tidak jatuh.
             COALESCE(sum((SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(report_data)='array' THEN report_data ELSE '[]'::jsonb END) e
                            WHERE (e->>'matched')::boolean IS TRUE OR e->>'status'='matched')),0) AS todo_matched,
             COALESCE(sum((SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(report_data)='array' THEN report_data ELSE '[]'::jsonb END) e
                            WHERE (e->>'matched')::boolean IS FALSE OR e->>'status' IN ('ambiguous','unmatched'))),0) AS todo_unmatched
      FROM sales_todo WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
    ) st ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE is_unmatched) AS unmatched_activity
      FROM activity_log WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
    ) act ON true
    -- F175: plan per alat Teknisi (teknisi_plan_item). perlu_cek = alat yang
    -- dilaporkan tapi faskes/alatnya belum bisa dipastikan.
    LEFT JOIN LATERAL (
      SELECT count(*) AS tek_items,
             count(*) FILTER (WHERE reported_at IS NOT NULL) AS tek_reported,
             count(*) FILTER (WHERE is_late) AS tek_late,
             (SELECT count(*) FROM teknisi_kunjungan k JOIN teknisi_kunjungan_alat ka ON ka.kunjungan_id = k.id
              WHERE k.teknisi_id = mu.am_id AND k.tanggal BETWEEN ${from} AND ${to} AND ka.perlu_cek) AS tek_perlu_cek
      FROM teknisi_plan_item WHERE teknisi_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
    ) tp ON true
    LEFT JOIN LATERAL (
      SELECT count(DISTINCT t) AS active_days FROM (
        SELECT tanggal t FROM sales_plan  WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
        UNION SELECT tanggal FROM sales_todo  WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
        UNION SELECT tanggal FROM activity_log WHERE am_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
        UNION SELECT tanggal FROM teknisi_plan_item WHERE teknisi_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
        UNION SELECT tanggal FROM teknisi_kunjungan WHERE teknisi_id = mu.am_id AND tanggal BETWEEN ${from} AND ${to}
      ) u
    ) d ON true
    WHERE mu.aktif AND mu.wajib_plan_report
    ORDER BY mu.cabang NULLS LAST, mu.nama
  `;
  return rows.map((r) => {
    const isAm = String(r.role) === "AM";
    // Teknisi: sebelum F175 lewat jalur AM (sales_plan) — dulu dibaca dari
    // counter sales_todo sehingga angkanya ≈0. Sesudah F175 (saklar nyala) plan
    // mereka di teknisi_plan_item; mana yang berisi, itu yang dipakai.
    const isTeknisi = String(r.role).trim().toUpperCase() === "TEKNISI";
    const tek = isTeknisi && Number(r.tek_items) > 0;
    const viaSalesPlan = isAm || (isTeknisi && !tek);
    const plan_count = tek ? Number(r.tek_items) : viaSalesPlan ? Number(r.plan_visits) : Number(r.todo_items);
    const report_count = tek ? Number(r.tek_reported) : viaSalesPlan ? Number(r.plan_reported) : Number(r.todo_matched);
    const late = Number(r.plan_late) + Number(r.todo_late) + Number(r.tek_late);
    const unmatched = tek ? Number(r.tek_perlu_cek) : viaSalesPlan ? Number(r.unmatched_activity) : Number(r.todo_unmatched);
    return {
      am_id: String(r.am_id),
      panggilan: r.panggilan ? String(r.panggilan) : null,
      nama: String(r.nama),
      role: String(r.role),
      cabang: r.cabang ? String(r.cabang) : null,
      active_days: Number(r.active_days),
      plan_count,
      report_count,
      late,
      unmatched,
      completion: plan_count > 0 ? Math.round((report_count / plan_count) * 100) : null,
      is_am: isAm,
    };
  });
}

// ── F64: Compliance rate (granular per hari-kerja) ──
// Per AM (aktif, wajib): tiap hari-kerja dlm rentang (skip weekend/libur & cuti)
// diklasifikasi jadi 3 bucket yg saling lepas: on_time (ada plan, tepat waktu, report
// lengkap) · late (ada plan tapi telat / report belum lengkap) · miss (tak ada plan).
// compliance_rate = on_time / expected. Denominator = hari-kerja diharapkan (minus cuti).
export interface ComplianceRow {
  am_id: string; nama: string; panggilan: string | null; role: string; cabang: string | null;
  expected: number; on_time: number; late: number; miss: number; compliance_rate: number | null;
}
export async function reportCompliance(from: string, to: string): Promise<{
  summary: { users: number; expected: number; on_time: number; late: number; miss: number;
    on_time_pct: number | null; late_pct: number | null; miss_pct: number | null };
  rows: ComplianceRow[];
}> {
  const sql = db();
  const rows = await sql`
    WITH wdays AS (
      SELECT g.d::date AS tanggal
      FROM generate_series(${from}::date, ${to}::date, '1 day') g(d)
      WHERE EXTRACT(DOW FROM g.d) NOT IN (0,6)
        AND NOT EXISTS (SELECT 1 FROM master_holiday h WHERE h.tanggal = g.d::date)
    ),
    am AS (
      SELECT am_id, nama, panggilan, role, cabang FROM master_user WHERE aktif AND wajib_plan_report
    ),
    cls AS (
      SELECT a.am_id,
        (sp_total + st_total + tk_total) > 0 AS has_plan,
        (sp_late + st_late + tk_late) > 0 AS is_late,
        ((sp_total + st_total + tk_total) > 0 AND (sp_unrep + st_unrep + tk_unrep) = 0) AS fully_reported
      FROM am a CROSS JOIN wdays w
      CROSS JOIN LATERAL (
        SELECT
          (SELECT count(*) FROM sales_plan sp WHERE sp.am_id=a.am_id AND sp.tanggal=w.tanggal) AS sp_total,
          (SELECT count(*) FROM sales_plan sp WHERE sp.am_id=a.am_id AND sp.tanggal=w.tanggal AND sp.reported=false) AS sp_unrep,
          (SELECT count(*) FROM sales_plan sp WHERE sp.am_id=a.am_id AND sp.tanggal=w.tanggal AND sp.is_late_plan) AS sp_late,
          (SELECT count(*) FROM sales_todo st WHERE st.am_id=a.am_id AND st.tanggal=w.tanggal) AS st_total,
          (SELECT count(*) FROM sales_todo st WHERE st.am_id=a.am_id AND st.tanggal=w.tanggal AND st.reported=false) AS st_unrep,
          (SELECT count(*) FROM sales_todo st WHERE st.am_id=a.am_id AND st.tanggal=w.tanggal AND st.is_late_plan) AS st_late,
          (SELECT count(*) FROM teknisi_plan_item tp WHERE tp.teknisi_id=a.am_id AND tp.tanggal=w.tanggal) AS tk_total,
          (SELECT count(*) FROM teknisi_plan_item tp WHERE tp.teknisi_id=a.am_id AND tp.tanggal=w.tanggal AND tp.reported_at IS NULL) AS tk_unrep,
          (SELECT count(*) FROM teknisi_plan_item tp WHERE tp.teknisi_id=a.am_id AND tp.tanggal=w.tanggal AND tp.is_late) AS tk_late
      ) x
      WHERE NOT EXISTS (SELECT 1 FROM user_leave ul WHERE ul.am_id=a.am_id AND w.tanggal BETWEEN ul.start_date AND ul.end_date)
    )
    SELECT a.am_id, a.nama, a.panggilan, a.role, a.cabang,
      count(c.*)::int AS expected,
      count(*) FILTER (WHERE c.has_plan AND NOT c.is_late AND c.fully_reported)::int AS on_time,
      count(*) FILTER (WHERE c.has_plan AND (c.is_late OR NOT c.fully_reported))::int AS late,
      count(*) FILTER (WHERE NOT c.has_plan)::int AS miss
    FROM am a LEFT JOIN cls c ON c.am_id = a.am_id
    GROUP BY a.am_id, a.nama, a.panggilan, a.role, a.cabang
    ORDER BY a.cabang NULLS LAST, a.nama
  `;
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
  const out: ComplianceRow[] = rows.map((r) => {
    const expected = Number(r.expected), on_time = Number(r.on_time);
    return {
      am_id: String(r.am_id), nama: String(r.nama), panggilan: r.panggilan ? String(r.panggilan) : null,
      role: String(r.role), cabang: r.cabang ? String(r.cabang) : null,
      expected, on_time, late: Number(r.late), miss: Number(r.miss),
      compliance_rate: pct(on_time, expected),
    };
  });
  const sum = (k: "expected" | "on_time" | "late" | "miss") => out.reduce((a, c) => a + c[k], 0);
  const expected = sum("expected"), on_time = sum("on_time"), late = sum("late"), miss = sum("miss");
  return {
    summary: {
      users: out.length, expected, on_time, late, miss,
      on_time_pct: pct(on_time, expected), late_pct: pct(late, expected), miss_pct: pct(miss, expected),
    },
    rows: out,
  };
}

interface GroupRow {
  key: string;
  count: number;
  plan_count: number;
  report_count: number;
  late: number;
  unmatched: number;
  completion: number | null;
}
function groupBy(rows: OrangRow[], keyFn: (r: OrangRow) => string): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const r of rows) {
    const key = keyFn(r) || "—";
    const g = map.get(key) ?? { key, count: 0, plan_count: 0, report_count: 0, late: 0, unmatched: 0, completion: null };
    g.count += 1;
    g.plan_count += r.plan_count;
    g.report_count += r.report_count;
    g.late += r.late;
    g.unmatched += r.unmatched;
    map.set(key, g);
  }
  const out = [...map.values()];
  for (const g of out) g.completion = g.plan_count > 0 ? Math.round((g.report_count / g.plan_count) * 100) : null;
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

export async function reportPerDivisi(from: string, to: string) {
  return groupBy(await reportPerOrang(from, to), (r) => r.role);
}
/**
 * Kunci grup dinormalkan huruf besar: `master_user.cabang` memuat pasangan
 * duplikat kapitalisasi (Kediri/KEDIRI, Jakarta/JAKARTA, Madiun/MADIUN,
 * Madura/MADURA, Malang/MALANG, Jember/JEMBER, Pusat/pusat), dan tanpa ini
 * satu cabang muncul sebagai DUA baris dengan angka terbelah — "Kediri 43 plan"
 * dan "KEDIRI 20 plan" di kartu yang sama.
 *
 * Ini menormalkan TAMPILAN saja. Akar masalahnya ada di data master, dan kolom
 * itu juga dipakai row-level scope HoD (scopeOnClause) — dirapikan terpisah.
 */
export async function reportPerCabang(from: string, to: string) {
  return groupBy(await reportPerOrang(from, to), (r) => (r.cabang ?? "—").trim().toUpperCase() || "—");
}

// Per-HOD: hanya AM, dikelompokkan via master_territory.am_panggilan→hod_panggilan.
export async function reportPerHod(from: string, to: string) {
  const sql = db();
  const rows = await sql`
    WITH am AS (
      SELECT mu.am_id, UPPER(mu.panggilan) AS panggilan_uc
      FROM master_user mu WHERE mu.role='AM' AND mu.aktif AND mu.wajib_plan_report
    ),
    am_hod AS (
      SELECT am.am_id, COALESCE(MAX(t.hod_panggilan), '— (tanpa territory)') AS hod
      FROM am LEFT JOIN master_territory t ON UPPER(t.am_panggilan) = am.panggilan_uc
      GROUP BY am.am_id
    ),
    stats AS (
      SELECT ah.hod,
        count(DISTINCT ah.am_id)::int AS jumlah_am,
        count(DISTINCT ah.am_id) FILTER (WHERE sp.plan_visits > 0)::int AS am_submit,
        COALESCE(sum(sp.plan_visits),0)::int AS plan_count,
        COALESCE(sum(sp.plan_reported),0)::int AS report_count,
        COALESCE(sum(sp.plan_late),0)::int AS late,
        COALESCE(sum(ac.unmatched_activity),0)::int AS unmatched
      FROM am_hod ah
      LEFT JOIN LATERAL (
        SELECT count(*) AS plan_visits, count(*) FILTER (WHERE reported) AS plan_reported,
               count(*) FILTER (WHERE is_late_plan) AS plan_late
        FROM sales_plan WHERE am_id = ah.am_id AND tanggal BETWEEN ${from} AND ${to}
      ) sp ON true
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE is_unmatched) AS unmatched_activity
        FROM activity_log WHERE am_id = ah.am_id AND tanggal BETWEEN ${from} AND ${to}
      ) ac ON true
      GROUP BY ah.hod
    )
    SELECT s.*, hu.nama AS hod_nama
    FROM stats s
    LEFT JOIN master_user hu ON hu.role='HOD' AND UPPER(hu.panggilan)=s.hod
    ORDER BY s.hod
  `;
  return rows.map((r) => ({
    hod: String(r.hod),
    hod_nama: r.hod_nama ? String(r.hod_nama) : null,
    jumlah_am: Number(r.jumlah_am),
    am_submit: Number(r.am_submit),
    plan_count: Number(r.plan_count),
    report_count: Number(r.report_count),
    late: Number(r.late),
    unmatched: Number(r.unmatched),
    completion: Number(r.plan_count) > 0 ? Math.round((Number(r.report_count) / Number(r.plan_count)) * 100) : null,
  }));
}

// Tren harian: plan / report / late per hari (+ working/holiday).
export async function reportDailyTrend(from: string, to: string) {
  const sql = db();
  const rows = await sql`
    SELECT g.d::date::text AS tanggal,
      EXTRACT(DOW FROM g.d) NOT IN (0,6)
        AND NOT EXISTS (SELECT 1 FROM master_holiday h WHERE h.tanggal=g.d::date) AS is_working,
      (SELECT keterangan FROM master_holiday h WHERE h.tanggal=g.d::date) AS holiday,
      COALESCE((SELECT count(*) FROM sales_plan WHERE tanggal=g.d::date),0)::int AS plan_visits,
      COALESCE((SELECT count(*) FROM sales_plan WHERE tanggal=g.d::date AND is_late_plan),0)::int AS plan_late,
      COALESCE((SELECT sum(total_items) FROM sales_todo WHERE tanggal=g.d::date),0)::int AS todo_items,
      COALESCE((SELECT count(*) FROM sales_todo WHERE tanggal=g.d::date AND is_late_plan),0)::int AS todo_late,
      COALESCE((SELECT count(*) FROM sales_todo WHERE tanggal=g.d::date AND reported),0)::int AS todo_reported,
      COALESCE((SELECT count(*) FROM activity_log WHERE tanggal=g.d::date),0)::int AS total_activity,
      COALESCE((SELECT count(*) FROM teknisi_plan_item WHERE tanggal=g.d::date),0)::int AS tek_items,
      COALESCE((SELECT count(*) FROM teknisi_plan_item WHERE tanggal=g.d::date AND reported_at IS NOT NULL),0)::int AS tek_reported,
      COALESCE((SELECT count(*) FROM teknisi_plan_item WHERE tanggal=g.d::date AND is_late),0)::int AS tek_late
    FROM generate_series(${from}::date, ${to}::date, '1 day') g(d)
    ORDER BY g.d
  `;
  return rows.map((r) => ({
    tanggal: String(r.tanggal),
    is_working: Boolean(r.is_working),
    holiday: r.holiday ? String(r.holiday) : null,
    plan: Number(r.plan_visits) + Number(r.todo_items) + Number(r.tek_items),
    report: Number(r.total_activity) + Number(r.todo_reported) + Number(r.tek_reported),
    late: Number(r.plan_late) + Number(r.todo_late) + Number(r.tek_late),
  }));
}

// Detail plan SEMUA karyawan wajib plan/report dalam rentang (buat export Excel)
// — rata, 1 baris per item rencana.
//
// DUA SUMBER, JANGAN CUMA `sales_plan`. AM merencanakan kunjungan di `sales_plan`;
// non-AM (Operasional/Admin/Finance/…) mengirim checklist harian ke `sales_todo`
// yang tak punya kolom customer sama sekali. Versi awal fungsi ini hanya membaca
// `sales_plan`, jadi export Excel keluar berisi AM saja padahal tabel Per Orang di
// layar menampilkan seluruh roster — dan tidak ada error apa pun, barisnya cuma
// hilang. Terukur di prod (60 hari): sales_plan 12 orang (semua AM) vs sales_todo
// 35 orang (semua non-AM). Kedua tabel saling lepas per role, jadi UNION ALL di
// bawah tidak mungkin menggandakan orang.
//
// Item todo di-flatten dari `report_data` bila sudah lapor (bentuk
// {task,score,matched} baru atau {task,result,status} legacy — keduanya dikenali),
// jatuh ke `items` bila belum. Ingat markReported() MENIMPA `items` dengan item
// laporan, jadi report_data adalah sumber yang benar begitu ada.
export async function reportDetailAll(from: string, to: string) {
  const sql = db();
  const rows = await sql`
    WITH plan_rows AS (
      SELECT sp.tanggal::text AS tanggal, sp.am_id,
             COALESCE(initcap(mu.panggilan), mu.nama) AS nama, mu.role, mu.cabang,
             'Kunjungan'::text AS jenis, COALESCE(sp.seq, 0)::int AS seq,
             sp.customer_name, sp.tujuan, sp.goal,
             CASE WHEN sp.reported THEN 'reported' WHEN sp.is_late_plan THEN 'late' ELSE 'pending' END AS status,
             al.hasil, al.next_action, sp.visit_lat, sp.visit_lon, sp.visit_date_mismatch
      FROM sales_plan sp
      JOIN master_user mu ON mu.am_id = sp.am_id
      LEFT JOIN activity_log al ON al.id = sp.activity_id
      WHERE sp.tanggal BETWEEN ${from} AND ${to}
    ),
    todo_rows AS (
      SELECT st.tanggal::text AS tanggal, st.am_id,
             COALESCE(initcap(mu.panggilan), mu.nama) AS nama, mu.role, mu.cabang,
             'Todo'::text AS jenis, it.ord::int AS seq,
             NULL::text AS customer_name, it.task AS tujuan, NULL::text AS goal,
             CASE WHEN it.matched THEN 'reported' WHEN st.is_late_plan THEN 'late' ELSE 'pending' END AS status,
             it.hasil, NULL::text AS next_action,
             NULL::numeric AS visit_lat, NULL::numeric AS visit_lon, FALSE AS visit_date_mismatch
      FROM sales_todo st
      JOIN master_user mu ON mu.am_id = st.am_id
      CROSS JOIN LATERAL (
        SELECT e.ord,
               COALESCE(NULLIF(e.el->>'task',''), e.el#>>'{}') AS task,
               ((e.el->>'matched')::boolean IS TRUE OR e.el->>'status' = 'matched') AS matched,
               NULLIF(e.el->>'result','') AS hasil
        FROM jsonb_array_elements(
               CASE
                 WHEN jsonb_typeof(st.report_data) = 'array' AND jsonb_array_length(st.report_data) > 0 THEN st.report_data
                 WHEN jsonb_typeof(st.items) = 'array' THEN st.items
                 ELSE '[]'::jsonb
               END
             ) WITH ORDINALITY e(el, ord)
      ) it
      WHERE st.tanggal BETWEEN ${from} AND ${to}
    ),
    -- F175: 1 baris per alat di #PLAN Teknisi; hasil dari blok #REPORT yang merujuknya.
    teknisi_rows AS (
      SELECT tp.tanggal::text AS tanggal, tp.teknisi_id AS am_id,
             COALESCE(initcap(mu.panggilan), mu.nama) AS nama, mu.role, mu.cabang,
             'Teknisi'::text AS jenis, tp.urut::int AS seq,
             COALESCE(NULLIF(ac.name, ''), tp.faskes_teks) AS customer_name,
             concat_ws(' · ', tp.jenis, NULLIF(tp.alat_teks, ''), NULLIF(tp.sn_teks, '')) AS tujuan,
             NULL::text AS goal,
             CASE WHEN tp.reported_at IS NOT NULL THEN 'reported' WHEN tp.is_late THEN 'late' ELSE 'pending' END AS status,
             ka.hasil, NULL::text AS next_action,
             tp.start_lat AS visit_lat, tp.start_lon AS visit_lon, FALSE AS visit_date_mismatch
      FROM teknisi_plan_item tp
      JOIN master_user mu ON mu.am_id = tp.teknisi_id
      LEFT JOIN accurate_customer ac ON ac.id = tp.account_id
      LEFT JOIN LATERAL (
        SELECT concat_ws(' — ', ka.status, NULLIF(ka.kegiatan, ''), NULLIF(ka.catatan, '')) AS hasil
        FROM teknisi_kunjungan_alat ka WHERE ka.plan_item_id = tp.id
        ORDER BY ka.id DESC LIMIT 1
      ) ka ON true
      WHERE tp.tanggal BETWEEN ${from} AND ${to}
    )
    SELECT * FROM plan_rows
    UNION ALL
    SELECT * FROM todo_rows
    UNION ALL
    SELECT * FROM teknisi_rows
    ORDER BY tanggal DESC, nama, jenis, seq
  `;
  return rows.map((r) => ({
    tanggal: String(r.tanggal),
    am_id: String(r.am_id),
    nama: r.nama ? String(r.nama) : null,
    role: r.role ? String(r.role) : null,
    cabang: r.cabang ? String(r.cabang) : null,
    jenis: String(r.jenis),
    customer_name: r.customer_name ? String(r.customer_name) : null,
    tujuan: r.tujuan ? String(r.tujuan) : null,
    goal: r.goal ? String(r.goal) : null,
    status: String(r.status),
    hasil: r.hasil ? String(r.hasil) : null,
    next_action: r.next_action ? String(r.next_action) : null,
    visit_lat: r.visit_lat === null ? null : Number(r.visit_lat),
    visit_lon: r.visit_lon === null ? null : Number(r.visit_lon),
    visit_date_mismatch: Boolean(r.visit_date_mismatch),
  }));
}

// Drilldown 1 AM: identitas + plan rows + todo rows + unmatched activity.
export async function reportDrilldown(amId: string, from: string, to: string) {
  const sql = db();
  const [user] = await sql`SELECT am_id, nama, panggilan, role, posisi, cabang, wa_number FROM master_user WHERE am_id=${amId}`;
  const plan = await sql`
    SELECT sp.tanggal::text, sp.customer_name, sp.tujuan, sp.goal, sp.reported, sp.is_late_plan,
           sp.submitted_at::text, sp.visit_lat, sp.visit_lon, sp.visit_timestamp::text, sp.visit_date_mismatch,
           al.hasil, al.next_action, al.match_score
    FROM sales_plan sp LEFT JOIN activity_log al ON al.id = sp.activity_id
    WHERE sp.am_id=${amId} AND sp.tanggal BETWEEN ${from} AND ${to}
    ORDER BY sp.tanggal DESC, sp.seq
  `;
  const todo = await sql`
    SELECT tanggal::text, items, total_items, reported, reported_at::text, is_late_plan, report_data
    FROM sales_todo WHERE am_id=${amId} AND tanggal BETWEEN ${from} AND ${to}
    ORDER BY tanggal DESC
  `;
  const unmatched = await sql`
    SELECT tanggal::text, customer_name, hasil, next_action, match_score, created_at::text
    FROM activity_log WHERE am_id=${amId} AND plan_id IS NULL AND tanggal BETWEEN ${from} AND ${to}
    ORDER BY tanggal DESC
  `;
  // F175: plan per alat Teknisi + hasil #REPORT-nya.
  const teknisi = await sql`
    SELECT tp.tanggal::text, tp.urut, COALESCE(NULLIF(ac.name, ''), tp.faskes_teks) AS faskes,
           tp.jenis, tp.alat_teks, tp.sn_teks, tp.is_late, tp.started_at::text, tp.reported_at::text,
           ka.status AS hasil_status, ka.kegiatan, ka.catatan
    FROM teknisi_plan_item tp
    LEFT JOIN accurate_customer ac ON ac.id = tp.account_id
    LEFT JOIN LATERAL (
      SELECT status, kegiatan, catatan FROM teknisi_kunjungan_alat
      WHERE plan_item_id = tp.id ORDER BY id DESC LIMIT 1
    ) ka ON true
    WHERE tp.teknisi_id=${amId} AND tp.tanggal BETWEEN ${from} AND ${to}
    ORDER BY tp.tanggal DESC, tp.urut
  `;
  return {
    user: user
      ? {
          am_id: String(user.am_id),
          nama: String(user.nama),
          panggilan: user.panggilan ? String(user.panggilan) : null,
          role: String(user.role),
          posisi: user.posisi ? String(user.posisi) : null,
          cabang: user.cabang ? String(user.cabang) : null,
          wa_number: user.wa_number ? String(user.wa_number) : null,
        }
      : null,
    plan: plan.map((r) => ({
      tanggal: String(r.tanggal),
      customer_name: r.customer_name ? String(r.customer_name) : null,
      tujuan: r.tujuan ? String(r.tujuan) : null,
      goal: r.goal ? String(r.goal) : null,
      reported: Boolean(r.reported),
      is_late_plan: Boolean(r.is_late_plan),
      visit_lat: r.visit_lat === null ? null : Number(r.visit_lat),
      visit_lon: r.visit_lon === null ? null : Number(r.visit_lon),
      visit_timestamp: r.visit_timestamp ? String(r.visit_timestamp) : null,
      visit_date_mismatch: Boolean(r.visit_date_mismatch),
      hasil: r.hasil ? String(r.hasil) : null,
      next_action: r.next_action ? String(r.next_action) : null,
    })),
    todo: todo.map((r) => ({
      tanggal: String(r.tanggal),
      items: Array.isArray(r.items) ? (r.items as string[]) : [],
      total_items: Number(r.total_items),
      reported: Boolean(r.reported),
      is_late_plan: Boolean(r.is_late_plan),
      report_data: r.report_data ?? null,
    })),
    unmatched: unmatched.map((r) => ({
      tanggal: String(r.tanggal),
      customer_name: r.customer_name ? String(r.customer_name) : null,
      hasil: r.hasil ? String(r.hasil) : null,
      next_action: r.next_action ? String(r.next_action) : null,
    })),
    teknisi: teknisi.map((r) => ({
      tanggal: String(r.tanggal),
      urut: Number(r.urut),
      faskes: r.faskes ? String(r.faskes) : null,
      jenis: String(r.jenis),
      alat: r.alat_teks ? String(r.alat_teks) : null,
      sn: r.sn_teks ? String(r.sn_teks) : null,
      is_late: Boolean(r.is_late),
      started_at: r.started_at ? String(r.started_at) : null,
      reported_at: r.reported_at ? String(r.reported_at) : null,
      hasil_status: r.hasil_status ? String(r.hasil_status) : null,
      kegiatan: r.kegiatan ? String(r.kegiatan) : null,
      catatan: r.catatan ? String(r.catatan) : null,
    })),
  };
}

// Klausa scope reminder: kepemilikan = am_reminder.am_id, cabang = master_user
// pemilik (alias wajib `ar` + `mu`). AM → hanya reminder namanya sendiri,
// HoD → cabang timnya, admin/dev → semua.
const scopeReminderClause = (sql: ReturnType<typeof db>, s: DataScope) =>
  scopeOnClause(sql, s, sql`ar.am_id`, sql`NULLIF(mu.cabang,'')`);

// Katalog AM untuk filter — ikut scope supaya AM hanya melihat dirinya sendiri
// (dropdown ber-1 opsi) dan HoD hanya AM di cabang timnya.
const scopeMasterUserClause = (sql: ReturnType<typeof db>, s: DataScope) =>
  scopeOnClause(sql, s, sql`am_id`, sql`NULLIF(cabang,'')`);

// Sales Calendar: agregat plan/report per (tanggal, AM) untuk rentang grid +
// libur nasional + katalog AM (untuk filter). Satu query agregat (efisien),
// pengganti N-fetch per-AM ala legacy.
// Ber-scope row-level: AM = kalendernya sendiri, HoD = cabang timnya. Libur
// nasional tetap tampil penuh (bukan data per-orang).
export async function reportCalendar(from: string, to: string, amId?: string, cabang?: string, scope: DataScope = FULL_SCOPE) {
  const sql = db();
  const holidays = await sql`
    SELECT tanggal::text, keterangan FROM master_holiday
    WHERE tanggal BETWEEN ${from} AND ${to} ORDER BY tanggal
  `;
  const ams = await sql`
    SELECT am_id::text AS am_id, COALESCE(panggilan, nama) AS name, cabang
    FROM master_user WHERE role='AM' AND aktif ${scopeMasterUserClause(sql, scope)}
    ORDER BY cabang, name
  `;
  // Catatan reminder AM (am_reminder) yang jatuh pada rentang — pill 📌 ala legacy.
  const reminders = await sql`
    SELECT ar.reminder_date::text AS d, ar.am_id::text AS am_id,
           COALESCE(ar.am_name, mu.panggilan, mu.nama) AS name, mu.cabang, ar.note
    FROM am_reminder ar LEFT JOIN master_user mu ON mu.am_id = ar.am_id
    WHERE ar.reminder_date BETWEEN ${from} AND ${to}
      ${scopeReminderClause(sql, scope)}
      ${amId ? sql`AND ar.am_id = ${amId}` : sql``}
      ${cabang ? sql`AND mu.cabang = ${cabang}` : sql``}
    ORDER BY ar.reminder_date, name
  `;
  return {
    from,
    to,
    holidays: holidays.map((h) => ({ tanggal: String(h.tanggal), keterangan: String(h.keterangan) })),
    ams: ams.map((a) => ({ am_id: String(a.am_id), name: a.name ? String(a.name) : "—", cabang: a.cabang ? String(a.cabang) : null })),
    reminders: reminders.map((r) => ({
      d: String(r.d),
      am_id: String(r.am_id),
      name: r.name ? String(r.name) : "—",
      cabang: r.cabang ? String(r.cabang) : null,
      note: r.note ? String(r.note) : "",
    })),
  };
}

// Detail satu hari: per-AM + daftar plan-nya (customer/tujuan/hasil via activity_log)
// untuk drilldown harian Sales Calendar. Satu query plan, dikelompokkan per AM.
export async function reportCalendarDay(date: string, amId?: string, cabang?: string, scope: DataScope = FULL_SCOPE) {
  const sql = db();
  const holidays = await sql`SELECT keterangan FROM master_holiday WHERE tanggal = ${date}`;
  const reminders = await sql`
    SELECT ar.am_id::text AS am_id, COALESCE(ar.am_name, mu.panggilan, mu.nama) AS name, mu.cabang, ar.note
    FROM am_reminder ar LEFT JOIN master_user mu ON mu.am_id = ar.am_id
    WHERE ar.reminder_date = ${date}
      ${scopeReminderClause(sql, scope)}
      ${amId ? sql`AND ar.am_id = ${amId}` : sql``}
      ${cabang ? sql`AND mu.cabang = ${cabang}` : sql``}
    ORDER BY name
  `;
  // F55 — siapa tidak masuk hari ini + penggantinya, supaya tim tahu harus ke
  // siapa. Tidak di-scope per AM (sama dgn libur): justru untuk diketahui semua.
  const leave = await sql`
    SELECT ul.am_id, COALESCE(mu.panggilan, mu.nama, ul.am_id) AS name, mu.cabang, ul.jenis,
           ul.start_date::text AS start_date, ul.end_date::text AS end_date,
           ul.backup_am_id, COALESCE(bu.panggilan, bu.nama) AS backup_name
    FROM user_leave ul
    LEFT JOIN master_user mu ON mu.am_id = ul.am_id
    LEFT JOIN master_user bu ON bu.am_id = ul.backup_am_id
    WHERE ${date}::date BETWEEN ul.start_date AND ul.end_date
      ${cabang ? sql`AND mu.cabang = ${cabang}` : sql``}
    ORDER BY name
  `;
  return {
    date,
    holiday: holidays[0]?.keterangan ? String(holidays[0].keterangan) : null,
    reminders: reminders.map((r) => ({ am_id: String(r.am_id), name: r.name ? String(r.name) : "—", cabang: r.cabang ? String(r.cabang) : null, note: r.note ? String(r.note) : "" })),
    leave: leave.map((l) => ({
      am_id: String(l.am_id),
      name: String(l.name),
      cabang: l.cabang ? String(l.cabang) : null,
      jenis: String(l.jenis),
      start_date: String(l.start_date),
      end_date: String(l.end_date),
      backup_am_id: l.backup_am_id ? String(l.backup_am_id) : null,
      backup_name: l.backup_name ? String(l.backup_name) : l.backup_am_id ? String(l.backup_am_id) : null,
    })),
  };
}

// Push WA nudge ke satu AM tentang yang belum di-report (dari panel reminder
// dashboard). Pesan disesuaikan kategori. Kirim via gateway (stub di dev bila
// WA_SEND_URL kosong). Fallback target = REMINDER_WA_TARGET bila wa_number kosong.
export async function pushReminderToAm(amId: string, kind: "am" | "todo" | "zero", date: string) {
  const sql = db();
  const [u] = await sql`SELECT COALESCE(panggilan, nama) AS name, wa_number FROM master_user WHERE am_id = ${amId}`;
  if (!u) return { sent: false, stub: false, error: "AM tidak ditemukan", name: null as string | null };
  const name = u.name ? String(u.name) : amId;
  const msg =
    kind === "todo"
      ? `Halo ${name}, masih ada item TODO yang belum di-report untuk ${date}. Mohon segera dilaporkan. 🙏`
      : kind === "zero"
        ? `Halo ${name}, belum ada plan/report sama sekali untuk ${date}. Mohon submit plan & report hari ini. 🙏`
        : `Halo ${name}, masih ada kunjungan yang belum di-report untuk ${date}. Mohon segera kirim visit-report. 🙏`;
  const to = u.wa_number ? String(u.wa_number) : process.env.REMINDER_WA_TARGET || "_reminder_group";
  const r = await sendViaWaGateway(to, msg);
  return { sent: r.sent, stub: r.stub, error: r.error, name, to: u.wa_number ? String(u.wa_number) : null };
}

// Reminder 3-tier (selalu "hari ini"): AM belum visit-report, todo belum report, zero-submission.
export async function reportRemindersPending(date: string) {
  const sql = db();
  const [am] = await sql`
    WITH am_plan AS (
      SELECT sp.am_id, bool_or(al.id IS NOT NULL) AS has_report
      FROM sales_plan sp LEFT JOIN activity_log al ON al.plan_id = sp.id
      WHERE sp.tanggal = ${date} GROUP BY sp.am_id, sp.id
    )
    SELECT count(DISTINCT mu.am_id) FILTER (WHERE NOT COALESCE(ap.has_report,false))::int AS pending,
           count(DISTINCT mu.am_id)::int AS total
    FROM master_user mu
    LEFT JOIN am_plan ap ON ap.am_id = mu.am_id
    WHERE mu.role='AM' AND mu.aktif AND mu.wajib_plan_report AND ap.am_id IS NOT NULL
  `;
  const [todo] = await sql`
    SELECT COALESCE(sum(st.total_items),0)::int AS pending, count(*)::int AS total
    FROM sales_todo st JOIN master_user mu ON mu.am_id=st.am_id
    WHERE st.tanggal=${date} AND NOT st.reported AND mu.aktif AND mu.wajib_plan_report
  `;
  const [zero] = await sql`
    SELECT count(*)::int AS pending FROM master_user mu
    WHERE mu.aktif AND mu.wajib_plan_report
      AND NOT EXISTS (SELECT 1 FROM sales_plan WHERE am_id=mu.am_id AND tanggal=${date})
      AND NOT EXISTS (SELECT 1 FROM sales_todo WHERE am_id=mu.am_id AND tanggal=${date})
  `;
  // Daftar detail per kategori (untuk panel reminder yang bisa di-drill-down).
  const amList = await sql`
    WITH am_plan AS (
      SELECT sp.am_id, sp.id AS plan_id, bool_or(al.id IS NOT NULL) AS has_report
      FROM sales_plan sp LEFT JOIN activity_log al ON al.plan_id = sp.id
      WHERE sp.tanggal = ${date} GROUP BY sp.am_id, sp.id
    )
    SELECT mu.am_id::text AS am_id, COALESCE(mu.panggilan, mu.nama) AS name, mu.cabang AS region,
           count(*) FILTER (WHERE NOT ap.has_report)::int AS pending,
           count(*)::int AS total
    FROM master_user mu
    JOIN am_plan ap ON ap.am_id = mu.am_id
    WHERE mu.role='AM' AND mu.aktif AND mu.wajib_plan_report
    GROUP BY mu.am_id, mu.panggilan, mu.nama, mu.cabang
    HAVING count(*) FILTER (WHERE NOT ap.has_report) > 0
    ORDER BY pending DESC, name
  `;
  const todoList = await sql`
    SELECT mu.am_id::text AS am_id, COALESCE(mu.panggilan, mu.nama) AS name, mu.cabang AS region,
           COALESCE(sum(st.total_items),0)::int AS pending
    FROM sales_todo st JOIN master_user mu ON mu.am_id = st.am_id
    WHERE st.tanggal = ${date} AND NOT st.reported AND mu.aktif AND mu.wajib_plan_report
    GROUP BY mu.am_id, mu.panggilan, mu.nama, mu.cabang
    HAVING COALESCE(sum(st.total_items),0) > 0
    ORDER BY pending DESC, name
  `;
  const zeroList = await sql`
    SELECT mu.am_id::text AS am_id, COALESCE(mu.panggilan, mu.nama) AS name, mu.cabang AS region
    FROM master_user mu
    WHERE mu.aktif AND mu.wajib_plan_report
      AND NOT EXISTS (SELECT 1 FROM sales_plan WHERE am_id = mu.am_id AND tanggal = ${date})
      AND NOT EXISTS (SELECT 1 FROM sales_todo WHERE am_id = mu.am_id AND tanggal = ${date})
    ORDER BY name
  `;
  const mapRow = (r: Record<string, unknown>) => ({
    am_id: String(r.am_id),
    name: r.name ? String(r.name) : "—",
    region: r.region ? String(r.region) : null,
    ...(r.pending != null ? { pending: Number(r.pending) } : {}),
    ...(r.total != null ? { total: Number(r.total) } : {}),
  });
  return {
    date,
    am_pending: { pending: Number(am?.pending ?? 0), total: Number(am?.total ?? 0) },
    todo_pending: { pending: Number(todo?.pending ?? 0), total: Number(todo?.total ?? 0) },
    zero_submission: { pending: Number(zero?.pending ?? 0) },
    am_list: amList.map(mapRow),
    todo_list: todoList.map(mapRow),
    zero_list: zeroList.map(mapRow),
  };
}
