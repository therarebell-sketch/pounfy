// Parolayla mühür: eşleşme gerektirmeyen mühürlü mesaj. Yazı ya da ses bu cihazda, cihazın
// ürettiği 7 kelimelik bir paroladan türetilen anahtarla şifrelenir. Yazı kısa bir bağlantıya
// (en çok 3 SMS), ses bir dosyaya dönüşür. Parola bağlantıdan AYRI söylenir (telefonla, yüz
// yüze). Bağlantıyı taşıyan (operatör, uygulama) kime gönderildiğini görür, içini göremez.
//
// Tarif (yalnızca WebCrypto):
//   parola  : 512 kelimelik listeden 7 rastgele kelime (63 bit). Karşılaştırmadan önce küçük
//             harfe çevrilir, Türkçe harfler sadeleştirilir (ç→c, ı→i …), boşluklar teke iner.
//   anahtar : PBKDF2-SHA256(parola, tuz 16 bayt, 600.000 tur) → 32 bayt
//             → HKDF-SHA256(tuz = 0, bilgi "pervay/parola-muhur/v1") → AES-256-GCM anahtarı
//   paket   : "pm1~" + base64url( tuz 16 | iv 12 | şifreli metin + etiket 16 )
//             AAD = "pm1" ; dosya: "PNFY1" + aynı baytlar
//   içerik  : [tür 1: 1 yazı, 2 ses][gönderim, sn 4][süre, saat 1][uzunluk 2 ya da 4][veri][dolgu]
//             yazı 64/128/176/240 bayta tamamlanır (en uzun bağlantı 3 SMS'e sığar)
//
// Bilinen sınırlar: her mesajın anahtarı ayrıdır ama ileri gizlilik yoktur; parolayı ve
// bağlantıyı birlikte ele geçiren mesajı açar. Süresi dolana kadar istenildiği kadar açılabilir.

const enc = new TextEncoder();
const dec = new TextDecoder();
type B = Uint8Array<ArrayBuffer>;

export const PREFIX = "pm1~";
const FILE_MAGIC = enc.encode("PNFY1");
const AAD = enc.encode("pm1");
const INFO = enc.encode("pervay/parola-muhur/v1");
const ITERATIONS = 600_000;
const TEXT_BUCKETS = [64, 128, 176, 240];
const TEXT_HEADER = 8; // tür 1 + zaman 4 + süre 1 + uzunluk 2
const AUDIO_HEADER = 10; // tür 1 + zaman 4 + süre 1 + uzunluk 4
/** Yazının en çok bayt sayısı (bağlantı 3 SMS'e sığsın diye). */
export const MAX_SEALED_TEXT = TEXT_BUCKETS.at(-1)! - TEXT_HEADER;
/** Ses en çok bu kadar bayt (yaklaşık 1–2 dakika). */
export const MAX_AUDIO = 2_000_000;
export const PASSWORD_WORDS = 7;

