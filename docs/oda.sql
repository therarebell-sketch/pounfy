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
