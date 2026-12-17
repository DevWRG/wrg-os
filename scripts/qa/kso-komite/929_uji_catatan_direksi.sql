-- Uji migrasi 351: catatan putusan Direksi hanya untuk Direksi & Sekretaris KSO Forum, tiap pembukaan tercatat; syarat
-- terbaca semua. DB UJI saja, sesudah 928. Akun fiktif.
\set ON_ERROR_STOP on
set timezone = 'UTC';
create table if not exists public.app_user (id text primary key, email text, name text, role text not null, active boolean not null default true);
insert into public.app_user (id, email, name, role, active) values
  ('u-dir929', 'dir@uji.local', 'Direktur Uji', 'direktur', true), ('u-sek929', 'sek@uji.local', null, 'user', true),
  ('u-adm929', 'adm@uji.local', 'Admin Uji', 'admin', true), ('u-cad929', 'cad@uji.local', 'Cadangan Uji', 'user', true),
  ('u-dirnon929', 'non@uji.local', 'Direktur Nonaktif', 'direktur', false);
update public.kso_komite_pemegang set selesai = current_date where jabatan_kode in ('sekretaris_kso','cadangan_sekretaris_kso') and selesai is null;
insert into public.kso_komite_pemegang (jabatan_kode, user_id, mulai, dicatat_oleh) values
  ('sekretaris_kso', 'u-sek929', current_date, 'uji'), ('cadangan_sekretaris_kso', 'u-cad929', current_date, 'uji');

create table if not exists uji.d929 (k text primary key, v bigint);
insert into uji.d929 select 'r' || row_number() over (order by id), id from (select id from kso.rencana_kso order by id limit 2) x;
grant all on uji.d929 to wrg_app;
delete from kso.putusan_direksi_catatan where rencana_id in (select v from uji.d929);
delete from kso.pengecualian_pks where rencana_id in (select v from uji.d929);
update kso.rencana_kso set status = 'DIREKOMENDASIKAN' where id = (select v from uji.d929 where k = 'r1');
-- r2 = putusan bersyarat lama: syarat masih di catatan
insert into kso.putusan_direksi_catatan (rencana_id, putusan, catatan)
  values ((select v from uji.d929 where k = 'r2'), 'BERSYARAT', 'catatan lama berisi syarat');

-- Direksi memutus dengan syarat terpisah dari catatan
set role wrg_app;
select set_config('wrg.kso_user', 'u-dir929', false), set_config('wrg.kso_peran', 'direksi', false), set_config('wrg.kso_ref', '', false);
do $$ begin perform kso.app_putus_direksi((select v from uji.d929 where k = 'r1'), 'BERSYARAT', 'rahasia Direksi', 11000, 12000, 36,
  80000000, 1900, '{}', 15000, '  Bayar maksimal 60 hari  '); end $$;
select uji.cek('Syarat terpisah dari catatan & terbaca aplikasi langsung',
  (select syarat = 'Bayar maksimal 60 hari' and putusan = 'BERSYARAT' from kso.putusan_direksi_catatan where rencana_id = (select v from uji.d929 where k = 'r1')));
select uji.cek('Direktur membaca catatan', (select j->>'catatan' = 'rahasia Direksi' and (j->>'boleh')::boolean
  from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));
select uji.harus_gagal('Aplikasi tidak bisa SELECT catatan langsung, walau peran direksi', 'select catatan from kso.putusan_direksi_catatan', 'permission denied');
select uji.harus_gagal('Aplikasi tidak bisa SELECT catatan restu PKS langsung', 'select catatan_direksi from kso.pengecualian_pks', 'permission denied');
select uji.harus_gagal('Aplikasi tidak bisa membaca log pembuka', 'select * from kso.catatan_direksi_log', 'permission denied');
select uji.harus_gagal('Aplikasi tidak bisa menghapus log pembuka', 'delete from kso.catatan_direksi_log', 'permission denied');

