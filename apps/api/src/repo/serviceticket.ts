import { db } from "../db.js";
import { sendViaWaGateway } from "../wasend.js";
import { listWaGroups } from "./wagroup.js";

// postgres.js parse kolom timestamptz jadi objek Date — String(dateObj) hasilnya
// verbose ("Wed Aug 05 2026 …"), bukan ISO. new Date(x).toISOString() aman
// dipanggil baik x sudah Date maupun masih string dari driver.
const toIsoTs = (x: unknown): string => new Date(x as string | Date).toISOString();

// F26 — Service Ticket (AFTERSALES). Sejak 9 Des 2026 (issue #2566) tiket dibuat
// & ditugaskan MANUAL: tanpa triage LLM dan tanpa auto-assign. Sumbernya pesan
// WA grup customer + grup tambahan (kotak masuk, lihat listPesanMasuk) atau form
// web. Severity dipilih admin; ETA tetap dihitung dari severity. service_ticket TIDAK FK ke installation_unit (F22) — lihat
// 135_service_ticket_triage.sql.
//
// Roster teknisi: SEBELUMNYA `teknisi_roster` sendiri (read-only dari app,
// cuma diisi via seed/SQL manual). Migrasi 168 (keputusan Direktur
// 2026-09-07) konsolidasi ke `teknisi_capacity` (F8, repo/readinessboard.ts).
// Migrasi 246 (keputusan user 25 Okt 2026): identitas teknisi_capacity ikut
// master_user role Teknisi dan wilayah ikut `teknisi_wilayah` F154 — satu
// pemetaan wilayah untuk kunjungan rutin DAN tiket servis.
// `teknisi_roster` dibiarkan ada (superseded, tak dipakai lagi) utk histori.

export interface Teknisi {
  id: string;
  nama: string;
  wa_number: string | null;
  wilayah: string[];
  aktif: boolean;
  created_at: string;
}

function mapTeknisi(r: Record<string, unknown>): Teknisi {
  return {
    id: String(r.id),
    nama: String(r.nama),
    wa_number: r.wa_number ? String(r.wa_number) : null,
    wilayah: Array.isArray(r.wilayah) ? (r.wilayah as string[]) : [],
    aktif: Boolean(r.aktif),
    created_at: String(r.created_at),
  };
}

export async function listTeknisi(aktifOnly = false): Promise<Teknisi[]> {
  const sql = db();
  const rows = await sql`
    SELECT tc.id, tc.nama, tc.wa_number, tc.aktif, tc.created_at,
      COALESCE((SELECT array_agg(tw.wilayah ORDER BY tw.wilayah) FROM teknisi_wilayah tw
                WHERE tw.teknisi_id = tc.am_id), '{}') AS wilayah
    FROM teknisi_capacity tc
    WHERE ${aktifOnly ? sql`tc.aktif = TRUE` : sql`(tc.am_id IS NOT NULL OR tc.aktif)`} ORDER BY tc.nama
  `;
  return rows.map(mapTeknisi);
}

// Wilayah tiket = kunci teknisi_wilayah (F154): upper(btrim(area_customer))
// kalau tiket tertaut customer, kalau tidak pakai isian form yang dinormalkan.
export async function wilayahTiket(customerId: number | null, area: string | null): Promise<string | null> {
  const sql = db();
  if (customerId) {
    const [r] = await sql`SELECT NULLIF(upper(btrim(area_customer(${customerId}::bigint))), '') AS w`;
    if (r?.w) return String(r.w);
  }
  const w = String(area ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  return w || null;
}

// ETA per severity, jam configurable via env TICKET_ETA_HOURS_<SEVERITY> tanpa ubah kode.
function etaHours(severity: string): number {
  const envKey = `TICKET_ETA_HOURS_${severity.toUpperCase()}`;
  const defaults: Record<string, number> = { kritis: 2, tinggi: 4, sedang: 24, rendah: 72 };
  const override = process.env[envKey];
  return override ? Number(override) : (defaults[severity] ?? 24);
}

const SEVERITY_LABEL: Record<string, string> = {
  kritis: "🔴 KRITIS", tinggi: "🟠 Tinggi", sedang: "🟡 Sedang", rendah: "🟢 Rendah",
};

function formatEta(etaAt: Date): string {
  return etaAt.toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) + " WIB";
}

