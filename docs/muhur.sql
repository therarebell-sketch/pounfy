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
