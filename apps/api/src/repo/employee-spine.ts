// F118 Employee Profile Spine (+ F119 bobot BSC). Read model: daftar karyawan
// (grid dept/search) + profil lengkap (BSC objektif · OKR · KPI · PDCA · RACI ·
// Voice) + bobot BSC per-dept utk kalkulator skor (F119, dihitung di klien).

import { db } from "../db.js";
import { resolveHods } from "../hod-resolver.js";
import { listHods } from "./master-hod.js";
import { normalizeWa } from "./master.js";

export type Perspective = "fin" | "cust" | "proc" | "learn";

export interface EmployeeListItem {
  id: string; nama: string; inisial: string | null; dept: string | null; dept_label: string | null; dept_color: string | null;
  role: string | null; cabang: string | null; lokasi: string | null; roster_pending: boolean; kpi_count: number;
}

export async function listDepartments() {
  const rows = await db()`
    SELECT d.key, d.label, d.color,
           COALESCE(json_object_agg(w.perspective, w.weight) FILTER (WHERE w.perspective IS NOT NULL), '{}') AS weights,
           (SELECT count(*) FROM employee e WHERE e.dept = d.key)::int AS count
    FROM department d LEFT JOIN bsc_weight w ON w.dept = d.key
    GROUP BY d.key, d.label, d.color ORDER BY d.label`;
  return rows.map((r) => ({
    key: String(r.key), label: String(r.label), color: r.color ? String(r.color) : null,
    weights: (r.weights ?? {}) as Record<Perspective, number>, count: Number(r.count),
  }));
}

export async function listEmployees(): Promise<EmployeeListItem[]> {
  const rows = await db()`
    SELECT e.id, e.nama, e.inisial, e.dept, d.label AS dept_label, d.color AS dept_color, e.role, e.cabang, e.lokasi, e.roster_pending,
           (SELECT count(*) FROM kpi k WHERE k.employee_id = e.id)::int AS kpi_count
    FROM employee e LEFT JOIN department d ON d.key = e.dept
    ORDER BY d.label NULLS LAST, e.nama`;
  return rows.map((r) => ({
    id: String(r.id), nama: String(r.nama), inisial: r.inisial ? String(r.inisial) : null, dept: r.dept ? String(r.dept) : null,
    dept_label: r.dept_label ? String(r.dept_label) : null, dept_color: r.dept_color ? String(r.dept_color) : null,
    role: r.role ? String(r.role) : null, cabang: r.cabang ? String(r.cabang) : null,
    lokasi: r.lokasi ? String(r.lokasi) : null, roster_pending: r.roster_pending === true, kpi_count: Number(r.kpi_count),
  }));
}

