-- pounfy · tek parça veritabanı kurulumu (otomatik üretilir: npm run kurulum:sql)
-- Sırasıyla docs/oda.sql, docs/muhur.sql ve docs/sirket.sql dosyalarının birleşimidir.
-- Boş bir Supabase projesinde SQL Editor'e yapıştırıp bir kez çalıştırın.

-- pounfy · gizli oda
-- Kod ve parolayla açılan geçici sohbet odaları. Bu dosya kendi Supabase / PostgreSQL
-- kurulumunuzda bir kez çalıştırılır (Supabase: SQL Editor → çalıştır). pgcrypto gerekir.
-- Sıra: önce bu dosya, sonra docs/muhur.sql, sonra (isteğe bağlı) docs/sirket.sql.
-- Hepsi tek parça olarak docs/kurulum.sql içindedir.
--
-- Sunucu neyi görür: oda kodunun SHA-256 özeti, paroladan cihazda türetilen giriş anahtarının
-- bcrypt özeti, şifreli mahlas ve şifreli mesaj gövdesi, zamanlar. Neyi göremez: oda kodu,
-- parola, mahlas ve mesaj içerikleri (bunlar tarayıcıda şifrelenir; src/lib/sifre.ts).
-- Tablolar tarayıcıya kapalıdır; erişim yalnızca aşağıdaki SECURITY DEFINER fonksiyonlarıyla olur.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.rooms (
  code text primary key
    check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(code) between 3 and 64),
  password_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  destroyed_at timestamptz,
  ended text,
  kilit_zorunlu boolean not null default false,
  gizli_mod boolean not null default false,
  oda_saat integer not null default 48 check (oda_saat in (6, 12, 24, 48, 72)),
  mesaj_sn integer not null default 86400 check (mesaj_sn in (30, 300, 3600, 86400))
);

create table if not exists public.room_members (
  room_code text not null references public.rooms(code) on delete cascade,
  member_id uuid not null,
  name text not null check (char_length(name) between 1 and 400),
  last_seen timestamptz not null default now(),
  tone smallint not null default 0,
  rol text not null default 'uye' check (rol in ('kurucu', 'yonetici', 'uye')),
  joined_at timestamptz not null default now(),
  primary key (room_code, member_id)
);

create table if not exists public.room_messages (
  id bigint generated always as identity primary key,
  room_code text not null references public.rooms(code) on delete cascade,
  member_id uuid not null,
  name text not null,
  body text not null check (char_length(body) between 1 and 12000),
  created_at timestamptz not null default now(),
  tone smallint not null default 0,
  expires_at timestamptz not null default (now() + interval '1 day')
);
create index if not exists room_messages_room_idx on public.room_messages (room_code, id);
create index if not exists room_messages_expires_idx on public.room_messages (expires_at);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_messages enable row level security;
revoke all on public.rooms, public.room_members, public.room_messages from anon, authenticated;

-- Süresi dolan mesajları ve odaları siler. Her oda çağrısında çalışır; zamanlayıcı gerekmez.
create or replace function public.room_cleanup()
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  delete from room_messages where expires_at < now();
  update rooms set destroyed_at = now(), ended = 'oda_suresi_doldu'
    where destroyed_at is null and created_at + make_interval(hours => oda_saat) < now();
  delete from room_members m using rooms r where m.room_code = r.code and r.destroyed_at is not null;
  delete from room_messages x using rooms r where x.room_code = r.code and r.destroyed_at is not null;
  delete from room_members where last_seen < now() - interval '2 minutes';
  delete from rooms r where not exists (select 1 from room_members m where m.room_code = r.code)
    and r.created_at < now() - interval '2 minutes'
    and (r.destroyed_at is null or r.destroyed_at < now() - interval '3 minutes');
end $function$;

