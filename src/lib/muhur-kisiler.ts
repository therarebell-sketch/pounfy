// Mühür'ün bu cihazdaki kayıtları: eşleşilen kişiler, bekleyen davetler, oturum durumları.
// Her şey yalnızca bu cihazda, tarayıcının deposunda durur; hiçbir yere gönderilmez.
// Düz mesaj metni HİÇ saklanmaz: açılan mesaj yalnızca ekranda, o an görünür.

import {
  b64url,
  finishInvite,
  generateKeyPair,
  inviteCode,
  joinInvite,
  keyPairFromJSON,
  keyPairToJSON,
  looksLikePacket,
  openMessage,
  sealMessage,
  sessionFromJSON,
  sessionToJSON,
  unb64url,
  type SessionJSON,
} from "./mandal";

const KEY = "pervay-muhur-kisiler";
const NAME_KEY = "pervay-muhur-ad";
const INVITE_LIFE = 24 * 3600_000;

export type Contact = {
  id: string;
  name: string;
  /** İki ekranda aynı olması gereken güvenlik kodu. */
  code: string;
  at: number;
  s: SessionJSON;
};

type Pending = { id: string; kp: [string, string]; at: number };
type Store = {
  v: 1;
  contacts: Contact[];
  pending: Pending[];
  /** Açılmış paketlerin izi (özet, açılış zamanı, son geçerlilik); düz metin değil. */
  opened: [string, number, number][];
};

function read(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Store | null;
    if (s && s.v === 1) return s;
  } catch {
    // bozuk kayıt: boş başla
  }
  return { v: 1, contacts: [], pending: [], opened: [] };
}

function write(s: Store) {
  const now = Date.now();
  s.pending = s.pending.filter((p) => now - p.at < INVITE_LIFE);
  s.opened = s.opened.filter(([, , exp]) => exp > now).slice(-500);
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Aynı anda iki sekme oturum durumunu ezmesin. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  return locks ? (locks.request(KEY, fn) as Promise<T>) : fn();
}

const newId = () => b64url(crypto.getRandomValues(new Uint8Array(9)));

export const myName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
};
const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // depolama kapalı
  }
};

export const contacts = (): Contact[] => read().contacts;
export const contact = (id: string) => read().contacts.find((c) => c.id === id) ?? null;

export function removeContact(id: string) {
  return locked(async () => {
    const s = read();
    s.contacts = s.contacts.filter((c) => c.id !== id);
    write(s);
  });
}

/** Yeni davet kodu üretir; gizli anahtarı 24 saat bu cihazda bekler. */
export function createInvite(name: string) {
  return locked(async () => {
    const kp = await generateKeyPair();
    const s = read();
    s.pending.push({ id: newId(), kp: keyPairToJSON(kp), at: Date.now() });
    write(s);
    saveName(name);
    return inviteCode(kp.pub, name);
  });
}

/** Gelen daveti kabul eder: kişiyi kaydeder ve davet edene götürülecek yanıt kodunu döndürür. */
export function acceptInvite(invite: string, name: string) {
  return locked(async () => {
    const j = await joinInvite(invite, name);
    if (!j) return null;
    const c: Contact = {
      id: newId(),
      name: j.inviterName,
      code: j.code,
      at: Date.now(),
      s: sessionToJSON(j.session),
    };
    const s = read();
    s.contacts.push(c);
    write(s);
    saveName(name);
    return { contact: c, reply: j.reply };
  });
}

/** Yanıt kodunu bu cihazda bekleyen davetlerle eşleştirir. Hiçbirine uymuyorsa null. */
export function completeInvite(reply: string) {
  return locked(async () => {
    const s = read();
    for (const p of s.pending) {
      const f = await finishInvite(keyPairFromJSON(p.kp), reply);
      if (!f) continue;
      const c: Contact = {
        id: newId(),
        name: f.joinerName,
        code: f.code,
        at: Date.now(),
        s: sessionToJSON(f.session),
      };
      s.contacts.push(c);
      s.pending = s.pending.filter((x) => x.id !== p.id);
      write(s);
      return c;
    }
    return null;
  });
}

/** Kişi için mesajı mühürler. Yeni oturum durumu paket dönmeden ÖNCE saklanır. */
export function sealFor(id: string, text: string, hours: number) {
  return locked(async () => {
    const s = read();
    const c = s.contacts.find((x) => x.id === id);
    if (!c) throw new Error("kisi_yok");
    const out = await sealMessage(sessionFromJSON(c.s), text, hours);
    c.s = sessionToJSON(out.session);
    write(s);
    return { packet: out.packet, expiresAt: out.expiresAt };
  });
}

async function packetMark(packet: string) {
  const raw = unb64url(packet) ?? new Uint8Array();
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)).subarray(0, 9));
}

export type OpenResult =
  | { kind: "ok"; contact: Contact; text: string; sentAt: number; expiresAt: number }
  | { kind: "acilmis"; at: number }
  | { kind: "taninmadi" };

/**
 * Paketi eşleşilen kişilerin oturumlarıyla açmayı dener. Açılırsa o oturum ilerler ve aynı
 * paket bir daha açılamaz. Metin saklanmaz.
 */
export function openAny(packet: string): Promise<OpenResult> {
  return locked(async () => {
    if (!looksLikePacket(packet)) return { kind: "taninmadi" };
    const s = read();
    const mark = await packetMark(packet);
    const seen = s.opened.find(([m]) => m === mark);
    if (seen) return { kind: "acilmis", at: seen[1] };
    for (const c of s.contacts) {
      const o = await openMessage(sessionFromJSON(c.s), packet);
      if (!o) continue;
      c.s = sessionToJSON(o.session);
      s.opened.push([mark, Date.now(), Math.max(o.expiresAt, Date.now() + 3600_000)]);
      write(s);
      return { kind: "ok", contact: c, text: o.text, sentAt: o.sentAt, expiresAt: o.expiresAt };
    }
    return { kind: "taninmadi" };
  });
}

/** Bu cihazdaki bütün Mühür kayıtlarını siler (kişiler, davetler, oturumlar). */
export function wipeAll() {
  return locked(async () => {
    localStorage.removeItem(KEY);
    localStorage.removeItem(NAME_KEY);
  });
}
