-- Rekonsiliasi revenue WRG-OS vs Accurate (read-only, aman dijalankan di prod).
--   psql "$DATABASE_URL" -f scripts/qa/rekonsiliasi-revenue-accurate.sql
-- Bandingkan blok 2 dengan laporan Accurate "Penjualan per Periode" (DPP, sebelum PPN)
-- untuk bulan yang dikomplain. Angka dashboard WRG-OS = sum(total - tax_amount).

\echo '== 1. Kesegaran sync: kapan terakhir tiap job jalan, sukses atau tidak'
SELECT entity, last_synced_at, last_run_ok, left(last_run_summary::text, 160) AS ringkasan
  FROM accurate_sync_state ORDER BY last_synced_at DESC NULLS LAST;

\echo '== 2. Revenue per bulan di mirror (bandingkan dengan laporan Accurate)'
SELECT to_char(date_trunc('month', tanggal), 'YYYY-MM') AS bulan,
       count(*)                                         AS faktur,
       round(sum(total - COALESCE(tax_amount, 0)))      AS netto_dashboard,
       round(sum(taxable_amount))                       AS dpp_accurate,
       round(sum(total))                                AS bruto_incl_ppn,
       round(sum(total - COALESCE(tax_amount,0) - COALESCE(taxable_amount,0))) AS selisih_netto_vs_dpp
  FROM accurate_invoice
 WHERE tanggal >= date_trunc('year', current_date)
 GROUP BY 1 ORDER BY 1;

\echo '== 3. Nomor faktur kembar (id beda, nomor sama) = berpotensi terhitung dua kali'
SELECT number, count(*) AS n, array_agg(id ORDER BY id) AS ids,
       array_agg(tanggal ORDER BY id) AS tgl, round(sum(total - COALESCE(tax_amount,0))) AS netto
  FROM accurate_invoice
 WHERE number IS NOT NULL
 GROUP BY number HAVING count(*) > 1
 ORDER BY netto DESC LIMIT 50;

\echo '== 4. Faktur PAID yang tidak pernah dicek ulang > 30 hari (hapus/edit di Accurate tak terdeteksi)'
SELECT to_char(date_trunc('month', tanggal), 'YYYY-MM') AS bulan,
       count(*) AS faktur, round(sum(total - COALESCE(tax_amount,0))) AS netto
  FROM accurate_invoice
 WHERE status = 'PAID' AND last_synced_at < now() - interval '30 days'
   AND tanggal >= date_trunc('year', current_date)
 GROUP BY 1 ORDER BY 1;

\echo '== 5. Faktur yang diarsip karena hilang/dihapus di Accurate'
SELECT to_char(date_trunc('month', tanggal), 'YYYY-MM') AS bulan, count(*) AS faktur,
       count(*) FILTER (WHERE ada_kembaran) AS punya_kembaran, round(sum(total)) AS total
  FROM accurate_invoice_hilang GROUP BY 1 ORDER BY 1 DESC LIMIT 12;

\echo '== 6. Revenue bulan ini dari salesman yang tak terpetakan ke AM (kandidat jatuh ke OFFICE/Tanpa cabang;'
\echo '      dashboard masih mencoba area customer & cabang_override, jadi ini batas atas)'
SELECT COALESCE(ai.salesman_name, '(kosong)') AS salesman, ai.salesman_id,
       acs.cabang_override, count(*) AS faktur, round(sum(ai.total - COALESCE(ai.tax_amount,0))) AS netto
  FROM accurate_invoice ai
  LEFT JOIN accurate_salesman acs ON acs.id = ai.salesman_id
 WHERE ai.tanggal >= date_trunc('month', current_date)
   AND acs.master_user_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM accurate_salesman s2
                    WHERE s2.name = ai.salesman_name AND s2.master_user_id IS NOT NULL)
 GROUP BY 1, 2, 3 ORDER BY netto DESC NULLS LAST;