-- Parolayı doğrular; oda yoksa bu parolayla açar. 10 yanlış denemede oda 10 dakika kilitlenir.
create or replace function public.room_check(p_code text, p_password text)
returns text language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_room rooms%rowtype;
begin
  if v_code !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_code) not between 3 and 64 then
    raise exception 'kod_gecersiz';
  end if;
  if char_length(coalesce(p_password, '')) not between 1 and 128 then
    raise exception 'parola_gecersiz';
  end if;
  perform room_cleanup();
  select * into v_room from rooms where code = v_code for update;
  if not found then
    -- aynı anda iki kişi aynı odayı açarsa çakışma olmasın
    insert into rooms (code, password_hash) values (v_code, crypt(p_password, gen_salt('bf')))
      on conflict (code) do nothing;
    select * into v_room from rooms where code = v_code for update;
  end if;
  if v_room.destroyed_at is not null then
    raise exception '%', coalesce(v_room.ended, 'oda_silindi');
  end if;
  if v_room.locked_until is not null and v_room.locked_until > now() then
    raise exception 'cok_fazla_deneme';
  end if;
  if crypt(p_password, v_room.password_hash) <> v_room.password_hash then
    update rooms set failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 10 then now() + interval '10 minutes' else locked_until end
    where code = v_code;
    return null;
  end if;
  if v_room.failed_attempts > 0 then
    update rooms set failed_attempts = 0, locked_until = null where code = v_code;
  end if;
  return v_code;
end $function$;

create or replace function public.room_name_key(p text)
returns text language sql immutable set search_path to 'public' as $function$
  select case when p ~ '^[A-Za-z0-9_-]{16}\.e1:' then left(p, 16) else lower(p) end
$function$;

create or replace function public.room_is_admin(p_code text, p_member uuid)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from room_members where room_code = p_code and member_id = p_member and rol in ('kurucu', 'yonetici'))
$function$;

-- Odada hiç yönetici kalmadıysa en eski üyeyi yönetici yapar.
create or replace function public.room_ensure_admin(p_code text)
returns void language sql security definer set search_path to 'public' as $function$
  update room_members set rol = 'yonetici'
  where room_code = p_code
    and not exists (select 1 from room_members where room_code = p_code and rol in ('kurucu', 'yonetici'))
    and member_id = (select member_id from room_members where room_code = p_code order by joined_at limit 1);
$function$;

create or replace function public.room_join(p_code text, p_password text, p_member uuid, p_name text)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare
  v_code text;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_tone smallint;
  v_rol text;
begin
  if v_name ~ '^[A-Za-z0-9_-]{16}\.e1:[A-Za-z0-9+/=]+$' then
    if char_length(v_name) > 400 then raise exception 'mahlas_gecersiz'; end if;
  elsif char_length(v_name) < 2 or char_length(v_name) > 24 then
    raise exception 'mahlas_gecersiz';
  end if;
  v_code := room_check(p_code, p_password);
  if v_code is null then return false; end if;
  if exists (select 1 from room_members where room_code = v_code and member_id <> p_member
             and room_name_key(name) = room_name_key(v_name)) then
    raise exception 'mahlas_alinmis';
  end if;
  if exists (select 1 from room_members where room_code = v_code and member_id = p_member) then
    update room_members set name = v_name, last_seen = now() where room_code = v_code and member_id = p_member;
    return true;
  end if;
  select min(t)::smallint into v_tone from generate_series(0, 63) t
    where not exists (select 1 from room_members m where m.room_code = v_code and m.tone = t);
  -- Odaya ilk giren kurucu olur.
  v_rol := case when exists (select 1 from room_members where room_code = v_code) then 'uye' else 'kurucu' end;
  insert into room_members (room_code, member_id, name, last_seen, tone, rol)
    values (v_code, p_member, v_name, now(), coalesce(v_tone, 0), v_rol);
  return true;
end $function$;

create or replace function public.room_leave(p_code text, p_password text, p_member uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_code text := room_check(p_code, p_password);
begin
  if v_code is null then return; end if;
  delete from room_members where room_code = v_code and member_id = p_member;
  if not exists (select 1 from room_members where room_code = v_code) then
    delete from rooms where code = v_code;
  end if;
end $function$;

create or replace function public.room_poll(p_code text, p_password text, p_member uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_code text := room_check(p_code, p_password); r rooms%rowtype;
begin
  if v_code is null then return jsonb_build_object('error', 'parola_yanlis'); end if;
  update room_members set last_seen = now() where room_code = v_code and member_id = p_member;
  if not found then return jsonb_build_object('error', 'odada_degilsin'); end if;
  perform room_ensure_admin(v_code);
  select * into r from rooms where code = v_code;
  return jsonb_build_object(
    'now', now(),
    'ends_at', r.created_at + make_interval(hours => r.oda_saat),
    'ayarlar', jsonb_build_object('kilit', r.kilit_zorunlu, 'gizli', r.gizli_mod, 'oda_saat', r.oda_saat, 'mesaj_sn', r.mesaj_sn),
    'rol', (select rol from room_members where room_code = v_code and member_id = p_member),
    'live_ids', coalesce((select jsonb_agg(id order by id) from room_messages where room_code = v_code), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'body', body, 'tone', tone,
        'mine', member_id = p_member, 'created_at', created_at, 'expires_at', expires_at) order by id)
      from room_messages where room_code = v_code and id > coalesce(p_after, 0)), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'tone', tone, 'rol', rol, 'me', member_id = p_member) order by tone)
      from room_members where room_code = v_code), '[]'::jsonb)
  );
