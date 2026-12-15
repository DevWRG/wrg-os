-- 349 — Nama grup WA (subject) yang tertangkap OTOMATIS dari pesan masuk.
--
-- Sebelumnya subject hanya ada di state openclaw, dan cuma untuk grup yang
-- sesi agennya pernah terbuka. Grup yang bot-nya hanya merekam (tanpa mention)
-- tampil sebagai JID angka di dashboard. Tap openclaw sekarang ikut menulis
-- group_subject (dari metadata grup Baileys) ke capture; ingest /webhooks/wa
-- meng-upsert tabel ini. Hasilnya: begitu bot diundang ke grup baru dan ada
-- pesan pertama, nama ↔ JID grup langsung dikenal, dan ikut berganti bila
-- grup diganti namanya.
--
-- Terpisah dari wa_group_name (nama manual admin) supaya ingest tak pernah
-- menimpa input manual. Idempoten. Tanpa BEGIN/COMMIT — runner yang mengatur.

CREATE TABLE IF NOT EXISTS wa_group_subject (
  group_jid      varchar(120) PRIMARY KEY,
  subject        text NOT NULL CHECK (btrim(subject) <> ''),
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wa_group_subject_lower_idx ON wa_group_subject (lower(subject));

-- Hak akses mengikuti wa_group_name (role aplikasi DML-only, readonly SELECT).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wrg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON wa_group_subject TO wrg_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wrg_readonly') THEN
    GRANT SELECT ON wa_group_subject TO wrg_readonly;
  END IF;
END $$;
