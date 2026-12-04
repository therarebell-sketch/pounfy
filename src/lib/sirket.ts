// Şirket alanı: cihaz anahtarları, kanal anahtarları ve bu cihazda saklanan üyelik bilgisi.
//
// Her cihaz bir X25519 anahtar çifti üretir. Gizli anahtar dışa aktarılamaz (non-extractable)
// olarak IndexedDB'de durur; açık anahtar sunucuya gider. Her kanalın rastgele bir AES anahtarı
// vardır; bu anahtar kanaldaki her üyenin açık anahtarıyla ayrı ayrı "sarılır" (ECDH + AES-GCM).
// Sunucu yalnızca sarılmış anahtarları ve şifreli mesajları görür.
import { db } from "@/lib/db";
import { open, seal } from "@/lib/sifre";

const enc = new TextEncoder();

export const b64u = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const unb64u = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const randomSecret = () => b64u(crypto.getRandomValues(new Uint8Array(32)));

// ----------------------------------------------------------------------------- cihaz deposu

export type Membership = {
  alan: string; // alan id
  alanAd: string;
  uye: string; // üye id
  ad: string;
  jeton: string; // cihaz jetonu (sunucu yalnızca özetini tutar)
  priv: CryptoKey; // X25519 gizli anahtar, dışa aktarılamaz
  pub: string; // açık anahtar (base64url, 32 bayt)
};

const DB_NAME = "pervay-sirket";
const STORE = "uyelikler";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "alan" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await idb();
  return new Promise<T>((resolve, reject) => {
    const r = run(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const saveMembership = (m: Membership) => tx("readwrite", (s) => s.put(m));
export const loadMembership = (alan: string) =>
  tx<Membership | undefined>("readonly", (s) => s.get(alan) as IDBRequest<Membership | undefined>);
export const listMemberships = () =>
  tx<Membership[]>("readonly", (s) => s.getAll() as IDBRequest<Membership[]>);
export const forgetMembership = (alan: string) => tx("readwrite", (s) => s.delete(alan));

// ----------------------------------------------------------------------------- anahtarlar

export async function newDeviceKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "X25519" }, false, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const pub = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  return { priv: pair.privateKey, pub };
}

async function aesFromShared(shared: ArrayBuffer, usage: KeyUsage) {
  const hk = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: enc.encode("pervay/sirket-sar"),
    },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

/** Kanal anahtarını (32 bayt) bir üyenin açık anahtarı için sarar. */
export async function wrapFor(raw: Uint8Array<ArrayBuffer>, recipientPub: string) {
  const pub = await crypto.subtle.importKey(
    "raw",
    unb64u(recipientPub),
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
  const key = await aesFromShared(shared, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, raw));
  const ephRaw = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const out = new Uint8Array(32 + 12 + ct.length);
  out.set(ephRaw);
  out.set(iv, 32);
  out.set(ct, 44);
  return b64u(out);
}

/** Bu cihaza sarılmış kanal anahtarını açar; AES-GCM anahtarı döndürür. */
export async function unwrap(sarili: string, priv: CryptoKey) {
  const raw = unb64u(sarili);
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
  const key = await aesFromShared(shared, "decrypt");
  const channelRaw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: raw.subarray(32, 44) },
    key,
    raw.subarray(44),
  );
  return crypto.subtle.importKey("raw", channelRaw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export const newChannelKey = () => crypto.getRandomValues(new Uint8Array(32));

export const encryptMessage = (key: CryptoKey, text: string) => seal(key, text);
export const decryptMessage = (key: CryptoKey, body: string) => open(key, body);

// Güvenlik kelimeleri: bir açık anahtarın 4 kelimelik izi. Yönetici onaylarken üyenin
// ekranındakiyle karşılaştırır; böylece davet bağlantısını ele geçiren biri fark edilir.
const WORDS = [
  "elma",
  "armut",
  "deniz",
  "bulut",
  "kalem",
  "kitap",
  "masa",
  "kapı",
  "pencere",
  "yıldız",
  "ay",
  "güneş",
  "nehir",
  "dağ",
  "orman",
  "çiçek",
  "ağaç",
  "kedi",
  "köpek",
  "kuş",
  "balık",
  "ekmek",
  "peynir",
  "çay",
  "kahve",
  "şeker",
  "tuz",
  "bal",
  "süt",
  "limon",
  "portakal",
  "kiraz",
  "çilek",
  "karpuz",
  "üzüm",
  "ceviz",
  "fındık",
  "zeytin",
  "mavi",
  "yeşil",
  "kırmızı",
  "sarı",
  "beyaz",
  "siyah",
  "mor",
  "pembe",
  "turuncu",
  "gri",
  "rüzgar",
  "yağmur",
  "kar",
  "buz",
  "ateş",
  "toprak",
  "taş",
  "kum",
  "ada",
  "köprü",
  "yol",
  "şehir",
  "köy",
  "saat",
  "anahtar",
  "fener",
];

export async function keyWords(pub: string) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", unb64u(pub)));
  const bits = (h[0]! << 16) | (h[1]! << 8) | h[2]!;
  return [18, 12, 6, 0].map((s) => WORDS[(bits >> s) & 63]).join(" · ");
}

