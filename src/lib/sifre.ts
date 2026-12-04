// Gizli oda için uçtan uca şifreleme. Anahtar oda kodu + paroladan tarayıcıda türetilir;
// sunucu yalnızca şifreli metni görür. Parola hiçbir zaman anahtar olarak sunucuya gitmez
// (sunucu parolayı yalnızca odaya giriş kontrolü için bcrypt ile karşılaştırır).

const enc = new TextEncoder();
const dec = new TextDecoder();
const PREFIX = "e1:";
const keys = new Map<string, Promise<CryptoKey>>();

function b64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function unb64(text: string) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export function roomKey(code: string, password: string) {
  const id = `${code}\n${password}`;
  let key = keys.get(id);
  if (!key) {
    key = (async () => {
      const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
        "deriveKey",
      ]);
      return crypto.subtle.deriveKey(
        {
          name: "PBKDF2",
          salt: enc.encode(`pervay-oda:${code}`),
          iterations: 250_000,
          hash: "SHA-256",
        },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    })();
    keys.set(id, key);
  }
  return key;
}

export function forgetRoomKey(code: string, password: string) {
  keys.delete(`${code}\n${password}`);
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

/** Şifreli metni açar. Eski (şifresiz) mesajları olduğu gibi döndürür; açılamazsa null. */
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

/** Oda için tahmin edilemez anlık kanal adı (yazıyor bildirimi ve "yeni mesaj" dürtmesi). */
export async function roomChannel(code: string, password: string) {
  const h = new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc.encode(`pervay-kanal:${code}\n${password}`)),
  );
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
