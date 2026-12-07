// Gizli oda için uçtan uca şifreleme. Sunucu hiçbir şeyi açık görmez:
//  - oda kodu yerine kodun özetini (id),
//  - parola yerine paroladan türetilmiş ayrı bir giriş anahtarını (auth),
//  - mesaj ve mahlas yerine şifreli metni görür.
// Şifreleme anahtarı (key) paroladan tarayıcıda türetilir ve cihazdan hiç çıkmaz.

const enc = new TextEncoder();
const dec = new TextDecoder();
const PREFIX = "e1:";

function b64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function b64url(bytes: Uint8Array) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64(text: string) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export type RoomSecrets = {
  id: string; // sunucudaki oda kimliği: kodun özeti
  auth: string; // sunucuya giden giriş anahtarı (parola değil)
  key: CryptoKey; // mesaj ve mahlas şifreleme anahtarı (cihazdan çıkmaz)
  tagKey: CryptoKey; // aynı mahlas kontrolü için iz anahtarı
  channel: string; // anlık kanal adı
};

const cache = new Map<string, Promise<RoomSecrets>>();

export function roomSecrets(code: string, password: string) {
  const id = `${code}\n${password}`;
  let p = cache.get(id);
  if (!p) {
    p = derive(code, password);
    cache.set(id, p);
  }
  return p;
}

export function forgetRoomSecrets(code: string, password: string) {
  cache.delete(`${code}\n${password}`);
}

async function derive(code: string, password: string): Promise<RoomSecrets> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const master = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(`pervay:${code}`), iterations: 600_000, hash: "SHA-256" },
    base,
    256,
  );
  const hk = await crypto.subtle.importKey("raw", master, "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
  const info = (s: string) => ({
    name: "HKDF",
    hash: "SHA-256",
    salt: new Uint8Array(32),
    info: enc.encode(`pervay/${s}`),
  });
  const [auth, chan, key, tagKey, idHash] = await Promise.all([
    crypto.subtle.deriveBits(info("giris"), hk, 256),
    crypto.subtle.deriveBits(info("kanal"), hk, 128),
    crypto.subtle.deriveKey(info("sifre"), hk, { name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]),
    crypto.subtle.deriveKey(info("iz"), hk, { name: "HMAC", hash: "SHA-256", length: 256 }, false, [
      "sign",
    ]),
    crypto.subtle.digest("SHA-256", enc.encode(`pervay-oda:${code}`)),
  ]);
  return {
    id: hex(new Uint8Array(idHash)),
    auth: b64url(new Uint8Array(auth)),
    key,
    tagKey,
    channel: hex(new Uint8Array(chan)),
  };
}

export async function seal(key: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text)),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return PREFIX + b64(out);
}

/** Şifreli metni açar. Şifresiz (eski) metni olduğu gibi döndürür; açılamazsa null. */
export async function open(key: CryptoKey, body: string): Promise<string | null> {
  if (!body.startsWith(PREFIX)) return body;
  try {
    const raw = unb64(body.slice(PREFIX.length));
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.subarray(0, 12) },
      key,
      raw.subarray(12),
    );
    return dec.decode(pt);
  } catch {
    return null;
  }
}

const NAME_RE = /^[A-Za-z0-9_-]{16}\.e1:/;

/** Mahlası şifreler: "<iz>.<şifreli>". İz aynı ismi (büyük/küçük harf fark etmeden) tanımaya yarar. */
export async function sealName(s: RoomSecrets, name: string) {
  const tag = new Uint8Array(
    await crypto.subtle.sign("HMAC", s.tagKey, enc.encode(name.toLocaleLowerCase("tr-TR"))),
  );
  return `${b64url(tag).slice(0, 16)}.${await seal(s.key, name)}`;
}

export async function openName(key: CryptoKey, stored: string) {
  if (!NAME_RE.test(stored)) return stored;
  return (await open(key, stored.slice(17))) ?? "?";
}

// Oda parolasını insan seçmez, cihaz üretir: tahmin edilebilir parola bu sistemin en zayıf
// halkasıydı. Üretilen parola 20 rastgele karakter (yaklaşık 99 bit) ve 2 denetim karakteri
// taşır: "k7m2-x9qp-r4tz-b8nd-w3hj-c5". Denetim karakterleri gizlilik katmaz; yalnızca elle
// uydurulmuş ya da eksik yapıştırılmış parolaları formda geri çevirmeye yarar.
const ABC = "abcdefghjkmnpqrstuvwxyz23456789";
const PASSWORD_RE = /^([a-hjkmnp-z2-9]{4}-){5}[a-hjkmnp-z2-9]{2}$/;

function checkChars(body: string) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += ABC.indexOf(body[i]!) * (i + 1);
  sum %= ABC.length * ABC.length;
  return ABC[Math.floor(sum / ABC.length)]! + ABC[sum % ABC.length]!;
}

/** Cihazda üretilen güçlü oda parolası (yaklaşık 99 bit). */
export function strongPassword() {
  // Yanlılık olmasın diye 31'in katı olmayan değerler atılır.
  const chars: string[] = [];
  while (chars.length < 20) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && chars.length < 20) chars.push(ABC[b % ABC.length]!);
    }
  }
  const body = chars.join("");
  return `${body.match(/.{4}/g)!.join("-")}-${checkChars(body)}`;
}

/** Yapıştırılan parolayı toparlar: boşlukları atar, küçük harfe çevirir. */
export const tidyPassword = (text: string) => text.replace(/\s+/g, "").toLowerCase();

/** Parola bu cihazın (ya da karşı tarafın cihazının) ürettiği biçimde mi? */
export function validPassword(password: string) {
  if (!PASSWORD_RE.test(password)) return false;
  const body = password.replace(/-/g, "");
  return checkChars(body.slice(0, 20)) === body.slice(20);
}
