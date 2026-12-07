-- 344 — Penanda transaksi FIKTIF: tetap tersimpan untuk pencatatan akuntansi, tapi TIDAK ikut
-- analisa produk, revenue, piutang/hutang, dashboard, dan report. Idempoten.
--
-- Cara kerja:
--   1. `fiktif_daftar` = daftar penanda (nomor faktur penjualan / pembelian, kode barang fiktif).
--      Isinya TIDAK ditulis di repo (repo publik) — diisi lewat SQL terpisah di server.
--   2. Sembilan tabel cermin Accurate diganti nama jadi `<nama>_semua` + kolom `fiktif`:
--        accurate_invoice, accurate_invoice_item, accurate_item,
--        accurate_purchase_invoice, accurate_purchase_invoice_line,
--        accurate_sales_order, accurate_sales_order_item,
--        accurate_delivery_order, accurate_delivery_order_item
--      lalu dibuat VIEW bernama LAMA berisi baris `NOT fiktif` dengan kolom & urutan yang sama.
--      Semua pembaca (±44 berkas api, view KSO, agen AI) otomatis bersih tanpa diubah.
--      Penulis (sync Accurate) menulis ke `*_semua`.
--   3. Kolom `fiktif` diisi trigger:
--        - barang fiktif   = kode ada di daftar jenis 'kode_barang';
--        - faktur fiktif   = nomornya ada di daftar, ATAU memuat minimal satu barang fiktif;
--        - SO / DO fiktif  = memuat minimal satu barang fiktif;
--        - baris dokumen   = ikut status dokumennya.
--      Daftar berubah → semua penanda dihitung ulang (fiktif_hitung_ulang()).
--   4. `ar_aging_mv` (view 241) ikut membuang piutang dari faktur fiktif.
--
-- JEBAKAN untuk migrasi berikutnya: kesembilan nama lama sekarang VIEW. `ALTER TABLE accurate_invoice
-- ADD COLUMN …` akan GAGAL — ubah `accurate_invoice_semua`, lalu buat ulang view-nya
-- (SELECT kolom base tanpa `fiktif` WHERE NOT fiktif) supaya kolom baru ikut terlihat.
-- Data fiktif dibaca langsung dari `*_semua` (WHERE fiktif) bila suatu saat dibutuhkan.

CREATE TABLE IF NOT EXISTS fiktif_daftar (
  id          bigserial PRIMARY KEY,
  jenis       text NOT NULL CHECK (jenis IN ('faktur_penjualan', 'faktur_pembelian', 'kode_barang')),
  -- nomor faktur Accurate apa adanya, atau kode barang (mis. kode berawalan FKT.).
  nomor       text NOT NULL,
  -- khusus kode_barang: kode barang asli yang "dicerminkan" (catatan saja, tak dipakai logika).
  kode_asli   text,
  keterangan  text,
  dibuat_oleh text,
  dibuat_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (jenis, nomor)
);

COMMENT ON TABLE fiktif_daftar IS
  'Daftar penanda transaksi fiktif (344): faktur & kode barang yang hanya untuk pencatatan akuntansi.';

-- ── 1. Ganti nama tabel → *_semua, simpan definisi view yang bergantung ────────────────────────
DO $$
DECLARE
  t text;
  tabel text[] := ARRAY['accurate_invoice', 'accurate_invoice_item', 'accurate_item',
                        'accurate_purchase_invoice', 'accurate_purchase_invoice_line',
                        'accurate_sales_order', 'accurate_sales_order_item',
                        'accurate_delivery_order', 'accurate_delivery_order_item'];
  v record;
