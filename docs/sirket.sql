-- pervay · şirket alanı (1. aşama)
-- Şirket içi, uçtan uca şifreli yazışma. Bu dosya kendi Supabase / PostgreSQL kurulumunuzda
-- bir kez çalıştırılır (Supabase: SQL Editor → çalıştır). pgcrypto eklentisi gerekir.
--
-- Sunucu neyi görür: alan adı, üyelerin adı/unvanı/rolü, kanal adları, kimin hangi kanalda
-- olduğu, mesajların ne zaman gönderildiği. Neyi göremez: mesaj içerikleri ve kanal anahtarları.
-- Her cihaz kendi X25519 anahtar çiftini üretir; kanal anahtarı her üyenin açık anahtarıyla
-- ayrı ayrı şifrelenip saklanır. Tablolar tarayıcıya kapalıdır; erişim yalnızca aşağıdaki
-- SECURITY DEFINER fonksiyonlarıyla, cihaz jetonu doğrulanarak yapılır.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.sirket_alanlar (
  id uuid primary key default gen_random_uuid(),
  ad text not null check (char_length(ad) between 2 and 60),
  saklama_gun integer not null default 7 check (saklama_gun in (0, 1, 7, 30, 90)),
  created_at timestamptz not null default now()
);

create table if not exists public.sirket_uyeler (
  id uuid primary key default gen_random_uuid(),
  alan_id uuid not null references public.sirket_alanlar(id) on delete cascade,
  ad text not null check (char_length(ad) between 2 and 40),
  unvan text not null default '' check (char_length(unvan) <= 60),
  rol text not null check (rol in ('yonetici', 'uye')),
  durum text not null check (durum in ('bekliyor', 'aktif')),
  jeton_ozet text not null unique,
  acik_anahtar text not null check (char_length(acik_anahtar) between 40 and 60),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists sirket_uyeler_alan_idx on public.sirket_uyeler (alan_id);

create table if not exists public.sirket_davetler (
  ozet text primary key,
  alan_id uuid not null references public.sirket_alanlar(id) on delete cascade,
  olusturan uuid references public.sirket_uyeler(id) on delete set null,
  expires_at timestamptz not null,
  kullanildi boolean not null default false
);

create table if not exists public.sirket_kanallar (
  id uuid primary key default gen_random_uuid(),
  alan_id uuid not null references public.sirket_alanlar(id) on delete cascade,
  ad text not null check (char_length(ad) between 1 and 40),
  surum integer not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists sirket_kanallar_alan_idx on public.sirket_kanallar (alan_id);

create table if not exists public.sirket_kanal_uyeler (
  kanal_id uuid not null references public.sirket_kanallar(id) on delete cascade,
  uye_id uuid not null references public.sirket_uyeler(id) on delete cascade,
  primary key (kanal_id, uye_id)
);

create table if not exists public.sirket_kanal_anahtarlar (
  kanal_id uuid not null references public.sirket_kanallar(id) on delete cascade,
  uye_id uuid not null references public.sirket_uyeler(id) on delete cascade,
  surum integer not null,
  sarili text not null check (char_length(sarili) between 40 and 400),
  primary key (kanal_id, uye_id, surum)
);

create table if not exists public.sirket_mesajlar (
  id bigserial primary key,
  kanal_id uuid not null references public.sirket_kanallar(id) on delete cascade,
  uye_id uuid references public.sirket_uyeler(id) on delete set null,
  uye_ad text not null,
  surum integer not null,
  govde text not null check (char_length(govde) between 1 and 12000),
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
create index if not exists sirket_mesajlar_kanal_idx on public.sirket_mesajlar (kanal_id, id);
create index if not exists sirket_mesajlar_expires_idx on public.sirket_mesajlar (expires_at);

alter table public.sirket_alanlar enable row level security;
alter table public.sirket_uyeler enable row level security;
alter table public.sirket_davetler enable row level security;
alter table public.sirket_kanallar enable row level security;
alter table public.sirket_kanal_uyeler enable row level security;
alter table public.sirket_kanal_anahtarlar enable row level security;
alter table public.sirket_mesajlar enable row level security;
revoke all on public.sirket_alanlar, public.sirket_uyeler, public.sirket_davetler,
  public.sirket_kanallar, public.sirket_kanal_uyeler, public.sirket_kanal_anahtarlar,
  public.sirket_mesajlar from anon, authenticated;

-- Yardımcılar ---------------------------------------------------------------------------

create or replace function public.sirket_ozet(p text)
returns text language sql immutable set search_path to 'public', 'extensions' as $$
  select encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex')
$$;

-- Cihaz jetonunu doğrular, üyeyi döndürür. p_aktif: yalnızca onaylı üyeye izin ver.
create or replace function public.sirket_yetki(p_alan uuid, p_uye uuid, p_jeton text, p_aktif boolean default true)
returns public.sirket_uyeler language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype;
begin
  select * into v from sirket_uyeler
    where id = p_uye and alan_id = p_alan and jeton_ozet = sirket_ozet(p_jeton);
  if not found then raise exception 'yetkisiz'; end if;
  if p_aktif and v.durum <> 'aktif' then raise exception 'onay_bekleniyor'; end if;
  update sirket_uyeler set last_seen = now() where id = v.id;
  return v;
end $$;

create or replace function public.sirket_yonetici(p_alan uuid, p_uye uuid, p_jeton text)
returns public.sirket_uyeler language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton);
begin
  if v.rol <> 'yonetici' then raise exception 'yonetici_degil'; end if;
  return v;
end $$;

-- Kanal anahtarlarını yazar: p_sarililar = [{"uye": uuid, "sarili": text}, ...]
create or replace function public.sirket_anahtar_yaz(p_alan uuid, p_kanal uuid, p_surum integer, p_sarililar jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_sarililar, '[]'::jsonb)) loop
    if not exists (select 1 from sirket_uyeler where id = (r->>'uye')::uuid and alan_id = p_alan and durum = 'aktif') then
      raise exception 'uye_yok';
    end if;
    insert into sirket_kanal_uyeler (kanal_id, uye_id) values (p_kanal, (r->>'uye')::uuid) on conflict do nothing;
    insert into sirket_kanal_anahtarlar (kanal_id, uye_id, surum, sarili)
      values (p_kanal, (r->>'uye')::uuid, p_surum, r->>'sarili')
      on conflict (kanal_id, uye_id, surum) do update set sarili = excluded.sarili;
  end loop;
end $$;

-- Alan kurma -----------------------------------------------------------------------------

create or replace function public.sirket_alan_kur(p_ad text, p_uye_ad text, p_unvan text, p_jeton text, p_acik text, p_genel_sarili text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_alan uuid; v_uye uuid; v_kanal uuid;
begin
  if char_length(coalesce(p_jeton, '')) < 32 then raise exception 'jeton_gecersiz'; end if;
  insert into sirket_alanlar (ad) values (btrim(p_ad)) returning id into v_alan;
  insert into sirket_uyeler (alan_id, ad, unvan, rol, durum, jeton_ozet, acik_anahtar)
    values (v_alan, btrim(p_uye_ad), btrim(coalesce(p_unvan, '')), 'yonetici', 'aktif', sirket_ozet(p_jeton), p_acik)
    returning id into v_uye;
  insert into sirket_kanallar (alan_id, ad) values (v_alan, 'genel') returning id into v_kanal;
  perform sirket_anahtar_yaz(v_alan, v_kanal, 1, jsonb_build_array(jsonb_build_object('uye', v_uye, 'sarili', p_genel_sarili)));
  return jsonb_build_object('alan', v_alan, 'uye', v_uye, 'kanal', v_kanal);
end $$;

-- Davetler -------------------------------------------------------------------------------

create or replace function public.sirket_davet_olustur(p_alan uuid, p_uye uuid, p_jeton text, p_davet text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yonetici(p_alan, p_uye, p_jeton);
begin
  if char_length(coalesce(p_davet, '')) < 32 then raise exception 'davet_gecersiz'; end if;
  delete from sirket_davetler where expires_at < now() or kullanildi;
  insert into sirket_davetler (ozet, alan_id, olusturan, expires_at)
    values (sirket_ozet(p_davet), p_alan, v.id, now() + interval '7 days');
end $$;

create or replace function public.sirket_davet_bilgi(p_davet text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v record;
begin
  select a.id, a.ad into v from sirket_davetler d join sirket_alanlar a on a.id = d.alan_id
    where d.ozet = sirket_ozet(p_davet) and not d.kullanildi and d.expires_at > now();
  if not found then raise exception 'davet_gecersiz'; end if;
  return jsonb_build_object('alan', v.id, 'ad', v.ad);
end $$;

create or replace function public.sirket_katil(p_davet text, p_ad text, p_unvan text, p_jeton text, p_acik text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_alan uuid; v_uye uuid;
begin
  if char_length(coalesce(p_jeton, '')) < 32 then raise exception 'jeton_gecersiz'; end if;
  update sirket_davetler set kullanildi = true
    where ozet = sirket_ozet(p_davet) and not kullanildi and expires_at > now()
    returning alan_id into v_alan;
  if v_alan is null then raise exception 'davet_gecersiz'; end if;
  insert into sirket_uyeler (alan_id, ad, unvan, rol, durum, jeton_ozet, acik_anahtar)
    values (v_alan, btrim(p_ad), btrim(coalesce(p_unvan, '')), 'uye', 'bekliyor', sirket_ozet(p_jeton), p_acik)
    returning id into v_uye;
  return jsonb_build_object('alan', v_alan, 'uye', v_uye);
end $$;

-- Durum: alan, kanallar, üyeler ve bu cihazın anahtarları ------------------------------------

create or replace function public.sirket_durum(p_alan uuid, p_uye uuid, p_jeton text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton, false);
begin
  if v.durum <> 'aktif' then
    return jsonb_build_object('ben', jsonb_build_object('id', v.id, 'ad', v.ad, 'rol', v.rol, 'durum', v.durum),
      'alan', (select jsonb_build_object('ad', ad) from sirket_alanlar where id = p_alan));
  end if;
  return jsonb_build_object(
    'ben', jsonb_build_object('id', v.id, 'ad', v.ad, 'unvan', v.unvan, 'rol', v.rol, 'durum', v.durum),
    'alan', (select jsonb_build_object('ad', ad, 'saklama_gun', saklama_gun) from sirket_alanlar where id = p_alan),
    'uyeler', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'ad', ad, 'unvan', unvan, 'rol', rol,
        'durum', durum, 'acik', acik_anahtar, 'son', last_seen) order by created_at)
      from sirket_uyeler where alan_id = p_alan), '[]'::jsonb),
    'kanallar', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'ad', k.ad, 'surum', k.surum,
        'uyeler', (select coalesce(jsonb_agg(ku.uye_id), '[]'::jsonb) from sirket_kanal_uyeler ku where ku.kanal_id = k.id),
        'son_mesaj', (select max(m.id) from sirket_mesajlar m where m.kanal_id = k.id)) order by k.created_at)
      from sirket_kanallar k
      where k.alan_id = p_alan and exists (select 1 from sirket_kanal_uyeler ku where ku.kanal_id = k.id and ku.uye_id = v.id)), '[]'::jsonb),
    'anahtarlar', coalesce((select jsonb_agg(jsonb_build_object('kanal', kanal_id, 'surum', surum, 'sarili', sarili))
      from sirket_kanal_anahtarlar where uye_id = v.id), '[]'::jsonb)
  );