end $function$;

-- Mesajın ömrünü gönderen değil oda belirler (p_ttl eski istemcilerle uyum için durur, kullanılmaz).
create or replace function public.room_send(p_code text, p_password text, p_member uuid, p_body text, p_ttl integer default 86400)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare
  v_code text := room_check(p_code, p_password);
  v_m room_members%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_sn integer;
begin
  if v_code is null then return 'parola_yanlis'; end if;
  if char_length(v_body) not between 1 and 12000 then return 'mesaj_gecersiz'; end if;
  select * into v_m from room_members where room_code = v_code and member_id = p_member;
  if not found then return 'odada_degilsin'; end if;
  select mesaj_sn into v_sn from rooms where code = v_code;
  insert into room_messages (room_code, member_id, name, body, tone, expires_at)
    values (v_code, p_member, v_m.name, v_body, v_m.tone, now() + make_interval(secs => v_sn));
  update room_members set last_seen = now() where room_code = v_code and member_id = p_member;
  return 'ok';
end $function$;

create or replace function public.room_settings(p_code text, p_password text, p_member uuid, p_kilit boolean, p_gizli boolean, p_oda_saat integer, p_mesaj_sn integer)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare v_code text := room_check(p_code, p_password);
begin
  if v_code is null then return 'parola_yanlis'; end if;
  if not room_is_admin(v_code, p_member) then return 'yonetici_degil'; end if;
  update rooms set kilit_zorunlu = p_kilit, gizli_mod = p_gizli, oda_saat = p_oda_saat, mesaj_sn = p_mesaj_sn
    where code = v_code;
  return 'ok';
end $function$;

create or replace function public.room_role(p_code text, p_password text, p_member uuid, p_tone smallint, p_rol text)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare v_code text := room_check(p_code, p_password);
begin
  if v_code is null then return 'parola_yanlis'; end if;
  if not room_is_admin(v_code, p_member) then return 'yonetici_degil'; end if;
  if p_rol not in ('yonetici', 'uye') then return 'rol_gecersiz'; end if;
  update room_members set rol = p_rol where room_code = v_code and tone = p_tone and rol <> 'kurucu';
  return 'ok';
end $function$;

create or replace function public.room_destroy(p_code text, p_password text, p_member uuid)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare v_code text := room_check(p_code, p_password);
begin
  if v_code is null then return 'parola_yanlis'; end if;
  if not room_is_admin(v_code, p_member) then return 'yonetici_degil'; end if;
  delete from room_messages where room_code = v_code;
  delete from room_members where room_code = v_code;
  update rooms set destroyed_at = now(), ended = 'oda_silindi' where code = v_code;
  return 'ok';
end $function$;

-- Tarayıcı yalnızca bu fonksiyonları çağırabilir; yardımcılar kapalıdır.
revoke all on function public.room_check(text, text) from public, anon, authenticated;
revoke all on function public.room_cleanup() from public, anon, authenticated;
revoke all on function public.room_is_admin(text, uuid) from public, anon, authenticated;
revoke all on function public.room_ensure_admin(text) from public, anon, authenticated;
revoke all on function public.room_join(text, text, uuid, text) from public;
revoke all on function public.room_leave(text, text, uuid) from public;
revoke all on function public.room_poll(text, text, uuid, bigint) from public;
revoke all on function public.room_send(text, text, uuid, text, integer) from public;
revoke all on function public.room_settings(text, text, uuid, boolean, boolean, integer, integer) from public;
revoke all on function public.room_role(text, text, uuid, smallint, text) from public;
revoke all on function public.room_destroy(text, text, uuid) from public;
grant execute on function public.room_join(text, text, uuid, text) to anon, authenticated;
grant execute on function public.room_leave(text, text, uuid) to anon, authenticated;
grant execute on function public.room_poll(text, text, uuid, bigint) to anon, authenticated;
grant execute on function public.room_send(text, text, uuid, text, integer) to anon, authenticated;
grant execute on function public.room_settings(text, text, uuid, boolean, boolean, integer, integer) to anon, authenticated;
grant execute on function public.room_role(text, text, uuid, smallint, text) to anon, authenticated;
grant execute on function public.room_destroy(text, text, uuid) to anon, authenticated;