// 512 kelime; Türkçe harfler sadeleştirildiğinde de birbirinden farklıdır.
export const WORDS = [
  "ada",
  "adres",
  "ağaç",
  "ağız",
  "akşam",
  "alan",
  "altın",
  "amca",
  "anahtar",
  "araba",
  "arı",
  "arkadaş",
  "armut",
  "aslan",
  "ateş",
  "avuç",
  "ayak",
  "ayna",
  "ayı",
  "badem",
  "bahçe",
  "bahar",
  "bakır",
  "balık",
  "bal",
  "balkon",
  "bant",
  "banyo",
  "bardak",
  "barış",
  "basamak",
  "baston",
  "bavul",
  "bayrak",
  "bebek",
  "beyaz",
  "bilet",
  "bina",
  "biber",
  "bilgi",
  "bisiklet",
  "bitki",
  "boncuk",
  "boya",
  "bozkır",
  "buğday",
  "bulut",
  "burun",
  "buz",
  "cadde",
  "cami",
  "cam",
  "cep",
  "cetvel",
  "ceviz",
  "ceylan",
  "cümle",
  "çadır",
  "çakıl",
  "çamur",
  "çanta",
  "çarşı",
  "çatı",
  "çay",
  "çekiç",
  "çerez",
  "çiçek",
  "çiftlik",
  "çikolata",
  "çilek",
  "çizgi",
  "çocuk",
  "çorap",
  "çorba",
  "dağ",
  "dal",
  "dalga",
  "damla",
  "dans",
  "dede",
  "defter",
  "deniz",
  "dere",
  "desen",
  "diken",
  "dilek",
  "dolap",
  "domates",
  "dost",
  "duman",
  "durak",
  "duvar",
  "düğme",
  "düğün",
  "dünya",
  "ekim",
  "ekmek",
  "elma",
  "emek",
  "enerji",
  "erik",
  "etek",
  "ev",
  "fare",
  "fasulye",
  "fener",
  "fidan",
  "fikir",
  "film",
  "fincan",
  "fındık",
  "fırça",
  "fırın",
  "fırtına",
  "gazete",
  "gece",
  "gemi",
  "gezi",
  "gitar",
  "göl",
  "gölge",
  "gömlek",
  "göz",
  "gül",
  "güneş",
  "güvercin",
  "hafta",
  "halı",
  "hamak",
  "harita",
  "hasat",
  "hava",
  "havuç",
  "hayat",
  "hediye",
  "heykel",
  "hikaye",
  "horoz",
  "ırmak",
  "ışık",
  "iğne",
  "ilaç",
  "inci",
  "ip",
  "iplik",
  "ipek",
  "işaret",
  "izci",
  "kabak",
  "kadeh",
  "kafes",
  "kahve",
  "kalem",
  "kale",
  "kanat",
  "kapı",
  "kaplan",
  "karınca",
  "karpuz",
  "kar",
  "kartal",
  "kasa",
  "kaşık",
  "kavak",
  "kayık",
  "kaya",
  "kazak",
  "kedi",
  "kelebek",
  "kemer",
  "kemik",
  "keman",
  "kepçe",
  "kerpiç",
  "kestane",
  "kiraz",
  "kitap",
  "koltuk",
  "konak",
  "koyun",
  "kova",
  "köprü",
  "köy",
  "kule",
  "kum",
  "kumaş",
  "kurabiye",
  "kuş",
  "kutu",
  "kuyu",
  "kuzey",
  "kuzu",
  "lale",
  "lamba",
  "leylek",
  "liman",
  "limon",
  "lokum",
  "mangal",
  "manav",
  "mantar",
  "marul",
  "masa",
  "mavi",
  "maydanoz",
  "mektup",
  "melek",
  "mendil",
  "merdiven",
  "mermer",
  "mevsim",
  "meyve",
  "mısır",
  "minder",
  "mor",
  "motor",
  "mum",
  "musluk",
  "mutfak",
  "müzik",
  "nane",
  "nar",
  "nehir",
  "nergis",
  "nisan",
  "not",
  "orman",
  "otobüs",
  "oyun",
  "ödül",
  "ördek",
  "örtü",
  "öykü",
  "palto",
  "pamuk",
  "papatya",
  "pasta",
  "patates",
  "pazar",
  "pencere",
  "perde",
  "peynir",
  "pırasa",
  "pide",
  "pilot",
  "pinpon",
  "pirinç",
  "portakal",
  "posta",
  "pusula",
  "radyo",
  "rakam",
  "renk",
  "resim",
  "rüzgar",
  "saat",
  "sabah",
  "saksı",
  "salata",
  "sandal",
  "sandık",
  "sarı",
  "satranç",
  "sayfa",
  "sebze",
  "sepet",
  "sergi",
  "sevgi",
  "sınıf",
  "simit",
  "soba",
  "sokak",
  "sopa",
  "söz",
  "su",
  "sucuk",
  "sünger",
  "şapka",
  "şarkı",
  "şehir",
  "şeker",
  "şemsiye",
  "şimşek",
  "şişe",
  "tabak",
  "tahta",
  "takvim",
  "tarla",
  "taş",
  "tava",
  "tavşan",
  "tavuk",
  "tekne",
  "telefon",
  "tepe",
  "terazi",
  "teyze",
  "tilki",
  "toprak",
  "top",
  "tuz",
  "turna",
  "tünel",
  "uçak",
  "uçurtma",
  "ufuk",
  "ülke",
  "üzüm",
  "vadi",
  "vagon",
  "vapur",
  "vazo",
  "yaprak",
  "yağmur",
  "yamaç",
  "yastık",
  "yatak",
  "yayla",
  "yaz",
  "yelek",
  "yelken",
  "yemek",
  "yıldız",
  "yol",
  "yorgan",
  "yumurta",
  "yün",
  "zar",
  "zeytin",
  "zil",
  "zincir",
  "zümrüt",
  "akıl",
  "alev",
  "ambar",
  "ana",
  "anı",
  "arka",
  "asma",
  "atlas",
  "avize",
  "ayva",
  "bacak",
  "bağ",
  "bakla",
  "balta",
  "bando",
  "baraj",
  "basma",
  "berber",
  "bez",
  "bıçak",
  "bilek",
  "boğaz",
  "boru",
  "bostan",
  "boyun",
  "bölge",
  "börek",
  "bucak",
  "bulmaca",
  "cüzdan",
  "çakmak",
  "çalı",
  "çene",
  "çeşme",
  "çınar",
  "çivi",
  "çizme",
  "çoban",
  "dama",
  "davul",
  "dayı",
  "demir",
  "deve",
  "dilim",
  "dirsek",
  "dolu",
  "dut",
  "duvak",
  "ekran",
  "elbise",
  "eldiven",
  "elmas",
  "engel",
  "etiket",
  "fanus",
  "fayans",
  "fes",
  "fiyat",
  "fuar",
  "gaga",
  "gardrop",
  "gergef",
  "gidon",
  "göbek",
  "gökyüzü",
  "göğüs",
  "güz",
  "haber",
  "hamur",
  "hane",
  "harman",
  "hasır",
  "hat",
  "havlu",
  "hazine",
  "helva",
  "hendek",
  "hindi",
  "hoca",
  "huzur",
  "ılgın",
  "incir",
  "iskele",
  "ispinoz",
  "istasyon",
  "kâğıt",
  "kahraman",
  "kakao",
  "kalabalık",
  "kalp",
  "kamış",
  "kamyon",
  "kanepe",
  "kantar",
  "kapak",
  "karton",
  "kase",
  "kaval",
  "kavun",
  "kayısı",
  "keçi",
  "kekik",
  "kelime",
  "kenar",
  "kepenk",
  "kervan",
  "keten",
  "kırlangıç",
  "kibrit",
  "kilim",
  "kilit",
  "kiremit",
  "koku",
  "kolye",
  "kompas",
  "kopça",
  "kordon",
  "kovan",
  "köfte",
  "köpük",
  "körfez",
  "köstebek",
  "kumru",
  "kundura",
  "kupa",
  "kuşak",
  "kütük",
  "lahana",
  "lastik",
  "leğen",
  "levha",
  "lira",
  "maden",
  "makas",
  "mahalle",
  "maske",
  "mavna",
  "maymun",
  "meşe",
  "metre",
  "meydan",
  "midye",
  "minare",
  "misket",
  "mozaik",
  "mücevher",
  "nakış",
  "nöbet",
  "ocak",
  "oda",
  "ok",
  "olta",
  "orkide",
  "otel",
  "oya",
  "ozan",
  "öğle",
  "öküz",
  "ölçü",
  "önlük",
  "örgü",
  "paket",
  "palamut",
  "pancar",
  "papağan",
  "pars",
  "pazen",
  "peçete",
  "pelin",
  "pervane",
  "pınar",
  "pipo",
  "pire",
  "pota",
  "pul",
  "raf",
  "rehber",
  "reçel",
  "rota",
  "saray",
];