// F120 RACI Matrix global — proses (baris) × karyawan (kolom, dikelompokkan dept),
// sel = role_type (R/A/C/I atau gabungan A/R). Proses diurut by jumlah assignment
// (proses inti di atas); karyawan diurut dept→nama (sama spt listEmployees).
export async function getRaciMatrix() {
  const rows = await db()`
    SELECT ra.process, ra.employee_id, ra.role_type, ra.note,
           e.nama, e.role, e.dept, d.label AS dept_label, d.color AS dept_color
    FROM raci_assignment ra
    JOIN employee e ON e.id = ra.employee_id
    LEFT JOIN department d ON d.key = e.dept
    ORDER BY d.label NULLS LAST, e.nama`;
  const procCount = new Map<string, number>();
  const peopleMap = new Map<string, { id: string; nama: string; role: string | null; dept: string | null; dept_label: string | null; dept_color: string | null }>();
  const cells: { process: string; employee_id: string; role_type: string; note: string | null }[] = [];
  for (const r of rows) {
    const process = String(r.process);
    const eid = String(r.employee_id);
    procCount.set(process, (procCount.get(process) ?? 0) + 1);
    if (!peopleMap.has(eid)) {
      peopleMap.set(eid, {
        id: eid, nama: String(r.nama), role: r.role ? String(r.role) : null,
        dept: r.dept ? String(r.dept) : null, dept_label: r.dept_label ? String(r.dept_label) : null,
        dept_color: r.dept_color ? String(r.dept_color) : null,
      });
    }
    cells.push({ process, employee_id: eid, role_type: String(r.role_type), note: r.note ? String(r.note) : null });
  }
  const processes = [...procCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
  return { processes, people: [...peopleMap.values()], cells };
}

export async function getEmployee(id: string) {
  const sql = db();
  const [e] = await sql`
    SELECT e.*, d.label AS dept_label, d.color AS dept_color,
           COALESCE((SELECT json_object_agg(w.perspective, w.weight) FROM bsc_weight w WHERE w.dept = e.dept), '{}') AS weights
    FROM employee e LEFT JOIN department d ON d.key = e.dept WHERE e.id = ${id}`;
  if (!e) return null;
  const [tools, tasks, bsc, kr, kpis, pdca, raci, voice, roster] = await Promise.all([
    sql`SELECT tool FROM employee_tool WHERE employee_id = ${id} ORDER BY seq`,
    sql`SELECT task FROM employee_task WHERE employee_id = ${id} ORDER BY seq`,
    sql`SELECT perspective, objective FROM bsc_objective WHERE employee_id = ${id} ORDER BY perspective, seq`,
    sql`SELECT key_result FROM okr_key_result WHERE employee_id = ${id} ORDER BY seq`,
    sql`SELECT id::text, name, target, frequency, perspective, lower_better FROM kpi WHERE employee_id = ${id} ORDER BY seq`,
    sql`SELECT plan_step, do_step, check_step, act_step FROM pdca_cycle WHERE employee_id = ${id} ORDER BY seq LIMIT 1`,
    sql`SELECT process, role_type, note FROM raci_assignment WHERE employee_id = ${id} ORDER BY seq`,
    sql`SELECT kind, content FROM voice_item WHERE employee_id = ${id} ORDER BY kind, seq`,
    e.am_id ? sql`SELECT am_id, panggilan, role, aktif FROM master_user WHERE am_id = ${String(e.am_id)}` : Promise.resolve([]),
  ]);
  const bscByP: Record<string, string[]> = { fin: [], cust: [], proc: [], learn: [] };
  for (const b of bsc) (bscByP[String(b.perspective)] ??= []).push(String(b.objective));
  const p = pdca[0];
  return {
    id: String(e.id), nama: String(e.nama), inisial: e.inisial ? String(e.inisial) : null, dept: e.dept ? String(e.dept) : null,
    dept_label: e.dept_label ? String(e.dept_label) : null, dept_color: e.dept_color ? String(e.dept_color) : null,
    role: e.role ? String(e.role) : null, atasan_raw: e.atasan_raw ? String(e.atasan_raw) : null,
    lokasi: e.lokasi ? String(e.lokasi) : null, masa: e.masa ? String(e.masa) : null,
    panggilan: e.panggilan ? String(e.panggilan) : null, cabang: e.cabang ? String(e.cabang) : null,
    whatsapp: e.whatsapp ? String(e.whatsapp) : null, roster_pending: e.roster_pending === true,
    quote: e.quote ? String(e.quote) : null, okr_objective: e.okr_objective ? String(e.okr_objective) : null,
    hod_key: e.hod_key ? String(e.hod_key) : null,
    am_id: e.am_id ? String(e.am_id) : null,
    roster: roster[0]
      ? { am_id: String(roster[0].am_id), panggilan: roster[0].panggilan ? String(roster[0].panggilan) : null, role: String(roster[0].role), aktif: roster[0].aktif === true }
      : null,
    weights: (e.weights ?? {}) as Record<Perspective, number>,
    tools: tools.map((r) => String(r.tool)),
    tasks: tasks.map((r) => String(r.task)),
    bsc: bscByP,
    okr_kr: kr.map((r) => String(r.key_result)),
    kpi: kpis.map((r) => ({ id: String(r.id), name: String(r.name), target: r.target ? String(r.target) : null, frequency: r.frequency ? String(r.frequency) : null, perspective: r.perspective ? String(r.perspective) : null, lower_better: r.lower_better === true })),
    pdca: p ? { plan: p.plan_step ? String(p.plan_step) : null, do: p.do_step ? String(p.do_step) : null, check: p.check_step ? String(p.check_step) : null, act: p.act_step ? String(p.act_step) : null } : null,
    raci: raci.map((r) => ({ process: String(r.process), role_type: String(r.role_type), note: r.note ? String(r.note) : null })),
    pain: voice.filter((r) => r.kind === "pain").map((r) => String(r.content)),
    idea: voice.filter((r) => r.kind === "idea").map((r) => String(r.content)),
  };
}

// F119b — persistensi pengukuran KPI per periode (kpi_measurement, migrasi 055).
export interface MeasurementInput { kpi_id: string | number; achievement_pct: number; actual?: string | null; note?: string | null }

export async function getMeasurements(employeeId: string, period: string) {
  const rows = await db()`
    SELECT m.kpi_id::text AS kpi_id, m.achievement_pct::float8 AS achievement_pct, m.actual, m.note
    FROM kpi_measurement m JOIN kpi k ON k.id = m.kpi_id
    WHERE k.employee_id = ${employeeId} AND m.period = ${period}`;
  return rows.map((r) => ({
    kpi_id: String(r.kpi_id), achievement_pct: Number(r.achievement_pct),
    actual: r.actual ? String(r.actual) : null, note: r.note ? String(r.note) : null,
  }));
}

// Upsert (kpi_id, period). Hanya KPI milik karyawan ybs yang diterima (validasi
// ownership) — cegah nulis measurement ke KPI orang lain.
export async function saveMeasurements(employeeId: string, period: string, items: MeasurementInput[]) {
  const sql = db();
  const owned = new Set((await sql`SELECT id::text FROM kpi WHERE employee_id = ${employeeId}`).map((r) => String(r.id)));
  let saved = 0;
  for (const it of items) {
    const kid = String(it.kpi_id);
    const pct = Number(it.achievement_pct);
    if (!owned.has(kid) || !Number.isFinite(pct)) continue;
    await sql`
      INSERT INTO kpi_measurement (kpi_id, period, achievement_pct, actual, note, updated_at)
      VALUES (${Number(kid)}, ${period}, ${pct}, ${it.actual ?? null}, ${it.note ?? null}, now())
      ON CONFLICT (kpi_id, period) DO UPDATE
        SET achievement_pct = EXCLUDED.achievement_pct, actual = EXCLUDED.actual, note = EXCLUDED.note, updated_at = now()`;
    saved++;
  }
  return { saved, period, skipped: items.length - saved };
}

// F118b — CRUD core karyawan (edit field inti + tambah + hapus). Sub-koleksi
// (KPI/BSC/RACI/dst) belum di-CRUD di sini. id = slug (auto dari nama saat create).
export interface EmployeeWrite {
  nama: string; dept?: string | null; role?: string | null; atasan_raw?: string | null;
  lokasi?: string | null; masa?: string | null; panggilan?: string | null; cabang?: string | null;
  whatsapp?: string | null; roster_pending?: boolean; okr_objective?: string | null; quote?: string | null;
  hod_key?: string | null; inisial?: string | null;
}

// Input karyawan ditolak (format inisial salah / inisial sudah dipakai) — route
// memetakan `status` ke HTTP.
export class EmployeeInputError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) { super(message); }
}

