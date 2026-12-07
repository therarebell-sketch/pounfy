// Mühür'ün şifreleme çekirdeği: iki cihazın eşleşmesi ve her mesajda değişen anahtar.
//
// Bu dosya yeni bir protokol icat etmez. Signal'in herkese açık "Double Ratchet" tarifini
// (https://signal.org/docs/specifications/doubleratchet/) başlık şifrelemesi olmadan uygular:
//   GENERATE_DH / DH : X25519 (WebCrypto)
//   KDF_RK           : HKDF-SHA256, salt = kök anahtar, girdi = DH çıktısı
//   KDF_CK           : HMAC-SHA256(zincir anahtarı, 0x01 | 0x02)
//   ENCRYPT          : AES-256-GCM; anahtar ve nonce mesaj anahtarından HKDF ile türetilir,
//                      ek doğrulama verisi = oturum verisi || başlık
// Eşleşme: iki taraf birer X25519 anahtarı üretir, açık anahtarları QR ya da bağlantıyla
// değiş tokuş eder. Ortak sır bu ikisinin DH çıktısından türetilir. Araya girilmediğini
// iki ekranda aynı çıkan 30 haneli güvenlik kodu gösterir.
//
// Bağımsız bir güvenlik denetiminden GEÇMEDİ. Bu dosyayı değiştiren, testleri
// (src/test/mandal.test.ts) çalıştırmadan ve tarifle karşılaştırmadan yayınlamasın.

type B = Uint8Array<ArrayBuffer>;

const enc = new TextEncoder();
const dec = new TextDecoder();

export const PACKET_VERSION = 2;
const INFO_SK = enc.encode("pervay/mandal/sk");
const INFO_RK = enc.encode("pervay/mandal/rk");
const INFO_MK = enc.encode("pervay/mandal/mk");
const INFO_OK = enc.encode("pervay/mandal/onay");
const INFO_CODE = enc.encode("pervay/mandal/kod");
const INFO_BOX = enc.encode("pervay/mandal/kutu");
const INFO_REPLY_BOX = enc.encode("pervay/mandal/yanit-kutusu");
const ZERO32 = new Uint8Array(32);

/** Aynı zincirde atlanabilecek en çok mesaj (kaybolan ya da sırası karışan SMS'ler için). */
export const MAX_SKIP = 64;
/** Saklanan atlanmış mesaj anahtarlarının üst sınırı; aşılırsa en eskiler silinir. */
const MAX_STORED_SKIPPED = 256;
/** Düz içerik bu boylara tamamlanır; böylece mesajın uzunluğu sızmaz. */
const BUCKETS = [64, 128, 192, 256];
const INNER_HEAD = 4 + 1 + 2; // gönderim sn, ömür (saat), metin uzunluğu
export const MAX_TEXT_BYTES = BUCKETS.at(-1)! - INNER_HEAD;
const HEADER_LEN = 1 + 32 + 2 + 2; // sürüm, DH açık anahtarı, PN, N

export type KeyPair = { pub: B; priv: B };

export type Session = {
  /** Oturuma bağlı ek doğrulama verisi: davet edenin ve katılanın eşleşme açık anahtarları. */
  ad: B;
  DHs: KeyPair;
  DHr: B | null;
  RK: B;
  CKs: B | null;
  CKr: B | null;
  Ns: number;
  Nr: number;
  PN: number;
  skipped: { dh: string; n: number; mk: B }[];
};

// ---------- küçük yardımcılar ----------

export function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64url(text: string): B | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function concat(...parts: Uint8Array[]): B {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

// ---------- ilkel işlemler ----------

export async function generateKeyPair(): Promise<KeyPair> {
  const kp = (await crypto.subtle.generateKey({ name: "X25519" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  return {
    pub: new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)),
    priv: new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey)),
  };
}

let x25519: Promise<boolean> | null = null;

/**
 * Bu tarayıcı WebCrypto'da X25519'u destekliyor mu? (Chrome 133+, Safari / iOS 17+,
 * Firefox 130+, Samsung Internet 29+.) Desteklemeyen tarayıcıda Mühür çalışamaz; yerine başka
 * bir kitaplık kullanılmaz, kullanıcıya tarayıcıyı güncellemesi söylenir.
 */
