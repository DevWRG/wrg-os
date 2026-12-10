-- 348 — F145 Simulator KSO × F172 Bottom Line: satu urutan sumber harga beli (keputusan Direktur Des 2026, #2577).
--
-- Memo Kebijakan Harga Beli KSO: Simulator & Bottom Line wajib memakai sumber yang sama, dengan urutan
--   1. rata-rata faktur pembelian 12 bulan (harga_beli_rata_v, 330)
--   2. harga principal = HPP di Setup Harga (product_pricelist_setup, periode terbaru)
--   3. HPP average Finance (tabel BARU hpp_average_finance — file Finance, diimpor scripts/db/import_hpp_average_finance.py)
--   4. isian manual Finance (kolom harga_beli, 264)
-- Sebelumnya isian manual MENANG di depan rata-rata beli, dan parameter (CLIA/KK) hanya membaca isian manual.
--
-- Isi:
--   a. hpp_average_finance — HPP average per kode barang Accurate (satuan Accurate). Nilai 0 tidak disimpan.
--   b. kso_parameter.beli_faktor — satuan beli Accurate per kit Simulator (NULL = 1).
--      kso_analyzer.accurate_item_no — kode barang Accurate ALAT (rata-rata faktur alat bila HPP F172 kosong).
--   c. kso_meta_harga — harga beli untuk angka yang tinggal di kso_analyzer.meta (kontrol, kalibrator, paket reagen
--      per mode): kunci meta + satu/lebih kode barang (set multi-level = jumlah item penyusunnya).
--   d. kso_harga_principal(kode) — HPP Setup Harga periode terbaru per kode barang.
--   e. kso_reagent_hpp_v (330) — hpp = urutan di atas; kini SEMUA reagen (dulu hanya yang bertaut Price Book/Accurate);
--      label 'Price Book' → 'harga principal'. Kolom baru di belakang: hpp_avg, hpp_manual.
--   f. kso_parameter_hpp_v (BARU) — urutan yang sama per parameter; barang = accurate_item_no, kalau kosong SKU
--      kso_parameter_sku (284) yang punya data beli (harga per kit Simulator = harga SKU ÷ faktor).
--   g. kso_meta_hpp_v (BARU) — urutan yang sama per kunci meta.
--   h. kso_parameter_mix_v (342) — campuran tes KK Bottom Line: + HPP average Finance sebelum kosong; label principal.
--
-- Barang yang tetap tanpa angka diberi ESTIMASI di Simulator (rasio harga beli/harga daftar per brand, apps/web
-- lib/kso/basis.ts) — Bottom Line TIDAK memakai estimasi (harga asli wajib sebelum diajukan ke Komite).
-- Angka tidak di repo (repo publik). Additive + idempoten. Tanpa BEGIN/COMMIT (runner yang mengelola transaksi).

set search_path = public;

-- ---------- a. HPP average Finance ----------
create table if not exists public.hpp_average_finance (
  item_no     text primary key,
  harga       numeric(18,4) not null check (harga > 0),
  satuan      text,
  per_tanggal date not null,
  sumber      text,
  imported_at timestamptz not null default now()
);
comment on table public.hpp_average_finance is
  '348: HPP average per kode barang Accurate dari file Finance (kolom HARGA AVERAGE) — cadangan ke-3 harga beli KSO. Nilai 0 tidak disimpan.';

-- ---------- b. kolom bantu ----------
do $do$
begin
  if to_regclass('public.kso_parameter') is not null then
    alter table public.kso_parameter add column if not exists beli_faktor numeric check (beli_faktor is null or beli_faktor > 0);
    comment on column public.kso_parameter.beli_faktor is '348: jumlah satuan beli Accurate per kit Simulator; NULL = 1.';
  end if;
  if to_regclass('public.kso_analyzer') is not null then
    alter table public.kso_analyzer add column if not exists accurate_item_no text;
    comment on column public.kso_analyzer.accurate_item_no is
      '348: kode barang Accurate alat — HPP alat = rata-rata faktur pembelian 12 bulan bila HPP F172 kosong.';
  end if;
end $do$;

-- ---------- c. harga beli angka meta ----------
do $do$
begin
  if to_regclass('public.kso_analyzer') is null then return; end if;
  create table if not exists public.kso_meta_harga (
    analyzer_id       integer not null references public.kso_analyzer(id) on delete cascade,
    meta_key          text not null check (meta_key ~ '^(ctrlPl|calPl|xnCtrlPl|xrCtrlPl|modes\.[A-Za-z0-9_]+)$'),
    item_nos          text[] not null default '{}',
    beli_faktor       numeric check (beli_faktor is null or beli_faktor > 0),
    harga_beli        numeric(16,2) check (harga_beli >= 0),
    harga_beli_sumber text,
    harga_beli_oleh   text,
    harga_beli_at     timestamptz,
    primary key (analyzer_id, meta_key)
  );
  comment on table public.kso_meta_harga is
    '348: harga beli untuk angka di kso_analyzer.meta (kontrol/kalibrator/paket reagen per mode). item_nos = kode barang Accurate penyusun (set = jumlah item); beli_faktor = pengali jumlah (NULL = 1); harga_beli = isian manual Finance (cadangan terakhir).';
end $do$;

-- ---------- d. harga principal per kode ----------
create or replace function public.kso_harga_principal(p_kode text) returns numeric
language sql stable as $f$
  select ps.hpp
    from public.product_pricelist pl
    join public.product_pricelist_setup ps on ps.periode = pl.periode and ps.row_no = pl.row_no
   where p_kode is not null and pl.kode = p_kode and ps.hpp is not null
   order by pl.periode desc, pl.row_no
   limit 1
$f$;
comment on function public.kso_harga_principal(text) is '348: HPP Setup Harga (harga principal) periode terbaru per kode barang.';

-- ---------- e. HPP per reagen ----------
do $do$
begin
  if to_regclass('public.kso_reagent') is null or to_regclass('public.product_pricelist') is null then return; end if;
  execute $v$
  create or replace view public.kso_reagent_hpp_v as
  select r.id as reagent_id, a.kode as analyzer, r.kode, r.pricebook_faktor,
         x.periode, x.row_no, x.kode as sku_kode, x.nama_final as sku_nama, x.hpp as hpp_sku,
         coalesce(round(b.harga_rata * coalesce(r.beli_faktor, r.pricebook_faktor, 1), 2),
                  round(x.hpp * coalesce(r.pricebook_faktor, 1), 2),
                  round(f.harga * coalesce(r.beli_faktor, r.pricebook_faktor, 1), 2),
                  r.harga_beli) as hpp,
         round(x.hpp * coalesce(r.pricebook_faktor, 1), 2) as hpp_pb,
         coalesce(r.accurate_item_no, r.pricebook_kode) as beli_item_no,
         coalesce(r.beli_faktor, r.pricebook_faktor, 1) as beli_faktor,
         b.harga_rata as harga_beli_rata, b.n_faktur as beli_n_faktur, b.dari as beli_dari, b.sampai as beli_sampai,
         case when b.harga_rata is not null then 'rata-rata beli 12 bln'
              when x.hpp is not null then 'harga principal'
              when f.harga is not null then 'HPP average Finance'
              when r.harga_beli is not null then coalesce(r.harga_beli_sumber, 'isian Finance') end as hpp_sumber,
         round(f.harga * coalesce(r.beli_faktor, r.pricebook_faktor, 1), 2) as hpp_avg,
         r.harga_beli as hpp_manual
    from public.kso_reagent r
    join public.kso_analyzer a on a.id = r.analyzer_id
    left join lateral (
      select p.periode, p.row_no, p.kode, coalesce(s.nama_final, p.nama) as nama_final, s.hpp
        from public.product_pricelist p
        join public.product_pricelist_setup s on s.periode = p.periode and s.row_no = p.row_no
       where s.hpp is not null
         and ((r.pricebook_kode is not null and p.kode = r.pricebook_kode)
           or (r.pricebook_kode is null and r.pricebook_nama is not null and coalesce(s.nama_final, p.nama) = r.pricebook_nama)
           or (r.pricebook_kode is null and r.pricebook_nama is null and r.accurate_item_no is not null and p.kode = r.accurate_item_no))
       order by p.periode desc, p.row_no
       limit 1) x on true
    left join public.harga_beli_rata_v b on b.item_no = coalesce(r.accurate_item_no, r.pricebook_kode)
    left join public.hpp_average_finance f on f.item_no = coalesce(r.accurate_item_no, r.pricebook_kode)
  $v$;
  comment on view public.kso_reagent_hpp_v is
    '348: HPP per reagen Simulator KSO — rata-rata beli 12 bulan → harga principal (Setup Harga) → HPP average Finance → isian Finance.';
end $do$;

-- ---------- f. HPP per parameter ----------
do $do$
begin
  if to_regclass('public.kso_parameter') is null or to_regclass('public.product_pricelist') is null then return; end if;
  execute format($v$
  create or replace view public.kso_parameter_hpp_v as
  select p.id as parameter_id, p.grup, p.no, x.item_no as beli_item_no, x.faktor as beli_faktor,
         round(b.harga_rata * x.faktor, 2) as hpp_beli,
         round(public.kso_harga_principal(x.item_no) * x.faktor, 2) as hpp_pb,
         round(f.harga * x.faktor, 2) as hpp_avg,
         p.harga_beli as hpp_manual,
         coalesce(round(b.harga_rata * x.faktor, 2), round(public.kso_harga_principal(x.item_no) * x.faktor, 2),
                  round(f.harga * x.faktor, 2), p.harga_beli) as hpp,
         case when b.harga_rata is not null then 'rata-rata beli 12 bln'
              when public.kso_harga_principal(x.item_no) is not null then 'harga principal'
              when f.harga is not null then 'HPP average Finance'
              when p.harga_beli is not null then coalesce(p.harga_beli_sumber, 'isian Finance') end as hpp_sumber,
         b.n_faktur as beli_n_faktur, b.dari as beli_dari, b.sampai as beli_sampai
    from public.kso_parameter p
    left join lateral (
      select q.item_no, q.faktor from (
        select p.accurate_item_no as item_no, coalesce(p.beli_faktor, 1)::numeric as faktor, 0 as urut
         where p.accurate_item_no is not null
        %s
      ) q order by q.urut limit 1) x on true
    left join public.harga_beli_rata_v b on b.item_no = x.item_no
    left join public.hpp_average_finance f on f.item_no = x.item_no
  $v$,
  -- 284: parameter KK bertaut ke SKU Price Book/Accurate (satu SKU = faktor × kit Simulator)
  case when to_regclass('public.kso_parameter_sku') is not null then $s$
        union all
        select s.sku_kode, (1.0 / s.faktor)::numeric, 1 + (rb.item_no is null)::int
          from public.kso_parameter_sku s
          left join public.harga_beli_rata_v rb on rb.item_no = s.sku_kode
         where p.accurate_item_no is null and s.grup = p.grup and s.parameter = p.nama and s.faktor > 0
  $s$ else '' end);
  comment on view public.kso_parameter_hpp_v is
    '348: HPP per kit parameter Simulator KSO — rata-rata beli 12 bulan → harga principal → HPP average Finance → isian Finance.';
end $do$;

-- ---------- g. HPP per angka meta ----------
do $do$
begin
  if to_regclass('public.kso_meta_harga') is null then return; end if;
  execute $v$
  create or replace view public.kso_meta_hpp_v as
  select m.analyzer_id, m.meta_key, m.item_nos, coalesce(m.beli_faktor, 1) as beli_faktor,
         case when s.n > 0 and s.n_beli = s.n then round(s.beli * coalesce(m.beli_faktor, 1), 2) end as hpp_beli,
         case when s.n > 0 and s.n_pb = s.n then round(s.pb * coalesce(m.beli_faktor, 1), 2) end as hpp_pb,
         case when s.n > 0 and s.n_avg = s.n then round(s.avg * coalesce(m.beli_faktor, 1), 2) end as hpp_avg,
         m.harga_beli as hpp_manual,
         coalesce(case when s.n > 0 and s.n_beli = s.n then round(s.beli * coalesce(m.beli_faktor, 1), 2) end,
                  case when s.n > 0 and s.n_pb = s.n then round(s.pb * coalesce(m.beli_faktor, 1), 2) end,
                  case when s.n > 0 and s.n_avg = s.n then round(s.avg * coalesce(m.beli_faktor, 1), 2) end,
                  m.harga_beli) as hpp,
         case when s.n > 0 and s.n_beli = s.n then 'rata-rata beli 12 bln'
              when s.n > 0 and s.n_pb = s.n then 'harga principal'
              when s.n > 0 and s.n_avg = s.n then 'HPP average Finance'
              when m.harga_beli is not null then coalesce(m.harga_beli_sumber, 'isian Finance') end as hpp_sumber,
         s.n_faktur as beli_n_faktur
    from public.kso_meta_harga m
    left join lateral (
      select count(*) as n,
             count(b.harga_rata) as n_beli, sum(b.harga_rata) as beli,
             count(z.pb) as n_pb, sum(z.pb) as pb,
             count(f.harga) as n_avg, sum(f.harga) as avg,
             sum(b.n_faktur)::int as n_faktur
        from unnest(m.item_nos) i(item)
        left join public.harga_beli_rata_v b on b.item_no = i.item
        left join public.hpp_average_finance f on f.item_no = i.item
        cross join lateral (select public.kso_harga_principal(i.item) as pb) z
    ) s on true
  $v$;
  comment on view public.kso_meta_hpp_v is
    '348: HPP angka meta Simulator KSO (kontrol/kalibrator/paket reagen) — jumlah item penyusun; urutan sumber sama dengan reagen.';
end $do$;

-- ---------- h. campuran tes KK Bottom Line (isi 342 + HPP average Finance) ----------
do $do$
begin
  if to_regclass('public.kso_parameter_sku') is null or to_regclass('public.accurate_delivery_order') is null
     or to_regclass('public.kso_asset') is null or to_regclass('public.product_pricelist') is null
     or to_regclass('public.kso_parameter_mix_v') is null then return; end if;
  execute $v$
  create or replace view public.kso_parameter_mix_v as
  with f as (
    select distinct a.kode as analyzer, u.account_id
      from public.kso_analyzer a
      join public.kso_asset u
        on public.kso_jenis_kanonik(u.type_alat) || '|' || coalesce(nullif(btrim(u.nama_alat), ''), '(tanpa nama)') = a.model_key
     where a.kategori = 'CC' and u.aktif and u.in_populasi and u.account_id is not null
  ), kirim as (
    select f.analyzer, i.item_no, sum(i.qty) as kit
      from f join public.accurate_delivery_order d on d.customer_id = f.account_id
      join public.accurate_delivery_order_item i on i.delivery_id = d.id
     where d.trans_date >= current_date - 365
     group by 1, 2
  )
  select a.kode as analyzer, s.parameter, s.sku_kode, p.tests_per_kit * s.faktor as tes_per_kemasan,
         coalesce(k.kit, 0) as kit_12bln, coalesce(b.harga_rata, x.hpp, fa.harga)::numeric(16,2) as hpp,
         x.hpp::numeric(16,2) as hpp_pb, b.harga_rata as hpp_beli,  -- tipe kolom 342 dipertahankan
         case when b.harga_rata is not null then 'rata-rata beli 12 bln'
              when x.hpp is not null then 'harga principal'
              when fa.harga is not null then 'HPP average Finance' end as hpp_sumber,
         fa.harga::numeric(16,2) as hpp_avg
    from public.kso_analyzer a
    join public.kso_parameter p on p.grup = a.kategori
    join public.kso_parameter_sku s on s.grup = p.grup and s.parameter = p.nama
    left join kirim k on k.analyzer = a.kode and k.item_no = s.sku_kode
    left join lateral (select public.kso_harga_principal(s.sku_kode) as hpp) x on true
    left join public.harga_beli_rata_v b on b.item_no = s.sku_kode
    left join public.hpp_average_finance fa on fa.item_no = s.sku_kode
   where a.kategori = 'CC' and a.model_key is not null
  $v$;
end $do$;

-- ---------- izin ----------
do $do$
declare r text;
begin
  foreach r in array array['wrg_app', 'wrg_readonly'] loop
    if not exists (select 1 from pg_roles where rolname = r) then continue; end if;
    execute format('grant select on public.hpp_average_finance to %I', r);
    if to_regclass('public.kso_meta_harga') is not null then execute format('grant select on public.kso_meta_harga to %I', r); end if;
    if to_regclass('public.kso_reagent_hpp_v') is not null then execute format('grant select on public.kso_reagent_hpp_v to %I', r); end if;
    if to_regclass('public.kso_parameter_hpp_v') is not null then execute format('grant select on public.kso_parameter_hpp_v to %I', r); end if;
    if to_regclass('public.kso_meta_hpp_v') is not null then execute format('grant select on public.kso_meta_hpp_v to %I', r); end if;
    if to_regclass('public.kso_parameter_mix_v') is not null then execute format('grant select on public.kso_parameter_mix_v to %I', r); end if;
    execute format('grant execute on function public.kso_harga_principal(text) to %I', r);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'wrg_app') then
    execute 'grant insert, update, delete on public.hpp_average_finance to wrg_app';
    if to_regclass('public.kso_meta_harga') is not null then execute 'grant insert, update, delete on public.kso_meta_harga to wrg_app'; end if;
  end if;
end $do$;
