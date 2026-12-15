-- Uji migrasi 350: wrg_readonly (connector MCP + gerbang SSH Direktur) membaca SEMUA isi schema kso
-- tanpa tersaring RLS, dan tetap tak bisa menulis atau memanggil fungsi tulis. DB UJI saja.
-- Penjaga untuk berkas berikutnya: tabel kso ber-RLS tanpa policy baca_readonly = GAGAL di sini.
\set ON_ERROR_STOP on
set timezone = 'UTC';

create table if not exists uji.d928 (k text primary key, v bigint);
delete from uji.d928;
insert into uji.d928 values
  ('rencana',  (select count(*) from kso.rencana_kso)),
  ('putusan',  (select count(*) from kso.putusan_direksi_catatan)),
  ('pengguna', (select count(*) from kso.pengguna)),
  ('antrean',  (select count(*) from kso.v_antrean));
grant select on uji.d928 to wrg_readonly;

-- tiap tabel/view kso dibaca dengan hak pemanggil; kumpulkan yang gagal (biasanya EXECUTE fungsi kurang)
create or replace function uji.baca_semua_kso() returns text language plpgsql as $$
declare r record; gagal text := ''; begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'kso' and c.relkind in ('r','p','v','m') order by 1 loop
    begin
      execute format('select 1 from kso.%I limit 1', r.relname);
    exception when others then gagal := gagal || r.relname || ' (' || sqlerrm || '); ';
    end;
  end loop;
  return gagal;
end $$;
grant execute on function uji.baca_semua_kso() to wrg_readonly;

select uji.cek('Tiap tabel kso ber-RLS punya policy baca_readonly untuk wrg_readonly',
  not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'kso' and c.relkind in ('r','p') and c.relrowsecurity
                and not exists (select 1 from pg_policies p where p.schemaname = 'kso' and p.tablename = c.relname
                                  and p.policyname = 'baca_readonly' and 'wrg_readonly' = any(p.roles))));
select uji.cek('Tak ada fungsi kso yang bisa dieksekusi PUBLIC (default privileges per-schema 227 tak mencabutnya)',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'kso'
                and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                            where a.grantee = 0 and a.privilege_type = 'EXECUTE')));
select uji.cek('wrg_readonly tidak memegang EXECUTE fungsi kso volatile (fungsi tulis tetap tertutup)',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'kso' and p.provolatile = 'v' and p.prokind = 'f'
                and has_function_privilege('wrg_readonly', p.oid, 'execute')));
select uji.cek('wrg_readonly tidak BYPASSRLS (hardening 157 tetap)',
  not (select rolbypassrls from pg_roles where rolname = 'wrg_readonly'));

-- tabel baru sesudah 350 otomatis ter-GRANT (default privileges)
create table kso.uji_tabel_baru_928 (id int);
select uji.cek('Tabel kso baru otomatis ter-GRANT SELECT ke wrg_readonly',
  has_table_privilege('wrg_readonly', 'kso.uji_tabel_baru_928', 'select'));
drop table kso.uji_tabel_baru_928;

set role wrg_readonly;
select uji.cek('wrg_readonly (tanpa identitas) membaca SEMUA rencana, bukan 0 baris',
  (select count(*) from kso.rencana_kso) = (select v from uji.d928 where k = 'rencana') and (select v from uji.d928 where k = 'rencana') > 0);
select uji.cek('wrg_readonly membaca semua catatan Putusan Direksi',
  (select count(*) from kso.putusan_direksi_catatan) = (select v from uji.d928 where k = 'putusan'));
select uji.cek('wrg_readonly membaca kso.pengguna utuh',
  (select count(*) from kso.pengguna) = (select v from uji.d928 where k = 'pengguna'));
select uji.cek('v_antrean (security_invoker) sama dengan hasil owner',
  (select count(*) from kso.v_antrean) = (select v from uji.d928 where k = 'antrean'));
select uji.cek('Semua tabel & view kso terbaca wrg_readonly: ' || coalesce(nullif(uji.baca_semua_kso(), ''), 'ok'),
  uji.baca_semua_kso() = '');
select uji.harus_gagal('wrg_readonly tidak bisa mengubah rencana', 'update kso.rencana_kso set id = id', 'permission denied');
select uji.harus_gagal('wrg_readonly tidak bisa menghapus catatan Putusan Direksi', 'delete from kso.putusan_direksi_catatan', 'permission denied');
select uji.harus_gagal('wrg_readonly tidak bisa memutus atas nama Direksi', 'select kso.app_putus_direksi(2,''SETUJU'')', 'permission denied');
reset role;