-- Mühürlü mesaj (5 Aralık 2026, doğrudan SQL ile uygulandı; Drizzle göçü değildir).
-- Sunucu paketin içini göremez. Yalnızca "şu kutuya şifreli bir paket bırakıldı" bilgisini tutar.
-- kutu: oda parolasından cihazda türetilen 11 karakterlik kimlik. İlk açan üye odaya bağlar.

alter table public.rooms add column if not exists kutu text unique;

create table if not exists public.room_drops (
  id bigserial primary key,
  room_code text not null references public.rooms(code) on delete cascade,
  paket text not null unique check (length(paket) between 40 and 600),
  created_at timestamptz not null default now()
);
create index if not exists room_drops_room_idx on public.room_drops (room_code, id);
alter table public.room_drops enable row level security;
revoke all on public.room_drops from anon, authenticated;

-- B (aracı) çağırır: parola gerekmez, paket şifreli. Bozuk biçim, olmayan oda ve aşırı yük reddedilir.
create or replace function public.muhur_birak(p_kutu text, p_paket text)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if p_kutu is null or p_kutu !~ '^[A-Za-z0-9_-]{11}$'
     or p_paket is null or p_paket !~ '^[A-Za-z0-9_-]+$' or length(p_paket) not between 40 and 600 then
    return 'gecersiz';
  end if;
  select code into v_code from rooms where kutu = p_kutu and ended is null and destroyed_at is null;
  if v_code is null then return 'oda_yok'; end if;
  if (select count(*) from room_drops where room_code = v_code
        and created_at > now() - interval '1 minute') >= 20 then
    return 'yavasla';
  end if;
  delete from room_drops d using rooms r
   where d.room_code = r.code and d.created_at < now() - make_interval(secs => r.mesaj_sn);
  insert into room_drops (room_code, paket) values (v_code, p_paket) on conflict (paket) do nothing;
  return 'ok';
end $$;

-- Oda üyesi çağırır: odanın kutusunu (boşsa) bağlar ve oda mesaj süresi içindeki paketleri döndürür.
create or replace function public.room_drops_get(p_code text, p_password text, p_member uuid,
  p_kutu text, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_code text := room_check(p_code, p_password); v_sn int;
begin
  if v_code is null then return jsonb_build_object('error', 'parola_yanlis'); end if;
  if not exists (select 1 from room_members where room_code = v_code and member_id = p_member) then
    return jsonb_build_object('error', 'odada_degilsin');
  end if;
  if p_kutu ~ '^[A-Za-z0-9_-]{11}$' and not exists (select 1 from rooms where kutu = p_kutu) then
    update rooms set kutu = p_kutu where code = v_code and kutu is null;
  end if;
  select mesaj_sn into v_sn from rooms where code = v_code;
  return jsonb_build_object('drops', coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'paket', paket, 'created_at', created_at) order by id)
      from room_drops
     where room_code = v_code and id > coalesce(p_after, 0)
       and created_at > now() - make_interval(secs => v_sn)), '[]'::jsonb));
end $$;

revoke all on function public.muhur_birak(text, text) from public;
revoke all on function public.room_drops_get(text, text, uuid, text, bigint) from public;
grant execute on function public.muhur_birak(text, text) to anon, authenticated;
grant execute on function public.room_drops_get(text, text, uuid, text, bigint) to anon, authenticated;

-- Oda silinince ya da süresi dolunca bekleyen mühürlü paketler de hemen silinir.
create or replace function public.room_drops_on_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ended is not null or new.destroyed_at is not null then
    delete from room_drops where room_code = new.code;
  end if;
  return new;
end $$;
revoke all on function public.room_drops_on_end() from public, anon, authenticated;
drop trigger if exists room_drops_on_end on public.rooms;
create trigger room_drops_on_end after update of ended, destroyed_at on public.rooms
  for each row execute function public.room_drops_on_end();

-- pounfy · şirket alanı (1. aşama)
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

