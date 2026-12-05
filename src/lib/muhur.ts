// Mühürlü mesaj: internet olmadan, odanın anahtarıyla cihazda şifrelenen kısa paket.
// Paket bir bağlantıya (pounfy.com/m#…) dönüşür; SMS, QR, kâğıt ya da herhangi bir yolla taşınır.
// Taşıyan (operatör, aracı telefon, sunucu) içini göremez ve değiştiremez: değişen paket açılmaz.
//
// Biçim (base64url): [1 sürüm][8 kutu][12 iv][AES-GCM şifreli metin + 16 etiket]
// Şifreli içerik: [6 kimlik][4 gönderim sn][1 ömür saat][1 ad uzunluğu][ad][2 metin uzunluğu][metin][sıfır dolgu]
// Dolgu, içeriği sabit boylara (96/160/224/288) tamamlar; böylece mesajın uzunluğu da sızmaz.
// En uzun paket bağlantısı 3 SMS'e (459 karakter) sığar.

import type { RoomSecrets } from "./sifre";

const enc = new TextEncoder();
const dec = new TextDecoder();
const VERSION = 1;
const AAD = enc.encode("pervay/muhur/v1");
const BUCKETS = [96, 160, 224, 288];
const HEAD = 1 + 8 + 12;

export const MAX_TEXT_BYTES = 200;
export const MAX_NAME_BYTES = 48;
export const LIFETIMES = [1, 24, 72] as const; // saat

export function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    );
  } catch {
    return null;
  }
}

const kutuCache = new WeakMap<RoomSecrets, Promise<Uint8Array>>();

async function kutuBytes(s: RoomSecrets) {
  let p = kutuCache.get(s);
  if (!p) {
    p = crypto.subtle
      .sign("HMAC", s.tagKey, enc.encode("pervay/kutu"))
      .then((mac) => new Uint8Array(mac).slice(0, 8));
    kutuCache.set(s, p);
  }
  return p;
}

/** Odanın posta kutusu kimliği (11 karakter). Paroladan türetilir; parolayı bilmeyen bulamaz. */
export async function mailbox(s: RoomSecrets) {
  return b64url(await kutuBytes(s));
}

export const textBytes = (text: string) => enc.encode(text).length;

export type Sealed = { paket: string; kutu: string; id: string; expiresAt: number };

export async function sealPacket(
  s: RoomSecrets,
  name: string,
  text: string,
  hours: number,
  now = Date.now(),
): Promise<Sealed> {
  const n = enc.encode(name);
  const t = enc.encode(text);
  if (n.length < 1 || n.length > MAX_NAME_BYTES) throw new Error("ad_uzun");
  if (t.length < 1 || t.length > MAX_TEXT_BYTES) throw new Error("metin_uzun");
  const ttl = Math.min(72, Math.max(1, Math.round(hours)));
  const used = 6 + 4 + 1 + 1 + n.length + 2 + t.length;
  const size = BUCKETS.find((b) => b >= used) ?? BUCKETS.at(-1)!;
  const plain = new Uint8Array(size);
  const view = new DataView(plain.buffer);
  const id = crypto.getRandomValues(new Uint8Array(6));
  const sent = Math.floor(now / 1000);
  plain.set(id, 0);
  view.setUint32(6, sent);
  plain[10] = ttl;
  plain[11] = n.length;
  plain.set(n, 12);
  view.setUint16(12 + n.length, t.length);
  plain.set(t, 14 + n.length);

  const kutu = await kutuBytes(s);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new Uint8Array(AAD.length + 8);
  aad.set(AAD);
  aad.set(kutu, AAD.length);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, s.key, plain),
  );
  const out = new Uint8Array(HEAD + ct.length);
  out[0] = VERSION;
  out.set(kutu, 1);
  out.set(iv, 9);
  out.set(ct, HEAD);
  return {
    paket: b64url(out),
    kutu: b64url(kutu),
    id: b64url(id),
    expiresAt: (sent + ttl * 3600) * 1000,
  };
}

