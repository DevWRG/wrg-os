-- 351 — F170 Komite KSO: catatan putusan Direksi hanya untuk Direksi & Sekretaris KSO Forum (mandat Direktur, Des 2026).
--
-- Sebelum ini siapa pun yang boleh membuka usulan (kso.boleh_lihat) ikut membaca catatan Direktur. Kini:
--   1. kso.putusan_direksi_catatan.catatan & kso.pengecualian_pks.catatan_direksi TIDAK lagi ter-GRANT ke wrg_app (hak per
--      kolom). Status, putusan, dan waktunya tetap terbaca semua yang boleh membuka usulan.
--   2. Satu-satunya jalan aplikasi membaca catatan = kso.app_catatan_direksi: memeriksa ORANGNYA (bukan tab yang dibuka),
--      lalu mencatat pembukaan di kso.catatan_direksi_log pada transaksi yang sama — tak ada catatan terkirim tanpa jejak.
--      Pembaca = akun aktif ber-role 'direktur' + pemegang aktif jabatan sekretaris_kso (menu Susunan Komite). Admin, superuser,
--      Ketua, dan Cadangan Sekretaris tidak termasuk; ganti Sekretaris di Susunan Komite = hak ikut pindah.
--   3. Kolom baru `syarat`: syarat putusan BERSYARAT dulu ditulis di catatan, padahal AM/Sekretariat/Admin Sales wajib
--      memenuhinya. Kini terpisah dan terbaca semua yang boleh membuka usulan. Putusan lama: disalin manual sekali lewat
--      kso.app_isi_syarat_putusan (tidak disalin otomatis — catatannya bisa memuat hal yang tak boleh terbuka).
--
-- wrg_readonly (connector Direktur, 350) tetap membaca semuanya langsung, jadi pembacaannya TIDAK masuk log ini; jejaknya
-- ada di log audit connector.
--
-- JEBAKAN berkas berikutnya: `grant select on all tables in schema kso to wrg_app` membuka lagi catatan (dijaga uji 929).
-- Idempoten: aman dijalankan ulang.

alter table kso.putusan_direksi_catatan
  add column if not exists syarat              text,
  add column if not exists syarat_disalin_oleh text;
comment on column kso.putusan_direksi_catatan.catatan is '351: hanya Direksi & Sekretaris KSO, lewat kso.app_catatan_direksi (tercatat).';
comment on column kso.putusan_direksi_catatan.syarat is '351: syarat putusan BERSYARAT — terbaca semua yang boleh membuka usulan.';
comment on column kso.putusan_direksi_catatan.syarat_disalin_oleh is '351: terisi bila syarat disalin dari catatan lama (peran:akun); NULL = ditulis saat memutus.';

-- ---------- log pembuka ----------
create table if not exists kso.catatan_direksi_log (
  id          bigserial primary key,
  rencana_id  bigint not null references kso.rencana_kso(id) on delete cascade,
  user_id     text not null,            -- app_user.id
  nama        text,                     -- disalin saat dibuka: connector (wrg_readonly) tak boleh membaca app_user
  peran       text,                     -- peran tab yang sedang dibuka
  at          timestamptz not null default now()
);
create index if not exists catatan_direksi_log_rencana on kso.catatan_direksi_log (rencana_id, at desc);
comment on table kso.catatan_direksi_log is '351: siapa membuka catatan putusan Direksi di dashboard, dan kapan.';
alter table kso.catatan_direksi_log enable row level security;
drop policy if exists baca_readonly on kso.catatan_direksi_log;
create policy baca_readonly on kso.catatan_direksi_log for select to wrg_readonly using (true);
revoke all on kso.catatan_direksi_log from wrg_app;      -- aplikasi menulis hanya lewat app_catatan_direksi
grant select on kso.catatan_direksi_log to wrg_readonly;

-- ---------- hak per kolom ----------
do $$ declare x record; kolom text; begin
  for x in select * from (values ('putusan_direksi_catatan', 'catatan'), ('pengecualian_pks', 'catatan_direksi')) v(tabel, rahasia) loop
    select string_agg(quote_ident(attname), ', ' order by attnum) into kolom from pg_attribute
     where attrelid = format('kso.%I', x.tabel)::regclass and attnum > 0 and not attisdropped and attname <> x.rahasia;
    execute format('revoke select on kso.%I from wrg_app', x.tabel);
    execute format('grant select (%s) on kso.%I to wrg_app', kolom, x.tabel);
  end loop;