end $$;

-- Yönetici işlemleri -----------------------------------------------------------------------

create or replace function public.sirket_uye_onayla(p_alan uuid, p_uye uuid, p_jeton text, p_hedef uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform sirket_yonetici(p_alan, p_uye, p_jeton);
  update sirket_uyeler set durum = 'aktif' where id = p_hedef and alan_id = p_alan;
end $$;

-- Üyeyi çıkarır. Çıkarılan kişinin bulunduğu kanalların anahtarı istemci tarafından yenilenmeli
-- (sirket_anahtar_yenile); dönen liste o kanallardır.
create or replace function public.sirket_uye_cikar(p_alan uuid, p_uye uuid, p_jeton text, p_hedef uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yonetici(p_alan, p_uye, p_jeton); v_kanallar jsonb;
begin
  if p_hedef = v.id then raise exception 'kendini_cikaramazsin'; end if;
  select coalesce(jsonb_agg(kanal_id), '[]'::jsonb) into v_kanallar from sirket_kanal_uyeler where uye_id = p_hedef;
  delete from sirket_uyeler where id = p_hedef and alan_id = p_alan;
  return v_kanallar;
end $$;

create or replace function public.sirket_rol(p_alan uuid, p_uye uuid, p_jeton text, p_hedef uuid, p_rol text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform sirket_yonetici(p_alan, p_uye, p_jeton);
  if p_rol not in ('yonetici', 'uye') then raise exception 'rol_gecersiz'; end if;
  if p_rol = 'uye' and (select count(*) from sirket_uyeler where alan_id = p_alan and rol = 'yonetici' and id <> p_hedef) = 0 then
    raise exception 'son_yonetici';
  end if;
  update sirket_uyeler set rol = p_rol where id = p_hedef and alan_id = p_alan and durum = 'aktif';
end $$;

create or replace function public.sirket_saklama(p_alan uuid, p_uye uuid, p_jeton text, p_gun integer)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform sirket_yonetici(p_alan, p_uye, p_jeton);
  update sirket_alanlar set saklama_gun = p_gun where id = p_alan;
end $$;

create or replace function public.sirket_alan_sil(p_alan uuid, p_uye uuid, p_jeton text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform sirket_yonetici(p_alan, p_uye, p_jeton);
  delete from sirket_alanlar where id = p_alan;
end $$;

-- Kanallar ---------------------------------------------------------------------------------

create or replace function public.sirket_kanal_olustur(p_alan uuid, p_uye uuid, p_jeton text, p_ad text, p_sarililar jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton); v_kanal uuid;
begin
  insert into sirket_kanallar (alan_id, ad) values (p_alan, btrim(p_ad)) returning id into v_kanal;
  perform sirket_anahtar_yaz(p_alan, v_kanal, 1, p_sarililar);
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = v_kanal and uye_id = v.id) then
    raise exception 'kendini_ekle';
  end if;
  return v_kanal;
end $$;

-- Kanala kişi ekler (o anki sürüm anahtarı yeni kişi için sarılmış olarak gelir).
create or replace function public.sirket_kanal_uye_ekle(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_hedef uuid, p_sarili text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton); v_surum integer;
begin
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = v.id) then
    raise exception 'kanalda_degilsin';
  end if;
  select surum into v_surum from sirket_kanallar where id = p_kanal and alan_id = p_alan;
  perform sirket_anahtar_yaz(p_alan, p_kanal, v_surum, jsonb_build_array(jsonb_build_object('uye', p_hedef, 'sarili', p_sarili)));
end $$;

-- Kanaldan ayrılma / çıkarma: çağıran kanalda olmalı. Ardından anahtar yenilenmeli.
create or replace function public.sirket_kanal_uye_cikar(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_hedef uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton);
begin
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = v.id) then
    raise exception 'kanalda_degilsin';
  end if;
  if p_hedef <> v.id and v.rol <> 'yonetici' then raise exception 'yonetici_degil'; end if;
  delete from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = p_hedef;
  delete from sirket_kanal_anahtarlar where kanal_id = p_kanal and uye_id = p_hedef;
end $$;

-- Anahtar yenileme: yeni sürüm, kanaldaki herkes için sarılmış anahtarlarla gelir.
create or replace function public.sirket_anahtar_yenile(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_surum integer, p_sarililar jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton); v_eski integer; v_eksik integer;
begin
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = v.id) then
    raise exception 'kanalda_degilsin';
  end if;
  select surum into v_eski from sirket_kanallar where id = p_kanal and alan_id = p_alan for update;
  if p_surum <> v_eski + 1 then raise exception 'surum_gecersiz'; end if;
  -- yeni anahtar yalnızca şu anki kanal üyelerine verilebilir ve hepsine verilmelidir
  select count(*) into v_eksik from sirket_kanal_uyeler ku
    where ku.kanal_id = p_kanal and not exists (
      select 1 from jsonb_array_elements(p_sarililar) r where (r->>'uye')::uuid = ku.uye_id);
  if v_eksik > 0 then raise exception 'eksik_anahtar'; end if;
  if exists (select 1 from jsonb_array_elements(p_sarililar) r where not exists (
      select 1 from sirket_kanal_uyeler ku where ku.kanal_id = p_kanal and ku.uye_id = (r->>'uye')::uuid)) then
    raise exception 'fazla_anahtar';
  end if;
  update sirket_kanallar set surum = p_surum where id = p_kanal;
  perform sirket_anahtar_yaz(p_alan, p_kanal, p_surum, p_sarililar);
