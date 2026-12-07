// Yakın sohbet: internet olmadan, aynı Wi-Fi ya da hotspot üzerindeki iki cihaz arasında
// doğrudan WebRTC bağlantısı. Sunucu yok; bağlantı bilgisi iki kısa kodla (QR) elden ele geçer.
// WebRTC veri kanalı DTLS ile şifrelidir; mesajlar hiçbir yere yazılmaz.

import { shareLink } from "./adres";

export type Signal = {
  kind: "o" | "a"; // o: davet (offer), a: cevap (answer)
  setup: string;
  mid: string;
  ufrag: string;
  pwd: string;
  fingerprint: string; // sha-256, iki nokta ayrılmış hex
  candidates: string[]; // ip:port (udp)
  /** Uzak bağlantı: iki taraf da herkese açık adresini bir STUN sunucusundan öğrenir. */
  remote?: boolean;
};

const PREFIX = "pv1";
/** Uzak (internet üzerinden) bağlantının kodu. Yerel kodla karışmasın diye ayrı önek. */
const REMOTE_PREFIX = "pu1";

/**
 * Uzak bağlantıda herkese açık adresi öğrenmek için sorulan STUN sunucuları. Bu sunucular
 * bağlanan cihazın IP adresini görür; mesajları görmez (mesajlar doğrudan cihazlar arasında,
 * DTLS ile şifreli gider). Aktarma (TURN) sunucusu kullanılmaz.
 */
export const STUN_SERVERS = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"];

const SEP = "~";