-- =========================================================================================
-- Görevler (2. ek): müdür (yönetici) görev atar, atanan kişi safhayı ilerletir, müdür kontrol
-- edip onaylar ya da geri gönderir. Başlık, açıklama ve notlar kanal anahtarıyla şifrelidir;
-- sunucu yalnızca kime atandığını, hangi safhada olduğunu ve tarihleri görür.
-- Safhalar: yapilacak → yapiliyor → kontrolde → tamamlandi (geri gönderilirse yapiliyor)

create table if not exists public.sirket_gorevler (
  id uuid primary key default gen_random_uuid(),
  alan_id uuid not null references public.sirket_alanlar(id) on delete cascade,
  kanal_id uuid not null references public.sirket_kanallar(id) on delete cascade,
  surum integer not null,
  baslik text not null check (char_length(baslik) between 1 and 2000),
  aciklama text check (char_length(aciklama) <= 12000),
  atanan uuid references public.sirket_uyeler(id) on delete set null,
  olusturan uuid references public.sirket_uyeler(id) on delete set null,
  safha text not null default 'yapilacak' check (safha in ('yapilacak', 'yapiliyor', 'kontrolde', 'tamamlandi')),
  son_tarih date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sirket_gorevler_kanal_idx on public.sirket_gorevler (kanal_id);

create table if not exists public.sirket_gorev_gecmis (
  id bigserial primary key,
  gorev_id uuid not null references public.sirket_gorevler(id) on delete cascade,
  uye_id uuid references public.sirket_uyeler(id) on delete set null,
  uye_ad text not null,
  olay text not null check (olay in ('olusturuldu', 'safha', 'atandi', 'geri_gonderildi', 'onaylandi')),
  safha text,
  notu text check (char_length(notu) <= 4000),
  surum integer,
  created_at timestamptz not null default now()
);
create index if not exists sirket_gorev_gecmis_idx on public.sirket_gorev_gecmis (gorev_id, id);

alter table public.sirket_gorevler enable row level security;
alter table public.sirket_gorev_gecmis enable row level security;
revoke all on public.sirket_gorevler, public.sirket_gorev_gecmis from anon, authenticated;

create or replace function public.sirket_kanal_uyesi(p_kanal uuid, p_uye uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from sirket_kanal_uyeler where kanal_id = p_kanal and uye_id = p_uye)
$$;

create or replace function public.sirket_gorev_olustur(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid, p_surum integer,
  p_baslik text, p_aciklama text, p_atanan uuid, p_son_tarih date)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yonetici(p_alan, p_uye, p_jeton); v_id uuid;
begin
  if not sirket_kanal_uyesi(p_kanal, v.id) then raise exception 'kanalda_degilsin'; end if;
  if p_atanan is not null and not sirket_kanal_uyesi(p_kanal, p_atanan) then raise exception 'atanan_kanalda_degil'; end if;
  if p_surum <> (select surum from sirket_kanallar where id = p_kanal and alan_id = p_alan) then raise exception 'surum_eski'; end if;
  insert into sirket_gorevler (alan_id, kanal_id, surum, baslik, aciklama, atanan, olusturan, son_tarih)
    values (p_alan, p_kanal, p_surum, p_baslik, nullif(p_aciklama, ''), p_atanan, v.id, p_son_tarih)
    returning id into v_id;
  insert into sirket_gorev_gecmis (gorev_id, uye_id, uye_ad, olay, safha) values (v_id, v.id, v.ad, 'olusturuldu', 'yapilacak');
  return v_id;
end $$;

-- Görevleri listeler: p_kanal null ise üyenin bulunduğu tüm kanallardaki görevler.
create or replace function public.sirket_gorevler(p_alan uuid, p_uye uuid, p_jeton text, p_kanal uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton);
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', g.id, 'kanal', g.kanal_id, 'surum', g.surum, 'baslik', g.baslik, 'aciklama', g.aciklama,
      'atanan', g.atanan, 'olusturan', g.olusturan, 'safha', g.safha, 'son_tarih', g.son_tarih,
      'olusturma', g.created_at, 'guncelleme', g.updated_at,
      'gecmis', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'uye', h.uye_id, 'ad', h.uye_ad,
          'olay', h.olay, 'safha', h.safha, 'not', h.notu, 'surum', h.surum, 'zaman', h.created_at) order by h.id), '[]'::jsonb)
        from sirket_gorev_gecmis h where h.gorev_id = g.id)
    ) order by g.created_at desc)
    from sirket_gorevler g
    where g.alan_id = p_alan and (p_kanal is null or g.kanal_id = p_kanal)
      and sirket_kanal_uyesi(g.kanal_id, v.id)), '[]'::jsonb);
