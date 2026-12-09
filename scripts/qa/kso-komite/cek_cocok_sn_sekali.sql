-- Cek migrasi 346 TERHADAP DATA ASLI tanpa meninggalkan jejak: simpan keluaran view lama ke tabel sementara,
-- jalankan berkas migrasi di DALAM transaksi, bandingkan, ukur, lalu ROLLBACK.
--   psql -d wrg_os_prod -f scripts/qa/kso-komite/cek_cocok_sn_sekali.sql      (sebagai owner, dari akar repo)
--   atau dari laptop: ssh wrg-db '/opt/homebrew/bin/psql -X -d wrg_os_prod -f -' < (gabungan berkas ini + 346)
-- Selama ±5 dtk transaksi memegang kunci view Bottom Line → jalankan di luar jam ramai.
-- Harapan: semua "beda_*" = 0.
\set ON_ERROR_STOP on
\pset pager off
begin;
set local statement_timeout = '120s';
\echo == ukur & simpan keluaran LAMA
\timing on
create temp table lama_unit as select * from public.kso_bottomline_unit_v;
create temp table lama_model as select * from public.kso_bottomline_model_v;
create temp table lama_porto as select * from public.kso_portofolio_unit_v;
\timing off
\echo == jalankan migrasi 346
\ir ../../../infra/postgres/init/346_kso_unit_v_cocok_sn_sekali.sql
\echo == ukur BARU
\timing on
create temp table baru_unit as select * from public.kso_bottomline_unit_v;
create temp table baru_model as select * from public.kso_bottomline_model_v;
create temp table baru_porto as select * from public.kso_portofolio_unit_v;
\timing off
\echo == beda (harus 0 semua)
select (select count(*) from (select * from lama_unit except all select * from baru_unit) x)
     + (select count(*) from (select * from baru_unit except all select * from lama_unit) x) as beda_unit,
       (select count(*) from (select * from lama_model except all select * from baru_model) x)
     + (select count(*) from (select * from baru_model except all select * from lama_model) x) as beda_model,
       (select count(*) from (select * from lama_porto except all select * from baru_porto) x)
     + (select count(*) from (select * from baru_porto except all select * from lama_porto) x) as beda_porto,
       (select count(*) from baru_unit) as baris_unit, (select count(hpp_sn) from baru_unit) as unit_ber_hpp,
       (select count(*) from baru_model) as baris_model, (select count(*) from baru_porto) as baris_porto;
rollback;