/** Paketin hangi kutuya gittiğini söyler (açmadan). Biçim bozuksa null. */
export function packetMailbox(paket: string): string | null {
  const raw = unb64url(paket);
  if (!raw || raw[0] !== VERSION || raw.length < HEAD + 16 + BUCKETS[0]!) return null;
  return b64url(raw.subarray(1, 9));
}

export type Opened = {
  id: string;
  name: string;
  text: string;
  sentAt: number;
  expiresAt: number;
};

/** Paketi açar. Başka odanın paketi, bozuk ya da değiştirilmiş paket için null. */
export async function openPacket(s: RoomSecrets, paket: string): Promise<Opened | null> {
  const raw = unb64url(paket);
  if (!raw || raw[0] !== VERSION || raw.length < HEAD + 16 + BUCKETS[0]!) return null;
  const kutu = await kutuBytes(s);
  if (!raw.subarray(1, 9).every((b, i) => b === kutu[i])) return null;
  const aad = new Uint8Array(AAD.length + 8);
  aad.set(AAD);
  aad.set(kutu, AAD.length);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.subarray(9, 21), additionalData: aad },
        s.key,
        raw.subarray(HEAD),
      ),
    );
  } catch {
    return null;
  }
  const view = new DataView(plain.buffer);
  const sent = view.getUint32(6);
  const ttl = plain[10]!;
  const nl = plain[11]!;
  if (12 + nl + 2 > plain.length) return null;
  const tl = view.getUint16(12 + nl);
  if (14 + nl + tl > plain.length) return null;
  return {
    id: b64url(plain.subarray(0, 6)),
    name: dec.decode(plain.subarray(12, 12 + nl)),
    text: dec.decode(plain.subarray(14 + nl, 14 + nl + tl)),
    sentAt: sent * 1000,
    expiresAt: (sent + ttl * 3600) * 1000,
  };
}

export const linkFor = (paket: string, origin: string) => `${origin}/m#${paket}`;

/** SMS uygulamasını hazır metinle açan bağlantı. Numara boşsa alıcı SMS uygulamasında seçilir. */
export function smsHref(number: string, body: string) {
  const to = number.replace(/[^\d+]/g, "");
  return `sms:${to}?&body=${encodeURIComponent(body)}`;
}

// ---- Bu cihazdaki küçük kayıtlar (yalnızca şifreli paketler ve kimlikler; düz metin yok) ----

const SEEN = "pervay-muhur-gorulen";
const OUTBOX = "pervay-muhur-giden";
const GATE = "pervay-muhur-kapi";

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // depolama kapalı: önemli değil
  }
}

/** Bu cihazda daha önce açıldı mı? İlk açılışta kaydeder ve null döner; sonra ilk açılış zamanını döner. */
export function seenBefore(id: string, expiresAt: number): number | null {
  const now = Date.now();
  const list = readJson<[string, number, number][]>(SEEN, []).filter(([, , exp]) => exp > now);
  const hit = list.find(([x]) => x === id);
  if (hit) return hit[1];
  list.push([id, now, expiresAt]);
  writeJson(SEEN, list.slice(-500));
  return null;
}

export type Pending = { kutu: string; paket: string; expiresAt: number; at: number };

export function outbox(): Pending[] {
  const now = Date.now();
  const list = readJson<Pending[]>(OUTBOX, []);
  const alive = list.filter((p) => p.expiresAt > now);
  if (alive.length !== list.length) writeJson(OUTBOX, alive);
  return alive;
}

export function addToOutbox(p: Pending) {
  writeJson(OUTBOX, [...outbox().filter((x) => x.paket !== p.paket), p]);
}

export function removeFromOutbox(paket: string) {
  writeJson(
    OUTBOX,
    outbox().filter((x) => x.paket !== paket),
  );
}

/** Kullanıcının belirlediği SMS kapısı (B) numarası; yalnızca bu cihazda durur. */
export const gateNumber = () => readJson<string>(GATE, "");
export const setGateNumber = (n: string) => writeJson(GATE, n.trim());