end $$;

-- ---------- siapa yang boleh ----------
create or replace function kso.boleh_baca_catatan_direksi() returns boolean
language plpgsql stable security definer set search_path = kso, public as $$
declare v_uid text := kso.uid_saya();
begin
  if v_uid is null then return false; end if;
  return exists (select 1 from public.app_user u where u.id::text = v_uid and u.active
                   and (u.role = 'direktur'
                        or exists (select 1 from public.kso_komite_pemegang p
                                    where p.user_id = v_uid and p.jabatan_kode = 'sekretaris_kso' and p.selesai is null)));
end $$;

-- {boleh, catatan, pengecualian: {id: catatan}}; log hanya bila ada catatan yang benar-benar dikirim
create or replace function kso.app_catatan_direksi(p_id bigint) returns jsonb
language plpgsql security definer set search_path = kso, public as $$
declare v_catatan text; v_pks jsonb;
begin
  if not kso.boleh_baca_catatan_direksi() or not kso.boleh_lihat(p_id) then return jsonb_build_object('boleh', false); end if;
  select nullif(btrim(catatan), '') into v_catatan from kso.putusan_direksi_catatan where rencana_id = p_id;
  select jsonb_object_agg(id::text, catatan_direksi) into v_pks from kso.pengecualian_pks
   where rencana_id = p_id and nullif(btrim(catatan_direksi), '') is not null;
  if v_catatan is not null or v_pks is not null then
    insert into kso.catatan_direksi_log (rencana_id, user_id, nama, peran)
    select p_id, kso.uid_saya(), coalesce(u.name, u.email), kso.peran_saya() from public.app_user u where u.id::text = kso.uid_saya();
  end if;
  return jsonb_build_object('boleh', true, 'catatan', v_catatan, 'pengecualian', coalesce(v_pks, '{}'::jsonb));
end $$;

-- ---------- syarat ----------
-- tanda tangan lama dibuang supaya tak ada dua versi; argumen baru punya default → pemanggil 10 argumen tetap jalan
drop function if exists kso.app_putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric);
drop function if exists kso.putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric);
drop function if exists kso.app_putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric, text);
drop function if exists kso.putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric, text);

create function kso.putus_direksi(p_id bigint, p_putusan kso.putusan_direksi, p_catatan text default null,
  p_lantai numeric default null, p_target numeric default null, p_tenor_maks int default null,
  p_capex_maks numeric default null, p_volume_min int default null, p_klausul_dilarang text[] default '{}',
  p_pembuka numeric default null, p_syarat text default null)
