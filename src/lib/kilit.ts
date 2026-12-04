// Cihaz kilidi: kuruluysa odaya girerken parolanın ardından 2. adım olarak Face ID / parmak izi
// istenir (confirmLock). Oda bir süre kullanılmayınca kilitlenir; açmak için yine iki adım gerekir.
// Passkey'in PRF özelliğinden cihazın güvenlik çipinde bir sır türetilir. O sırdan bir X25519
// anahtar çifti çıkar; açık anahtar bu cihazda saklanır. Kilitlenirken oda parolası açık anahtarla
// şifrelenir (onay gerekmez), açmak için ise biyometrik onayla gizli anahtar yeniden türetilir.
// Uzaktan bağlanan biri sensöre dokunamadığı için kilidi açamaz.

const enc = new TextEncoder();
const dec = new TextDecoder();
const STORE = "pervay-kilit";
const SKIP = "pervay-kilit-gec";

type Saved = { id: string; salt: string; pub: string };

const b64u = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64u = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function read(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null") as Saved | null;
    return v?.id && v.salt && v.pub ? v : null;
  } catch {
    return null;
  }
}

export function lockReady() {
  return read() !== null;
}

export function lockSkipped() {
  try {
    return localStorage.getItem(SKIP) === "1";
  } catch {
    return false;
  }
}

export function skipLock() {
  try {
    localStorage.setItem(SKIP, "1");
  } catch {
    // önemli değil
  }
}

export function forgetLock() {
  try {
    localStorage.removeItem(STORE);
  } catch {
    // önemli değil
  }
}

let supported: Promise<boolean> | null = null;
/** Bu tarayıcı passkey ve X25519 destekliyor mu? (PRF desteği ancak kurulumda kesinleşir.) */
export function lockSupported() {
  supported ??= (async () => {
    try {
      if (typeof PublicKeyCredential === "undefined") return false;
      const uv = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!uv) return false;
      await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
      return true;
    } catch {
      return false;
    }
  })();
  return supported;
}

const PKCS8_X25519 = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);

async function privateFromPrf(prf: ArrayBuffer) {
  const hk = await crypto.subtle.importKey("raw", prf, "HKDF", false, ["deriveBits"]);
  const seed = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("pervay/kilit") },
      hk,
      256,
    ),
  );
  const pkcs8 = new Uint8Array(PKCS8_X25519.length + 32);
  pkcs8.set(PKCS8_X25519);
  pkcs8.set(seed, PKCS8_X25519.length);
  return crypto.subtle.importKey("pkcs8", pkcs8, { name: "X25519" }, true, ["deriveBits"]);
}

async function prf(id: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>) {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id }],
      userVerification: "required",
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const out = (cred?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } })
    ?.prf?.results?.first;
  if (!out) throw new Error("prf_yok");
  return out;
}

/** Bu cihazda kilidi kurar (bir kez). Başarılıysa true. */
export async function setupLock(): Promise<boolean> {
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: "pounfy" },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: "pounfy kilidi",
          displayName: "pounfy kilidi",
        },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
        timeout: 60_000,
        extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    const ext = cred.getClientExtensionResults() as { prf?: { enabled?: boolean } };
    if (ext.prf?.enabled === false) return false;
    const id = new Uint8Array(cred.rawId);
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const priv = await privateFromPrf(await prf(id, salt));
    const jwk = await crypto.subtle.exportKey("jwk", priv);
    if (!jwk.x) return false;
    localStorage.setItem(STORE, JSON.stringify({ id: b64u(id), salt: b64u(salt), pub: jwk.x }));
    return true;
  } catch {
    return false;
  }
}

/** Metni kilit için şifreler. Onay istemez. Kilit kurulu değilse null. */
export async function sealForLock(text: string): Promise<string | null> {
  const saved = read();
  if (!saved) return null;
  try {
    const pub = await crypto.subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "X25519", x: saved.pub },
      { name: "X25519" },
      false,
      [],
    );
    const eph = (await crypto.subtle.generateKey({ name: "X25519" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    const shared = await crypto.subtle.deriveBits(
      { name: "X25519", public: pub } as EcdhKeyDeriveParams,
      eph.privateKey,
      256,
    );
    const key = await crypto.subtle.importKey("raw", shared, "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text)),
    );
    const ephRaw = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
    const out = new Uint8Array(32 + 12 + ct.length);
    out.set(ephRaw);
    out.set(iv, 32);
    out.set(ct, 44);
    return b64u(out);
  } catch {
    return null;
  }
}

/**
 * İkinci adım: Face ID / parmak izi ister ve bu cihazda kurulan kilidin ta kendisi mi diye bakar
 * (biyometrik onayla türetilen anahtar, kurulumda saklanan açık anahtarla aynı olmalı).
 */
export async function confirmLock(): Promise<boolean> {
  const saved = read();
  if (!saved) return false;
  try {
    const priv = await privateFromPrf(await prf(unb64u(saved.id), unb64u(saved.salt)));
    const jwk = await crypto.subtle.exportKey("jwk", priv);
    return !!jwk.x && jwk.x === saved.pub;
  } catch {
    return false;
  }
}

/** Kilidi Face ID / parmak izi ile açar. İptal ya da hata olursa null. */
export async function openLock(blob: string): Promise<string | null> {
  const saved = read();
  if (!saved) return null;
  try {
    const priv = await privateFromPrf(await prf(unb64u(saved.id), unb64u(saved.salt)));
    const raw = unb64u(blob);
    const ephPub = await crypto.subtle.importKey(
      "raw",
      raw.subarray(0, 32),
      { name: "X25519" },
      false,
      [],
    );
    const shared = await crypto.subtle.deriveBits(
      { name: "X25519", public: ephPub } as EcdhKeyDeriveParams,
      priv,
      256,
    );
    const key = await crypto.subtle.importKey("raw", shared, "AES-GCM", false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.subarray(32, 44) },
      key,
      raw.subarray(44),
    );
    return dec.decode(pt);
  } catch {
    return null;
  }
}