export function x25519Supported(): Promise<boolean> {
  x25519 ??= (async () => {
    try {
      if (!globalThis.crypto?.subtle) return false;
      const kp = await generateKeyPair();
      return kp.pub.length === 32;
    } catch {
      return false;
    }
  })();
  return x25519;
}

/** X25519. Geçersiz (küçük mertebeli) açık anahtarda WebCrypto hata fırlatır. */
async function dh(priv: B, pub: B): Promise<B> {
  const sk = await crypto.subtle.importKey("pkcs8", priv, { name: "X25519" }, false, [
    "deriveBits",
  ]);
  const pk = await crypto.subtle.importKey("raw", pub, { name: "X25519" }, false, []);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: pk }, sk, 256));
}

async function hkdf(salt: B, ikm: B, info: B, length: number): Promise<B> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8),
  );
}

async function hmac(key: B, data: B): Promise<B> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

async function kdfRK(rk: B, dhOut: B): Promise<[B, B]> {
  const out = await hkdf(rk, dhOut, INFO_RK, 64);
  return [out.slice(0, 32), out.slice(32)];
}

async function kdfCK(ck: B): Promise<[B, B]> {
  const mk = await hmac(ck, new Uint8Array([1]));
  const next = await hmac(ck, new Uint8Array([2]));
  return [next, mk];
}

async function messageCipher(mk: B) {
  const out = await hkdf(ZERO32, mk, INFO_MK, 44);
  const key = await crypto.subtle.importKey("raw", out.slice(0, 32), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return { key, iv: out.slice(32) };
}

// ---------- eşleşme ----------

const INVITE_PREFIX = "pd1~";
const REPLY_PREFIX = "pc1~";

function packName(name: string) {
  const n = enc.encode(name).slice(0, 48);
  return concat(new Uint8Array([n.length]), n);
}

function readName(raw: B, at: number): string | null {
  const len = raw[at];
  if (len === undefined || at + 1 + len !== raw.length) return null;
  return dec.decode(raw.subarray(at + 1));
}

function stripCode(input: string, prefix: string): B | null {
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  if (!code.startsWith(prefix)) return null;
  return unb64url(code.slice(prefix.length));
}

/** Aktarıcı adresini toparlar; geçerli bir http(s) adresi değilse null. */
export function cleanRelay(input: string): string | null {
  const url = input.trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]{1,}[^\s]{0,190}$/.test(url) && enc.encode(url).length <= 200
    ? url
    : null;
}

/**
 * Davet kodu: davet edenin eşleşme açık anahtarı, kendine verdiği ad ve (varsa) bu eşleşmenin
 * kullanacağı aktarıcının adresi. Gizli anahtar içermez.
 */
export function inviteCode(pub: B, name: string, relay?: string | null) {
  const r = relay ? enc.encode(relay) : null;
  return (
    INVITE_PREFIX +
    b64url(
      concat(pub, packName(name), r ? concat(new Uint8Array([r.length]), r) : new Uint8Array()),
    )
  );
}

export function parseInvite(input: string): { pub: B; name: string; relay: string | null } | null {
  const raw = stripCode(input, INVITE_PREFIX);
  if (!raw || raw.length < 33) return null;
  const nameEnd = 33 + raw[32]!;
  if (nameEnd > raw.length) return null;
  const name = dec.decode(raw.subarray(33, nameEnd));
  let relay: string | null = null;
  if (nameEnd < raw.length) {
    if (nameEnd + 1 + raw[nameEnd]! !== raw.length) return null;
    relay = cleanRelay(dec.decode(raw.subarray(nameEnd + 1)));
    if (!relay) return null;
  }
  return { pub: raw.slice(0, 32), name, relay };
}

/**
 * Aktarıcıdaki iki posta kutusunun kimliği (yön başına bir tane). Ortak sırdan türetilir;
 * yalnızca eşleşen iki cihaz bilir. Kimlik mesaj anahtarlarıyla ilişkili değildir: onu bilen
 * (örneğin aktarıcıyı işleten) paketleri görür ve silebilir ama açamaz.
 */
async function mailboxes(sk: B) {
  const box = await hkdf(ZERO32, sk, INFO_BOX, 32);
  const id = async (n: number) => b64url((await hmac(box, new Uint8Array([n]))).slice(0, 16));
  return { toJoiner: await id(1), toInviter: await id(2) };
}