-- Sekretaris: boleh; tab mana pun yang membuka usulan
select set_config('wrg.kso_user', 'u-sek929', false), set_config('wrg.kso_peran', 'sekretaris', false);
select uji.cek('Sekretaris KSO membaca catatan', (select j->>'catatan' = 'rahasia Direksi' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));

-- bukan pembaca: tab/peran tinggi tidak menolong, orangnya yang diperiksa
select set_config('wrg.kso_user', 'u-adm929', false), set_config('wrg.kso_peran', 'direksi', false);
select uji.cek('Admin di tab Direksi tidak membaca catatan', (select j = '{"boleh": false}' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));
select set_config('wrg.kso_user', 'u-cad929', false), set_config('wrg.kso_peran', 'sekretaris', false);
select uji.cek('Cadangan Sekretaris tidak membaca catatan', (select j = '{"boleh": false}' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));
select uji.harus_gagal('Cadangan Sekretaris tidak bisa menyalin syarat',
  format('select kso.app_isi_syarat_putusan(%s, ''x'')', (select v from uji.d929 where k = 'r2')), 'PERAN_TIDAK_BERWENANG');
select set_config('wrg.kso_user', 'u-dirnon929', false), set_config('wrg.kso_peran', 'direksi', false);
select uji.cek('Akun Direktur nonaktif tidak membaca catatan', (select j = '{"boleh": false}' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));
-- pembaca pun tetap dibatasi boleh_lihat (tab AM milik orang lain)
select set_config('wrg.kso_user', 'u-sek929', false), set_config('wrg.kso_peran', 'am', false), set_config('wrg.kso_ref', 'AM-TIDAK-ADA', false);
select uji.cek('Usulan di luar akses tab → catatan tidak keluar', (select j = '{"boleh": false}' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));

-- menyalin syarat putusan lama
select set_config('wrg.kso_peran', 'sekretaris', false), set_config('wrg.kso_ref', '', false);
select uji.harus_gagal('Syarat kosong ditolak', format('select kso.app_isi_syarat_putusan(%s, ''  '')', (select v from uji.d929 where k = 'r2')), 'SYARAT_WAJIB');
select kso.app_isi_syarat_putusan((select v from uji.d929 where k = 'r2'), 'Syarat salinan');
select uji.cek('Syarat putusan lama tersalin beserta penyalinnya', (select syarat = 'Syarat salinan' and syarat_disalin_oleh = 'sekretaris:u-sek929'
  from kso.putusan_direksi_catatan where rencana_id = (select v from uji.d929 where k = 'r2')));
select uji.harus_gagal('Syarat yang sudah ada tidak bisa ditimpa',
  format('select kso.app_isi_syarat_putusan(%s, ''lain'')', (select v from uji.d929 where k = 'r1')), 'SYARAT_TIDAK_BISA_DIISI');
reset role;

select uji.cek('Log berisi tepat dua pembukaan (Direktur, Sekretaris); yang ditolak tidak tercatat sebagai pembaca',
  (select array_agg(user_id || '/' || peran order by id) = '{u-dir929/direksi,u-sek929/sekretaris}' from kso.catatan_direksi_log));
set role wrg_readonly;
select uji.cek('Nama pembuka terbaca connector tanpa akses app_user (nama kosong → email)',
  (select array_agg(nama order by id) = array['Direktur Uji', 'sek@uji.local'] from kso.catatan_direksi_log));
select uji.cek('Log & catatan terbaca connector Direktur (wrg_readonly)',
  (select count(*) = 2 from kso.catatan_direksi_log) and exists (select 1 from kso.putusan_direksi_catatan where catatan = 'rahasia Direksi'));
reset role;
-- ganti Sekretaris di Susunan Komite = hak ikut pindah
update public.kso_komite_pemegang set selesai = current_date where user_id = 'u-sek929';
set role wrg_app;
select uji.cek('Mantan Sekretaris kehilangan akses catatan', (select j = '{"boleh": false}' from kso.app_catatan_direksi((select v from uji.d929 where k = 'r1')) j));
reset role;
