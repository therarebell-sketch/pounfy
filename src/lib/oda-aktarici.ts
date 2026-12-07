// Aktarıcı üzerinden çalışan oda. Sunucu, kullanıcının kendi aktarıcısıdır (aktarici/sunucu.mjs):
// şifreli paketleri süreleri dolana kadar bellekte tutar, odadaki herkes okur.
//
// Anahtarlar gizli odadakiyle aynı yoldan türetilir (src/lib/sifre.ts): oda kodu ve cihazın
// ürettiği paroladan PBKDF2 (600.000 tur) + HKDF. Aktarıcı yalnızca şunları görür: oda
// kutusunun kimliği (paroladan türetilir, koddan tahmin edilemez), şifreli paketler, boyları
// ve zamanları, bağlananların IP adresleri. Mahlaslar ve mesajlar şifrelidir.
//
// Bilinen sınır: gizli odadaki gibi anahtar değişmez, ileri gizlilik yoktur. Parolayı bilen
// odadaki bütün mesajları okur; odaya katılma bağlantısı parolayı taşır.

import { cleanRelay } from "./mandal";
import { roomSecrets, strongPassword, validPassword } from "./sifre";

const enc = new TextEncoder();
const dec = new TextDecoder();
const LINK_PREFIX = "ok1~";
const AAD = "pervay/oda/aktarici/v1|";
const BUCKETS = [256, 512, 1024, 2048, 4096];
/** Bir mesajın metni en çok bu kadar bayt olabilir (dolgu ve başlık sonra eklenir). */
export const MAX_ROOM_TEXT = 3000;
export const ROOM_HOURS = [1, 6, 24] as const;
export type RoomHours = (typeof ROOM_HOURS)[number];

export type RelayRoom = {
  relay: string;
  code: string;
  password: string;
  hours: RoomHours;
  /**
   * Odayı açan, ekstra gizli modu herkes için açtı mı? Katılma bağlantısında durur ve sonradan
   * değişmez. Yalnızca uygulamada uygulanır: değiştirilmiş bir uygulama bunu atlayabilir.
   */
  secret?: boolean;
};

export type RoomMsg = {
  /** m: mesaj, k: katıldı, c: ayrıldı */
  t: "m" | "k" | "c";
  id: string;
  ad: string;
  m?: string;
  at: number;
  exp: number;
};

function b64url(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const b = text.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(b + "=".repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const WORDS = [
  "deniz",
  "bulut",
  "kalem",
  "kitap",
  "kapi",
  "yildiz",
  "gunes",
  "nehir",
  "orman",
  "cicek",
  "kedi",
  "kus",
  "balik",
  "ekmek",
  "cay",
  "kahve",
  "limon",
  "kiraz",
  "ceviz",
  "zeytin",
  "mavi",
  "yesil",
  "mor",
  "ruzgar",
  "yagmur",
  "kar",
  "ates",
  "toprak",
  "ada",
  "kopru",
  "yol",
  "fener",
];

/** Kolay okunan, rastgele oda kodu: "deniz-kopru-27". Gizli değildir; parola gizlidir. */
export function newRoomCode() {
  const r = crypto.getRandomValues(new Uint8Array(3));
  return `${WORDS[r[0]! % WORDS.length]}-${WORDS[r[1]! % WORDS.length]}-${10 + (r[2]! % 90)}`;
}

export const validRoomCode = (code: string) => /^[a-z0-9-]{3,40}$/.test(code);

/** Yeni oda: kod ve parola bu cihazda üretilir. */
export function newRelayRoom(relay: string, hours: RoomHours, secret = false): RelayRoom | null {
  const r = cleanRelay(relay);
  if (!r) return null;
  const room: RelayRoom = { relay: r, code: newRoomCode(), password: strongPassword(), hours };
  if (secret) room.secret = true;
  return room;
}

/**
 * Odaya katılma kodu. Parolayı da taşır: bağlantıyı gören odaya girer. Kod adresin # kısmında
 * durur; tarayıcı bu kısmı hiçbir sunucuya göndermez.
 */
export function roomLinkCode(r: RelayRoom) {
  const fields: unknown[] = [r.relay, r.code, r.password, r.hours];
  if (r.secret) fields.push(1);
  return LINK_PREFIX + b64url(enc.encode(JSON.stringify(fields)));
}

export function parseRoomLinkCode(input: string): RelayRoom | null {
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  if (!code.startsWith(LINK_PREFIX)) return null;
  const raw = unb64url(code.slice(LINK_PREFIX.length));
  if (!raw || raw.length > 600) return null;
  try {
    const v = JSON.parse(dec.decode(raw)) as unknown;
    if (!Array.isArray(v) || (v.length !== 4 && v.length !== 5)) return null;
    const [relay, rcode, password, hours, secret] = v as unknown[];
    if (v.length === 5 && secret !== 1) return null;
    if (typeof relay !== "string" || typeof rcode !== "string" || typeof password !== "string")
      return null;
    const r = cleanRelay(relay);
    if (!r || !validRoomCode(rcode) || !validPassword(password)) return null;
    if (!ROOM_HOURS.includes(hours as RoomHours)) return null;
    const room: RelayRoom = { relay: r, code: rcode, password, hours: hours as RoomHours };
    if (secret === 1) room.secret = true;
    return room;
  } catch {
    return null;
  }
}

export type RoomConn = { room: RelayRoom; box: string; key: CryptoKey };

/** Paroladan anahtarı ve aktarıcıdaki oda kutusunun kimliğini türetir (yaklaşık 1 saniye). */
export async function connectRoom(room: RelayRoom): Promise<RoomConn> {
  const s = await roomSecrets(room.code, room.password);
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", s.tagKey, enc.encode("pervay/oda/aktarici/kutu")),
  );
  return { room, box: b64url(mac.subarray(0, 16)), key: s.key };
}

export const textBytes = (text: string) => enc.encode(text).length;

/** Mesajı mühürler: içerik sabit boylara tamamlanır, mahlas ve süre de şifrelidir. */
export async function sealRoomMsg(c: RoomConn, msg: RoomMsg): Promise<string> {
  const body = enc.encode(JSON.stringify(msg));
  const size = BUCKETS.find((b) => b >= body.length + 2);
  if (!size) throw new Error("cok_uzun");
  const plain = new Uint8Array(size);
  plain[0] = body.length >> 8;
  plain[1] = body.length & 0xff;
  plain.set(body, 2);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(AAD + c.box) },
      c.key,
      plain,
    ),
  );
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64url(out);
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