/**
 * Aktarıcıda, bir davetin yanıtının bırakılacağı kutunun kimliği. Davetteki açık anahtardan
 * türetilir: daveti gören herkes hesaplayabilir. Bu yüzden aktarıcıdan gelen yanıt da elden
 * gelen yanıt kadar güvenilirdir, daha fazla değil; eşleşmeyi güvenlik kodu doğrular.
 */
export async function replyBox(inviterPub: B) {
  return b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", concat(INFO_REPLY_BOX, inviterPub))).slice(
      0,
      16,
    ),
  );
}

async function sharedSecret(priv: B, theirPub: B, inviterPub: B, joinerPub: B) {
  const sk = await hkdf(
    ZERO32,
    await dh(priv, theirPub),
    concat(INFO_SK, inviterPub, joinerPub),
    32,
  );
  const tag = (await hmac(sk, INFO_OK)).slice(0, 8);
  return { sk, tag, boxes: await mailboxes(sk) };
}

/** İki ekranda aynı çıkması gereken 30 haneli güvenlik kodu (yaklaşık 100 bit). */
export async function safetyCode(inviterPub: B, joinerPub: B) {
  const h = new Uint8Array(
    await crypto.subtle.digest("SHA-256", concat(INFO_CODE, inviterPub, joinerPub)),
  );
  let n = 0n;
  for (const b of h.subarray(0, 16)) n = (n << 8n) | BigInt(b);
  const digits = (n % 10n ** 30n).toString().padStart(30, "0");
  return digits.match(/.{5}/g)!.join(" ");
}

export type Joined = {
  session: Session;
  reply: string;
  code: string;
  inviterName: string;
  /** Aktarıcı kullanılacaksa adresi ve bu cihazın gelen / giden kutuları. */
  relay: string | null;
  inbox: string;
  outbox: string;
  /** Yanıtın aktarıcıda bırakılacağı kutu. */
  replyBox: string;
};

/** Daveti alan taraf: oturumu kurar ve davet edene götürülecek yanıt kodunu üretir. */
export async function joinInvite(invite: string, myName: string): Promise<Joined | null> {
  const inv = parseInvite(invite);
  if (!inv) return null;
  const pair = await generateKeyPair();
  let sk: B;
  let tag: B;
  let boxes: { toJoiner: string; toInviter: string };
  let session: Session;
  try {
    ({ sk, tag, boxes } = await sharedSecret(pair.priv, inv.pub, inv.pub, pair.pub));
    const DHs = await generateKeyPair();
    const [RK, CKs] = await kdfRK(sk, await dh(DHs.priv, inv.pub));
    session = {
      ad: concat(inv.pub, pair.pub),
      DHs,
      DHr: inv.pub,
      RK,
      CKs,
      CKr: null,
      Ns: 0,
      Nr: 0,
      PN: 0,
      skipped: [],
    };
  } catch {
    return null; // geçersiz açık anahtar
  }
  return {
    session,
    reply: REPLY_PREFIX + b64url(concat(pair.pub, session.DHs.pub, tag, packName(myName))),
    code: await safetyCode(inv.pub, pair.pub),
    inviterName: inv.name,
    relay: inv.relay,
    inbox: boxes.toJoiner,
    outbox: boxes.toInviter,
    replyBox: await replyBox(inv.pub),
  };
}

export type Finished = {
  session: Session;
  code: string;
  joinerName: string;
  inbox: string;
  outbox: string;
};