export interface CreateTicketInput {
  complaint_text: string;
  // Kalau diisi (form web memilih dari katalog), id ini divalidasi ke
  // accurate_customer dan `customer_name` di-DERIVE dari mirror — nama
  // kiriman klien diabaikan. SENGAJA opsional: tiket dari WA sering tak punya
  // kecocokan customer sama sekali, dan itu bukan bug (lihat migrasi 163).
  customer_id?: number | string | null;
  customer_name?: string | null;
  area?: string | null; // override manual (form) — kalau kosong, ikut wilayah customer
  severity?: string | null; // dipilih admin; kosong = sedang
  teknisi_id?: string | null; // opsional: langsung ditugaskan saat dibuat
  by?: string | null;
  source?: "manual" | "wa";
  group_jid?: string | null;
  wa_message_id?: string | null;
}

export interface TicketRow {
  id: string;
  source: string;
  customer_id: string | null;
  customer_name: string | null;
  group_jid: string | null;
  wa_message_id: string | null;
  complaint_text: string;
  area: string | null;
  severity: string;
  eta_at: string | null;
  assigned_teknisi_id: string | null;
  assigned_teknisi_name: string | null;
  needs_review: boolean;
  model_used: string | null;
  status: string;
  resolved_at: string | null;
  resolved_note: string | null;
  created_at: string;
  updated_at: string;
}

function mapTicket(r: Record<string, unknown>): TicketRow {
  return {
    id: String(r.id),
    source: String(r.source),
    customer_id: r.customer_id != null ? String(r.customer_id) : null,
    customer_name: r.customer_name ? String(r.customer_name) : null,
    group_jid: r.group_jid ? String(r.group_jid) : null,
    wa_message_id: r.wa_message_id ? String(r.wa_message_id) : null,
    complaint_text: String(r.complaint_text),
    area: r.area ? String(r.area) : null,
    severity: String(r.severity),
    eta_at: r.eta_at ? toIsoTs(r.eta_at) : null,
    assigned_teknisi_id: r.assigned_teknisi_id ? String(r.assigned_teknisi_id) : null,
    assigned_teknisi_name: r.assigned_teknisi_name ? String(r.assigned_teknisi_name) : null,
    needs_review: Boolean(r.needs_review),
    model_used: r.model_used ? String(r.model_used) : null,
    status: String(r.status),
    resolved_at: r.resolved_at ? toIsoTs(r.resolved_at) : null,
    resolved_note: r.resolved_note ? String(r.resolved_note) : null,
    created_at: toIsoTs(r.created_at),
    updated_at: toIsoTs(r.updated_at),
  };
}

