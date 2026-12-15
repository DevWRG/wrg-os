-- 350 — Schema kso terbaca oleh wrg_readonly (connector MCP baca-saja + gerbang SSH Direktur).
--
-- Sejak 227 wrg_readonly disamakan dengan `anon` di paket rujukan: tanpa hak sama sekali di kso.
-- Direktur kini membaca OS lewat connector Claude (docs/MCP-DIREKTUR.md, role wrg_readonly) dan
-- perlu melihat status usulan & putusan Komite KSO. Berkas ini membuka BACA saja:
--   1. USAGE schema + SELECT semua tabel/view + default privileges untuk tabel/view baru.
--   2. Policy RLS `baca_readonly` (using true) di setiap tabel kso ber-RLS. Tanpa ini GRANT saja
--      menghasilkan 0 baris tanpa error — semua policy 227 hanya `to wrg_app`, dan view kso
--      `security_invoker`, jadi ikut tersaring.
--      SENGAJA bukan `ALTER ROLE wrg_readonly BYPASSRLS`: 157 menegaskan NOBYPASSRLS sebagai
--      hardening tingkat cluster. Policy per tabel membatasi efeknya ke schema kso saja.
--   3. EXECUTE hanya untuk fungsi kso NON-volatile yang dipakai view kso (view security_invoker
--      memeriksa hak pemanggil). Fungsi tulis (`app_*`, volatile) tetap tertutup.
--
-- KEWAJIBAN BERKAS BERIKUTNYA: tabel kso baru yang meng-enable RLS juga wajib
--   create policy baca_readonly on kso.<t> for select to wrg_readonly using (true);
-- Dijaga uji scripts/qa/kso-komite/928_uji_baca_readonly.sql (tiap tabel ber-RLS wajib punya policy
-- ini, tiap view terbaca). GRANT SELECT-nya sudah otomatis lewat default privileges di bawah.
--
-- Pengguna wrg_readonly = SEMUA email di MCP_ALLOWED_EMAILS + pemegang kunci wrg-ro-gate. Siapa pun
-- di sana ikut membaca putusan_direksi_catatan, nomor WA AM (kso.am), dst.
--
-- 0. PRASYARAT KEAMANAN — EXECUTE PUBLIC dipindah ke wrg_app.
--    227 memasang `alter default privileges in schema kso revoke execute on functions from public`,
--    tetapi default privileges PER-SCHEMA hanya bisa MENAMBAH hak; hak bawaan PUBLIC tak tercabut.
--    Akibatnya fungsi kso sesudah 227 tanpa `revoke … from public` eksplisit bisa dieksekusi siapa
--    pun yang punya USAGE schema (terpantau: app_cocokkan_pks 242, app_verifikasi_volume 266 —
--    pembungkus tulis SECURITY DEFINER, dan GUC wrg.kso_user bisa diisi sendiri oleh pemanggil).
--    Selama ini tertutup karena hanya wrg_app yang punya USAGE. Berkas ini memberi USAGE ke
--    wrg_readonly, jadi celahnya ditutup lebih dulu: hak PUBLIC dicabut dan diberikan ke wrg_app,
--    sehingga perilaku aplikasi tidak berubah sedikit pun.
--
-- Idempoten: aman dijalankan ulang.

set client_min_messages = warning;

do $$ declare f regprocedure; begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'kso'
      and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.grantee = 0 and a.privilege_type = 'EXECUTE')
  loop
    execute format('grant execute on function %s to wrg_app', f);
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;

grant usage on schema kso to wrg_readonly;
grant select on all tables in schema kso to wrg_readonly;
alter default privileges in schema kso grant select on tables to wrg_readonly;

do $$ declare t text; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'kso' and c.relkind in ('r','p') and c.relrowsecurity loop
    execute format('drop policy if exists baca_readonly on kso.%I', t);
    execute format('create policy baca_readonly on kso.%I for select to wrg_readonly using (true)', t);
  end loop;
end $$;

do $$ declare f regprocedure; begin
  for f in
    select distinct p.oid::regprocedure
    from pg_depend d
    join pg_rewrite rw on rw.oid = d.objid and d.classid = 'pg_rewrite'::regclass
    join pg_class v on v.oid = rw.ev_class
    join pg_namespace vn on vn.oid = v.relnamespace and vn.nspname = 'kso'
    join pg_proc p on p.oid = d.refobjid and d.refclassid = 'pg_proc'::regclass
    join pg_namespace pn on pn.oid = p.pronamespace and pn.nspname = 'kso'
    where p.provolatile <> 'v'
  loop
    execute format('grant execute on function %s to wrg_readonly', f);
  end loop;
end $$;