function hexToB64(hex: string) {
  const bytes = hex.split(":").map((h) => parseInt(h, 16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64ToHex(b64url: string) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  return Array.from(atob(b64), (c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
    .join(":")
    .toUpperCase();
}

/** Tarayıcının ürettiği SDP'yi QR'a sığacak kısa bir koda çevirir. */
export function packSignal(sdp: string, kind: Signal["kind"], remote = false): string {
  const pick = (re: RegExp) => re.exec(sdp)?.[1] ?? "";
  const ufrag = pick(/a=ice-ufrag:(\S+)/);
  const pwd = pick(/a=ice-pwd:(\S+)/);
  const fp = pick(/a=fingerprint:sha-256 (\S+)/i);
  const setup = pick(/a=setup:(\S+)/) || (kind === "o" ? "actpass" : "active");
  const mid = pick(/a=mid:(\S+)/) || "0";
  const candidates: string[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (!line.startsWith("a=candidate:")) continue;
    const [, component, proto, , ip, port] = line.slice(12).split(" ");
    if (component !== "1" || proto?.toLowerCase() !== "udp" || !ip || !port) continue;
    const c = `${ip}:${port}`;
    if (!candidates.includes(c)) candidates.push(c);
  }
  if (!ufrag || !pwd || !fp) throw new Error("sdp_eksik");
  return [
    remote ? REMOTE_PREFIX : PREFIX,
    kind,
    setup,
    mid,
    ufrag,
    pwd,
    hexToB64(fp),
    candidates.join(","),
  ].join(SEP);
}

/** Kodu, telefon kamerasıyla okutulunca siteyi açan bir bağlantıya çevirir.
 *  Kod # işaretinden sonra durur; bu kısım tarayıcıdan sunucuya hiç gönderilmez. */
export function signalLink(code: string) {
  return shareLink(code);
}

/** Ham kodu ya da bağlantıyı (QR'dan, yapıştırmadan) çözer. */
export function unpackSignal(input: string): Signal | null {
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  try {
    code = decodeURIComponent(code);
  } catch {
    return null;
  }
  const parts = code.split(SEP);
  if (parts.length !== 8 || (parts[0] !== PREFIX && parts[0] !== REMOTE_PREFIX)) return null;
  const remote = parts[0] === REMOTE_PREFIX;
  const [, kind, setup, mid, ufrag, pwd, fp, cands] = parts;
  if (kind !== "o" && kind !== "a") return null;
  if (!setup || !mid || !ufrag || !pwd || !fp) return null;
  try {
    return {
      kind,
      setup,
      mid,
      ufrag,
      pwd,
      fingerprint: b64ToHex(fp),
      candidates: cands ? cands.split(",") : [],
      remote,
    };
  } catch {
    return null;
  }
}

/** Kısa koddan tarayıcının kabul edeceği SDP'yi yeniden kurar. */
export function signalToSdp(s: Signal): string {
  const cand = s.candidates.map((c, i) => {
    const at = c.lastIndexOf(":");
    return `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${c.slice(0, at)} ${c.slice(at + 1)} typ host`;
  });
  const session = String(Math.floor(Math.random() * 1e15));
  return (
    [
      "v=0",
      `o=- ${session} 2 IN IP4 127.0.0.1`,
      "s=-",
      "t=0 0",
      `a=group:BUNDLE ${s.mid}`,
      "a=msid-semantic: WMS",
      "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
      "c=IN IP4 0.0.0.0",
      ...cand,
      `a=ice-ufrag:${s.ufrag}`,
      `a=ice-pwd:${s.pwd}`,
      "a=ice-options:trickle",
      `a=fingerprint:sha-256 ${s.fingerprint}`,
      `a=setup:${s.setup}`,
      `a=mid:${s.mid}`,
      "a=sctp-port:5000",
      "a=max-message-size:262144",
    ].join("\r\n") + "\r\n"
  );
}

/**
 * Yerel bağlantı (varsayılan): hiçbir internet sunucusu kullanılmaz, yalnızca yerel ağdaki
 * adresler. Uzak bağlantı: herkese açık adres STUN sunucularından öğrenilir.
 */
export function newPeer(remote = false) {
  return new RTCPeerConnection({
    iceServers: remote ? [{ urls: STUN_SERVERS }] : [],
  });
}

/** Yerel adres toplama bitene kadar (ya da en çok `ms` kadar) bekler. */
export function waitForIce(pc: RTCPeerConnection, ms = 3000) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, ms);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export async function createInvite(pc: RTCPeerConnection, remote = false) {
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIce(pc, remote ? 6000 : 3000);
  return packSignal(pc.localDescription?.sdp ?? "", "o", remote);
}

export async function answerInvite(pc: RTCPeerConnection, invite: Signal) {
  await pc.setRemoteDescription({ type: "offer", sdp: signalToSdp(invite) });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIce(pc, invite.remote ? 6000 : 3000);
  return packSignal(pc.localDescription?.sdp ?? "", "a", invite.remote);
}

export async function acceptAnswer(pc: RTCPeerConnection, answer: Signal) {
  await pc.setRemoteDescription({ type: "answer", sdp: signalToSdp(answer) });
}

export type FileKind = "dosya" | "ses";

export type Wire =
  | { t: "ad"; name: string }
  | { t: "uyeler"; names: string[] }
  | { t: "msj"; id: string; body: string; at: number; from?: string | undefined }
  | {
      t: "dosya";
      id: string;
      name: string;
      mime: string;
      size: number;
      kind: FileKind;
      at: number;
      from?: string | undefined;
    }
  | { t: "parca"; id: string; i: number; data: string }
  | { t: "son"; id: string }
  /** Ev sahibinden üyelere: ekstra gizli mod herkes için açık mı? */
  | { t: "ayar"; gizli: boolean };

export const MAX_FILE = 25 * 1024 * 1024;
export const CHUNK = 48 * 1024;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function parseWire(raw: unknown): Wire | null {
  if (typeof raw !== "string" || raw.length > 100_000) return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const t = v["t"];
  const id = str(v["id"], 40);
  const from = str(v["from"], 24) ?? undefined;
  if (t === "ad") {
    const name = str(v["name"], 24);
    return name ? { t, name } : null;
  }
  if (t === "uyeler" && Array.isArray(v["names"]))
    return {
      t,
      names: (v["names"] as unknown[]).slice(0, 50).flatMap((n) => str(n, 24) ?? []),
    };
  if (t === "msj") {
    const body = str(v["body"], 2000);
    const at = num(v["at"]);
    return id && body && at !== null ? { t, id, body, at, from } : null;
  }
  if (t === "dosya") {
    const name = str(v["name"], 120) ?? "dosya";
    const mime = str(v["mime"], 100) ?? "application/octet-stream";
    const size = num(v["size"]);
    const at = num(v["at"]);
    const kind = v["kind"] === "ses" ? "ses" : "dosya";
    if (!id || size === null || size < 0 || size > MAX_FILE || at === null) return null;
    return { t, id, name, mime, size, kind, at, from };
  }
  if (t === "parca") {
    const i = num(v["i"]);
    const data = str(v["data"], 90_000);
    return id && i !== null && data !== null ? { t, id, i, data } : null;
  }
  if (t === "son") return id ? { t, id } : null;
  if (t === "ayar") return typeof v["gizli"] === "boolean" ? { t, gizli: v["gizli"] } : null;
  return null;
}

export const newId = () => crypto.randomUUID().slice(0, 18);

export function toB64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(text: string) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** Veri kanalının tamponu dolmasın diye bekleyerek gönderir. */
export async function sendPaced(dc: RTCDataChannel, data: string) {
  if (dc.readyState !== "open") return;
  if (dc.bufferedAmount > 1_000_000) {
    dc.bufferedAmountLowThreshold = 256_000;
    await new Promise<void>((resolve) => {
      const done = () => {
        dc.removeEventListener("bufferedamountlow", done);
        dc.removeEventListener("close", done);
        resolve();
      };
      dc.addEventListener("bufferedamountlow", done);
      dc.addEventListener("close", done);
    });
  }
  if (dc.readyState === "open") dc.send(data);
}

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

/** İki tarafın şifreleme parmak izlerinden 4 kelime üretir. İki ekranda aynıysa arada kimse yoktur. */
export async function safetyWords(pc: RTCPeerConnection): Promise<string> {
  const fp = (sdp?: string) => /a=fingerprint:\S+ (\S+)/i.exec(sdp ?? "")?.[1]?.toUpperCase() ?? "";
  // İki tarafın parmak izi de kesinleşmeden hesaplama (aksi halde iki ekranda farklı çıkar).
  let local = "";
  let remote = "";
  for (let i = 0; i < 50; i++) {
    local = fp(pc.currentLocalDescription?.sdp ?? pc.localDescription?.sdp);
    remote = fp(pc.currentRemoteDescription?.sdp ?? pc.remoteDescription?.sdp);
    if (local && remote && local !== remote) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const both = [local, remote].sort().join("|");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(both)));
  const bits = (h[0]! << 16) | (h[1]! << 8) | h[2]!;
  return [18, 12, 6, 0].map((shift) => WORDS[(bits >> shift) & 63]).join(" · ");
}