export async function createTicket(input: CreateTicketInput): Promise<TicketRow> {
  const sql = db();

  // Idempotensi jalur WA: pesan yang sudah pernah bikin ticket → return existing.
  if (input.wa_message_id) {
    const existing = await sql`SELECT * FROM service_ticket WHERE wa_message_id = ${input.wa_message_id}`;
    if (existing.length) return mapTicket(existing[0]);
  }

  // 0. Resolusi customer (kalau dipilih dari katalog). Divalidasi SEBELUM
  // insert, pola sama installation.ts & repo/sph.ts; namanya diambil dari
  // hasil lookup, bukan dipercaya dari klien. NULLIF(name,'') karena kolom
  // mirror bisa empty-string (bukan NULL). Id tak sah → tolak, jangan
  // diam-diam simpan tiket tanpa tautan seolah user tak memilih apa pun.
  const rawCid = String(input.customer_id ?? "").trim();
  let customerId: number | null = null;
  let customerName = input.customer_name ?? null;
  if (rawCid) {
    if (!/^\d+$/.test(rawCid)) throw new Error(`customer_id "${rawCid}" bukan id Accurate yang sah`);
    const [cust] = await sql<{ id: string; nama: string }[]>`
      SELECT id::text AS id, COALESCE(NULLIF(name, ''), no, '') AS nama
      FROM accurate_customer WHERE id = ${Number(rawCid)}
    `;
    if (!cust) throw new Error(`customer #${rawCid} tak ada di katalog Accurate`);
    customerId = Number(cust.id);
    customerName = String(cust.nama).trim() || null;
  }

  const severity = isSeverity(input.severity) ? input.severity : "sedang";
  const area = await wilayahTiket(customerId, input.area ?? null);
  const etaAt = new Date(Date.now() + etaHours(severity) * 3600 * 1000);

  // needs_review = belum ada teknisi; dilepas oleh assignTicketManual.
  const rows = await sql`
    INSERT INTO service_ticket
      (source, customer_id, customer_name, group_jid, wa_message_id, complaint_text, area, severity,
       eta_at, needs_review, model_used)
    VALUES (
      ${input.source ?? "manual"}, ${customerId}, ${customerName}, ${input.group_jid ?? null},
      ${input.wa_message_id ?? null}, ${input.complaint_text}, ${area}, ${severity},
      ${etaAt}, true, 'manual'
    )
    RETURNING *
  `;
  const ticket = mapTicket(rows[0]);
  if (input.teknisi_id) {
    const r = await assignTicketManual(ticket.id, input.teknisi_id, input.by ?? null);
    if (r.ok) return r.ticket;
    throw new Error(`tiket tersimpan, tapi penugasan gagal: ${r.error}`);
  }
  return ticket;
}

export const SEVERITIES = ["rendah", "sedang", "tinggi", "kritis"] as const;
const isSeverity = (v: unknown): v is (typeof SEVERITIES)[number] =>
  typeof v === "string" && (SEVERITIES as readonly string[]).includes(v);

// ── Kotak masuk: pesan WA grup customer + grup tambahan yang belum jadi tiket ──

export interface GrupSumber {
  group_jid: string;
  group_name: string;
  /** customer = otomatis dari kategori grup; tambahan = dipilih di menu ini. */
  asal: "customer" | "tambahan";
}

export async function listGrupSumber(): Promise<{ sumber: GrupSumber[]; kandidat: { group_jid: string; group_name: string }[] }> {
  const sql = db();
  const [grup, tambahan] = await Promise.all([
    listWaGroups(),
    sql<{ group_jid: string }[]>`SELECT group_jid FROM service_ticket_grup_tambahan`,
  ]);
  const setTambahan = new Set(tambahan.map((t) => t.group_jid));
  const nyata = grup.filter((g) => !g.pending && g.group_jid);
  const sumber: GrupSumber[] = [];
  for (const g of nyata) {
    if (g.category === "customer") sumber.push({ group_jid: g.group_jid, group_name: g.group_name, asal: "customer" });
    else if (setTambahan.has(g.group_jid)) sumber.push({ group_jid: g.group_jid, group_name: g.group_name, asal: "tambahan" });
  }
  // JID tambahan yang belum pernah terlihat bot tetap ditampilkan (nama = JID).
  for (const jid of setTambahan) {
    if (!sumber.some((x) => x.group_jid === jid)) sumber.push({ group_jid: jid, group_name: jid, asal: "tambahan" });
  }
  const kandidat = nyata
    .filter((g) => g.category !== "customer" && !setTambahan.has(g.group_jid))
    .map((g) => ({ group_jid: g.group_jid, group_name: g.group_name }));
  return { sumber, kandidat };
}

export async function tambahGrupSumber(groupJid: string, by: string | null): Promise<{ ok: boolean; error?: string }> {
  const jid = String(groupJid ?? "").trim();
  if (!/^[0-9-]+@g\.us$/.test(jid)) return { ok: false, error: "group_jid tidak valid" };
  await db()`INSERT INTO service_ticket_grup_tambahan (group_jid, added_by) VALUES (${jid}, ${by}) ON CONFLICT DO NOTHING`;
  return { ok: true };
}