// Inisial = 3 huruf kapital (A-Z); kosong → null. Huruf kecil dinaikkan.
function normInisial(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().toUpperCase();
  if (!s) return null;
  if (!/^[A-Z]{3}$/.test(s)) throw new EmployeeInputError("inisial harus 3 huruf (A-Z)", 400);
  return s;
}

// Bentrok unique index employee_inisial_uniq → 409 dengan pesan yang bisa dibaca.
async function guardInisial<T>(inisial: string | null, run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (e) {
    if ((e as { code?: string }).code === "23505" && String((e as { constraint_name?: string }).constraint_name ?? "").includes("inisial"))
      throw new EmployeeInputError(`inisial ${inisial} sudah dipakai karyawan lain`, 409);
    throw e;
  }
}

// Validasi hod_key = salah satu key HoD kanonik (master_hod), atau null.
async function normHodKey(v: string | null | undefined): Promise<string | null> {
  return v && (await listHods()).some((h) => h.key === v) ? v : null;
}

// Daftar HoD kanonik (buat dropdown assign hod_key di UI).
export async function getHods() {
  return (await listHods()).map((h) => ({ key: h.key, name: h.name, role: h.role }));
}

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "emp";
}

export async function createEmployee(data: EmployeeWrite): Promise<{ id: string }> {
  const sql = db();
  const base = slugify(data.nama);
  let id = base, n = 1;
  const inisial = normInisial(data.inisial);
  while ((await sql`SELECT 1 FROM employee WHERE id = ${id}`).length) id = `${base}-${++n}`;
  await guardInisial(inisial, async () => sql`
    INSERT INTO employee (id, nama, dept, role, atasan_raw, lokasi, masa, panggilan, cabang, whatsapp, roster_pending, okr_objective, quote, hod_key, inisial)
    VALUES (${id}, ${data.nama}, ${data.dept ?? null}, ${data.role ?? null}, ${data.atasan_raw ?? null}, ${data.lokasi ?? null},
            ${data.masa ?? null}, ${data.panggilan ?? null}, ${data.cabang ?? null}, ${data.whatsapp ?? null},
            ${data.roster_pending ?? false}, ${data.okr_objective ?? null}, ${data.quote ?? null}, ${await normHodKey(data.hod_key)}, ${inisial})`);
  return { id };
}

export async function updateEmployee(id: string, data: EmployeeWrite): Promise<{ updated: boolean }> {
  const inisial = normInisial(data.inisial);
  const hodKey = await normHodKey(data.hod_key);
  const r = await guardInisial(inisial, async () => db()`
    UPDATE employee SET
      nama = ${data.nama}, dept = ${data.dept ?? null}, role = ${data.role ?? null}, atasan_raw = ${data.atasan_raw ?? null},
      lokasi = ${data.lokasi ?? null}, masa = ${data.masa ?? null}, panggilan = ${data.panggilan ?? null},
      cabang = ${data.cabang ?? null}, whatsapp = ${data.whatsapp ?? null}, roster_pending = ${data.roster_pending ?? false},
      okr_objective = ${data.okr_objective ?? null}, quote = ${data.quote ?? null}, hod_key = ${hodKey}, inisial = ${inisial}
    WHERE id = ${id}`);
  return { updated: r.count > 0 };
}

// Hapus karyawan — child (kpi/bsc/okr/pdca/raci/voice/tool/task + kpi_measurement)
// ikut terhapus via ON DELETE CASCADE.
export async function deleteEmployee(id: string): Promise<{ deleted: boolean }> {
  const r = await db()`DELETE FROM employee WHERE id = ${id}`;
  return { deleted: r.count > 0 };
}