/** Davet eden taraf: yanıt kodunu kendi davet anahtarıyla tamamlar. Uymuyorsa null. */
export async function finishInvite(pair: KeyPair, reply: string): Promise<Finished | null> {
  const raw = stripCode(reply, REPLY_PREFIX);
  if (!raw || raw.length < 73) return null;
  const joinerPub = raw.slice(0, 32);
  const joinerRatchet = raw.slice(32, 64);
  const name = readName(raw, 72);
  if (name === null) return null;
  try {
    const { sk, tag, boxes } = await sharedSecret(pair.priv, joinerPub, pair.pub, joinerPub);
    if (!same(tag, raw.subarray(64, 72))) return null; // başka bir davete ait ya da bozuk
    // Katılanın ilk mandal anahtarını "boş bir ilk mesaj" gibi işle: böylece iki taraf da
    // eşleşir eşleşmez mesaj gönderebilir.
    const [rk1, CKr] = await kdfRK(sk, await dh(pair.priv, joinerRatchet));
    const DHs = await generateKeyPair();
    const [RK, CKs] = await kdfRK(rk1, await dh(DHs.priv, joinerRatchet));
    return {
      session: {
        ad: concat(pair.pub, joinerPub),
        DHs,
        DHr: joinerRatchet,
        RK,
        CKs,
        CKr,
        Ns: 0,
        Nr: 0,
        PN: 0,
        skipped: [],
      },
      code: await safetyCode(pair.pub, joinerPub),
      joinerName: name,
      inbox: boxes.toInviter,
      outbox: boxes.toJoiner,
    };
  } catch {
    return null;
  }
}

// ---------- mesaj ----------

export const textBytes = (text: string) => enc.encode(text).length;

function header(dhPub: B, pn: number, n: number): B {
  const h = new Uint8Array(HEADER_LEN);
  h[0] = PACKET_VERSION;
  h.set(dhPub, 1);
  new DataView(h.buffer).setUint16(33, pn);
  new DataView(h.buffer).setUint16(35, n);
  return h;
}

export type Sealed = { packet: string; session: Session; expiresAt: number };

/**
 * Mesajı mühürler. Dönen `session` yeni durumdur; paket karşıya gitmese bile saklanmalıdır
 * (aynı mesaj anahtarı iki kez kullanılmasın diye).
 */
export async function sealMessage(
  s: Session,
  text: string,
  hours: number,
  now = Date.now(),
): Promise<Sealed> {
  const t = enc.encode(text);
  if (t.length < 1 || t.length > MAX_TEXT_BYTES) throw new Error("metin_uzun");
  if (!s.CKs) throw new Error("gonderilemez");
  if (s.Ns >= 0xffff) throw new Error("zincir_doldu");
  const ttl = Math.min(72, Math.max(1, Math.round(hours)));
  const sent = Math.floor(now / 1000);
  const size = BUCKETS.find((b) => b >= INNER_HEAD + t.length)!;
  const plain = new Uint8Array(size);
  const view = new DataView(plain.buffer);
  view.setUint32(0, sent);
  plain[4] = ttl;
  view.setUint16(5, t.length);
  plain.set(t, INNER_HEAD);

  const [CKs, mk] = await kdfCK(s.CKs);
  const h = header(s.DHs.pub, s.PN, s.Ns);
  const { key, iv } = await messageCipher(mk);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: concat(s.ad, h) },
      key,
      plain,
    ),
  );
  return {
    packet: b64url(concat(h, ct)),
    session: { ...s, CKs, Ns: s.Ns + 1 },
    expiresAt: (sent + ttl * 3600) * 1000,
  };
}

export type Opened = { text: string; sentAt: number; expiresAt: number; session: Session };

/** Paket bu sürümün biçiminde mi? (İçini açmaz.) */
export function looksLikePacket(packet: string) {
  const raw = unb64url(packet);
  return !!raw && raw[0] === PACKET_VERSION && raw.length >= HEADER_LEN + BUCKETS[0]! + 16;
}

async function skipKeys(s: Session, until: number) {
  if (!s.CKr) return;
  if (until - s.Nr > MAX_SKIP) throw new Error("cok_atlama");
  const dhKey = b64url(s.DHr!);
  while (s.Nr < until) {
    const [CKr, mk] = await kdfCK(s.CKr);
    s.CKr = CKr;
    s.skipped.push({ dh: dhKey, n: s.Nr, mk });
    s.Nr++;
  }
  if (s.skipped.length > MAX_STORED_SKIPPED) {
    s.skipped.splice(0, s.skipped.length - MAX_STORED_SKIPPED);
  }
}

async function decryptWith(mk: B, ad: B, h: B, ct: B) {
  const { key, iv } = await messageCipher(mk);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: concat(ad, h) }, key, ct),
  );
}

/**
 * Paketi bu oturumla açmayı dener. Açılırsa yeni oturum durumunu döndürür (saklanmalıdır);
 * açılamazsa null döner ve verilen oturum hiç değişmez. Aynı paket ikinci kez açılamaz.
 */
