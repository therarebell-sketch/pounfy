// Yakın sohbet: internet olmadan, aynı Wi-Fi ya da hotspot üzerindeki iki cihaz arasında
// doğrudan WebRTC bağlantısı. Sunucu yok; bağlantı bilgisi iki kısa kodla (QR) elden ele geçer.
// WebRTC veri kanalı DTLS ile şifrelidir; mesajlar hiçbir yere yazılmaz.

export type Signal = {
  kind: "o" | "a"; // o: davet (offer), a: cevap (answer)
  setup: string;
  mid: string;
  ufrag: string;
  pwd: string;
  fingerprint: string; // sha-256, iki nokta ayrılmış hex
  candidates: string[]; // ip:port (udp)
};

const PREFIX = "pv1";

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
export function packSignal(sdp: string, kind: Signal["kind"]): string {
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
  return [PREFIX, kind, setup, mid, ufrag, pwd, hexToB64(fp), candidates.join(",")].join(SEP);
}

/** Kodu, telefon kamerasıyla okutulunca siteyi açan bir bağlantıya çevirir.
 *  Kod # işaretinden sonra durur; bu kısım tarayıcıdan sunucuya hiç gönderilmez. */
export function signalLink(code: string) {
  return `${window.location.origin}/yakin#${code}`;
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
  if (parts.length !== 8 || parts[0] !== PREFIX) return null;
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

/** İnternet sunucusu kullanmayan bağlantı: yalnızca yerel ağdaki adresler. */
export function newPeer() {
  return new RTCPeerConnection({ iceServers: [] });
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

export async function createInvite(pc: RTCPeerConnection) {
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIce(pc);
  return packSignal(pc.localDescription?.sdp ?? "", "o");
}

export async function answerInvite(pc: RTCPeerConnection, invite: Signal) {
  await pc.setRemoteDescription({ type: "offer", sdp: signalToSdp(invite) });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIce(pc);
  return packSignal(pc.localDescription?.sdp ?? "", "a");
}

export async function acceptAnswer(pc: RTCPeerConnection, answer: Signal) {
  await pc.setRemoteDescription({ type: "answer", sdp: signalToSdp(answer) });
}

export type Wire = { t: "ad"; name: string } | { t: "msj"; body: string; at: number };

export function parseWire(raw: unknown): Wire | null {
  if (typeof raw !== "string" || raw.length > 4000) return null;
  try {
    const v = JSON.parse(raw) as { t?: unknown; name?: unknown; body?: unknown; at?: unknown };
    if (v.t === "ad" && typeof v.name === "string") return { t: "ad", name: v.name.slice(0, 24) };
    if (v.t === "msj" && typeof v.body === "string" && typeof v.at === "number")
      return { t: "msj", body: v.body.slice(0, 2000), at: v.at };
  } catch {
    return null;
  }
  return null;
}