export function b64url(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(text: string): B | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const b = text.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(b + "=".repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Cihazın ürettiği parola: 7 rastgele kelime (63 bit). */
export function newWordPassword() {
  const r = crypto.getRandomValues(new Uint16Array(PASSWORD_WORDS));
  return Array.from(r, (n) => WORDS[n % 512]!).join(" ");
}

/** Yazılan parolayı karşılaştırılabilir hale getirir: "Çay  KEDİ" → "cay kedi". */
export function tidyWords(input: string) {
  return input
    .replace(/I/g, "ı")
    .replace(/İ/g, "i")
    .toLocaleLowerCase("tr-TR")
    .replace(
      /[çğıöşüâîû]/g,
      (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c] ?? c,
    )
    .replace(/[^a-z]+/g, " ")
    .trim();
}

async function deriveKey(password: string, salt: B) {
  const base = await crypto.subtle.importKey(
    "raw",
    enc.encode(tidyWords(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const master = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    base,
    256,
  );
  const hk = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: INFO },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export type SealedKind = "yazi" | "ses";
export type OpenedSealed = {
  kind: SealedKind;
  text?: string;
  audio?: { bytes: B; mime: string };
  sentAt: number;
  expiresAt: number;
};

function header(kind: SealedKind, hours: number, now: number) {
  const h = new Uint8Array(6);
  h[0] = kind === "yazi" ? 1 : 2;
  new DataView(h.buffer).setUint32(1, Math.floor(now / 1000));
  h[5] = Math.max(1, Math.min(255, hours));
  return h;
}

async function encrypt(password: string, plain: B) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, plain),
  );
  const out = new Uint8Array(28 + ct.length);
  out.set(salt);
  out.set(iv, 16);
  out.set(ct, 28);
  return out;
}

/** Yazıyı mühürler; "pm1~…" kodunu döndürür. Çok uzunsa hata fırlatır. */
export async function sealText(password: string, text: string, hours: number, now = Date.now()) {
  const body = enc.encode(text);
  const size = TEXT_BUCKETS.find((b) => b >= body.length + TEXT_HEADER);
  if (!size) throw new Error("cok_uzun");
  const plain = new Uint8Array(size);
  plain.set(header("yazi", hours, now));
  new DataView(plain.buffer).setUint16(6, body.length);
  plain.set(body, TEXT_HEADER);
  return PREFIX + b64url(await encrypt(password, plain));
}

/** Sesi mühürler; dosyanın baytlarını döndürür. Ses türü (mime) de şifreli içeriktedir. */
export async function sealAudio(
  password: string,
  audio: Uint8Array,
  mime: string,
  hours: number,
  now = Date.now(),
) {
  if (audio.length > MAX_AUDIO) throw new Error("cok_uzun");
  const m = enc.encode(mime.slice(0, 60));
  const plain = new Uint8Array(AUDIO_HEADER + 1 + m.length + audio.length);
  plain.set(header("ses", hours, now));
  new DataView(plain.buffer).setUint32(6, audio.length);
  plain[AUDIO_HEADER] = m.length;
  plain.set(m, AUDIO_HEADER + 1);
  plain.set(audio, AUDIO_HEADER + 1 + m.length);
  const sealed = await encrypt(password, plain);
  const out = new Uint8Array(FILE_MAGIC.length + sealed.length);
  out.set(FILE_MAGIC);
  out.set(sealed, FILE_MAGIC.length);
  return out;
}

/** "pm1~…" kodu (bağlantının # kısmı da olabilir) ya da dosya baytlarından şifreli kısmı çıkarır. */
export function sealedBytes(input: string | Uint8Array): B | null {
  if (typeof input !== "string") {
    if (input.length < FILE_MAGIC.length + 44) return null;
    for (let i = 0; i < FILE_MAGIC.length; i++) if (input[i] !== FILE_MAGIC[i]) return null;
    return new Uint8Array(input.subarray(FILE_MAGIC.length));
  }
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  if (!code.startsWith(PREFIX)) return null;
  const raw = unb64url(code.slice(PREFIX.length));
  return raw && raw.length >= 44 + 64 ? raw : null;
}

export const looksLikeWordSealed = (input: string) => sealedBytes(input) !== null;

/** Açar. Parola yanlışsa, paket bozuksa ya da değiştirilmişse null. */
export async function openSealed(password: string, raw: B): Promise<OpenedSealed | null> {
  try {
    const key = await deriveKey(password, raw.subarray(0, 16));
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.subarray(16, 28), additionalData: AAD },
        key,
        raw.subarray(28),
      ),
    );
    const view = new DataView(plain.buffer);
    const sentAt = view.getUint32(1) * 1000;
    const expiresAt = sentAt + plain[5]! * 3600_000;
    if (plain[0] === 1) {
      const len = view.getUint16(6);
      if (TEXT_HEADER + len > plain.length) return null;
      return {
        kind: "yazi",
        text: dec.decode(plain.subarray(TEXT_HEADER, TEXT_HEADER + len)),
        sentAt,
        expiresAt,
      };
    }
    if (plain[0] === 2) {
      const len = view.getUint32(6);
      const mlen = plain[AUDIO_HEADER]!;
      const start = AUDIO_HEADER + 1 + mlen;
      if (start + len !== plain.length) return null;
      return {
        kind: "ses",
        audio: {
          bytes: new Uint8Array(plain.subarray(start)),
          mime: dec.decode(plain.subarray(AUDIO_HEADER + 1, start)) || "audio/webm",
        },
        sentAt,
        expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}