// F118c — replace SEMUA sub-koleksi profil (transaksional). Koleksi tanpa dependen
// (tools/tasks/OKR-KR/BSC/PDCA/RACI/Voice) delete+reinsert. KPI id-aware (UPDATE yg
// ber-id, INSERT yg baru, DELETE yg dibuang) supaya kpi_measurement (F119b) yang
// ter-taut ke KPI lama TIDAK ikut ke-cascade-hapus.
export interface SpineDetail {
  tools: string[]; tasks: string[]; okr_kr: string[]; pain: string[]; idea: string[];
  bsc: { fin: string[]; cust: string[]; proc: string[]; learn: string[] };
  pdca: { plan: string | null; do: string | null; check: string | null; act: string | null } | null;
  kpi: { id?: string | null; name: string; target?: string | null; frequency?: string | null; perspective?: string | null; lower_better?: boolean }[];
  raci: { process: string; role_type: string; note?: string | null }[];
}

export async function replaceEmployeeDetail(id: string, d: SpineDetail): Promise<{ ok: boolean }> {
  const sql = db();
  if (!(await sql`SELECT 1 FROM employee WHERE id = ${id}`).length) return { ok: false };
  const clean = (a: string[]) => a.map((s) => s.trim()).filter(Boolean);
  await sql.begin(async (tx) => {
    // ── list sederhana: delete + reinsert ──
    await tx`DELETE FROM employee_tool WHERE employee_id = ${id}`;
    { const arr = clean(d.tools); for (let i = 0; i < arr.length; i++) await tx`INSERT INTO employee_tool (employee_id, tool, seq) VALUES (${id}, ${arr[i]}, ${i})`; }
    await tx`DELETE FROM employee_task WHERE employee_id = ${id}`;
    { const arr = clean(d.tasks); for (let i = 0; i < arr.length; i++) await tx`INSERT INTO employee_task (employee_id, task, seq) VALUES (${id}, ${arr[i]}, ${i})`; }
    await tx`DELETE FROM okr_key_result WHERE employee_id = ${id}`;
    { const arr = clean(d.okr_kr); for (let i = 0; i < arr.length; i++) await tx`INSERT INTO okr_key_result (employee_id, key_result, seq) VALUES (${id}, ${arr[i]}, ${i})`; }
    await tx`DELETE FROM bsc_objective WHERE employee_id = ${id}`;
    for (const p of ["fin", "cust", "proc", "learn"] as const) {
      const arr = clean(d.bsc?.[p] ?? []);
      for (let i = 0; i < arr.length; i++) await tx`INSERT INTO bsc_objective (employee_id, perspective, objective, seq) VALUES (${id}, ${p}, ${arr[i]}, ${i})`;
    }
    await tx`DELETE FROM voice_item WHERE employee_id = ${id}`;
    { const arr = clean(d.pain); for (let i = 0; i < arr.length; i++) await tx`INSERT INTO voice_item (employee_id, kind, content, seq) VALUES (${id}, 'pain', ${arr[i]}, ${i})`; }
    { const arr = clean(d.idea); for (let i = 0; i < arr.length; i++) await tx`INSERT INTO voice_item (employee_id, kind, content, seq) VALUES (${id}, 'idea', ${arr[i]}, ${i})`; }
    await tx`DELETE FROM pdca_cycle WHERE employee_id = ${id}`;
    const pd = d.pdca;
    if (pd && (pd.plan || pd.do || pd.check || pd.act)) {
      await tx`INSERT INTO pdca_cycle (employee_id, plan_step, do_step, check_step, act_step, seq) VALUES (${id}, ${pd.plan ?? null}, ${pd.do ?? null}, ${pd.check ?? null}, ${pd.act ?? null}, 0)`;
    }
    await tx`DELETE FROM raci_assignment WHERE employee_id = ${id}`;
    { let s = 0; for (const r of d.raci ?? []) { if (r.process?.trim() && r.role_type?.trim()) { await tx`INSERT INTO raci_assignment (employee_id, process, role_type, note, seq) VALUES (${id}, ${r.process.trim()}, ${r.role_type.trim()}, ${r.note?.trim() || null}, ${s++})`; } } }
    // ── KPI: id-aware (jaga kpi_measurement) ──
    const rows = (d.kpi ?? []).filter((k) => k.name?.trim());
    const keep = rows.filter((k) => k.id).map((k) => String(k.id));
    if (keep.length) await tx`DELETE FROM kpi WHERE employee_id = ${id} AND id::text <> ALL(${keep})`;
    else await tx`DELETE FROM kpi WHERE employee_id = ${id}`;
    for (let i = 0; i < rows.length; i++) {
      const k = rows[i];
      const persp = k.perspective && ["fin", "cust", "proc", "learn"].includes(k.perspective) ? k.perspective : null;
      if (k.id) {
        await tx`UPDATE kpi SET name = ${k.name.trim()}, target = ${k.target ?? null}, frequency = ${k.frequency ?? null}, perspective = ${persp}, lower_better = ${k.lower_better ?? false}, seq = ${i} WHERE id = ${Number(k.id)} AND employee_id = ${id}`;
      } else {
        await tx`INSERT INTO kpi (employee_id, name, target, frequency, perspective, lower_better, seq) VALUES (${id}, ${k.name.trim()}, ${k.target ?? null}, ${k.frequency ?? null}, ${persp}, ${k.lower_better ?? false}, ${i})`;
      }
    }
  });
  return { ok: true };
}