end $$;

-- Mesajlar ---------------------------------------------------------------------------------

create or replace function public.sirket_mesaj_gonder(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_surum integer, p_govde text)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton); v_gun integer; v_id bigint;
begin
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = v.id) then
    raise exception 'kanalda_degilsin';
  end if;
  if p_surum <> (select surum from sirket_kanallar where id = p_kanal) then raise exception 'surum_eski'; end if;
  select saklama_gun into v_gun from sirket_alanlar where id = p_alan;
  insert into sirket_mesajlar (kanal_id, uye_id, uye_ad, surum, govde, expires_at)
    values (p_kanal, v.id, v.ad, p_surum, p_govde,
      case when v_gun = 0 then null else now() + make_interval(days => v_gun) end)
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.sirket_mesajlar(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_sonra bigint default 0)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton);
begin
  if not exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = v.id) then
    raise exception 'kanalda_degilsin';
  end if;
  delete from sirket_mesajlar where expires_at < now();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'uye', uye_id, 'ad', uye_ad, 'surum', surum,
      'govde', govde, 'zaman', created_at, 'bitis', expires_at) order by id)
    from (select * from sirket_mesajlar where kanal_id = p_kanal and id > coalesce(p_sonra, 0) order by id limit 300) m), '[]'::jsonb);