// ----------------------------------------------------------------------------- sunucu

export type Member = {
  id: string;
  ad: string;
  unvan: string;
  rol: "yonetici" | "uye";
  durum: "bekliyor" | "aktif";
  acik: string;
  son: string;
};
export type Channel = {
  id: string;
  ad: string;
  surum: number;
  uyeler: string[];
  son_mesaj: number | null;
};
export type WrappedKey = { kanal: string; surum: number; sarili: string };
export type State = {
  ben: {
    id: string;
    ad: string;
    unvan?: string;
    rol: "yonetici" | "uye";
    durum: "bekliyor" | "aktif";
  };
  alan: { ad: string; saklama_gun?: number };
  uyeler?: Member[];
  kanallar?: Channel[];
  anahtarlar?: WrappedKey[];
};
export type Msg = {
  id: number;
  uye: string | null;
  ad: string;
  surum: number;
  govde: string;
  zaman: string;
  bitis: string | null;
};

const auth = (m: Membership) => ({ p_alan: m.alan, p_uye: m.uye, p_jeton: m.jeton });

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function createSpace(alanAd: string, ad: string, unvan: string) {
  const keys = await newDeviceKeys();
  const jeton = randomSecret();
  const genel = await wrapFor(newChannelKey(), keys.pub);
  const r = await rpc<{ alan: string; uye: string; kanal: string }>("sirket_alan_kur", {
    p_ad: alanAd,
    p_uye_ad: ad,
    p_unvan: unvan,
    p_jeton: jeton,
    p_acik: keys.pub,
    p_genel_sarili: genel,
  });
  const m: Membership = { alan: r.alan, alanAd, uye: r.uye, ad, jeton, ...keys };
  await saveMembership(m);
  return m;
}

export const inviteInfo = (davet: string) =>
  rpc<{ alan: string; ad: string }>("sirket_davet_bilgi", { p_davet: davet });

export async function joinSpace(davet: string, alanAd: string, ad: string, unvan: string) {
  const keys = await newDeviceKeys();
  const jeton = randomSecret();
  const r = await rpc<{ alan: string; uye: string }>("sirket_katil", {
    p_davet: davet,
    p_ad: ad,
    p_unvan: unvan,
    p_jeton: jeton,
    p_acik: keys.pub,
  });
  const m: Membership = { alan: r.alan, alanAd, uye: r.uye, ad, jeton, ...keys };
  await saveMembership(m);
  return m;
}

export const getState = (m: Membership) => rpc<State>("sirket_durum", auth(m));

export async function createInvite(m: Membership) {
  const davet = randomSecret();
  await rpc("sirket_davet_olustur", { ...auth(m), p_davet: davet });
  return `${window.location.origin}/sirket/katil#${m.alan}.${davet}`;
}

