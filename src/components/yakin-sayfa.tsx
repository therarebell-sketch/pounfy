import jsQR from "jsqr";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Copy,
  FileIcon,
  Mic,
  Paperclip,
  QrCode,
  ScanLine,
  ShieldCheck,
  Unplug,
  UserPlus,
  WifiOff,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cleanName, toneStyle, validName } from "@/lib/ad";
import {
  acceptAnswer,
  answerInvite,
  CHUNK,
  createInvite,
  fromB64,
  MAX_FILE,
  newId,
  newPeer,
  parseWire,
  safetyWords,
  sendPaced,
  signalLink,
  toB64,
  unpackSignal,
  type FileKind,
  type Signal,
  type Wire,
} from "@/lib/yakin";
import { tNow, useT } from "@/lib/dil";
import {
  SecretMedia,
  SecretText,
  SecretToggle,
  setForcedSecret,
  useSecretMode,
} from "@/components/gizli";

// Yönlendiriciden bağımsızdır: hem sitedeki /yakin yolunda hem sunucusuz pakette kullanılır.

type Peer = {
  id: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  name: string;
  words: string;
  q: Promise<void>; // gönderim sırası
  verified: boolean; // güvenlik kelimeleri bu tarafta onaylandı mı
  buffer: string[]; // onaydan önce gelen mesajlar
};

type Pending = { id: string; name: string; words: string };

const INVITE_MS = 5 * 60_000; // davet kodu 5 dakika geçerli
const REMOTE_INVITE_MS = 30 * 60_000; // uzak davet bağlantısı bir uygulamayla gidip gelir

type Item = {
  id: string;
  at: number;
  mine: boolean;
  from: string;
  body?: string;
  system?: boolean;
  file?: {
    name: string;
    mime: string;
    size: number;
    kind: FileKind;
    url?: string;
    got: number; // alınan bayt (ilerleme)
  };
};

type Incoming = { chunks: Uint8Array[]; got: number; size: number; mime: string };

type Invite =
  { s: "hazirlaniyor" } | { s: "davet"; code: string; peerId: string } | { s: "baglaniyor" };

type Setup =
  | { s: "basla" }
  | { s: "okut" } // misafir: davet kodunu okutuyor
  | { s: "hazirlaniyor" }
  | { s: "cevap"; code: string } // misafir: cevap kodunu gösteriyor
  | { s: "koptu"; why: string };

const CHANNEL = "pervay-yakin";
/** İç bileşenler uzak kipte farklı metin gösterir. */
const RemoteCtx = createContext(false);
const DAY = 24 * 60 * 60 * 1000;

const timeFmt = (at: number) =>
  new Date(at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

const sizeFmt = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${Math.round(n / 1024)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;

async function openCamera() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
  } catch {
    return null;
  }
}

/**
 * `remote`: oda sayfasındaki "bu cihaz sunucu" kipi. Odayı açan cihaz sunucu olur; bağlantı
 * internet üzerinden kurulur (STUN ile), kodlar bir mesajlaşma uygulamasıyla gidip gelir.
 * Varsayılan (yerel) kipte hiçbir internet sunucusu kullanılmaz.
 */
export function YakinSayfa({ back, remote = false }: { back?: ReactNode; remote?: boolean }) {
  return (
    <RemoteCtx.Provider value={remote}>
      <Yakin back={back} remote={remote} />
    </RemoteCtx.Provider>
  );
}