// F128 Voice of Employee (tab Kendala & Usulan) — agregat pain/idea lintas karyawan (+dept) untuk
// surface tema/keluhan org-wide. Read-only; sumber voice_item (spine F118).
export async function getVoiceAggregate() {
  const rows = await db()`
    SELECT v.kind, v.content, v.employee_id, e.nama, e.dept, d.label AS dept_label, d.color AS dept_color
    FROM voice_item v
    JOIN employee e ON e.id = v.employee_id
    LEFT JOIN department d ON d.key = e.dept
    ORDER BY d.label NULLS LAST, e.nama, v.kind, v.seq`;
  return {
    items: rows.map((r) => ({
      kind: String(r.kind), content: String(r.content), employee_id: String(r.employee_id), nama: String(r.nama),
      dept: r.dept ? String(r.dept) : null, dept_label: r.dept_label ? String(r.dept_label) : null, dept_color: r.dept_color ? String(r.dept_color) : null,
    })),
  };
}

// F121 — jalankan HoD resolver atas atasan_raw semua karyawan (read-only preview).
// status: resolved (1 HoD) · ambiguous (multi-HOD) · none (perlu review manual).
// Foundation utk populate hod_key + Org Chart reporting-line (ORG_OPTIMAL).
export async function getHodResolution() {
  const emps = await db()`
    SELECT e.id, e.nama, e.atasan_raw, e.hod_key, d.label AS dept_label
    FROM employee e LEFT JOIN department d ON d.key = e.dept
    ORDER BY d.label NULLS LAST, e.nama`;
  const hods = await listHods();
  const nameByKey = Object.fromEntries(hods.map((h) => [h.key, h.name]));
  const rows = emps.map((e) => {
    const raw = e.atasan_raw ? String(e.atasan_raw) : "";
    const keys = raw ? resolveHods(raw, hods) : [];
    const status = keys.length === 1 ? "resolved" : keys.length > 1 ? "ambiguous" : "none";
    return {
      id: String(e.id), nama: String(e.nama), dept_label: e.dept_label ? String(e.dept_label) : null,
      atasan_raw: raw, hod_keys: keys, hod_names: keys.map((k) => nameByKey[k] ?? k), status,
      hod_key: e.hod_key ? String(e.hod_key) : null,
    };
  });
  const summary = {
    total: rows.length,
    resolved: rows.filter((r) => r.status === "resolved").length,
    ambiguous: rows.filter((r) => r.status === "ambiguous").length,
    none: rows.filter((r) => r.status === "none").length,
  };
  return { rows, summary, hods: hods.map((h) => ({ key: h.key, name: h.name, role: h.role })) };
}

// F129 ORG_OPTIMAL — struktur reporting-line: karyawan dikelompokkan di bawah HoD
// hasil resolve atasan_raw (on-the-fly, tanpa persist hod_key). Multi-HOD → bucket
// "ambiguous"; tak ter-resolve → "unmapped". HoD = registry kanonik (mostly bukan
// bagian roster spine).
interface OrgReport { id: string; nama: string; role: string | null; dept_label: string | null }
export async function getOrgReporting() {
  const emps = await db()`
    SELECT e.id, e.nama, e.role, e.atasan_raw, d.label AS dept_label
    FROM employee e LEFT JOIN department d ON d.key = e.dept
    ORDER BY d.label NULLS LAST, e.nama`;
  const registry = await listHods();
  const nameByKey = Object.fromEntries(registry.map((h) => [h.key, h.name]));
  const byHod: Record<string, OrgReport[]> = Object.fromEntries(registry.map((h) => [h.key, [] as OrgReport[]]));
  const ambiguous: (OrgReport & { hod_names: string[] })[] = [];
  const unmapped: (OrgReport & { atasan_raw: string })[] = [];
  for (const e of emps) {
    const base: OrgReport = { id: String(e.id), nama: String(e.nama), role: e.role ? String(e.role) : null, dept_label: e.dept_label ? String(e.dept_label) : null };
    const raw = e.atasan_raw ? String(e.atasan_raw) : "";
    const keys = raw ? resolveHods(raw, registry) : [];
    if (keys.length === 1) byHod[keys[0]].push(base);
    else if (keys.length > 1) ambiguous.push({ ...base, hod_names: keys.map((k) => nameByKey[k] ?? k) });
    else unmapped.push({ ...base, atasan_raw: raw });
  }
  const hods = registry.map((h) => ({ key: h.key, name: h.name, role: h.role, reports: byHod[h.key] }));
  const mapped = hods.reduce((s, h) => s + h.reports.length, 0);
  return { hods, ambiguous, unmapped, counts: { total: emps.length, mapped, ambiguous: ambiguous.length, unmapped: unmapped.length } };
}