export const approve = (m: Membership, hedef: string) =>
  rpc("sirket_uye_onayla", { ...auth(m), p_hedef: hedef });
export const setRole = (m: Membership, hedef: string, rol: "yonetici" | "uye") =>
  rpc("sirket_rol", { ...auth(m), p_hedef: hedef, p_rol: rol });
export const setRetention = (m: Membership, gun: number) =>
  rpc("sirket_saklama", { ...auth(m), p_gun: gun });
export const deleteSpace = (m: Membership) => rpc("sirket_alan_sil", auth(m));

/** Bu cihazın bir kanal için sahip olduğu tüm anahtar sürümleri. */
export async function channelKeys(m: Membership, st: State, kanal: string) {
  const out = new Map<number, CryptoKey>();
  for (const k of st.anahtarlar ?? []) {
    if (k.kanal !== kanal) continue;
    try {
      out.set(k.surum, await unwrap(k.sarili, m.priv));
    } catch {
      // bu sürüm bu cihaz için açılamıyor
    }
  }
  return out;
}

/** Kanalın güncel anahtarını ham haliyle elde etmek mümkün değil (dışa aktarılamaz), bu yüzden
 *  yeni kişi eklerken ya da anahtar yenilerken yeni ham anahtar üretilir veya mevcut sarılı
 *  anahtar yeniden açılıp ham olarak çıkarılır. Bunun için açma işlemi ham baytları döndürür. */
export async function unwrapRaw(sarili: string, priv: CryptoKey) {
  const raw = unb64u(sarili);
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
  const key = await aesFromShared(shared, "decrypt");
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.subarray(32, 44) },
      key,
      raw.subarray(44),
    ),
  );
}

export async function createChannel(m: Membership, ad: string, members: Member[]) {
  const raw = newChannelKey();
  const sarililar = await Promise.all(
    members.map(async (u) => ({ uye: u.id, sarili: await wrapFor(raw, u.acik) })),
  );
  return rpc<string>("sirket_kanal_olustur", { ...auth(m), p_ad: ad, p_sarililar: sarililar });
}

/** Kanala kişi ekler: bu cihazdaki güncel sürüm anahtarı açılıp yeni kişi için sarılır. */
export async function addToChannel(m: Membership, st: State, kanal: Channel, u: Member) {
  const mine = st.anahtarlar?.find((k) => k.kanal === kanal.id && k.surum === kanal.surum);
  if (!mine) throw new Error("anahtar_yok");
  const raw = await unwrapRaw(mine.sarili, m.priv);
  await rpc("sirket_kanal_uye_ekle", {
    ...auth(m),
    p_kanal: kanal.id,
    p_hedef: u.id,
    p_sarili: await wrapFor(raw, u.acik),
  });
}

/** Kanal anahtarını yeniler: yeni rastgele anahtar, kanalda kalan herkes için sarılır.
 *  Biri kanaldan çıkınca çağrılır; çıkan kişi yeni mesajları açamaz. */
export async function rotateChannel(m: Membership, kanalId: string) {
  const st = await getState(m);
  const kanal = st.kanallar?.find((k) => k.id === kanalId);
  if (!kanal) return;
  const members = (st.uyeler ?? []).filter((u) => kanal.uyeler.includes(u.id));
  const raw = newChannelKey();
  const sarililar = await Promise.all(
    members.map(async (u) => ({ uye: u.id, sarili: await wrapFor(raw, u.acik) })),
  );
  await rpc("sirket_anahtar_yenile", {
    ...auth(m),
    p_kanal: kanalId,
    p_surum: kanal.surum + 1,
    p_sarililar: sarililar,
  });
}

export async function removeMember(m: Membership, hedef: string) {
  const kanallar = await rpc<string[]>("sirket_uye_cikar", { ...auth(m), p_hedef: hedef });
  for (const k of kanallar) {
    try {
      await rotateChannel(m, k);
    } catch {
      // yöneticinin olmadığı kanallar: o kanaldaki bir üye bir sonraki girişinde yeniler
    }
  }
}