export async function hapusGrupSumber(groupJid: string): Promise<{ ok: boolean }> {
  await db()`DELETE FROM service_ticket_grup_tambahan WHERE group_jid = ${groupJid}`;
  return { ok: true };
}

export interface PesanMasuk {
  wa_message_id: string;
  group_jid: string;
  group_name: string;
  asal: "customer" | "tambahan";
  sender_name: string | null;
  body: string | null;
  message_type: string | null;
  ada_media: boolean;
  received_at: string;
}

// Pesan N hari terakhir dari grup sumber yang belum jadi tiket & belum diabaikan.
export async function listPesanMasuk(hari = 14): Promise<{ grup: GrupSumber[]; pesan: PesanMasuk[] }> {
  const sql = db();
  const { sumber } = await listGrupSumber();
  if (sumber.length === 0) return { grup: sumber, pesan: [] };
  const byJid = new Map(sumber.map((g) => [g.group_jid, g]));
  const rows = await sql`
    SELECT m.message_id, m.group_jid, m.sender_name, m.body, m.message_type,
           (m.media_path IS NOT NULL) AS ada_media, m.received_at
    FROM wa_message m
    WHERE m.group_jid = ANY(${sumber.map((g) => g.group_jid)}::text[])
      AND m.message_id IS NOT NULL
      AND m.received_at > now() - make_interval(days => ${Math.max(1, Math.min(hari, 90))})
      AND (btrim(COALESCE(m.body, '')) <> '' OR m.media_path IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM service_ticket t WHERE t.wa_message_id = m.message_id)
      AND NOT EXISTS (SELECT 1 FROM service_ticket_pesan_abaikan a WHERE a.wa_message_id = m.message_id)
    ORDER BY m.received_at DESC
    LIMIT 500
  `;
  const pesan = rows.map((r) => {
    const g = byJid.get(String(r.group_jid))!;
    return {
      wa_message_id: String(r.message_id),
      group_jid: String(r.group_jid),
      group_name: g.group_name,
      asal: g.asal,
      sender_name: r.sender_name ? String(r.sender_name) : null,
      body: r.body ? String(r.body) : null,
      message_type: r.message_type ? String(r.message_type) : null,
      ada_media: Boolean(r.ada_media),
      received_at: toIsoTs(r.received_at),
    };
  });
  return { grup: sumber, pesan };
}

export async function abaikanPesan(waMessageId: string, by: string | null): Promise<{ ok: boolean }> {
  await db()`INSERT INTO service_ticket_pesan_abaikan (wa_message_id, by_user) VALUES (${waMessageId}, ${by}) ON CONFLICT DO NOTHING`;
  return { ok: true };
}

// Jadikan tiket dari pesan kotak masuk. Pesan harus dari grup sumber; teks
// komplain boleh disunting admin (default = isi pesan).
export async function ticketDariPesan(input: {
  wa_message_id: string;
  complaint_text?: string | null;
  customer_id?: number | string | null;
  severity?: string | null;
  teknisi_id?: string | null;
  by?: string | null;
}): Promise<TicketRow> {
  const sql = db();
  const [m] = await sql`
    SELECT message_id, group_jid, sender_name, body FROM wa_message
    WHERE message_id = ${input.wa_message_id} ORDER BY received_at DESC LIMIT 1
  `;
  if (!m) throw new Error("pesan WA tidak ditemukan");
  const { sumber } = await listGrupSumber();
  const grup = sumber.find((g) => g.group_jid === m.group_jid);
  if (!grup) throw new Error("pesan bukan dari grup sumber Service Ticket");
  const teks = String(input.complaint_text ?? "").trim() || String(m.body ?? "").trim();
  if (!teks) throw new Error("teks komplain wajib diisi (pesan ini tanpa teks)");
  return createTicket({
    source: "wa",
    complaint_text: teks,
    customer_id: input.customer_id ?? null,
    // Tanpa customer terpilih, nama = nama grup (pengirim bisa staf/sales, bukan customer).
    customer_name: grup.group_name,
    group_jid: String(m.group_jid),
    wa_message_id: String(m.message_id),
    severity: input.severity,
    teknisi_id: input.teknisi_id,
    by: input.by,
  });
}

