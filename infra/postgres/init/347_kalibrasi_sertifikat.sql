-- 347 — PM & Kalibrasi: arsip sertifikat maintenance/kalibrasi dari upload PDF.
--
-- Keputusan user 9 Des 2026 (issue #2566): data kalibrasi diambil dari PDF
-- sertifikat yang diunggah, diurai TANPA LLM (services/ai /kalibrasi/sertifikat:
-- pypdf + pola). SN di sertifikat dicocokkan ke Populasi Alat (kso_asset.sn_key)
-- dan Instalasi Alat (installation_unit.serial_number) lewat alat_sn_key (328);
-- yang tak cocok / isiannya kurang ditandai perlu_cek dan dikoreksi manual.
--
-- Berkas PDF di disk server (KALIBRASI_UPLOAD_DIR); DB menyimpan nama relatif.
-- Idempoten. Tanpa BEGIN/COMMIT sendiri — runner yang mengatur transaksi.

CREATE TABLE IF NOT EXISTS kalibrasi_sertifikat (
  id                   bigserial PRIMARY KEY,
  nomor                text,
  tanggal              date,
  berlaku_mulai        date,
  berlaku_sampai       date,
  sn_teks              text,
  sn_key               text,
  kso_asset_id         bigint REFERENCES kso_asset(id) ON DELETE SET NULL,
  installation_unit_id uuid REFERENCES installation_unit(id) ON DELETE SET NULL,
  account_id           bigint REFERENCES accurate_customer(id) ON DELETE SET NULL,
  faskes_teks          text,
  kategori_teks        text,
  model_teks           text,
  -- true = SN tak cocok ke data alat atau isian wajib tak terbaca; perlu ditinjau orang.
  perlu_cek            boolean NOT NULL DEFAULT false,
  catatan_cocok        text,
  nama_asli            text NOT NULL,
  nama_simpan          text NOT NULL,
  ukuran               integer NOT NULL,
  teks                 text,
  diunggah_oleh        text,
  diubah_oleh          text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS kalibrasi_sertifikat_nomor_uq
  ON kalibrasi_sertifikat (upper(nomor)) WHERE nomor IS NOT NULL;
CREATE INDEX IF NOT EXISTS kalibrasi_sertifikat_sn_idx ON kalibrasi_sertifikat (sn_key);
CREATE INDEX IF NOT EXISTS kalibrasi_sertifikat_berlaku_idx ON kalibrasi_sertifikat (berlaku_sampai);

COMMENT ON TABLE kalibrasi_sertifikat IS
  'PM & Kalibrasi — sertifikat maintenance/kalibrasi per alat dari upload PDF (diurai tanpa LLM), dicocokkan ke kso_asset/installation_unit via alat_sn_key.';
