import { createFileRoute, Link } from "@tanstack/react-router";
import jsQR from "jsqr";
import { ArrowLeft, Camera, Copy, QrCode, ScanLine, Unplug, WifiOff } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState } from "react";
import { cleanName, toneStyle, validName } from "@/lib/db";
import {
  acceptAnswer,
  answerInvite,
  createInvite,
  newPeer,
  parseWire,
  signalLink,
  unpackSignal,
  type Signal,
  type Wire,
} from "@/lib/yakin";

export const Route = createFileRoute("/yakin")({
  head: () => ({
    meta: [
      { title: "sunucusuz konuş — pervay" },
      {
        name: "description",
        content: "Yan yanaysanız mesajlar sunucuya uğramadan doğrudan telefondan telefona gider.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Nearby,
});

type Step =
  | { s: "basla" }
  | { s: "hazirlaniyor" }
  | { s: "davet"; code: string } // A: kendi kodunu gösterir, sonra cevabı okutur
  | { s: "okut" } // B: davet kodunu site içinden okutur
  | { s: "cevap"; code: string } // B: cevap kodunu gösterir
  | { s: "baglaniyor" }
  | { s: "sohbet" }
  | { s: "koptu"; why: string };

type Msg = { id: number; mine: boolean; name: string; body: string; at: number };

const CHANNEL = "pervay-yakin";

const timeFmt = (at: number) =>
  new Date(at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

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

function Nearby() {
  const [name, setName] = useState("");
  const [step, setStep] = useState<Step>({ s: "basla" });
  const [peerName, setPeerName] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scanKey, setScanKey] = useState(0);
  // Bağlantıyla gelen davet (B) ya da başka sekmeye iletilen cevap kodu
  const [incoming, setIncoming] = useState<Signal | null>(null);
  const [handoff, setHandoff] = useState<"bekliyor" | "iletildi" | "iletilemedi" | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const dc = useRef<RTCDataChannel | null>(null);
  const camera = useRef<MediaStream | null>(null);
  const nextId = useRef(1);
  const me = cleanName(name);

  const stopCamera = useCallback(() => {
    camera.current?.getTracks().forEach((t) => t.stop());
    camera.current = null;
  }, []);

  const stop = useCallback(() => {
    if (dc.current) dc.current.onclose = null;
    if (pc.current) pc.current.onconnectionstatechange = null;
    dc.current?.close();
    pc.current?.close();
    dc.current = null;
    pc.current = null;
  }, []);

  useEffect(() => {
    const bye = () => {
      stop();
      stopCamera();
    };
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      bye();
    };
  }, [stop, stopCamera]);

  // Sayfa bir QR bağlantısıyla açıldıysa kodu adresten al ve adresten sil.
  useEffect(() => {
    const sig = window.location.hash.length > 1 ? unpackSignal(window.location.hash) : null;
    if (!sig) return;
    history.replaceState(null, "", window.location.pathname);
    if (sig.kind === "o") {
      setIncoming(sig);
      return;
    }
    // Cevap kodu yeni bir sekmede açıldı: davet eden sekmeye ilet.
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

  const send = useCallback((w: Wire) => {
    if (dc.current?.readyState === "open") dc.current.send(JSON.stringify(w));
  }, []);

  const wireChannel = useCallback(
    (ch: RTCDataChannel) => {
      dc.current = ch;
      ch.onopen = () => {
        send({ t: "ad", name: me });
        stopCamera();
        setStep({ s: "sohbet" });
      };
      ch.onclose = () => setStep({ s: "koptu", why: "Bağlantı kapandı." });
      ch.onmessage = (e) => {
        const w = parseWire(e.data);
        if (!w) return;
        if (w.t === "ad") setPeerName(cleanName(w.name) || "o");
        else
          setMessages((prev) => [
            ...prev,
            { id: nextId.current++, mine: false, name: "", body: w.body, at: w.at },
          ]);
      };
    },
    [me, send, stopCamera],
  );

  const makePeer = useCallback(() => {
    stop();
    setMessages([]);
    setPeerName("");
    setError(null);
    const p = newPeer();
    p.onconnectionstatechange = () => {
      if (p.connectionState === "failed") {
        stopCamera();
        setStep({
          s: "koptu",
          why: "Bağlantı kurulamadı. İkiniz aynı Wi-Fi'da ya da aynı hotspot'ta mısınız?",
        });
      }
    };
    pc.current = p;
    return p;
  }, [stop, stopCamera]);

  // A: davet et. Kamera önce açılır: hem cevabı okutmak için lazım, hem de açıkken
  // tarayıcı yerel adresi gizlemez, bu da bağlantının kurulmasını kolaylaştırır.
  const invite = async () => {
    setStep({ s: "hazirlaniyor" });
    camera.current = await openCamera();
    try {
      const p = makePeer();
      wireChannel(p.createDataChannel("pervay", { ordered: true }));
      setStep({ s: "davet", code: await createInvite(p) });
    } catch {
      stopCamera();
      setStep({ s: "basla" });
      setError("Bu tarayıcı doğrudan bağlantıyı desteklemiyor.");
    }
  };

  // A: cevabı okuttu (bu sayfadaki kamerayla ya da başka sekmeden iletildi)
  const onAnswer = useCallback(async (sig: Signal) => {
    const p = pc.current;
    if (!p || p.signalingState !== "have-local-offer") return;
    try {
      await acceptAnswer(p, sig);
      camera.current?.getTracks().forEach((t) => t.stop());
      camera.current = null;
      setStep({ s: "baglaniyor" });
    } catch {
      setError("Kod okunamadı ya da süresi geçti. Tekrar okut ya da baştan başlayın.");
      setScanKey((k) => k + 1);
    }
  }, []);

  // A beklerken: cevap kodu aynı telefonda başka sekmede açılırsa onu buraya al.
  useEffect(() => {
    if (step.s !== "davet") return;
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e) => {
      const sig = e.data?.t === "cevap" && e.data.sig ? (e.data.sig as Signal) : null;
      if (sig?.kind !== "a") return;
      ch.postMessage({ t: "alindi" });
      void onAnswer(sig);
    };
    return () => ch.close();
  }, [step.s, onAnswer]);

  // B: daveti aldı
  const onInvite = async (sig: Signal) => {
    try {
      const p = makePeer();
      p.ondatachannel = (e) => wireChannel(e.channel);
      setStep({ s: "cevap", code: await answerInvite(p, sig) });
      setIncoming(null);
    } catch {
      setError("Kod okunamadı. Arkadaşından yeni bir kod oluşturmasını iste.");
      setScanKey((k) => k + 1);
    }
  };

  const reset = () => {
    stop();
    stopCamera();
    setError(null);
    setIncoming(null);
    setStep({ s: "basla" });
  };

  if (step.s === "sohbet" || (step.s === "koptu" && messages.length > 0))
    return (
      <Chat
        me={me}
        peer={peerName || "karşı taraf"}
        messages={messages}
        closed={step.s === "koptu" ? step.why : null}
        onSend={(body) => {
          const at = Date.now();
          send({ t: "msj", body, at });
          setMessages((prev) => [
            ...prev,
            { id: nextId.current++, mine: true, name: me, body, at },
          ]);
        }}
        onEnd={reset}
      />
    );

  if (handoff)
    return (
      <section className="pt-4 max-sm:pt-0">
        <h1 className="mb-2.5 text-[32px] leading-[1.15] font-semibold tracking-tight">
          {handoff === "iletildi" ? "Kod iletildi" : "Sunucusuz konuş"}
        </h1>
        <p className="pv-muted text-lg">
          {handoff === "bekliyor" && "kod iletiliyor…"}
          {handoff === "iletildi" &&
            "Davet ettiğin sekmeye geri dön, bağlantı orada kuruluyor. Bu sekmeyi kapatabilirsin."}
          {handoff === "iletilemedi" &&
            "Bu, arkadaşının cevap kodu. Onu, davet ettiğin sayfadaki kamerayla okutman gerekiyor. O sayfaya dönüp kodu orada okut."}
        </p>
      </section>
    );

  return (
    <section className="pt-4 max-sm:pt-0">
      <Link to="/" className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
        <ArrowLeft size={15} aria-hidden="true" /> gizli oda
      </Link>
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        Sunucusuz konuş
      </h1>
      <p className="pv-muted mb-8 text-lg">
        Yan yanaysanız mesajlar hiçbir sunucuya uğramadan doğrudan telefondan telefona gider. İkiniz
        aynı Wi-Fi'da olun ya da biriniz hotspot açsın; internet olması gerekmez. Hiçbir yere
        kaydedilmez.
      </p>

      {error && (
        <p role="alert" className="mb-5 rounded-[10px] bg-[#F4F4F4] px-4 py-3 text-sm">
          {error}
        </p>
      )}

      {step.s === "basla" && (
        <div className="flex max-w-[480px] flex-col gap-1.5">
          {incoming && (
            <p className="mb-4 rounded-[10px] border border-[#E2E2E2] px-4 py-3">
              Bir davet aldın. Mahlasını yaz ve katıl.
            </p>
          )}
          <label htmlFor="mahlas" className="text-sm font-medium">
            mahlas
          </label>
          <input
            id="mahlas"
            className="pv-input"
            placeholder="karşı tarafın göreceği adın"
            autoComplete="off"
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="pv-muted text-[13px]">Zorunlu, 2–24 karakter.</p>
          {incoming ? (
            <button
              className="pv-btn mt-4 h-[50px]"
              disabled={!validName(name)}
              onClick={() => {
                setStep({ s: "hazirlaniyor" });
                void onInvite(incoming);
              }}
            >
              <ScanLine size={16} aria-hidden="true" /> katıl
            </button>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <button className="pv-btn h-[50px]" disabled={!validName(name)} onClick={invite}>
                <QrCode size={16} aria-hidden="true" /> davet et
              </button>
              <button
                className="pv-btn-secondary h-[50px]"
                disabled={!validName(name)}
                onClick={() => {
                  setError(null);
                  setStep({ s: "okut" });
                }}
              >
                <ScanLine size={16} aria-hidden="true" /> davete katıl
              </button>
            </div>
          )}
          {!incoming && (
            <>
              <ol className="pv-muted mt-8 flex list-decimal flex-col gap-2 border-t border-[#EDEDED] pt-6 pl-5 text-sm">
                <li>Biriniz "davet et"e basar, ekranında bir QR çıkar.</li>
                <li>
                  Diğeri bu QR'ı telefonunun kamerasıyla okutur; site açılır, "katıl"a basar. Onun
                  ekranında da bir QR çıkar.
                </li>
                <li>
                  İlk kişi bu ikinci QR'ı kendi ekranındaki kamerayla okutur. Bağlantı kurulur.
                </li>
              </ol>
              <p className="pv-muted mt-4 flex items-start gap-2 text-[13px]">
                <WifiOff size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                Siteyi bir kez internetle açan telefonda bu sayfa sonra internetsiz de açılır.
              </p>
            </>
          )}
        </div>
      )}

      {step.s === "hazirlaniyor" && <p className="pv-muted">kod hazırlanıyor…</p>}

      {step.s === "davet" && (
        <div className="flex flex-col gap-8">
          <CodeCard
            title="1. Arkadaşın bu QR'ı okutsun"
            hint="Telefonunun kamerasını tutması yeter, site açılır."
            code={step.code}
          />
          <div>
            <h2 className="mb-1 text-base font-semibold">
              2. Onun ekranında çıkan QR'ı buradan okut
            </h2>
            <Scanner key={scanKey} expect="a" stream={camera.current} onCode={onAnswer} />
          </div>
          <button className="pv-btn-secondary self-start" onClick={reset}>
            vazgeç
          </button>
        </div>
      )}

      {step.s === "okut" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="mb-1 text-base font-semibold">Arkadaşının ekranındaki QR'ı okut</h2>
            <Scanner key={scanKey} expect="o" onCode={onInvite} />
          </div>
          <button className="pv-btn-secondary self-start" onClick={reset}>
            vazgeç
          </button>
        </div>
      )}

      {step.s === "cevap" && (
        <div className="flex flex-col gap-6">
          <CodeCard
            title="Şimdi arkadaşın bu QR'ı okutsun"
            hint="Kendi ekranındaki kamerayla okuttuğu anda bağlanacaksınız."
            code={step.code}
          />
          <p className="pv-muted text-sm">bağlantı bekleniyor…</p>
          <button className="pv-btn-secondary self-start" onClick={reset}>
            vazgeç
          </button>
        </div>
      )}

      {step.s === "baglaniyor" && <p className="pv-muted">bağlanılıyor…</p>}

      {step.s === "koptu" && (
        <div className="flex flex-col items-start gap-4">
          <p>{step.why}</p>
          <button className="pv-btn" onClick={reset}>
            baştan başla
          </button>
        </div>
      )}
    </section>
  );
}

function CodeCard({ title, hint, code }: { title: string; hint: string; code: string }) {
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
          alt="Bağlantı kodu (QR)"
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
          <Copy size={16} aria-hidden="true" /> {copied ? "kopyalandı" : "bağlantıyı kopyala"}
        </button>
        <button className="pv-btn-secondary" onClick={() => setShowText((v) => !v)}>
          {showText ? "metni gizle" : "metin olarak göster"}
        </button>
      </div>
      {showText && (
        <textarea
          readOnly
          value={link}
          aria-label="Bağlantı kodu"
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
        setWrong("Bu bir pervay kodu değil.");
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
          aria-label="Kamera görüntüsü"
          className="aspect-square w-full max-w-[320px] rounded-[10px] bg-[#111] object-cover"
        />
      ) : (
        <button className="pv-btn self-start" onClick={startCamera}>
          <Camera size={16} aria-hidden="true" /> kamerayı aç
        </button>
      )}
      {read && <p className="text-sm">kod okundu, hazırlanıyor…</p>}
      {camera === "yok" && (
        <p className="pv-muted text-sm">Kamera açılamadı. Kodu metin olarak yapıştırabilirsin.</p>
      )}
      {wrong && (
        <p role="alert" className="text-sm">
          {wrong}
        </p>
      )}
      <details className="text-sm">
        <summary className="pv-muted cursor-pointer">kamera yok mu? kodu yapıştır</summary>
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handle(paste);
          }}
        >
          <textarea
            aria-label="Kodu yapıştır"
            className="pv-input h-24 py-2 font-mono text-xs"
            placeholder="pv1|…"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <button type="submit" className="pv-btn-secondary self-start" disabled={!paste.trim()}>
            kodu kullan
          </button>
        </form>
      </details>
    </div>
  );
}