BEGIN
  -- Sudah pernah jalan (nama lama = view) → lewati blok ini.
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname = 'accurate_invoice' AND c.relkind = 'r') THEN
    RETURN;
  END IF;

  -- Definisi view yang langsung membaca kelima tabel, direkam SEBELUM rename: teksnya masih
  -- menyebut nama lama, jadi saat dibuat ulang ia membaca view bersaring (bukan *_semua).
  -- Bukan ON COMMIT DROP: init Docker menjalankan tiap pernyataan tanpa transaksi pembungkus.
  DROP TABLE IF EXISTS pg_temp._fiktif_view_lama;
  CREATE TEMP TABLE _fiktif_view_lama AS
  SELECT DISTINCT dep.oid::regclass::text AS nama, dep.relkind, pg_get_viewdef(dep.oid) AS def
    FROM pg_depend d
    JOIN pg_rewrite r ON r.oid = d.objid
    JOIN pg_class dep ON dep.oid = r.ev_class
    JOIN pg_class src ON src.oid = d.refobjid
    JOIN pg_namespace n ON n.oid = src.relnamespace
   WHERE n.nspname = 'public' AND src.relname = ANY (tabel) AND dep.oid <> src.oid;

  FOR v IN SELECT * FROM _fiktif_view_lama WHERE relkind = 'm' LOOP
    RAISE EXCEPTION 'materialized view % membaca % langsung — tangani manual sebelum 344', v.nama, tabel;
  END LOOP;

  FOREACH t IN ARRAY tabel LOOP
    EXECUTE format('ALTER TABLE public.%I RENAME TO %I', t, t || '_semua');
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS fiktif boolean NOT NULL DEFAULT false', t || '_semua');
  END LOOP;
END $$;

-- ── 2. View bersaring bernama lama (kolom & urutan sama, tanpa `fiktif`) ──────────────────────
DO $$
DECLARE
  t text;
  kolom text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accurate_invoice', 'accurate_invoice_item', 'accurate_item',
                           'accurate_purchase_invoice', 'accurate_purchase_invoice_line',
                           'accurate_sales_order', 'accurate_sales_order_item',
                           'accurate_delivery_order', 'accurate_delivery_order_item'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO kolom
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = t || '_semua' AND column_name <> 'fiktif';
    EXECUTE format('CREATE OR REPLACE VIEW public.%I AS SELECT %s FROM public.%I WHERE NOT fiktif',
                   t, kolom, t || '_semua');
    EXECUTE format('COMMENT ON VIEW public.%I IS %L', t,
                   'Tanpa transaksi fiktif (344). Tulis ke ' || t || '_semua.');
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wrg_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I, public.%I TO wrg_app', t, t || '_semua');
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wrg_readonly') THEN
      EXECUTE format('GRANT SELECT ON public.%I TO wrg_readonly', t);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wrg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON fiktif_daftar TO wrg_app;
    GRANT USAGE ON SEQUENCE fiktif_daftar_id_seq TO wrg_app;
  END IF;
END $$;

-- ── 3. View lama yang bergantung → dibuat ulang supaya membaca view bersaring ─────────────────
DO $$
DECLARE
  v record;
BEGIN
  IF to_regclass('pg_temp._fiktif_view_lama') IS NULL THEN
    RETURN;
  END IF;
  FOR v IN SELECT * FROM _fiktif_view_lama WHERE relkind = 'v' LOOP
    EXECUTE format('CREATE OR REPLACE VIEW %s AS %s', v.nama, v.def);
  END LOOP;
  DROP TABLE pg_temp._fiktif_view_lama;
END $$;

CREATE INDEX IF NOT EXISTS accurate_invoice_semua_fiktif_idx ON accurate_invoice_semua (number) WHERE fiktif;
CREATE INDEX IF NOT EXISTS accurate_invoice_item_semua_invoice_idx ON accurate_invoice_item_semua (invoice_id);
CREATE INDEX IF NOT EXISTS accurate_item_semua_fiktif_idx ON accurate_item_semua (id) WHERE fiktif;