end $$;

-- Yetkiler: yalnızca dışarıya açık fonksiyonlar çağrılabilir ---------------------------------

revoke all on function public.sirket_yetki(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.sirket_yonetici(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.sirket_anahtar_yaz(uuid, uuid, integer, jsonb) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'sirket_alan_kur(text, text, text, text, text, text)',
    'sirket_davet_olustur(uuid, uuid, text, text)',
    'sirket_davet_bilgi(text)',
    'sirket_katil(text, text, text, text, text)',
    'sirket_durum(uuid, uuid, text)',
    'sirket_uye_onayla(uuid, uuid, text, uuid)',
    'sirket_uye_cikar(uuid, uuid, text, uuid)',
    'sirket_rol(uuid, uuid, text, uuid, text)',
    'sirket_saklama(uuid, uuid, text, integer)',
    'sirket_alan_sil(uuid, uuid, text)',
    'sirket_kanal_olustur(uuid, uuid, text, text, jsonb)',
    'sirket_kanal_uye_ekle(uuid, uuid, text, uuid, uuid, text)',
    'sirket_kanal_uye_cikar(uuid, uuid, text, uuid, uuid)',
    'sirket_anahtar_yenile(uuid, uuid, text, uuid, integer, jsonb)',
    'sirket_mesaj_gonder(uuid, uuid, text, uuid, integer, text)',
    'sirket_mesajlar(uuid, uuid, text, uuid, bigint)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