returns kso.status_rencana language plpgsql as $$
declare v_status kso.status_rencana; v_vol int; v_am numeric; v_pembuka numeric; v_usulan numeric;
begin
  select status, volume_estimasi, harga_per_test into v_status, v_vol, v_usulan from kso.rencana_kso where id = p_id for update;
  if v_status not in ('DIREKOMENDASIKAN','DIREKOMENDASIKAN_BERSYARAT','TIDAK_DIREKOMENDASIKAN') then
    raise exception 'BELUM_ADA_USULAN_KOMITE: status %', v_status; end if;
  if p_putusan <> 'TOLAK' and (p_lantai is null or p_target is null or p_tenor_maks is null
                               or p_capex_maks is null or p_volume_min is null) then
    raise exception 'MANDAT_TIDAK_LENGKAP' using hint =
      'Setuju atau Bersyarat wajib menetapkan lantai harga, harga pembuka, tenor maks, capex maks, dan volume minimum (SK Pasal 11 ayat 2).';
  end if;
  insert into kso.putusan_direksi_catatan (rencana_id, putusan, catatan, syarat, at)
  values (p_id, p_putusan, p_catatan, case when p_putusan = 'BERSYARAT' then nullif(btrim(p_syarat), '') end, now())
    on conflict (rencana_id) do update set putusan = excluded.putusan, catatan = excluded.catatan,
      syarat = excluded.syarat, syarat_disalin_oleh = null, at = now();
  if p_putusan = 'TOLAK' then perform kso.ubah_status(p_id, 'DITOLAK_DIREKSI', 'direksi'); return 'DITOLAK_DIREKSI'; end if;
  if exists (select 1 from kso.rencana_kso r join kso.faskes f on f.id = r.faskes_id join kso.grup_mitra g on g.grup = f.grup
              where r.id = p_id and (coalesce(g.rating_terburuk,1) >= 4 or g.pks_lengkap is false)) then
    raise exception 'GRUP_DIBEKUKAN' using hint = 'SK Pasal 14 ayat 2 dan Pasal 16 ayat 3: tidak ada belanja modal baru ke grup ini sampai perbaikan selesai.';
  end if;
  -- pembuka kosong = @GPM 55% di volume usulan, tak pernah di bawah target maupun di bawah harga usulan AM (272)
  select ceil(harga_am / 100) * 100 into v_am from kso.hitung_gpm(p_id);
  v_pembuka := coalesce(p_pembuka, greatest(v_am, p_target, v_usulan), p_target);
  if p_target < p_lantai or v_pembuka < p_target then
    raise exception 'MANDAT_URUTAN_HARGA' using hint = 'Harga pembuka ≥ target ≥ batas bawah (lantai).';
  end if;
  insert into kso.mandat (rencana_id, harga_lantai, harga_target, harga_pembuka, volume_terbukti, tenor_maks_bulan, capex_maks,
                          volume_minimum, klausul_dilarang, berlaku_sampai, sumber)
  values (p_id, p_lantai, p_target, v_pembuka, v_vol, p_tenor_maks, p_capex_maks, p_volume_min, p_klausul_dilarang,
          kso.hari_ini() + kso.param('mandat_berlaku_hari')::int, 'direksi')
  on conflict (rencana_id) do update set harga_lantai = excluded.harga_lantai, harga_target = excluded.harga_target,
     harga_pembuka = excluded.harga_pembuka, volume_terbukti = excluded.volume_terbukti,
     tenor_maks_bulan = excluded.tenor_maks_bulan, capex_maks = excluded.capex_maks, volume_minimum = excluded.volume_minimum,
     klausul_dilarang = excluded.klausul_dilarang, berlaku_sampai = excluded.berlaku_sampai, sumber = 'direksi', terbit_at = now();
  perform kso.ubah_status(p_id, 'MANDAT_TERBIT', 'direksi'); return 'MANDAT_TERBIT';
end $$;

create function kso.app_putus_direksi(p_id bigint, p_putusan kso.putusan_direksi, p_catatan text default null,
  p_lantai numeric default null, p_target numeric default null, p_tenor_maks int default null,
  p_capex_maks numeric default null, p_volume_min int default null, p_klausul_dilarang text[] default '{}',
  p_pembuka numeric default null, p_syarat text default null)
returns kso.status_rencana language plpgsql security definer set search_path = kso, public as $$
begin perform kso.wajib_peran('direksi');
      return kso.putus_direksi(p_id, p_putusan, p_catatan, p_lantai, p_target, p_tenor_maks, p_capex_maks, p_volume_min,
                               p_klausul_dilarang, p_pembuka, p_syarat); end $$;

-- putusan BERSYARAT sebelum 351: syarat disalin sekali oleh orang yang boleh membaca catatannya; tak bisa menimpa
create or replace function kso.app_isi_syarat_putusan(p_id bigint, p_syarat text) returns void
language plpgsql security definer set search_path = kso, public as $$
begin
  perform kso.wajib_peran('direksi', 'sekretaris');
  if not kso.boleh_baca_catatan_direksi() then raise exception 'PERAN_TIDAK_BERWENANG: bukan Direksi/Sekretaris KSO'; end if;
  if nullif(btrim(coalesce(p_syarat, '')), '') is null then raise exception 'SYARAT_WAJIB'; end if;
  if length(p_syarat) > 5000 then raise exception 'ALASAN_TERLALU_PANJANG'; end if;
  update kso.putusan_direksi_catatan set syarat = btrim(p_syarat), syarat_disalin_oleh = kso.peran_saya() || ':' || kso.uid_saya()
   where rencana_id = p_id and putusan = 'BERSYARAT' and syarat is null;
  if not found then raise exception 'SYARAT_TIDAK_BISA_DIISI'; end if;
end $$;

revoke execute on function
  kso.boleh_baca_catatan_direksi(), kso.app_catatan_direksi(bigint), kso.app_isi_syarat_putusan(bigint, text),
  kso.putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric, text),
  kso.app_putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric, text) from public;
grant execute on function
  kso.app_catatan_direksi(bigint), kso.app_isi_syarat_putusan(bigint, text),
  kso.app_putus_direksi(bigint, kso.putusan_direksi, text, numeric, numeric, int, numeric, int, text[], numeric, text) to wrg_app;
