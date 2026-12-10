-- 346 — F172/F170: sisa lambat Bottom Line Alat, Tinjauan Portofolio, dan master Simulator KSO (#2561).
--
-- Ukuran di prod (7–9 Des, baca saja): kso_bottomline_unit_v 331 ms, ±280 ms di antaranya pencocokan SN unit ke aset
-- tetap. Postgres meng-inline CTE fa ke LATERAL per unit → untuk tiap unit (±460 ber-SN) accurate_fixed_asset dipindai
-- ulang, override di-join ulang, dan UPPER(deskripsi || catatan) disusun ulang (±650 rb kali), lalu sort per unit.
--
-- Perbaikan (tanpa snapshot — HPP aset tetap langsung mengikuti sinkron aset tetap, override Finance, dan edit SN):
--   1. CTE fa → MATERIALIZED: daftar aset + teks disusun SEKALI.
--   2. LATERAL … LIMIT 1 per unit → satu join unit × fa + DISTINCT ON (asset_id) dengan urutan yang sama
--      (tgl DESC NULLS LAST, id DESC). Unit dengan SN < 5 karakter tetap tanpa pasangan (syarat ikut di join).
-- Diukur di prod atas data asli: 322 → ±40 ms, keluaran identik (0 beda, 500 unit, 316 ber-HPP).
--   3. kso_portofolio_unit_v (isi 341): piutang per faskes dihitung sekali (CTE ar + join), bukan LATERAL per unit yang
--      memindai ulang seluruh faktur tiap faskes (±250 ms sejak 344 membuat accurate_invoice/ar_aging_mv jadi view).
-- Kolom & tipe keluaran unit_v tidak berubah; model_v, Portofolio, dan Simulator ikut cepat karena membaca unit_v.
-- Ditambal dari definisi aktif (pg_get_viewdef, pola 341) — hanya dua potongan yang diganti; jangkar wajib tepat satu.
-- Cek ulang di prod: scripts/qa/kso-komite/cek_cocok_sn_sekali.sql (berkas ini dalam transaksi + bandingkan + ROLLBACK).

set search_path = public;

do $do$
declare
  v_def text;
  v_mulai int;
  v_akhir int;
  c_fa constant text := 'fa AS (';
  c_lat constant text := 'LEFT JOIN LATERAL (';
  c_lat_akhir text := ') h ON (true)';  -- bentuk pg_get_viewdef tanpa pretty; bentuk pretty ') h ON true' juga diterima
  c_ganti constant text := $g$LEFT JOIN ( SELECT DISTINCT ON (u2.asset_id) u2.asset_id, fa.biaya, fa.tgl
           FROM unit u2
             JOIN fa ON length(u2.sn_key) >= 5 AND POSITION((upper(u2.sn_key)) IN (fa.teks)) > 0
          ORDER BY u2.asset_id, fa.tgl DESC NULLS LAST, fa.id DESC) h ON h.asset_id = u.asset_id$g$;
begin
  -- DB uji (scripts/qa/kso-komite/005) memalsukan unit_v sebagai TABEL → lewati bila bukan view
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'kso_bottomline_unit_v' and c.relkind = 'v') then
    return;
  end if;

  v_def := pg_get_viewdef('public.kso_bottomline_unit_v'::regclass);
  if position('u2.asset_id' in v_def) > 0 then return; end if;  -- sudah ditambal
  if position(c_lat_akhir in v_def) = 0 then c_lat_akhir := ') h ON true'; end if;

  -- jangkar wajib tepat satu (definisi berubah di luar dugaan → berhenti, jangan menebak)
  if (length(v_def) - length(replace(v_def, c_fa, ''))) / length(c_fa) <> 1
     or (length(v_def) - length(replace(v_def, c_lat, ''))) / length(c_lat) <> 1
     or (length(v_def) - length(replace(v_def, c_lat_akhir, ''))) / length(c_lat_akhir) <> 1 then
    raise exception 'kso_bottomline_unit_v: jangkar CTE fa / LATERAL pencocokan SN bukan tepat satu — periksa sebelum menambal';
  end if;
  v_mulai := position(c_lat in v_def);
  v_akhir := position(c_lat_akhir in v_def) + length(c_lat_akhir);
  if v_akhir <= v_mulai or position('fa.teks' in substr(v_def, v_mulai, v_akhir - v_mulai)) = 0 then
    raise exception 'kso_bottomline_unit_v: potongan LATERAL bukan pencocokan SN ke fa — periksa sebelum menambal';
  end if;

  v_def := substr(v_def, 1, v_mulai - 1) || c_ganti || substr(v_def, v_akhir);
  v_def := replace(v_def, c_fa, 'fa AS MATERIALIZED (');
  execute 'create or replace view public.kso_bottomline_unit_v as ' || v_def;