export async function listTickets(status?: string): Promise<TicketRow[]> {
  const sql = db();
  const rows = await sql`
    SELECT * FROM service_ticket WHERE ${status ? sql`status = ${status}` : sql`true`} ORDER BY created_at DESC
  `;
  return rows.map(mapTicket);
}

export async function getTicketById(id: string): Promise<TicketRow | null> {
  const sql = db();
  const rows = await sql`SELECT * FROM service_ticket WHERE id = ${id}`;
  return rows.length ? mapTicket(rows[0]) : null;
}

export async function resolveTicket(id: string, note?: string): Promise<{ ok: boolean; error?: string }> {
  const sql = db();
  const rows = await sql`
    UPDATE service_ticket
    SET status = 'resolved', resolved_at = now(), resolved_note = ${note ?? null}, updated_at = now()
    WHERE id = ${id} AND status = 'open'
    RETURNING id
  `;
  if (rows.length === 0) {
    const exists = await sql`SELECT status FROM service_ticket WHERE id = ${id}`;
    if (exists.length === 0) return { ok: false, error: "ticket tidak ditemukan" };
    return { ok: false, error: "ticket sudah resolved" };
  }
  return { ok: true };
}

// Penugasan MANUAL oleh HoD/admin Aftersales (keputusan user 13 Okt 2026, uji
// E7): tiket "perlu review" (AI ragu / wilayah tak cocok / belum ada teknisi)
// dulu tak punya aksi lanjutan selain resolve. Juga dipakai mengganti teknisi.
// Hanya tiket open & teknisi roster aktif; flag review dilepas; teknisi baru
// dikirimi WA ringkasan tiket (patuh WA_DRY_RUN/allowlist lewat wasend).
export async function assignTicketManual(
  id: string,
  teknisiId: string,
  by?: string | null,
): Promise<{ ok: true; ticket: TicketRow } | { ok: false; error: string }> {
  const sql = db();
  if (!/^[0-9a-f-]{36}$/i.test(teknisiId)) return { ok: false, error: "teknisi_id tidak valid" };
  const [tk] = await sql`SELECT id, nama, wa_number, aktif FROM teknisi_capacity WHERE id = ${teknisiId}`;
  if (!tk) return { ok: false, error: "teknisi tidak ditemukan di roster" };
  if (!tk.aktif) return { ok: false, error: "teknisi nonaktif — pilih teknisi aktif" };
  const rows = await sql`
    UPDATE service_ticket
    SET assigned_teknisi_id = ${tk.id}, assigned_teknisi_name = ${tk.nama}, needs_review = false, updated_at = now()
    WHERE id = ${id} AND status = 'open'
    RETURNING *
  `;
  if (rows.length === 0) {
    const ada = await sql`SELECT status FROM service_ticket WHERE id = ${id}`;
    return { ok: false, error: ada.length === 0 ? "ticket tidak ditemukan" : "ticket sudah resolved" };
  }
  const ticket = mapTicket(rows[0]);
  if (tk.wa_number) {
    const msg = [
      `${SEVERITY_LABEL[ticket.severity] ?? ticket.severity} — Tiket servis ditugaskan ke Anda${by ? ` oleh ${by}` : ""}`,
      ticket.customer_name ? `Customer: ${ticket.customer_name}` : null,
      `Komplain: ${ticket.complaint_text}`,
      ticket.eta_at ? `ETA respon: ${formatEta(new Date(ticket.eta_at))}` : null,
    ].filter(Boolean).join("\n");
    await sendViaWaGateway(String(tk.wa_number), msg);
  }
  return { ok: true, ticket };
}