// ── F157b — OKR & KPI lintas orang (tab Karyawan 360) ──────────────────────
// Dua silsilah SENGAJA bersanding tanpa dijumlahkan:
//   · OKR divisi  = 6 form PIC (migrasi 168), grain DIVISI, deklaratif.
//   · OKR/KPI personal = wawancara karyawan (F118), grain ORANG.
// Menjumlahkan keduanya menghitung pekerjaan yang sama dua kali.
//
// `divisi_okr` + `divisi_okr_kr` terisi sejak migrasi 168 tapi belum pernah
// dibaca satu baris kode pun; ini pembaca pertamanya.
//
// LEFT JOIN dari `divisi`, bukan dari `divisi_okr`: divisi yang OKR-nya belum
// diisi harus tetap muncul sebagai baris kosong. Begitu juga Business IVD &
// Medical yang tidak punya baris `divisi_department` sama sekali — ia punya OKR
// divisi tapi nol karyawan tertaut, dan itu temuan yang harus kelihatan.
export interface OkrObjective { id: string; objective: string; perspective: Perspective | null; key_results: string[] }
export interface OkrDivisi { key: string; label: string; pic_nama: string | null; hod_nama: string | null; objectives: OkrObjective[] }

export async function getOkrOverview() {
  const sql = db();
  const [divRows, persRows] = await Promise.all([
    sql`
      SELECT d.key, d.label, d.pic_nama, d.hod_nama,
             o.id AS okr_id, o.objective, o.perspective,
             k.key_result
      FROM divisi d
      LEFT JOIN divisi_okr o ON o.divisi_key = d.key
      LEFT JOIN divisi_okr_kr k ON k.okr_id = o.id
      ORDER BY d.seq, o.seq, k.seq`,
    sql`
      SELECT e.id, e.nama, e.panggilan, e.role, e.dept, dp.label AS dept_label,
             dd.divisi_key, dv.label AS divisi_label, e.okr_objective,
             COALESCE(json_agg(kr.key_result ORDER BY kr.seq) FILTER (WHERE kr.key_result IS NOT NULL), '[]') AS key_results
      FROM employee e
      LEFT JOIN department dp ON dp.key = e.dept
      LEFT JOIN divisi_department dd ON dd.dept = e.dept
      LEFT JOIN divisi dv ON dv.key = dd.divisi_key
      LEFT JOIN okr_key_result kr ON kr.employee_id = e.id
      GROUP BY e.id, e.nama, e.panggilan, e.role, e.dept, dp.label, dd.divisi_key, dv.label, dv.seq
      ORDER BY dv.seq NULLS LAST, e.nama`,
  ]);

  const divisi: OkrDivisi[] = [];
  const byKey = new Map<string, OkrDivisi>();
  const byObj = new Map<string, OkrObjective>();
  for (const r of divRows) {
    const key = String(r.key);
    let d = byKey.get(key);
    if (!d) {
      d = {
        key, label: String(r.label),
        pic_nama: r.pic_nama ? String(r.pic_nama) : null,
        hod_nama: r.hod_nama ? String(r.hod_nama) : null,
        objectives: [],
      };
      byKey.set(key, d);
      divisi.push(d);
    }
    if (r.okr_id == null) continue;
    const oid = String(r.okr_id);
    let o = byObj.get(oid);
    if (!o) {
      // perspective NULL dibiarkan NULL — jangan di-default ke "proc" diam-diam.
      o = { id: oid, objective: String(r.objective), perspective: r.perspective ? (String(r.perspective) as Perspective) : null, key_results: [] };
      byObj.set(oid, o);
      d.objectives.push(o);
    }
    if (r.key_result != null) o.key_results.push(String(r.key_result));
  }

  const personal = persRows.map((r) => ({
    employee_id: String(r.id), nama: String(r.nama),
    panggilan: r.panggilan ? String(r.panggilan) : null,
    role: r.role ? String(r.role) : null,
    dept: r.dept ? String(r.dept) : null,
    dept_label: r.dept_label ? String(r.dept_label) : null,
    divisi_key: r.divisi_key ? String(r.divisi_key) : null,
    divisi_label: r.divisi_label ? String(r.divisi_label) : null,
    objective: r.okr_objective ? String(r.okr_objective) : null,
    key_results: (r.key_results ?? []) as string[],
  }));

  return {
    divisi,
    personal,
    counts: {
      divisi: divisi.length,
      objective: divisi.reduce((s, d) => s + d.objectives.length, 0),
      key_result: divisi.reduce((s, d) => s + d.objectives.reduce((t, o) => t + o.key_results.length, 0), 0),
      orang: personal.length,
      key_result_personal: personal.reduce((s, p) => s + p.key_results.length, 0),
    },
  };
}