end $do$;

-- ---------- Tinjauan Portofolio: piutang per faskes sekali (isi 341; hanya bagian piutang yang berubah) ----------
do $do$
begin
  if to_regclass('public.kso_portofolio_unit_v') is null or to_regclass('public.kso_revenue_jenis_mv') is null then return; end if;
    execute $v$create or replace view public.kso_portofolio_unit_v as
with b as (
  select date_trunc('month', now() at time zone 'Asia/Jakarta')::date as bln_ini
), bulanan as (
  select r.account_id, r.jenis, r.periode, sum(r.revenue_netto) as omzet
    from public.kso_revenue_jenis_mv r cross join b
   where r.kategori in (select k.kategori from public.kso_kategori_skema k)
     and r.periode >= (b.bln_ini - interval '24 month')::date
   group by r.account_id, r.jenis, r.periode
), per as (
  -- 341: satu baris per faskes × jenis (sebelumnya 4 subquery berkorelasi per unit atas CTE tanpa indeks).
  -- bulanan unik per (account_id, jenis, periode) → sum … filter = nilai bulan itu, NULL bila tak ada.
  select o.account_id, o.jenis,
         sum(o.omzet) filter (where o.periode = (b.bln_ini - interval '1 month')::date) as o1,
         sum(o.omzet) filter (where o.periode = (b.bln_ini - interval '2 month')::date) as o2,
         sum(o.omzet) filter (where o.periode = (b.bln_ini - interval '3 month')::date) as o3,
         max(o.periode) filter (where o.omzet > 0) as terakhir
    from bulanan o cross join b
   group by o.account_id, o.jenis
), ar as (
  select m.customer_id,
         max(greatest(current_date - m.due_date, 0)) as hari, sum(coalesce(ai.outstanding, m.amount)) as nilai
    from public.ar_aging_mv m
    left join public.accurate_invoice ai on ai.number = m.invoice_no
   where coalesce(ai.outstanding, m.amount) > 0
   group by m.customer_id
)
select u.asset_id, u.account_id, u.faskes, u.sn_key, u.skema, u.jenis, u.model, u.model_key, u.mulai,
       u.unit_sejenis_di_faskes,
       case when u.account_id is not null then public.area_customer(u.account_id) end as cabang,
       (select mu.nama from public.crm_account ca join public.master_user mu on mu.am_id = ca.owner_am_id
         where ca.account_id = u.account_id limit 1) as am_nama,
       (b.bln_ini - interval '1 month')::date as bulan_1,
       (b.bln_ini - interval '2 month')::date as bulan_2,
       (b.bln_ini - interval '3 month')::date as bulan_3,
       case when u.account_id is not null then coalesce(per.o1, 0) / u.unit_sejenis_di_faskes end as omzet_1,
       case when u.account_id is not null then coalesce(per.o2, 0) / u.unit_sejenis_di_faskes end as omzet_2,
       case when u.account_id is not null then coalesce(per.o3, 0) / u.unit_sejenis_di_faskes end as omzet_3,
       per.terakhir as omzet_terakhir,
       ar.hari as piutang_hari, ar.nilai as piutang_nilai
  from public.kso_bottomline_unit_v u
  cross join b
  left join per on per.account_id = u.account_id and per.jenis = u.jenis
  -- 346: piutang dihitung SEKALI per faskes (sebelumnya LATERAL per unit: tiap faskes memindai ulang seluruh faktur,
  -- ±250 ms sejak 344 menjadikan accurate_invoice/ar_aging_mv view bersaring). Tanpa piutang → NULL, sama seperti dulu.
  left join ar on u.account_id is not null and ar.customer_id = u.account_id::text$v$;
end $do$;