/** Paketi açar. Başka odanın, bozuk ya da değiştirilmiş paketi için null. */
export async function openRoomMsg(c: RoomConn, packet: string): Promise<RoomMsg | null> {
  const raw = unb64url(packet);
  if (!raw || raw.length < 12 + 16 + 256) return null;
  try {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.subarray(0, 12), additionalData: enc.encode(AAD + c.box) },
        c.key,
        raw.subarray(12),
      ),
    );
    const len = (plain[0]! << 8) | plain[1]!;
    if (len + 2 > plain.length) return null;
    const v = JSON.parse(dec.decode(plain.subarray(2, 2 + len))) as Record<string, unknown>;
    const t = v["t"];
    const id = str(v["id"], 40);
    const ad = str(v["ad"], 24);
    const at = typeof v["at"] === "number" ? v["at"] : null;
    const exp = typeof v["exp"] === "number" ? v["exp"] : null;
    if ((t !== "m" && t !== "k" && t !== "c") || !id || !ad || at === null || exp === null)
      return null;
    const m = t === "m" ? str(v["m"], MAX_ROOM_TEXT) : undefined;
    if (t === "m" && !m) return null;
    return { t, id, ad, at, exp, ...(m ? { m } : {}) };
  } catch {
    return null;
  }
}

// ── aktarıcıyla konuşma ──────────────────────────────────────────────────────────────────────

const TIMEOUT = 8000;

async function call(url: string, init?: RequestInit) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Paketi oda kutusuna bırakır. Aktarıcıya ulaşılamazsa hata fırlatır (çağıran yeniden dener). */
export async function postRoom(c: RoomConn, packet: string) {
  const res = await call(`${c.room.relay}/oda/${c.box}?saat=${c.room.hours}`, {
    method: "POST",
    body: packet,
  });
  if (!res.ok && res.status !== 400) throw new Error("aktarici");
}

/** `after` numarasından sonraki paketleri alır. */
export async function pollRoom(c: RoomConn, after: number) {
  const res = await call(`${c.room.relay}/oda/${c.box}?sonra=${after}`);
  if (!res.ok) throw new Error("aktarici");
  const body = (await res.json()) as { paketler?: unknown; son?: unknown };
  const list = Array.isArray(body.paketler) ? body.paketler.slice(0, 200) : [];
  return {
    items: (list as { n?: unknown; p?: unknown }[]).flatMap((x) =>
      Number.isInteger(x.n) && typeof x.p === "string" && x.p.length <= 6000
        ? [{ n: x.n as number, p: x.p }]
        : [],
    ),
    last: Number.isInteger(body.son) ? (body.son as number) : after,
  };
}