export async function removeFromChannel(m: Membership, kanal: string, hedef: string) {
  await rpc("sirket_kanal_uye_cikar", { ...auth(m), p_kanal: kanal, p_hedef: hedef });
  if (hedef !== m.uye) await rotateChannel(m, kanal);
}

export const sendMessage = async (m: Membership, kanal: Channel, key: CryptoKey, text: string) =>
  rpc<number>("sirket_mesaj_gonder", {
    ...auth(m),
    p_kanal: kanal.id,
    p_surum: kanal.surum,
    p_govde: await encryptMessage(key, text),
  });

export const fetchMessages = (m: Membership, kanal: string, sonra: number) =>
  rpc<Msg[]>("sirket_mesajlar", { ...auth(m), p_kanal: kanal, p_sonra: sonra });

/** Davet bağlantısının # kısmını çözer: "<alan>.<gizli>". */
export function parseInvite(hash: string) {
  const m = /^#?([0-9a-f-]{36})\.([A-Za-z0-9_-]{40,})$/.exec(hash.trim());
  return m ? { alan: m[1]!, davet: m[2]! } : null;
}

// ----------------------------------------------------------------------------- görevler

export type TaskStage = "yapilacak" | "yapiliyor" | "kontrolde" | "tamamlandi";
export type TaskEvent = {
  id: number;
  uye: string | null;
  ad: string;
  olay: "olusturuldu" | "safha" | "atandi" | "geri_gonderildi" | "onaylandi";
  safha: TaskStage | null;
  not: string | null;
  surum: number | null;
  zaman: string;
};
export type Task = {
  id: string;
  kanal: string;
  surum: number;
  baslik: string;
  aciklama: string | null;
  atanan: string | null;
  olusturan: string | null;
  safha: TaskStage;
  son_tarih: string | null;
  olusturma: string;
  guncelleme: string;
  gecmis: TaskEvent[];
};

export const fetchTasks = (m: Membership) =>
  rpc<Task[]>("sirket_gorevler", { ...auth(m), p_kanal: null });

export async function createTask(
  m: Membership,
  kanal: Channel,
  key: CryptoKey,
  t: { baslik: string; aciklama: string; atanan: string | null; sonTarih: string | null },
) {
  return rpc<string>("sirket_gorev_olustur", {
    ...auth(m),
    p_kanal: kanal.id,
    p_surum: kanal.surum,
    p_baslik: await encryptMessage(key, t.baslik),
    p_aciklama: t.aciklama ? await encryptMessage(key, t.aciklama) : "",
    p_atanan: t.atanan,
    p_son_tarih: t.sonTarih,
  });
}

/** Safha değiştirir. Not varsa kanalın güncel anahtarıyla şifrelenir. */
export async function setTaskStage(
  m: Membership,
  task: Task,
  safha: TaskStage,
  note: string,
  kanal: Channel,
  key: CryptoKey | undefined,
) {
  await rpc("sirket_gorev_safha", {
    ...auth(m),
    p_gorev: task.id,
    p_safha: safha,
    p_not: note && key ? await encryptMessage(key, note) : "",
    p_surum: kanal.surum,
  });
}

/** Düzenleme / yeniden atama: içerik kanalın güncel anahtarıyla yeniden şifrelenir, böylece
 *  sonradan katılan kişi de görevi okuyabilir. */
export async function editTask(
  m: Membership,
  task: Task,
  kanal: Channel,
  key: CryptoKey,
  t: { baslik: string; aciklama: string; atanan: string | null; sonTarih: string | null },
) {
  await rpc("sirket_gorev_duzenle", {
    ...auth(m),
    p_gorev: task.id,
    p_surum: kanal.surum,
    p_baslik: await encryptMessage(key, t.baslik),
    p_aciklama: t.aciklama ? await encryptMessage(key, t.aciklama) : "",
    p_atanan: t.atanan,
    p_son_tarih: t.sonTarih,
  });
}

export const deleteTask = (m: Membership, task: Task) =>
  rpc("sirket_gorev_sil", { ...auth(m), p_gorev: task.id });