function Yakin({ back, remote }: { back?: ReactNode; remote: boolean }) {
  const t = useT();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"host" | "guest" | null>(null);
  const [setup, setSetup] = useState<Setup>({ s: "basla" });
  const [invite, setInvite] = useState<Invite | null>(null); // ev sahibi: bekleyen davet
  const [inChat, setInChat] = useState(false);
  const [closed, setClosed] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [members, setMembers] = useState<string[]>([]);
  const [words, setWords] = useState<{ name: string; words: string }[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scanKey, setScanKey] = useState(0);
  const [incoming, setIncoming] = useState<Signal | null>(null);
  const [handoff, setHandoff] = useState<"bekliyor" | "iletildi" | "iletilemedi" | null>(null);
  // Ev sahibi ekstra gizli modu herkes için açtı mı? (Yalnızca uygulamada uygulanır.)
  const [roomSecret, setRoomSecret] = useState(false);
  const roomSecretRef = useRef(false);
  roomSecretRef.current = roomSecret;
  useEffect(() => () => setForcedSecret(false), []);
  const peers = useRef(new Map<string, Peer>());
  const files = useRef(new Map<string, Incoming>());
  const camera = useRef<MediaStream | null>(null);
  const roleRef = useRef<"host" | "guest" | null>(null);
  const me = cleanName(name);
  const meRef = useRef(me);
  meRef.current = me;

  const stopCamera = useCallback(() => {
    camera.current?.getTracks().forEach((t) => t.stop());
    camera.current = null;
  }, []);

  const closeAll = useCallback(() => {
    for (const p of peers.current.values()) {
      if (p.dc) p.dc.onclose = null;
      p.pc.onconnectionstatechange = null;
      p.dc?.close();
      p.pc.close();
    }
    peers.current.clear();
    files.current.clear();
  }, []);

  useEffect(() => {
    const bye = () => {
      closeAll();
      stopCamera();
    };
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      bye();
    };
  }, [closeAll, stopCamera]);

  // Sayfa QR bağlantısıyla açıldıysa kodu adresten al ve adresten sil.
  useEffect(() => {
    const sig = window.location.hash.length > 1 ? unpackSignal(window.location.hash) : null;
    if (!sig) return;
    history.replaceState(null, "", window.location.pathname);
    if (sig.kind === "o") {
      setIncoming(sig);
      return;
    }
    setHandoff("bekliyor");
    const ch = new BroadcastChannel(CHANNEL);
    const timer = setTimeout(() => setHandoff("iletilemedi"), 1200);
    ch.onmessage = (e) => {
      if (e.data?.t === "alindi") {
        clearTimeout(timer);
        setHandoff("iletildi");
      }
    };
    ch.postMessage({ t: "cevap", sig });
    return () => {
      clearTimeout(timer);
      ch.close();
    };
  }, []);

  // 1 günden eski mesajlar ekrandan da kalkar
  useEffect(() => {
    const t = setInterval(() => {
      const cut = Date.now() - DAY;
      setItems((prev) => (prev.some((i) => i.at < cut) ? prev.filter((i) => i.at >= cut) : prev));
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  // Uzak kipte odayı açan cihaz sunucudur: sohbet sürerken ekran kapanmasın (tarayıcı izin
  // verirse). Ekran kapanırsa ya da sayfa arka plana giderse oda kopabilir.
  const hosting = remote && role === "host" && inChat;
  useEffect(() => {
    if (!hosting || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const grab = async () => {
      try {
        if (document.visibilityState === "visible" && alive)
          lock = await navigator.wakeLock.request("screen");
      } catch {
        // izin verilmedi; uyarı ekranda zaten yazıyor
      }
    };
    void grab();
    document.addEventListener("visibilitychange", grab);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", grab);
      void lock?.release().catch(() => {});
    };
  }, [hosting]);

  const add = (item: Item) =>
    setItems((prev) => (prev.some((i) => i.id === item.id) ? prev : [...prev, item]));
  const system = (body: string) =>
    add({ id: newId(), at: Date.now(), mine: false, from: "", body, system: true });

  const sendTo = (p: Peer, w: Wire | string) => {
    const data = typeof w === "string" ? w : JSON.stringify(w);
    const dc = p.dc;
    if (!dc) return Promise.resolve();
    p.q = p.q.then(() => sendPaced(dc, data)).catch(() => {});
    return p.q;
  };
  const sendAll = (w: Wire | string, except?: string) =>
    Promise.all(
      [...peers.current.values()]
        .filter((p) => p.id !== except && p.verified)
        .map((p) => sendTo(p, w)),
    );

  const refreshMembers = () => {
    const open = [...peers.current.values()].filter(
      (p) => p.dc?.readyState === "open" && p.name && p.verified,
    );
    setPending(
      [...peers.current.values()]
        .filter((p) => p.dc?.readyState === "open" && !p.verified && p.words)
        .map((p) => ({ id: p.id, name: p.name, words: p.words })),
    );
    setWords(open.map((p) => ({ name: p.name, words: p.words })));
    if (roleRef.current === "host") {
      const names = open.map((p) => p.name);
      setMembers(names);
      void sendAll({ t: "uyeler", names: [meRef.current, ...names] });
      void sendAll({ t: "ayar", gizli: roomSecretRef.current });
    }
  };

  const uniqueName = (wanted: string, selfId: string) => {
    const taken = new Set([
      meRef.current.toLowerCase(),
      ...[...peers.current.values()]
        .filter((p) => p.id !== selfId)
        .map((p) => p.name.toLowerCase()),
    ]);
    let n = wanted || tNow("misafir");
    for (let i = 2; taken.has(n.toLowerCase()); i++) n = `${wanted} ${i}`;
    return n;
  };

  const onWire = (p: Peer, raw: string) => {
    const w = parseWire(raw);
    if (!w) return;
    // Güvenlik kelimeleri onaylanana kadar bu kişiden gelenler bekletilir.
    if (!p.verified && w.t !== "ad") {
      if (p.buffer.length < 2000) p.buffer.push(raw);
      return;
    }
    const host = roleRef.current === "host";
    switch (w.t) {
      case "ad": {
        const first = !p.name;
        p.name = host
          ? uniqueName(cleanName(w.name), p.id)
          : cleanName(w.name) || tNow("karşı taraf");
        if (first && host && p.verified) system(tNow("{x} katıldı", { x: p.name }));
        refreshMembers();
        break;
      }
      case "ayar":
        // Yalnızca ev sahibinden gelir (üyeler yalnızca ev sahibine bağlıdır).
        if (!host) {
          setRoomSecret(w.gizli);
          setForcedSecret(w.gizli);
        }
        break;
      case "uyeler":
        if (!host) {
          const mine = w.names.indexOf(meRef.current);
          setMembers(w.names.filter((_, i) => i !== mine));
        }
        break;
      case "msj": {
        const from = host ? p.name : (w.from ?? p.name);
        add({ id: w.id, at: w.at, mine: false, from, body: w.body });
        if (host) void sendAll({ ...w, from }, p.id);
        break;
      }
      case "dosya": {
        const from = host ? p.name : (w.from ?? p.name);
        files.current.set(w.id, { chunks: [], got: 0, size: w.size, mime: w.mime });
        add({
          id: w.id,
          at: w.at,
          mine: false,
          from,
          file: { name: w.name, mime: w.mime, size: w.size, kind: w.kind, got: 0 },
        });
        if (host) void sendAll({ ...w, from }, p.id);
        break;
      }
      case "parca": {
        const f = files.current.get(w.id);
        if (!f) return;
        const bytes = fromB64(w.data);
        f.chunks.push(bytes);
        f.got += bytes.length;
        if (f.got > MAX_FILE) {
          files.current.delete(w.id);
          return;
        }
        const got = f.got;
        setItems((prev) =>
          prev.map((i) => (i.id === w.id && i.file ? { ...i, file: { ...i.file, got } } : i)),
        );
        if (host) void sendAll(raw, p.id);
        break;
      }
      case "son": {
        const f = files.current.get(w.id);
        if (!f) return;
        files.current.delete(w.id);
        const url = URL.createObjectURL(new Blob(f.chunks as BlobPart[], { type: f.mime }));
        setItems((prev) =>
          prev.map((i) =>
            i.id === w.id && i.file ? { ...i, file: { ...i.file, url, got: f.size } } : i,
          ),
        );
        if (host) void sendAll(raw, p.id);
        break;
      }
    }
  };

  const attach = (p: Peer, dc: RTCDataChannel) => {
    p.dc = dc;
    dc.onopen = async () => {
      void sendTo(p, { t: "ad", name: meRef.current });
      p.words = await safetyWords(p.pc);
      stopCamera();
      setInvite((cur) =>
        cur && (cur.s === "baglaniyor" || ("peerId" in cur && cur.peerId === p.id)) ? null : cur,
      );
      setInChat(true);
      refreshMembers();
    };
    dc.onclose = () => {
      peers.current.delete(p.id);
      if (roleRef.current === "host") {
        if (p.name && p.verified) system(tNow("{x} ayrıldı", { x: p.name }));
        refreshMembers();
      } else {
        setClosed("Bağlantı kapandı.");
      }
    };
    dc.onmessage = (e) => onWire(p, e.data as string);
  };

  // Güvenlik kelimeleri iki ekranda aynıysa kişi onaylanır; değilse bağlantı kesilir.
  const confirmPeer = (id: string) => {
    const p = peers.current.get(id);
    if (!p) return;
    p.verified = true;
    if (roleRef.current === "host" && p.name) system(tNow("{x} katıldı", { x: p.name }));
    const waiting = p.buffer.splice(0);
    waiting.forEach((raw) => onWire(p, raw));
    refreshMembers();
  };

  const rejectPeer = (id: string) => {
    const p = peers.current.get(id);
    if (!p) return;
    if (p.dc) p.dc.onclose = null;
    p.dc?.close();
    p.pc.close();
    peers.current.delete(id);
    refreshMembers();
    if (roleRef.current === "guest") {
      setClosed(
        "Güvenlik kelimeleri tutmadı; bağlantı kesildi. Arada biri olabilir, yeniden eşleşin.",
      );
    } else {
      setError("Güvenlik kelimeleri tutmadı; o kişinin bağlantısı kesildi.");
    }
  };

  const makePeer = (overNet: boolean) => {
    const pc = newPeer(overNet);
    const p: Peer = {
      id: newId(),
      pc,
      dc: null,
      name: "",
      words: "",
      q: Promise.resolve(),
      verified: false,
      buffer: [],
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "failed") return;
      stopCamera();
      peers.current.delete(p.id);
      if (!p.dc || p.dc.readyState !== "open") {
        const why = overNet
          ? "Bağlantı kurulamadı. Bazı mobil ağlar ve şirket ağları doğrudan bağlantıya izin vermez; biriniz başka bir ağa (ör. Wi-Fi) geçip tekrar deneyin."
          : "Bağlantı kurulamadı. İkiniz aynı Wi-Fi'da ya da aynı hotspot'ta mısınız?";
        if (roleRef.current === "host" && inChatRef.current) {
          setInvite(null);
          setError(why);
        } else {
          setSetup({ s: "koptu", why });
        }
      }
    };
    peers.current.set(p.id, p);
    return p;
  };
  const inChatRef = useRef(false);
  inChatRef.current = inChat;

  // Ev sahibi: yeni bir davet hazırla (ilk kişi ya da sonradan eklenen).
  // Kamera önce açılır: cevabı okutmak için lazım, açıkken tarayıcı yerel adresi gizlemez.
  const startInvite = async () => {
    setError(null);
    roleRef.current = "host";
    setRole("host");
    setInvite({ s: "hazirlaniyor" });
    // Uzak kipte cevap genelde bağlantıyla gelir; kamera gerekmez (gerekirse elle açılır).
    camera.current = remote ? null : await openCamera();
    try {
      const p = makePeer(remote);
      attach(p, p.pc.createDataChannel("pervay", { ordered: true }));
      setInvite({ s: "davet", code: await createInvite(p.pc, remote), peerId: p.id });
    } catch {
      stopCamera();
      setInvite(null);
      setError("Bu tarayıcı doğrudan bağlantıyı desteklemiyor.");
    }
  };

  const cancelInvite = () => {
    stopCamera();
    setInvite((cur) => {
      if (cur && "peerId" in cur) {
        const p = peers.current.get(cur.peerId);
        if (p && p.dc?.readyState !== "open") {
          p.pc.close();
          peers.current.delete(cur.peerId);
        }
      }
      return null;
    });
  };

  const onAnswer = async (sig: Signal) => {
    const cur = inviteRef.current;
    if (!cur || cur.s !== "davet") return;
    const p = peers.current.get(cur.peerId);
    if (!p || p.pc.signalingState !== "have-local-offer") return;
    try {
      await acceptAnswer(p.pc, sig);
      stopCamera();
      setInvite({ s: "baglaniyor" });
    } catch {
      setError("Kod okunamadı ya da süresi geçti. Tekrar okut.");
      setScanKey((k) => k + 1);
    }
  };
  const inviteRef = useRef<Invite | null>(null);
  inviteRef.current = invite;
  const onAnswerRef = useRef(onAnswer);
  onAnswerRef.current = onAnswer;

  // Cevap kodu aynı telefonda başka sekmede açılırsa buraya al.
  const waiting = invite?.s === "davet";
  useEffect(() => {
    if (!waiting) return;
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e) => {
      const sig = e.data?.t === "cevap" && e.data.sig ? (e.data.sig as Signal) : null;
      if (sig?.kind !== "a") return;
      ch.postMessage({ t: "alindi" });
      void onAnswerRef.current(sig);
    };
    return () => ch.close();
  }, [waiting]);

  // Davet kodu 5 dakika sonra geçersiz olur.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => {
        cancelInvite();
        setError("Davet kodunun süresi doldu. Yeniden davet et.");
      },
      remote ? REMOTE_INVITE_MS : INVITE_MS,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // Misafir: daveti aldı
  const onInvite = async (sig: Signal) => {
    roleRef.current = "guest";
    setRole("guest");
    try {
      closeAll();
      const p = makePeer(!!sig.remote);
      p.pc.ondatachannel = (e) => attach(p, e.channel);
      setSetup({ s: "cevap", code: await answerInvite(p.pc, sig) });
      setIncoming(null);
    } catch {
      setError("Kod okunamadı. Arkadaşından yeni bir kod oluşturmasını iste.");
      setScanKey((k) => k + 1);
    }
  };

  // Ev sahibi: ekstra gizli modu herkes için aç/kapat.
  const changeRoomSecret = (on: boolean) => {
    setRoomSecret(on);
    roomSecretRef.current = on;
    setForcedSecret(on);
    void sendAll({ t: "ayar", gizli: on });
  };

  const reset = () => {
    setRoomSecret(false);
    setForcedSecret(false);
    closeAll();
    stopCamera();
    for (const i of items) if (i.file?.url) URL.revokeObjectURL(i.file.url);
    roleRef.current = null;
    setRole(null);
    setInvite(null);
    setInChat(false);
    setClosed(null);
    setItems([]);
    setMembers([]);
    setWords([]);
    setPending([]);
    setError(null);
    setIncoming(null);
    setSetup({ s: "basla" });
  };

  const sendText = (body: string) => {
    const w: Wire = { t: "msj", id: newId(), body, at: Date.now(), from: meRef.current };
    add({ id: w.id, at: w.at, mine: true, from: me, body });
    void sendAll(w);
  };

  const sendFile = async (blob: Blob, fileName: string, kind: FileKind) => {
    if (blob.size > MAX_FILE) {
      setError(tNow("Dosya en fazla {x} olabilir.", { x: sizeFmt(MAX_FILE) }));
      return;
    }
    const id = newId();
    const mime = blob.type || "application/octet-stream";
    const at = Date.now();
    const url = URL.createObjectURL(blob);
    add({
      id,
      at,
      mine: true,
      from: me,
      file: { name: fileName, mime, size: blob.size, kind, url, got: blob.size },
    });
    void sendAll({ t: "dosya", id, name: fileName, mime, size: blob.size, kind, at, from: me });
    const buf = await blob.arrayBuffer();
    for (let i = 0, n = 0; i < buf.byteLength; i += CHUNK, n++)
      void sendAll({ t: "parca", id, i: n, data: toB64(buf.slice(i, i + CHUNK)) });
    await sendAll({ t: "son", id });
  };

  if (inChat)
    return (
      <Chat
        me={me}
        role={role}
        members={members}
        words={words}
        pending={pending}
        onConfirm={confirmPeer}
        onReject={rejectPeer}
        items={items}
        closed={closed}
        error={error}
        invite={invite}
        scanKey={scanKey}
        camera={camera.current}
        onSend={sendText}
        onFile={sendFile}
        onEnd={reset}
        onInvite={startInvite}
        roomSecret={roomSecret}
        onRoomSecret={changeRoomSecret}
        onCancelInvite={cancelInvite}
        onAnswer={onAnswer}
      />
    );

  if (handoff)
    return (
      <section className="pt-4 max-sm:pt-0">
        <h1 className="mb-2.5 text-[32px] leading-[1.15] font-semibold tracking-tight">
          {handoff === "iletildi" ? t("Kod iletildi") : t("Sunucusuz konuş")}
        </h1>
        <p className="pv-muted text-lg">
          {handoff === "bekliyor" && t("kod iletiliyor…")}
          {handoff === "iletildi" &&
            t(
              "Davet ettiğin sekmeye geri dön, bağlantı orada kuruluyor. Bu sekmeyi kapatabilirsin.",
            )}
          {handoff === "iletilemedi" &&
            t(
              "Bu, arkadaşının cevap kodu. Onu, davet ettiğin sayfadaki kamerayla okutman gerekiyor. O sayfaya dönüp kodu orada okut.",
            )}
        </p>
      </section>
    );

  return (
    <section className="pt-4 max-sm:pt-0">
      {back}
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        {remote ? t("Oda: bu cihaz sunucu") : t("Sunucusuz konuş")}
      </h1>
      <p className="pv-muted mb-8 text-lg">
        {remote
          ? t(
              "Odayı açan cihaz sunucu olur: diğerleri ona internet üzerinden doğrudan bağlanır, mesajlar onun üzerinden dağıtılır. Başka bir sunucu kurmak gerekmez. Mesajlar hiçbir yere kaydedilmez.",
            )
          : t(
              "Yan yanaysanız mesajlar hiçbir sunucuya uğramadan doğrudan telefondan telefona gider. İkiniz aynı Wi-Fi'da olun ya da biriniz hotspot açsın; internet olması gerekmez. Hiçbir yere kaydedilmez.",
            )}
      </p>

      {error && (
        <p role="alert" className="mb-5 rounded-[10px] bg-[#F4F4F4] px-4 py-3 text-sm">
          {t(error)}
        </p>
      )}

      {invite ? (
        <div className="flex flex-col gap-6">
          <InvitePanel
            invite={invite}
            scanKey={scanKey}
            camera={camera.current}
            onAnswer={onAnswer}
          />
          <button className="pv-btn-secondary self-start" onClick={reset}>
            {t("vazgeç")}
          </button>
        </div>
      ) : (
        <>
          {setup.s === "basla" && (
            <div className="flex max-w-[480px] flex-col gap-1.5">
              {incoming && (
                <p className="mb-4 rounded-[10px] border border-[#E2E2E2] px-4 py-3">
                  {t("Bir davet aldın. Mahlasını yaz ve katıl.")}
                </p>
              )}
              <label htmlFor="mahlas" className="text-sm font-medium">
                {t("mahlas")}
              </label>
              <input
                id="mahlas"
                className="pv-input"
                placeholder={t("karşı tarafın göreceği adın")}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                maxLength={24}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <p className="pv-muted text-[13px]">{t("Zorunlu, 2–24 karakter.")}</p>
              {incoming ? (
                <button
                  className="pv-btn mt-4 h-[50px]"
                  disabled={!validName(name)}
                  onClick={() => {
                    setSetup({ s: "hazirlaniyor" });
                    void onInvite(incoming);
                  }}
                >
                  <ScanLine size={16} aria-hidden="true" /> {t("katıl")}
                </button>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
                  <button
                    className="pv-btn h-[50px]"
                    disabled={!validName(name)}
                    onClick={startInvite}
                  >
                    <QrCode size={16} aria-hidden="true" /> {t("davet et")}
                  </button>
                  <button
                    className="pv-btn-secondary h-[50px]"
                    disabled={!validName(name)}
                    onClick={() => {
                      setError(null);
                      setSetup({ s: "okut" });
                    }}
                  >
                    <ScanLine size={16} aria-hidden="true" /> {t("davete katıl")}
                  </button>
                </div>
              )}
              {!incoming && (
                <>
                  {remote ? (
                    <RemoteNotes />
                  ) : (
                    <ol className="pv-muted mt-8 flex list-decimal flex-col gap-2 border-t border-[#EDEDED] pt-6 pl-5 text-sm">
                      <li>{t('Biriniz "davet et"e basar, ekranında bir QR çıkar.')}</li>
                      <li>
                        {t(
                          'Diğeri bu QR\'ı telefonunun kamerasıyla okutur; site açılır, "katıl"a basar. Onun ekranında da bir QR çıkar.',
                        )}
                      </li>
                      <li>
                        {t(
                          "İlk kişi bu ikinci QR'ı kendi ekranındaki kamerayla okutur. Bağlantı kurulur.",
                        )}
                      </li>
                      <li>
                        {t(
                          'Daha fazla kişi için davet eden, sohbetteki "kişi ekle" ile aynısını yapar.',
                        )}
                      </li>
                    </ol>
                  )}
                  {!remote && (
                    <p className="pv-muted mt-4 flex items-start gap-2 text-[13px]">
                      <WifiOff size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      {t(
                        "Siteyi bir kez internetle açan telefonda bu sayfa sonra internetsiz de açılır.",
                      )}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {setup.s === "hazirlaniyor" && <p className="pv-muted">{t("kod hazırlanıyor…")}</p>}

          {setup.s === "okut" && (
            <div className="flex flex-col gap-6">
              <div>
                <h2 className="mb-1 text-base font-semibold">
                  {t("Arkadaşının ekranındaki QR'ı okut")}
                </h2>
                <Scanner key={scanKey} expect="o" onCode={onInvite} />
              </div>
              <button className="pv-btn-secondary self-start" onClick={reset}>
                {t("vazgeç")}
              </button>
            </div>
          )}

          {setup.s === "cevap" && (
            <div className="flex flex-col gap-6">
              <CodeCard
                title={
                  remote
                    ? t("Bu cevap bağlantısını odayı açan kişiye geri gönder")
                    : t("Şimdi arkadaşın bu QR'ı okutsun")
                }
                hint={
                  remote
                    ? t(
                        "Hangi uygulamayla davet geldiyse onunla gönder. O bağlantıyı açtığı anda bağlanacaksınız; bu sayfayı açık tut.",
                      )
                    : t("Kendi ekranındaki kamerayla okuttuğu anda bağlanacaksınız.")
                }
                code={setup.code}
              />
              <p className="pv-muted text-sm">{t("bağlantı bekleniyor…")}</p>
              <button className="pv-btn-secondary self-start" onClick={reset}>
                {t("vazgeç")}
              </button>
            </div>
          )}

          {setup.s === "koptu" && (
            <div className="flex flex-col items-start gap-4">
              <p>{t(setup.why)}</p>
              <button className="pv-btn" onClick={reset}>
                {t("baştan başla")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Uzak kipte (bu cihaz sunucu) nasıl kullanılır ve neyi göze alırsın. */
function RemoteNotes() {
  const t = useT();
  return (
    <>
      <ol className="pv-muted mt-8 flex list-decimal flex-col gap-2 border-t border-[#EDEDED] pt-6 pl-5 text-sm">
        <li>
          {t('"davet et"e bas; çıkan bağlantıyı katılacak kişiye istediğin uygulamayla gönder.')}
        </li>
        <li>
          {t(
            'O bağlantıyı açar, mahlasını yazıp "katıl"a basar ve ekranında çıkan cevap bağlantısını sana geri gönderir.',
          )}
        </li>
        <li>{t("Cevap bağlantısını bu cihazda aç ya da yapıştır; bağlantı kurulur.")}</li>
        <li>
          {t(
            "Güvenlik kelimelerini telefonla arayıp karşılaştırın. Her yeni kişi için aynısını yap.",
          )}
        </li>
      </ol>
      <div className="mt-5 rounded-[12px] border border-[#D6D6D6] px-4 py-3 text-[13px]">
        <p className="m-0 mb-1.5 font-medium">{t("göze aldıkların")}</p>
        <ul className="pv-muted m-0 flex list-disc flex-col gap-1 pl-4">
          <li>
            {t("Odayı açanın ekranı açık kalmalı; kapanırsa ya da sayfa kapanırsa oda biter.")}
          </li>
          <li>
            {t(
              "Bağlantı için herkese açık bir adres sorma sunucusuna (STUN: Cloudflare, Google) sorulur; o sunucu IP adresini görür, mesajları görmez.",
            )}
          </li>
          <li>{t("Odayı açan ile her üye birbirinin IP adresini görür.")}</li>
          <li>{t("Odayı açan cihaz, odadaki bütün mesajları görür.")}</li>
          <li>
            {t(
              "Bazı mobil ağlar ve şirket ağları doğrudan bağlantıya izin vermez; o zaman bağlantı kurulamaz.",
            )}
          </li>
        </ul>
      </div>
    </>
  );
}

function InvitePanel({
  invite,
  scanKey,
  camera,
  onAnswer,
}: {
  invite: Invite;
  scanKey: number;
  camera: MediaStream | null;
  onAnswer: (sig: Signal) => void | Promise<void>;
}) {
  const t = useT();
  const remote = useContext(RemoteCtx);
  if (invite.s === "hazirlaniyor") return <p className="pv-muted">{t("kod hazırlanıyor…")}</p>;
  if (invite.s === "baglaniyor") return <p className="pv-muted">{t("bağlanılıyor…")}</p>;
  return (
    <div className="flex flex-col gap-8">
      <CodeCard
        title={
          remote ? t("1. Bu bağlantıyı katılacak kişiye gönder") : t("1. Arkadaşın bu QR'ı okutsun")
        }
        hint={
          remote
            ? t(
                "Mesajlaşma uygulaması, e-posta ya da SMS ile. Bağlantı 30 dakika geçerli ve tek bir kişi içindir.",
              )
            : t("Telefonunun kamerasını tutması yeter, site açılır.")
        }
        code={invite.code}
      />
      <div>
        <h2 className="mb-1 text-base font-semibold">
          {remote
            ? t("2. Onun geri gönderdiği cevap bağlantısını bu cihazda aç ya da buraya yapıştır")
            : t("2. Onun ekranında çıkan QR'ı buradan okut")}
        </h2>
        <Scanner key={scanKey} expect="a" stream={camera} onCode={onAnswer} />
      </div>
    </div>
  );
}

function CodeCard({ title, hint, code }: { title: string; hint: string; code: string }) {
  const t = useT();
  const [src, setSrc] = useState("");
  const [copied, setCopied] = useState(false);
  const [showText, setShowText] = useState(false);
  const [link, setLink] = useState(code);
  useEffect(() => {
    const l = signalLink(code);
    setLink(l);
    QRCode.toDataURL(l, { errorCorrectionLevel: "L", margin: 2, width: 640 })
      .then(setSrc)
      .catch(() => setSrc(""));
  }, [code]);
  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <p className="pv-muted mb-4 text-sm">{hint}</p>
      {src && (
        <img
          src={src}
          alt={t("Bağlantı kodu (QR)")}
          width={300}
          height={300}
          className="h-[300px] w-[300px] max-w-full rounded-[10px] border border-[#E2E2E2] [image-rendering:pixelated]"
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className="pv-btn-secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setShowText(true);
            }
          }}
        >
          <Copy size={16} aria-hidden="true" /> {copied ? t("kopyalandı") : t("bağlantıyı kopyala")}
        </button>
        <button className="pv-btn-secondary" onClick={() => setShowText((v) => !v)}>
          {showText ? t("metni gizle") : t("metin olarak göster")}
        </button>
      </div>
      {showText && (
        <textarea
          readOnly
          value={link}
          aria-label={t("Bağlantı kodu")}
          className="pv-input mt-3 h-24 w-full max-w-[480px] py-2 font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}

function Scanner({
  expect,
  onCode,
  stream: given,
}: {
  expect: Signal["kind"];
  onCode: (sig: Signal) => void | Promise<void>;
  stream?: MediaStream | null;
}) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<"kapali" | "acik" | "yok">(given ? "acik" : "kapali");
  const [paste, setPaste] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(given ?? null);
  const owned = useRef(!given);
  const done = useRef(false);
  const [read, setRead] = useState(false);

  const handle = useCallback(
    async (text: string) => {
      if (done.current) return false;
      const sig = unpackSignal(text);
      if (!sig) {
        setWrong("Bu bir pounfy kodu değil.");
        return false;
      }
      if (sig.kind !== expect) {
        setWrong(
          expect === "o"
            ? 'Bu bir cevap kodu. Arkadaşının "davet et" ile oluşturduğu kodu okut.'
            : "Bu bir davet kodu. Arkadaşının senin kodunu okuttuktan sonra gösterdiği kodu okut.",
        );
        return false;
      }
      done.current = true;
      setRead(true);
      setWrong(null);
      // Kamera, bağlantı adresleri toplanana kadar açık kalır; bileşen kapanınca durur.
      await onCode(sig);
      return true;
    },
    [expect, onCode],
  );

  const startCamera = async () => {
    setWrong(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      stream.current = s;
      setCamera("acik");
    } catch {
      setCamera("yok");
    }
  };

  useEffect(() => {
    if (camera !== "acik" || !video.current || !stream.current) return;
    const v = video.current;
    v.srcObject = stream.current;
    void v.play().catch(() => {});
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let raf = 0;
    let busy = false;
    const tick = async () => {
      if (!ctx || done.current) return;
      if (!busy && v.readyState >= 2 && v.videoWidth) {
        const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (hit?.data) {
          busy = true;
          const ok = await handle(hit.data);
          busy = false;
          if (ok) return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [camera, handle]);

  useEffect(
    () => () => {
      // Dışarıdan verilen kamerayı sahibi kapatır; kendi açtığını burada kapat.
      if (owned.current) stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    },
    [],
  );

  return (
    <div className="flex max-w-[480px] flex-col gap-3">
      {camera === "acik" ? (
        <video
          ref={video}
          muted
          playsInline
          aria-label={t("Kamera görüntüsü")}
          className="aspect-square w-full max-w-[320px] rounded-[10px] bg-[#111] object-cover"
        />
      ) : (
        <button className="pv-btn self-start" onClick={startCamera}>
          <Camera size={16} aria-hidden="true" /> {t("kamerayı aç")}
        </button>
      )}
      {read && <p className="text-sm">{t("kod okundu, hazırlanıyor…")}</p>}
      {camera === "yok" && (
        <p className="pv-muted text-sm">
          {t("Kamera açılamadı. Kodu metin olarak yapıştırabilirsin.")}
        </p>
      )}
      {wrong && (
        <p role="alert" className="text-sm">
          {t(wrong)}
        </p>
      )}
      <details className="text-sm">
        <summary className="pv-muted cursor-pointer">{t("kamera yok mu? kodu yapıştır")}</summary>
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handle(paste);
          }}
        >
          <textarea
            aria-label={t("Kodu yapıştır")}
            className="pv-input h-24 py-2 font-mono text-xs"
            placeholder={t("pv1|…")}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <button type="submit" className="pv-btn-secondary self-start" disabled={!paste.trim()}>
            {t("kodu kullan")}
          </button>
        </form>
      </details>
    </div>
  );
}

function PushToTalk({ onDone, disabled }: { onDone: (blob: Blob) => void; disabled?: boolean }) {
  const t = useT();
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const [secs, setSecs] = useState<number | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (secs === null) return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSecs(s);
      if (s >= 60) stop();
    }, 250);
    return () => clearInterval(t);
  });

  const start = async () => {
    if (rec.current || disabled) return;
    setHint(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const long = Date.now() - started.current > 600;
        if (long && parts.length) onDone(new Blob(parts, { type: r.mimeType || "audio/webm" }));
        else setHint("Konuşmak için basılı tut.");
      };
      rec.current = r;
      started.current = Date.now();
      r.start();
      setSecs(0);
    } catch {
      setHint("Mikrofon açılamadı.");
    }
  };

  const stop = () => {
    rec.current?.stop();
    rec.current = null;
    setSecs(null);
  };

  return (
    <div className="relative">
      <button
        type="button"
        className={
          secs !== null
            ? "pv-icon-btn select-none border-[#111] bg-[#111] text-white"
            : "pv-icon-btn select-none"
        }
        aria-label={t("Bas konuş: basılı tutarak sesli mesaj kaydet")}
        title={t("Bas konuş")}
        disabled={disabled}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          void start();
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            void start();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") stop();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Mic size={18} aria-hidden="true" />
      </button>
      {(secs !== null || hint) && (
        <span className="absolute bottom-full left-0 mb-2 whitespace-nowrap rounded-[8px] bg-[#111] px-2.5 py-1 text-xs text-white">
          {secs !== null
            ? t("kaydediliyor 0:{s} · bırak, gitsin", { s: String(secs).padStart(2, "0") })
            : t(hint ?? "")}
        </span>
      )}
    </div>
  );
}

function FileView({ f, mine }: { f: NonNullable<Item["file"]>; mine: boolean }) {
  const t = useT();
  if (!f.url)
    return (
      <p
        className={`m-0 flex items-center gap-2 px-3.5 py-2.5 text-sm ${mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
        style={toneStyle(mine ? 0 : 4)}
      >
        <FileIcon size={16} aria-hidden="true" />
        {f.kind === "ses" ? t("sesli mesaj") : f.name} ·{" "}
        {Math.round((f.got / Math.max(f.size, 1)) * 100)}%
      </p>
    );
  if (f.kind === "ses" || f.mime.startsWith("audio/"))
    return <audio controls src={f.url} className="max-w-[260px]" aria-label={t("Sesli mesaj")} />;
  if (f.mime.startsWith("image/"))
    return (
      <SecretMedia>
        <a href={f.url} target="_blank" rel="noreferrer">
          <img
            src={f.url}
            alt={f.name}
            className="block max-h-[320px] max-w-[260px] rounded-[12px] border border-[#E2E2E2] object-cover"
          />
        </a>
      </SecretMedia>
    );
  if (f.mime.startsWith("video/"))
    return (
      <SecretMedia>
        <video controls src={f.url} className="max-h-[320px] max-w-[260px] rounded-[12px]" />
      </SecretMedia>
    );
  return (
    <a
      href={f.url}
      download={f.name}
      className={`flex items-center gap-2 px-3.5 py-2.5 text-sm no-underline ${mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
      style={toneStyle(mine ? 0 : 4)}
    >
      <FileIcon size={16} aria-hidden="true" /> {f.name} · {sizeFmt(f.size)}
    </a>
  );
}

function Chat({
  me,
  role,
  members,
  words,
  pending,
  onConfirm,
  onReject,
  items,
  closed,
  error,
  invite,
  scanKey,
  camera,
  onSend,
  onFile,
  onEnd,
  onInvite,
  roomSecret,
  onRoomSecret,
  onCancelInvite,
  onAnswer,
}: {
  me: string;
  role: "host" | "guest" | null;
  members: string[];
  words: { name: string; words: string }[];
  pending: Pending[];
  onConfirm: (id: string) => void;
  onReject: (id: string) => void;
  items: Item[];
  closed: string | null;
  error: string | null;
  invite: Invite | null;
  scanKey: number;
  camera: MediaStream | null;
  onSend: (body: string) => void;
  onFile: (blob: Blob, name: string, kind: FileKind) => void;
  onEnd: () => void;
  onInvite: () => void;
  roomSecret: boolean;
  onRoomSecret: (on: boolean) => void;
  onCancelInvite: () => void;
  onAnswer: (sig: Signal) => void | Promise<void>;
}) {
  const t = useT();
  const remote = useContext(RemoteCtx);
  const [text, setText] = useState("");
  const [safety, setSafety] = useState(false);
  const secretOn = useSecretMode();
  const waitingCheck = role === "guest" && pending.length > 0;
  const bottom = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const others = members.length ? members.join(", ") : t("kimse kalmadı");

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [items.length]);

  return (
    <section className="-mt-6 max-sm:-mt-8">
      <div className="sticky top-0 z-10 -mx-6 border-b border-[#EDEDED] bg-white px-6 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-[24px] leading-tight font-semibold tracking-tight">
              {others}
            </h1>
            <p className="pv-muted mt-1 text-sm">
              {closed
                ? t(closed)
                : t("doğrudan bağlantı · {n} kişi · kayıt yok", { n: members.length + 1 })}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <SecretToggle locked={roomSecret} />
            <button
              className={
                safety
                  ? "pv-icon-btn h-10 w-10 border-[#111] bg-[#111] text-white"
                  : "pv-icon-btn h-10 w-10"
              }
              aria-label={t("Güvenlik kelimeleri")}
              title={t("Güvenlik kelimeleri")}
              aria-expanded={safety}
              onClick={() => setSafety((v) => !v)}
            >
              <ShieldCheck size={18} aria-hidden="true" />
            </button>
            {role === "host" && !closed && (
              <button
                className={
                  invite
                    ? "pv-icon-btn h-10 w-10 border-[#111] bg-[#111] text-white"
                    : "pv-icon-btn h-10 w-10"
                }
                aria-label={t("Kişi ekle")}
                title={t("Kişi ekle")}
                aria-expanded={!!invite}
                onClick={() => (invite ? onCancelInvite() : onInvite())}
              >
                <UserPlus size={18} aria-hidden="true" />
              </button>
            )}
            <button
              className="pv-icon-btn h-10 w-10"
              aria-label={closed ? t("Baştan başla") : t("Bitir")}
              title={closed ? t("Baştan başla") : t("Bitir")}
              onClick={onEnd}
            >
              <Unplug size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        {role === "host" && !closed && (
          <label className="mt-2 flex items-start gap-2 text-[13px]">
            <input
              id="yakin-gizli-herkes"
              type="checkbox"
              className="mt-0.5"
              checked={roomSecret}
              onChange={(e) => onRoomSecret(e.target.checked)}
            />
            <span>
              {t("ekstra gizli mod herkes için")}
              <span className="pv-muted block">
                {t("Üyeler kapatamaz. Yalnızca uygulamada uygulanır; ekranı korumaz, zorlaştırır.")}
              </span>
            </span>
          </label>
        )}
        {role === "guest" && roomSecret && !closed && (
          <p className="pv-muted mt-1 text-[13px]">
            {t("Odayı açan, ekstra gizli modu herkes için açtı.")}
          </p>
        )}
        {remote && role === "host" && !closed && (
          <p className="mt-2 rounded-[10px] bg-[#F4F4F4] px-3 py-2 text-[13px]">
            {t(
              "Bu cihaz odanın sunucusu. Ekranı açık ve bu sayfayı önde tut; kapanırsa oda da kapanır.",
            )}
          </p>
        )}
        {safety && (
          <div className="mt-3 rounded-[10px] bg-[#F4F4F4] px-4 py-3 text-sm">
            <p className="m-0 mb-2">
              {t(
                "Karşı tarafın ekranında aynı kelimeler varsa aranızda kimse yok, bağlantı doğrudan.",
              )}
            </p>
            {words.length === 0 && <p className="pv-muted m-0">{t("bağlı kimse yok")}</p>}
            {words.map((w) => (
              <p key={w.name} className="m-0">
                <span className="pv-muted">{w.name}:</span> <strong>{w.words}</strong>
              </p>
            ))}
            {role === "guest" && words.length > 0 && members.length > 1 && (
              <p className="pv-muted m-0 mt-2 text-xs">
                {t("Grupta mesajlar davet eden kişinin telefonu üzerinden dağıtılır.")}
              </p>
            )}
          </div>
        )}
      </div>

      {invite && (
        <div className="mt-5 rounded-[14px] border border-[#E2E2E2] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="m-0 text-base font-semibold">{t("Kişi ekle")}</h2>
            <button
              className="pv-icon-btn h-9 w-9 border-0 bg-transparent"
              aria-label={t("Kişi eklemeyi kapat")}
              onClick={onCancelInvite}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <InvitePanel invite={invite} scanKey={scanKey} camera={camera} onAnswer={onAnswer} />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-[10px] bg-[#F4F4F4] px-4 py-3 text-sm">
          {t(error)}
        </p>
      )}

      {pending.map((p) => (
        <div
          key={p.id}
          role="alertdialog"
          aria-label={t("Güvenlik kontrolü")}
          className="mt-5 flex flex-col gap-3 rounded-[14px] bg-[#111] p-5 text-white"
        >
          <p className="m-0 flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck size={16} aria-hidden="true" />
            {t("Güvenlik kontrolü")}
            {p.name && ` · ${p.name}`}
          </p>
          <p className="m-0 text-2xl font-semibold tracking-tight">{p.words}</p>
          <p className="m-0 text-sm text-white/70">
            {t(
              "Karşı tarafın ekranında da tam olarak bu kelimeler mi var? Yan yanaysanız ekranlara bakın, değilseniz sesli sorun.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="pv-btn h-11 border border-white bg-white text-[#111]"
              onClick={() => onConfirm(p.id)}
            >
              {t("aynı, devam")}
            </button>
            <button
              className="pv-btn h-11 border border-white/40 bg-transparent"
              onClick={() => onReject(p.id)}
            >
              {t("farklı, kes")}
            </button>
          </div>
        </div>
      ))}

      <div className="mt-2 flex flex-col gap-1.5 pt-3">
        {items.length === 0 && !waitingCheck && (
          <p className="pv-muted py-2">{t("Bağlandınız. İlk mesajı yaz.")}</p>
        )}
        {items.map((m, i) => {
          if (m.system)
            return (
              <p key={m.id} className="pv-muted my-2 text-center text-xs">
                {m.body} · {timeFmt(m.at)}
              </p>
            );
          const prev = items[i - 1];
          const first = !prev || prev.system || prev.mine !== m.mine || prev.from !== m.from;
          return (
            <div
              key={m.id}
              className={`flex flex-col ${m.mine ? "items-end" : "items-start"} ${first ? "mt-2" : ""}`}
            >
              {first && (
                <span className="pv-muted mb-1 text-xs">
                  {m.mine ? t("{x} (sen)", { x: me }) : m.from} · {timeFmt(m.at)}
                </span>
              )}
              {m.file ? (
                <FileView f={m.file} mine={m.mine} />
              ) : (
                <p
                  className={`m-0 max-w-[78%] whitespace-pre-wrap break-words px-3.5 py-2.5 ${m.mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
                  style={toneStyle(m.mine ? 0 : 4)}
                >
                  <SecretText text={m.body ?? ""} seed={m.id} />
                </p>
              )}
            </div>
          );
        })}
        <div ref={bottom} className="scroll-mb-24" />
      </div>

      {!closed && !waitingCheck && (
        <form
          className="sticky bottom-0 z-10 -mx-6 mt-4 flex gap-2 border-t border-[#EDEDED] bg-white px-6 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]"
          onSubmit={(e) => {
            e.preventDefault();
            const body = text.trim().slice(0, 2000);
            if (!body) return;
            onSend(body);
            setText("");
          }}
        >
          <input
            ref={picker}
            type="file"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f, f.name, "dosya");
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="pv-icon-btn"
            aria-label={t("Fotoğraf ya da dosya gönder")}
            title={t("Fotoğraf ya da dosya gönder")}
            onClick={() => picker.current?.click()}
          >
            <Paperclip size={18} aria-hidden="true" />
          </button>
          <PushToTalk onDone={(blob) => onFile(blob, t("sesli mesaj"), "ses")} />
          <label htmlFor="mesaj" className="sr-only">
            {t("Mesaj")}
          </label>
          <input
            id="mesaj"
            className={`pv-input min-w-0 flex-1 ${secretOn ? "[-webkit-text-security:disc]" : ""}`}
            placeholder={t("mesaj yaz")}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="submit"
            className="pv-icon-btn border-0 bg-[#111] text-white"
            aria-label={t("Gönder")}
            disabled={!text.trim()}
          >
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
      )}
    </section>
  );
}
