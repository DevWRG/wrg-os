#!/usr/bin/env python3
"""Importer HPP average Finance — file Excel Finance → tabel `hpp_average_finance` (migrasi 348).

Sumber: file Finance "HPP PRODUK PER <tanggal>.xlsx", sheet `HPP`, kolom KODE BARANG / UNIT / HARGA AVERAGE
(per satuan barang Accurate). Angkanya cadangan ke-3 harga beli KSO (sesudah rata-rata faktur 12 bulan dan
harga principal Setup Harga) — keputusan Direktur Des 2026. File TIDAK ikut di repo (repo publik).

Isi tabel = SATU snapshot file: baris yang tak ada di file baru dihapus. Nilai 0 / kosong tidak disimpan
(di file Finance 0 berarti belum ada angka, bukan barang gratis).

Pakai:
  python3 import_hpp_average_finance.py --file <xlsx> --tanggal 2026-10-22 --db <wrg_os_dev|wrg_os_prod> [--apply]
  default = DRY-RUN (txn + ROLLBACK, cuma laporan; TIDAK menulis).
"""
import argparse, csv, datetime, os, subprocess, sys, tempfile

try:
    import openpyxl
except ImportError:
    sys.exit("butuh openpyxl: pip3 install openpyxl")

ap = argparse.ArgumentParser()
ap.add_argument("--file", required=True, help="xlsx Finance (sheet HPP)")
ap.add_argument("--tanggal", required=True, help="tanggal angka di file, YYYY-MM-DD (mis. 'HPP PRODUK PER 22 OKT 2026' → 2026-10-22)")
ap.add_argument("--db", required=True)
ap.add_argument("--sheet", default="HPP")
ap.add_argument("--apply", action="store_true", help="tulis sungguhan (tanpa ini = dry-run)")
args = ap.parse_args()

try:
    datetime.date.fromisoformat(args.tanggal)
except ValueError:
    sys.exit(f"--tanggal bukan YYYY-MM-DD: {args.tanggal}")

wb = openpyxl.load_workbook(args.file, read_only=True, data_only=True)
if args.sheet not in wb.sheetnames:
    sys.exit(f"sheet '{args.sheet}' tidak ada; sheet: {wb.sheetnames}")
ws = wb[args.sheet]

# baris judul = baris pertama yang memuat KODE BARANG & HARGA AVERAGE (file Finance kadang diberi judul di atasnya)
kol = None
rows = ws.iter_rows(values_only=True)
for r in rows:
    nama = [str(x).strip().upper() if x is not None else "" for x in r]
    if "KODE BARANG" in nama and "HARGA AVERAGE" in nama:
        kol = {"kode": nama.index("KODE BARANG"), "harga": nama.index("HARGA AVERAGE"), "unit": nama.index("UNIT") if "UNIT" in nama else None}
        break
if kol is None:
    sys.exit("kolom KODE BARANG / HARGA AVERAGE tidak ketemu")

data, nol, ganda, salah = {}, 0, 0, []
for r in rows:
    kode = r[kol["kode"]] if kol["kode"] < len(r) else None
    if kode is None or str(kode).strip() == "":
        continue
    kode = str(kode).strip()
    v = r[kol["harga"]] if kol["harga"] < len(r) else None
    try:
        harga = float(v) if v not in (None, "") else 0.0
    except (TypeError, ValueError):
        salah.append(kode)
        continue
    if harga <= 0:
        nol += 1
        continue
    if kode in data:
        ganda += 1
    unit = r[kol["unit"]] if kol["unit"] is not None and kol["unit"] < len(r) else None
    data[kode] = (harga, str(unit).strip() if unit else "")

print(f"file: {os.path.basename(args.file)} · {len(data)} kode berharga > 0 · {nol} bernilai 0/kosong (dilewati)"
      f" · {ganda} kode ganda (dipakai yang terakhir) · {len(salah)} harga tak terbaca")
if salah:
    print("  harga tak terbaca:", ", ".join(salah[:10]), "…" if len(salah) > 10 else "")
if not data:
    sys.exit("tidak ada angka untuk diimpor")

with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="") as f:
    w = csv.writer(f)
    w.writerow(["item_no", "harga", "satuan"])
    for kode, (harga, unit) in data.items():
        w.writerow([kode, f"{harga:.4f}", unit])
    path = f.name

sumber = os.path.basename(args.file).replace("'", "''")
body = f"""
\\set ON_ERROR_STOP 1
BEGIN;
CREATE TEMP TABLE stg (item_no text, harga numeric, satuan text) ON COMMIT DROP;
\\copy stg FROM '{path}' WITH (FORMAT csv, HEADER true)
SELECT count(*) FILTER (WHERE h.item_no IS NULL) AS baru,
       count(*) FILTER (WHERE h.item_no IS NOT NULL AND h.harga <> s.harga) AS berubah,
       (SELECT count(*) FROM hpp_average_finance x WHERE NOT EXISTS (SELECT 1 FROM stg y WHERE y.item_no = x.item_no)) AS dihapus
  FROM stg s LEFT JOIN hpp_average_finance h ON h.item_no = s.item_no;
DELETE FROM hpp_average_finance x WHERE NOT EXISTS (SELECT 1 FROM stg y WHERE y.item_no = x.item_no);
INSERT INTO hpp_average_finance (item_no, harga, satuan, per_tanggal, sumber, imported_at)
SELECT item_no, harga, nullif(satuan, ''), '{args.tanggal}', '{sumber}', now() FROM stg
ON CONFLICT (item_no) DO UPDATE SET harga = EXCLUDED.harga, satuan = EXCLUDED.satuan, per_tanggal = EXCLUDED.per_tanggal,
  sumber = EXCLUDED.sumber, imported_at = now();
SELECT count(*) AS total_tabel FROM hpp_average_finance;
{"COMMIT;" if args.apply else "ROLLBACK;"}
"""
try:
    res = subprocess.run(["psql", args.db, "-v", "ON_ERROR_STOP=1"], input=body, capture_output=True, text=True)
finally:
    os.unlink(path)
print(res.stdout)
if res.returncode != 0:
    sys.exit(res.stderr)
print("APPLIED." if args.apply else "DRY-RUN — tidak ada yang ditulis. Tambah --apply untuk menulis.")