// Katalog KPI lintas orang. Tanpa limit: 194 baris, dan memotongnya diam-diam
// akan membuat kartu hitungan di atas tabel berbohong (pola yang sudah pernah
// kena di /visits & /purchase-orders). Bentuk {count,total_rows,rows} dipakai
// supaya konsisten dengan tabel server-mode lain.
//
// `tanpa_angka` = persentase tercatat tapi kolom `actual` kosong. Ini BUKAN
// tuduhan "data palsu" — jalur simpan normal memang boleh mengosongkan `actual`.
// Penandanya ada karena 18 baris kpi_measurement di prod adalah seed 10 Juli
// 2026, semuanya 100% tanpa angka pendukung; tanpa penanda, katalog terbaca
// "semua tercapai" padahal belum ada yang diukur.
export async function getKpiCatalog(period: string) {
  const rows = await db()`
    SELECT k.id::text AS id, k.employee_id, e.nama, e.panggilan, e.role,
           e.dept, dp.label AS dept_label, dp.color AS dept_color,
           dd.divisi_key, dv.label AS divisi_label,
           k.name, k.target, k.frequency, k.perspective, k.lower_better,
           m.achievement_pct::float8 AS achievement_pct, m.actual
    FROM kpi k
    JOIN employee e ON e.id = k.employee_id
    LEFT JOIN department dp ON dp.key = e.dept
    LEFT JOIN divisi_department dd ON dd.dept = e.dept
    LEFT JOIN divisi dv ON dv.key = dd.divisi_key
    LEFT JOIN kpi_measurement m ON m.kpi_id = k.id AND m.period = ${period}
    ORDER BY dv.seq NULLS LAST, e.nama, k.seq`;
  const out = rows.map((r) => ({
    id: String(r.id), employee_id: String(r.employee_id), nama: String(r.nama),
    panggilan: r.panggilan ? String(r.panggilan) : null,
    role: r.role ? String(r.role) : null,
    dept: r.dept ? String(r.dept) : null,
    dept_label: r.dept_label ? String(r.dept_label) : null,
    dept_color: r.dept_color ? String(r.dept_color) : null,
    divisi_key: r.divisi_key ? String(r.divisi_key) : null,
    divisi_label: r.divisi_label ? String(r.divisi_label) : null,
    name: String(r.name),
    target: r.target ? String(r.target) : null,
    frequency: r.frequency ? String(r.frequency) : null,
    perspective: r.perspective ? (String(r.perspective) as Perspective) : null,
    lower_better: r.lower_better === true,
    achievement_pct: r.achievement_pct == null ? null : Number(r.achievement_pct),
    actual: r.actual ? String(r.actual) : null,
    tanpa_angka: r.achievement_pct != null && !r.actual,
  }));
  return { period, count: out.length, total_rows: out.length, rows: out };
}

// F121 — persist hasil resolver ke employee.hod_key (full-sync idempotent).
// resolved (1 HoD) → set key; ambiguous/none → NULL (perlu review manual).
// Aman diulang; hod_key jadi bisa dipakai fitur HoD-aware lain.
export async function populateHodKey(): Promise<{ total: number; set: number; cleared: number }> {
  const sql = db();
  const emps = await sql`SELECT id, atasan_raw FROM employee`;
  const hods = await listHods();
  // Daftar kosong (tabel belum termigrasi / semua nonaktif) akan meng-NULL-kan
  // SEMUA hod_key — lebih baik gagal keras daripada menghapus diam-diam.
  if (hods.length === 0) throw new Error("master_hod kosong — populate hod_key dibatalkan");
  let set = 0, cleared = 0;
  for (const e of emps) {
    const raw = e.atasan_raw ? String(e.atasan_raw) : "";
    const keys = raw ? resolveHods(raw, hods) : [];
    const val = keys.length === 1 ? keys[0] : null;
    await sql`UPDATE employee SET hod_key = ${val} WHERE id = ${String(e.id)}`;
    if (val) set++; else cleared++;
  }
  return { total: emps.length, set, cleared };
}

// ── Aktifkan ke roster bot ──────────────────────────────────────────────────
// Bot WA (#PLAN/#REPORT, plan/report visit, dst.) HANYA mengenali pengirim yang
// ada di `master_user`. Karyawan baru biasanya dicatat HR di `employee`
// (roster_pending) saja, lalu pesannya diam-diam diabaikan sebagai
// `unknown-sender` (tiga karyawan baru, Des 2026). Tombol "Aktifkan ke
// roster" di /karyawan memanggil ini: buat baris master_user dan tautkan.

// Nilai `master_user.role` yang dipakai sistem (alur inbound bercabang per role:
// AM = plan/report visit, Teknisi = format per alat, lainnya = tasklist).
export const ROSTER_ROLES = [
  "AM", "Admin", "Accounting", "Finance", "GA", "HOD", "HRD", "Logistik",
  "Operasional", "Purchasing", "Supply Chain", "Teknisi", "Direktur",
] as const;

export interface RosterActivateInput {
  role?: string | null; panggilan?: string | null; wa_number?: string | null;
  posisi?: string | null; wajib_plan_report?: boolean;
}
export interface RosterRow {
  nama: string; panggilan: string; wa_number: string | null; role: string;
  posisi: string | null; cabang: string | null; wajib_plan_report: boolean;
}

