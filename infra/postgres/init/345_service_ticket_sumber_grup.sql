-- 345 — Service Ticket: sumber = pesan WA grup customer + grup tambahan, tiket dibuat MANUAL.
--
-- Keputusan user 9 Des 2026 (issue #2566): tiket tidak lagi lahir otomatis dari
-- satu grup komplain (F26_COMPLAINT_GROUP_JID + triage/auto-assign LLM). Pesan
-- dari grup berkategori `customer` (wa_group_category / pra-daftar awalan) dan
-- dari grup tambahan di tabel ini tampil di tab "Pesan masuk"; admin Aftersales
-- yang memilih pesan mana yang jadi tiket, lalu assign teknisi & menyelesaikan
-- secara manual.
--
-- Idempoten. Tanpa BEGIN/COMMIT sendiri — runner (scripts/db/migrate.sh) yang
-- mengatur transaksi.

-- Grup non-customer yang ikut jadi sumber (mis. grup support internal tempat
-- customer/sales meneruskan keluhan). Diatur dari menu Service Ticket.
CREATE TABLE IF NOT EXISTS service_ticket_grup_tambahan (
  group_jid  varchar(120) PRIMARY KEY,
  added_by   text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- GROUP MAINTENANCE SUPPORT (JID sudah tercatat di seed 160, kategori internal).
INSERT INTO service_ticket_grup_tambahan (group_jid, added_by)
VALUES ('6281949637972-1523701186@g.us', 'migrasi-345')
ON CONFLICT (group_jid) DO NOTHING;

-- Pesan yang ditandai "bukan komplain" supaya tak muncul lagi di kotak masuk.
CREATE TABLE IF NOT EXISTS service_ticket_pesan_abaikan (
  wa_message_id text PRIMARY KEY,
  by_user       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE service_ticket_grup_tambahan IS
  'F26 — grup WA non-customer yang ikut jadi sumber kotak masuk Service Ticket (grup kategori customer otomatis ikut).';
COMMENT ON TABLE service_ticket_pesan_abaikan IS
  'F26 — pesan WA yang ditandai bukan komplain dari kotak masuk Service Ticket.';