export async function openMessage(s0: Session, packet: string): Promise<Opened | null> {
  const raw = unb64url(packet);
  if (!raw || raw[0] !== PACKET_VERSION || raw.length < HEADER_LEN + BUCKETS[0]! + 16) return null;
  const h = raw.slice(0, HEADER_LEN);
  const ct = raw.slice(HEADER_LEN);
  const dhPub = h.slice(1, 33);
  const view = new DataView(h.buffer);
  const pn = view.getUint16(33);
  const n = view.getUint16(35);
  // Kopya üzerinde çalış: başarısız denemede asıl oturum bozulmasın.
  const s: Session = { ...s0, skipped: s0.skipped.slice() };

  let plain: B;
  try {
    const dhKey = b64url(dhPub);
    const at = s.skipped.findIndex((k) => k.dh === dhKey && k.n === n);
    if (at >= 0) {
      plain = await decryptWith(s.skipped[at]!.mk, s.ad, h, ct);
      s.skipped.splice(at, 1);
    } else {
      if (!s.DHr || !same(dhPub, s.DHr)) {
        await skipKeys(s, pn);
        // DH mandalı
        s.PN = s.Ns;
        s.Ns = 0;
        s.Nr = 0;
        s.DHr = dhPub;
        [s.RK, s.CKr] = await kdfRK(s.RK, await dh(s.DHs.priv, dhPub));
        s.DHs = await generateKeyPair();
        [s.RK, s.CKs] = await kdfRK(s.RK, await dh(s.DHs.priv, dhPub));
      }
      if (n < s.Nr) return null; // bu sıradaki anahtar zaten kullanıldı
      await skipKeys(s, n);
      if (!s.CKr) return null;
      const [CKr, mk] = await kdfCK(s.CKr);
      plain = await decryptWith(mk, s.ad, h, ct);
      s.CKr = CKr;
      s.Nr++;
    }
  } catch {
    return null;
  }
  const pv = new DataView(plain.buffer);
  const sent = pv.getUint32(0);
  const ttl = plain[4]!;
  const len = pv.getUint16(5);
  if (INNER_HEAD + len > plain.length) return null;
  return {
    text: dec.decode(plain.subarray(INNER_HEAD, INNER_HEAD + len)),
    sentAt: sent * 1000,
    expiresAt: (sent + ttl * 3600) * 1000,
    session: s,
  };
}

// ---------- saklama biçimi ----------

export type SessionJSON = {
  ad: string;
  DHs: [string, string];
  DHr: string | null;
  RK: string;
  CKs: string | null;
  CKr: string | null;
  Ns: number;
  Nr: number;
  PN: number;
  skipped: [string, number, string][];
};

export function sessionToJSON(s: Session): SessionJSON {
  return {
    ad: b64url(s.ad),
    DHs: [b64url(s.DHs.pub), b64url(s.DHs.priv)],
    DHr: s.DHr && b64url(s.DHr),
    RK: b64url(s.RK),
    CKs: s.CKs && b64url(s.CKs),
    CKr: s.CKr && b64url(s.CKr),
    Ns: s.Ns,
    Nr: s.Nr,
    PN: s.PN,
    skipped: s.skipped.map((k) => [k.dh, k.n, b64url(k.mk)]),
  };
}

export function sessionFromJSON(j: SessionJSON): Session {
  const need = (t: string) => unb64url(t)!;
  return {
    ad: need(j.ad),
    DHs: { pub: need(j.DHs[0]), priv: need(j.DHs[1]) },
    DHr: j.DHr ? need(j.DHr) : null,
    RK: need(j.RK),
    CKs: j.CKs ? need(j.CKs) : null,
    CKr: j.CKr ? need(j.CKr) : null,
    Ns: j.Ns,
    Nr: j.Nr,
    PN: j.PN,
    skipped: j.skipped.map(([dhKey, n, mk]) => ({ dh: dhKey, n, mk: need(mk) })),
  };
}

export const keyPairToJSON = (kp: KeyPair): [string, string] => [b64url(kp.pub), b64url(kp.priv)];
export const keyPairFromJSON = (j: [string, string]): KeyPair => ({
  pub: unb64url(j[0])!,
  priv: unb64url(j[1])!,
});