-- ── 4. Aturan penanda ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fiktif_kode_barang(p_no text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT p_no IS NOT NULL
     AND EXISTS (SELECT 1 FROM fiktif_daftar WHERE jenis = 'kode_barang' AND nomor = p_no)
$$;

CREATE OR REPLACE FUNCTION fiktif_faktur_jual(p_id bigint, p_number text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM fiktif_daftar WHERE jenis = 'faktur_penjualan' AND nomor = p_number)
      OR EXISTS (SELECT 1 FROM accurate_invoice_item_semua i
                   JOIN accurate_item_semua it ON it.id = i.item_id
                  WHERE i.invoice_id = p_id AND it.fiktif)
$$;

-- Nomor di daftar boleh "number" Accurate, nomor faktur vendor, atau "number / bill_number".
CREATE OR REPLACE FUNCTION fiktif_faktur_beli(p_id bigint, p_number text, p_bill text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM fiktif_daftar d
                  WHERE d.jenis = 'faktur_pembelian'
                    AND (d.nomor IN (p_number, p_bill, p_number || ' / ' || p_bill)
                         OR split_part(d.nomor, ' / ', 1) = p_number))
      OR EXISTS (SELECT 1 FROM accurate_purchase_invoice_line_semua l
                  WHERE l.invoice_id = p_id AND fiktif_kode_barang(l.item_no))
$$;

-- barang
CREATE OR REPLACE FUNCTION fiktif_trg_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := fiktif_kode_barang(NEW.no);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_item ON accurate_item_semua;
CREATE TRIGGER fiktif_item BEFORE INSERT OR UPDATE OF no ON accurate_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_item();

-- faktur penjualan: header
CREATE OR REPLACE FUNCTION fiktif_trg_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := fiktif_faktur_jual(NEW.id, NEW.number);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_invoice ON accurate_invoice_semua;
CREATE TRIGGER fiktif_invoice BEFORE INSERT OR UPDATE ON accurate_invoice_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_invoice();

-- status header berubah → baris faktur ikut
CREATE OR REPLACE FUNCTION fiktif_trg_invoice_turun() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accurate_invoice_item_semua SET fiktif = NEW.fiktif
   WHERE invoice_id = NEW.id AND fiktif IS DISTINCT FROM NEW.fiktif;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_invoice_turun ON accurate_invoice_semua;
CREATE TRIGGER fiktif_invoice_turun AFTER INSERT OR UPDATE OF fiktif ON accurate_invoice_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_invoice_turun();

-- faktur penjualan: baris
CREATE OR REPLACE FUNCTION fiktif_trg_invoice_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := COALESCE((SELECT fiktif FROM accurate_invoice_semua WHERE id = NEW.invoice_id), false)
             OR COALESCE((SELECT fiktif FROM accurate_item_semua WHERE id = NEW.item_id), false);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_invoice_item ON accurate_invoice_item_semua;
CREATE TRIGGER fiktif_invoice_item BEFORE INSERT OR UPDATE OF invoice_id, item_id ON accurate_invoice_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_invoice_item();

-- baris berisi barang fiktif → header-nya ikut fiktif (sync menulis header dulu, baris kemudian)
CREATE OR REPLACE FUNCTION fiktif_trg_invoice_item_naik() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fiktif THEN
    UPDATE accurate_invoice_semua SET fiktif = true WHERE id = NEW.invoice_id AND NOT fiktif;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_invoice_item_naik ON accurate_invoice_item_semua;
CREATE TRIGGER fiktif_invoice_item_naik AFTER INSERT OR UPDATE OF invoice_id, item_id ON accurate_invoice_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_invoice_item_naik();

-- faktur pembelian: header
CREATE OR REPLACE FUNCTION fiktif_trg_purchase() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := fiktif_faktur_beli(NEW.accurate_id, NEW.number, NEW.bill_number);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_purchase ON accurate_purchase_invoice_semua;
CREATE TRIGGER fiktif_purchase BEFORE INSERT OR UPDATE ON accurate_purchase_invoice_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_purchase();

CREATE OR REPLACE FUNCTION fiktif_trg_purchase_turun() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accurate_purchase_invoice_line_semua SET fiktif = NEW.fiktif
   WHERE invoice_id = NEW.accurate_id AND fiktif IS DISTINCT FROM NEW.fiktif;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_purchase_turun ON accurate_purchase_invoice_semua;
CREATE TRIGGER fiktif_purchase_turun AFTER INSERT OR UPDATE OF fiktif ON accurate_purchase_invoice_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_purchase_turun();

-- faktur pembelian: baris
CREATE OR REPLACE FUNCTION fiktif_trg_purchase_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := COALESCE((SELECT fiktif FROM accurate_purchase_invoice_semua WHERE accurate_id = NEW.invoice_id), false)
             OR fiktif_kode_barang(NEW.item_no);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_purchase_line ON accurate_purchase_invoice_line_semua;
CREATE TRIGGER fiktif_purchase_line BEFORE INSERT OR UPDATE OF invoice_id, item_no ON accurate_purchase_invoice_line_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_purchase_line();

CREATE OR REPLACE FUNCTION fiktif_trg_purchase_line_naik() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fiktif THEN
    UPDATE accurate_purchase_invoice_semua SET fiktif = true WHERE accurate_id = NEW.invoice_id AND NOT fiktif;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_purchase_line_naik ON accurate_purchase_invoice_line_semua;
CREATE TRIGGER fiktif_purchase_line_naik AFTER INSERT OR UPDATE OF invoice_id, item_no ON accurate_purchase_invoice_line_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_purchase_line_naik();

-- SO & DO: dokumen fiktif bila memuat barang fiktif; baris ikut dokumennya.
CREATE OR REPLACE FUNCTION fiktif_trg_so() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := EXISTS (SELECT 1 FROM accurate_sales_order_item_semua
                         WHERE order_id = NEW.id AND fiktif_kode_barang(item_no));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_so ON accurate_sales_order_semua;
CREATE TRIGGER fiktif_so BEFORE INSERT OR UPDATE ON accurate_sales_order_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_so();

CREATE OR REPLACE FUNCTION fiktif_trg_so_turun() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accurate_sales_order_item_semua SET fiktif = NEW.fiktif
   WHERE order_id = NEW.id AND fiktif IS DISTINCT FROM NEW.fiktif;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_so_turun ON accurate_sales_order_semua;
CREATE TRIGGER fiktif_so_turun AFTER INSERT OR UPDATE OF fiktif ON accurate_sales_order_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_so_turun();

CREATE OR REPLACE FUNCTION fiktif_trg_so_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := COALESCE((SELECT fiktif FROM accurate_sales_order_semua WHERE id = NEW.order_id), false)
             OR fiktif_kode_barang(NEW.item_no);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_so_item ON accurate_sales_order_item_semua;
CREATE TRIGGER fiktif_so_item BEFORE INSERT OR UPDATE OF order_id, item_no ON accurate_sales_order_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_so_item();

CREATE OR REPLACE FUNCTION fiktif_trg_so_item_naik() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF fiktif_kode_barang(NEW.item_no) THEN
    UPDATE accurate_sales_order_semua SET fiktif = true WHERE id = NEW.order_id AND NOT fiktif;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_so_item_naik ON accurate_sales_order_item_semua;
CREATE TRIGGER fiktif_so_item_naik AFTER INSERT OR UPDATE OF order_id, item_no ON accurate_sales_order_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_so_item_naik();

CREATE OR REPLACE FUNCTION fiktif_trg_do() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := EXISTS (SELECT 1 FROM accurate_delivery_order_item_semua
                         WHERE delivery_id = NEW.id AND fiktif_kode_barang(item_no));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_do ON accurate_delivery_order_semua;
CREATE TRIGGER fiktif_do BEFORE INSERT OR UPDATE ON accurate_delivery_order_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_do();

CREATE OR REPLACE FUNCTION fiktif_trg_do_turun() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accurate_delivery_order_item_semua SET fiktif = NEW.fiktif
   WHERE delivery_id = NEW.id AND fiktif IS DISTINCT FROM NEW.fiktif;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_do_turun ON accurate_delivery_order_semua;
CREATE TRIGGER fiktif_do_turun AFTER INSERT OR UPDATE OF fiktif ON accurate_delivery_order_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_do_turun();

CREATE OR REPLACE FUNCTION fiktif_trg_do_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.fiktif := COALESCE((SELECT fiktif FROM accurate_delivery_order_semua WHERE id = NEW.delivery_id), false)
             OR fiktif_kode_barang(NEW.item_no);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fiktif_do_item ON accurate_delivery_order_item_semua;
CREATE TRIGGER fiktif_do_item BEFORE INSERT OR UPDATE OF delivery_id, item_no ON accurate_delivery_order_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_do_item();

CREATE OR REPLACE FUNCTION fiktif_trg_do_item_naik() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF fiktif_kode_barang(NEW.item_no) THEN
    UPDATE accurate_delivery_order_semua SET fiktif = true WHERE id = NEW.delivery_id AND NOT fiktif;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_do_item_naik ON accurate_delivery_order_item_semua;
CREATE TRIGGER fiktif_do_item_naik AFTER INSERT OR UPDATE OF delivery_id, item_no ON accurate_delivery_order_item_semua
  FOR EACH ROW EXECUTE FUNCTION fiktif_trg_do_item_naik();

-- ── 5. Hitung ulang semua penanda (dipanggil saat daftar berubah) ─────────────────────────────
CREATE OR REPLACE FUNCTION fiktif_hitung_ulang() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accurate_item_semua SET fiktif = fiktif_kode_barang(no)
   WHERE fiktif IS DISTINCT FROM fiktif_kode_barang(no);
  -- Header dulu; trigger turun menyalin ke baris.
  UPDATE accurate_invoice_semua SET fiktif = fiktif_faktur_jual(id, number)
   WHERE fiktif IS DISTINCT FROM fiktif_faktur_jual(id, number);
  UPDATE accurate_purchase_invoice_semua SET fiktif = fiktif_faktur_beli(accurate_id, number, bill_number)
   WHERE fiktif IS DISTINCT FROM fiktif_faktur_beli(accurate_id, number, bill_number);
  UPDATE accurate_sales_order_semua so SET fiktif = x.f
    FROM (SELECT o.id, EXISTS (SELECT 1 FROM accurate_sales_order_item_semua i
                                WHERE i.order_id = o.id AND fiktif_kode_barang(i.item_no)) AS f
            FROM accurate_sales_order_semua o) x
   WHERE so.id = x.id AND so.fiktif IS DISTINCT FROM x.f;
  UPDATE accurate_delivery_order_semua dl SET fiktif = x.f
    FROM (SELECT o.id, EXISTS (SELECT 1 FROM accurate_delivery_order_item_semua i
                                WHERE i.delivery_id = o.id AND fiktif_kode_barang(i.item_no)) AS f
            FROM accurate_delivery_order_semua o) x
   WHERE dl.id = x.id AND dl.fiktif IS DISTINCT FROM x.f;
END $$;

CREATE OR REPLACE FUNCTION fiktif_trg_daftar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fiktif_hitung_ulang();
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fiktif_daftar_ubah ON fiktif_daftar;
CREATE TRIGGER fiktif_daftar_ubah AFTER INSERT OR UPDATE OR DELETE ON fiktif_daftar
  FOR EACH STATEMENT EXECUTE FUNCTION fiktif_trg_daftar();

-- ── 6. Piutang: buang faktur fiktif dari umur piutang (definisi 241 + saringan) ───────────────
CREATE OR REPLACE VIEW public.ar_aging_mv AS
SELECT b.customer_id,
       b.customer_name,
       b.invoice_no,
       b.due_date,
       b.amount,
       GREATEST(0, h.hari)::int AS days_overdue,
       (CASE WHEN h.hari <= 0 THEN 'current'
             WHEN h.hari <= 30 THEN '1-30'
             WHEN h.hari <= 60 THEN '31-60'
             WHEN h.hari <= 90 THEN '61-90'
             ELSE '90+' END)::varchar(10) AS bucket,
       (h.hari > 90) AS is_anomaly,
       b.refreshed_at
  FROM public.ar_aging_base b
  CROSS JOIN LATERAL (SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date - b.due_date) AS hari) h
 WHERE NOT EXISTS (SELECT 1 FROM public.fiktif_daftar d
                    WHERE d.jenis = 'faktur_penjualan' AND d.nomor = b.invoice_no)
   AND NOT EXISTS (SELECT 1 FROM public.accurate_invoice_semua ai
                    WHERE ai.fiktif AND ai.number = b.invoice_no);

COMMENT ON VIEW public.ar_aging_mv IS
  'Umur piutang hidup (241) tanpa faktur fiktif (344). Tulis ke ar_aging_base.';

SELECT fiktif_hitung_ulang();