end $$;

-- Safha değiştirme. Atanan kişi: yapilacak→yapiliyor, yapiliyor→kontrolde.
-- Yönetici: her geçiş; kontrolde→tamamlandi "onaylandi", kontrolde→yapiliyor "geri_gonderildi" olarak kaydedilir.
create or replace function public.sirket_gorev_safha(p_alan uuid, p_uye uuid, p_jeton text, p_gorev uuid, p_safha text,
  p_not text, p_surum integer)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yetki(p_alan, p_uye, p_jeton); g public.sirket_gorevler%rowtype; v_olay text := 'safha';
begin
  select * into g from sirket_gorevler where id = p_gorev and alan_id = p_alan for update;
  if not found or not sirket_kanal_uyesi(g.kanal_id, v.id) then raise exception 'gorev_yok'; end if;
  if p_safha not in ('yapilacak', 'yapiliyor', 'kontrolde', 'tamamlandi') then raise exception 'safha_gecersiz'; end if;
  if v.rol <> 'yonetici' then
    if g.atanan is distinct from v.id then raise exception 'sana_atanmamis'; end if;
    if not ((g.safha = 'yapilacak' and p_safha = 'yapiliyor') or (g.safha = 'yapiliyor' and p_safha = 'kontrolde')) then
      raise exception 'gecis_yok';
    end if;
  else
    if g.safha = 'kontrolde' and p_safha = 'tamamlandi' then v_olay := 'onaylandi';
    elsif g.safha = 'kontrolde' and p_safha = 'yapiliyor' then v_olay := 'geri_gonderildi';
    end if;
  end if;
  update sirket_gorevler set safha = p_safha, updated_at = now() where id = g.id;
  insert into sirket_gorev_gecmis (gorev_id, uye_id, uye_ad, olay, safha, notu, surum)
    values (g.id, v.id, v.ad, v_olay, p_safha, nullif(p_not, ''), p_surum);
end $$;

-- Yeniden atama / düzenleme (yönetici). İçerik kanalın güncel anahtarıyla yeniden şifrelenmiş gelir.
create or replace function public.sirket_gorev_duzenle(p_alan uuid, p_uye uuid, p_jeton text, p_gorev uuid, p_surum integer,
  p_baslik text, p_aciklama text, p_atanan uuid, p_son_tarih date)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v public.sirket_uyeler%rowtype := sirket_yonetici(p_alan, p_uye, p_jeton); g public.sirket_gorevler%rowtype;
begin
  select * into g from sirket_gorevler where id = p_gorev and alan_id = p_alan for update;
  if not found or not sirket_kanal_uyesi(g.kanal_id, v.id) then raise exception 'gorev_yok'; end if;
  if p_atanan is not null and not sirket_kanal_uyesi(g.kanal_id, p_atanan) then raise exception 'atanan_kanalda_degil'; end if;
  if p_surum <> (select surum from sirket_kanallar where id = g.kanal_id) then raise exception 'surum_eski'; end if;
  update sirket_gorevler set surum = p_surum, baslik = p_baslik, aciklama = nullif(p_aciklama, ''),
    atanan = p_atanan, son_tarih = p_son_tarih, updated_at = now() where id = g.id;
  if g.atanan is distinct from p_atanan then
    insert into sirket_gorev_gecmis (gorev_id, uye_id, uye_ad, olay, safha) values (g.id, v.id, v.ad, 'atandi', g.safha);
  end if;
end $$;

create or replace function public.sirket_gorev_sil(p_alan uuid, p_uye uuid, p_jeton text, p_gorev uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform sirket_yonetici(p_alan, p_uye, p_jeton);
  delete from sirket_gorevler where id = p_gorev and alan_id = p_alan;
end $$;

revoke all on function public.sirket_kanal_uyesi(uuid, uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'sirket_gorev_olustur(uuid, uuid, text, uuid, integer, text, text, uuid, date)',
    'sirket_gorevler(uuid, uuid, text, uuid)',
    'sirket_gorev_safha(uuid, uuid, text, uuid, text, text, integer)',
    'sirket_gorev_duzenle(uuid, uuid, text, uuid, integer, text, text, uuid, date)',
    'sirket_gorev_sil(uuid, uuid, text, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