function Chat({
  me,
  peer,
  messages,
  closed,
  onSend,
  onEnd,
}: {
  me: string;
  peer: string;
  messages: Msg[];
  closed: string | null;
  onSend: (body: string) => void;
  onEnd: () => void;
}) {
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  return (
    <section className="-mt-6 max-sm:-mt-8">
      <div className="sticky top-0 z-10 -mx-6 flex items-start justify-between gap-3 border-b border-[#EDEDED] bg-white px-6 py-3">
        <div className="min-w-0">
          <h1 className="break-all text-[28px] leading-tight font-semibold tracking-tight">
            {peer}
          </h1>
          <p className="pv-muted mt-1 text-sm">
            {closed ?? "doğrudan bağlantı · internet yok · kayıt yok"}
          </p>
        </div>
        <button className="pv-btn-secondary" onClick={onEnd}>
          <Unplug size={16} aria-hidden="true" /> {closed ? "baştan başla" : "bitir"}
        </button>
      </div>

      <div className="mt-2 flex flex-col gap-1.5 pt-3">
        {messages.length === 0 && <p className="pv-muted py-2">Bağlandınız. İlk mesajı yaz.</p>}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const first = !prev || prev.mine !== m.mine;
          return (
            <div
              key={m.id}
              className={`flex flex-col ${m.mine ? "items-end" : "items-start"} ${first ? "mt-2" : ""}`}
            >
              {first && (
                <span className="pv-muted mb-1 text-xs">
                  {m.mine ? `${me} (sen)` : peer} · {timeFmt(m.at)}
                </span>
              )}
              <p
                className={`m-0 max-w-[78%] whitespace-pre-wrap break-words px-3.5 py-2.5 ${m.mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
                style={toneStyle(m.mine ? 0 : 4)}
              >
                {m.body}
              </p>
            </div>
          );
        })}
        <div ref={bottom} className="scroll-mb-24" />
      </div>

      {!closed && (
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
          <label htmlFor="mesaj" className="sr-only">
            Mesaj
          </label>
          <input
            id="mesaj"
            className="pv-input min-w-0 flex-1"
            placeholder="mesaj yaz"
            autoComplete="off"
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="pv-btn" disabled={!text.trim()}>
            gönder
          </button>
        </form>
      )}
    </section>
  );
}