// Gabungkan input form dengan data employee, lalu validasi. Murni (tanpa DB).
export function buildRosterRow(
  emp: { nama: string; panggilan: string | null; whatsapp: string | null; role: string | null; cabang: string | null },
  input: RosterActivateInput,
): RosterRow {
  const panggilan = (input.panggilan ?? emp.panggilan ?? "").trim();
  // Panggilan = kunci pengenal di grup (sender_jid grup tak membawa nomor), jadi wajib.
  if (!panggilan) throw new EmployeeInputError("panggilan wajib — isi nama yang ditulis setelah #plan", 400);
  if (panggilan.length > 50) throw new EmployeeInputError("panggilan maksimal 50 karakter", 400);
  if (!/[a-z]/i.test(panggilan)) throw new EmployeeInputError("panggilan harus mengandung huruf", 400);

  const role = (input.role ?? "").trim();
  if (!(ROSTER_ROLES as readonly string[]).includes(role))
    throw new EmployeeInputError(`role bot wajib salah satu: ${ROSTER_ROLES.join(", ")}`, 400);

  const waRaw = (input.wa_number ?? emp.whatsapp ?? "").trim();
  const wa = waRaw ? normalizeWa(waRaw) : "";
  if (wa && !/^62\d{8,13}$/.test(wa)) throw new EmployeeInputError(`nomor WA tidak valid: ${waRaw}`, 400);

  const posisi = (input.posisi ?? emp.role ?? "").trim().slice(0, 100) || null;
  return {
    nama: emp.nama.trim().slice(0, 200), panggilan, wa_number: wa || null, role, posisi,
    cabang: emp.cabang?.trim().slice(0, 50) || null, wajib_plan_report: input.wajib_plan_report ?? true,
  };
}

export async function activateRoster(
  id: string, input: RosterActivateInput,
): Promise<{ am_id: string; linked: boolean; aktif: boolean }> {
  return db().begin(async (tx) => {
    const [e] = await tx`SELECT id, nama, panggilan, whatsapp, role, cabang, am_id FROM employee WHERE id = ${id} FOR UPDATE`;
    if (!e) throw new EmployeeInputError("karyawan tak ditemukan", 404);
    if (e.am_id && (await tx`SELECT 1 FROM master_user WHERE am_id = ${String(e.am_id)}`).length)
      throw new EmployeeInputError(`sudah ada di roster (am_id ${e.am_id})`, 409);

    const row = buildRosterRow(
      { nama: String(e.nama), panggilan: e.panggilan ? String(e.panggilan) : null, whatsapp: e.whatsapp ? String(e.whatsapp) : null, role: e.role ? String(e.role) : null, cabang: e.cabang ? String(e.cabang) : null },
      input,
    );

    // Serialisasi pembuat am_id baru (MAX+1) dan cek bentrok.
    await tx`SELECT pg_advisory_xact_lock(hashtext('master_user_am_id'))`;

    // Nomor WA sudah terdaftar → orang yang sama yang dulu ditambah lewat /users:
    // tautkan saja, jangan bikin duplikat.
    if (row.wa_number) {
      const [ex] = await tx`
        SELECT am_id, aktif FROM master_user
        WHERE regexp_replace(COALESCE(wa_number,''), '[^0-9]', '', 'g') = ${row.wa_number} LIMIT 1`;
      if (ex) {
        await tx`UPDATE employee SET am_id = ${String(ex.am_id)}, roster_pending = false WHERE id = ${id}`;
        return { am_id: String(ex.am_id), linked: true, aktif: ex.aktif === true };
      }
    }

    // Panggilan kembar di user aktif bikin resolver nama tampilan ambigu.
    const [clash] = await tx`
      SELECT am_id, nama FROM master_user WHERE aktif AND lower(panggilan) = lower(${row.panggilan}) LIMIT 1`;
    if (clash) throw new EmployeeInputError(`panggilan "${row.panggilan}" sudah dipakai ${clash.nama} (am_id ${clash.am_id}) — pakai panggilan lain`, 409);

    const [{ next }] = await tx`
      SELECT (COALESCE(MAX(am_id::int), 0) + 1)::text AS next FROM master_user WHERE am_id ~ '^[0-9]+$'`;
    const amId = String(next);
    await tx`
      INSERT INTO master_user (am_id, nama, panggilan, wa_number, role, posisi, cabang, aktif, wajib_plan_report)
      VALUES (${amId}, ${row.nama}, ${row.panggilan}, ${row.wa_number}, ${row.role}, ${row.posisi}, ${row.cabang}, true, ${row.wajib_plan_report})`;
    await tx`
      UPDATE employee SET am_id = ${amId}, roster_pending = false,
        panggilan = COALESCE(NULLIF(panggilan, ''), ${row.panggilan}),
        whatsapp = COALESCE(NULLIF(whatsapp, ''), ${row.wa_number})
      WHERE id = ${id}`;
    return { am_id: amId, linked: false, aktif: true };
  });
}
