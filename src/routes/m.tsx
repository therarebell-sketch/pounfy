import { createFileRoute } from "@tanstack/react-router";
import { Check, Copy, Fingerprint, Inbox, MessageSquare, QrCode, Send, Stamp } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { SecretText } from "@/components/gizli";
import { cleanName, getLastRoom, roomName, roomPassword, toCode, validName } from "@/lib/db";
import { useLang, useT } from "@/lib/dil";
import { confirmLock, lockReady } from "@/lib/kilit";
import {
  addToOutbox,
  gateNumber,
  LIFETIMES,
  linkFor,
  MAX_TEXT_BYTES,
  openPacket,
  outbox,
  packetMailbox,
  removeFromOutbox,
  sealPacket,
  seenBefore,
  setGateNumber,
  smsHref,
  textBytes,
  type Opened,
  type Sealed,
} from "@/lib/muhur";
import { dropPacket, flushOutbox, type DropStatus } from "@/lib/muhur-gonder";
import { roomSecrets, tidyPassword, validPassword } from "@/lib/sifre";

// Mühürlü mesaj: internetsiz yazılır, SMS / QR / elden taşınır, odadakiler açar.
// Bağlantı (#…) sunucuya gitmez. Bu sayfa çevrimdışı da açılır (public/sw.js).

export const Route = createFileRoute("/m")({
  head: () => ({
    meta: [
      { title: "mühürlü mesaj — pounfy" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: MuhurPage,
});

const LIFE_LABEL: Record<(typeof LIFETIMES)[number], string> = {
  1: "1 saat",
  24: "24 saat",
  72: "3 gün",
};

function useFmt() {
  const lang = useLang();
  return (ms: number) =>
    new Date(ms).toLocaleString(lang === "en" ? "en-GB" : "tr-TR", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
}

function MuhurPage() {
  const [paket, setPaket] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    setPaket(window.location.hash.slice(1) || null);
    setReady(true);
    const flush = () => void flushOutbox().then((r) => setWaiting(r.waiting));
    flush();
    window.addEventListener("online", flush);
    const iv = setInterval(flush, 30_000);
    return () => {
      window.removeEventListener("online", flush);
      clearInterval(iv);
    };
  }, []);

  if (!ready) return null;
  return (
    <section className="pt-4 max-sm:pt-0">
      {paket ? (
        <Receive
          paket={paket}
          onQueued={() => setWaiting(outbox().length)}
          onNew={() => {
            history.replaceState(null, "", "/m");
            setPaket(null);
          }}
        />
      ) : (
        <Compose onQueued={() => setWaiting(outbox().length)} />
      )}
      {waiting > 0 && <Waiting n={waiting} />}
    </section>
  );
}

function Waiting({ n }: { n: number }) {
  const t = useT();
  return (
    <p className="pv-muted mt-8 inline-flex items-center gap-2 text-sm" aria-live="polite">
      <Inbox size={15} aria-hidden="true" />
      {t("{n} mühürlü paket internet bekliyor; bağlantı gelince odaya bırakılacak.", { n })}
    </p>
  );
}

function RoomFields({
  code,
  password,
  setCode,
  setPassword,
}: {
  code: string;
  password: string;
  setCode: (v: string) => void;
  setPassword: (v: string) => void;
}) {
  const t = useT();
  return (
    <>
      <label className="sr-only" htmlFor="m-oda">
        {t("Oda kodu")}
      </label>
      <input
        id="m-oda"
        className="pv-input"
        placeholder={t("oda kodu")}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={64}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <label className="sr-only" htmlFor="m-parola">
        {t("Parola")}
      </label>
      <input
        id="m-parola"
        type="password"
        className="pv-input"
        placeholder={t("oda parolası")}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={128}
        value={password}
        onChange={(e) => setPassword(tidyPassword(e.target.value))}
      />
    </>
  );
}

function Compose({ onQueued }: { onQueued: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const from = getLastRoom();
  const [code, setCode] = useState(from);
  const [password, setPassword] = useState(() => (from ? (roomPassword(from) ?? "") : ""));
  const [name, setName] = useState(() => (from ? (roomName(from) ?? "") : ""));
  const [text, setText] = useState("");
  const [hours, setHours] = useState<(typeof LIFETIMES)[number]>(24);
  const [toRoom, setToRoom] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sealed, setSealed] = useState<Sealed | null>(null);
  const [status, setStatus] = useState<DropStatus | "kapali" | null>(null);
  const knownGood = !!from && toCode(code) === from && roomPassword(from) === password;

  const bytes = textBytes(text.trim());
  const roomCode = toCode(code);
  const canSeal =
    roomCode.length >= 3 &&
    validPassword(password) &&
    validName(name) &&
    bytes > 0 &&
    bytes <= MAX_TEXT_BYTES;

  if (sealed)
    return (
      <SealedView
        sealed={sealed}
        status={status}
        expires={fmt(sealed.expiresAt)}
        onNew={() => {
          setSealed(null);
          setText("");
          setStatus(null);
        }}
      />
    );

  return (
    <>
      <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
        <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
      </p>
      <h1 className="pv-h1">{t("internet olmadan yaz")}</h1>
      <p className="pv-muted mb-6">
        {t(
          "Mesaj bu cihazda odanın anahtarıyla mühürlenir ve kısa bir bağlantıya dönüşür. SMS, QR ya da elden taşınır; taşıyan içini göremez, değiştiremez. Yalnızca odadakiler açabilir.",
        )}
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!canSeal) return;
          setBusy(true);
          setError(null);
          try {
            const s = await roomSecrets(roomCode, password);
            const out = await sealPacket(s, cleanName(name), text.trim(), hours);
            setSealed(out);
            if (toRoom) {
              addToOutbox({
                kutu: out.kutu,
                paket: out.paket,
                expiresAt: out.expiresAt,
                at: Date.now(),
              });
              const r = await dropPacket(out.kutu, out.paket);
              if (r === "ok" || r === "gecersiz") removeFromOutbox(out.paket);
              setStatus(r);
              onQueued();
            } else setStatus("kapali");
          } catch {
            setError("Mühürlenemedi. Metni kısaltıp tekrar dene.");
          }
          setBusy(false);
        }}
      >
        <RoomFields code={code} password={password} setCode={setCode} setPassword={setPassword} />
        {validPassword(password) && !knownGood && (
          <p className="pv-muted m-0 text-[13px]">
            {t("İnternet olmadan parola kontrol edilemez; doğru yazdığından emin ol.")}
          </p>
        )}
        <label className="sr-only" htmlFor="m-mahlas">
          {t("Mahlas")}
        </label>
        <input
          id="m-mahlas"
          className="pv-input"
          placeholder={t("mahlas (alıcı bu adı görecek)")}
          autoComplete="off"
          maxLength={24}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="sr-only" htmlFor="m-metin">
          {t("Mesaj")}
        </label>
        <textarea
          id="m-metin"
          className="pv-input min-h-[110px] resize-y py-3"
          placeholder={t("kısa ve önemli mesaj")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className={`m-0 text-right text-xs ${bytes > MAX_TEXT_BYTES ? "" : "pv-muted"}`}>
          {bytes > MAX_TEXT_BYTES
            ? t("Çok uzun: kısalt.")
            : t("{n} / {max}", { n: bytes, max: MAX_TEXT_BYTES })}
        </p>
        <fieldset className="m-0 flex flex-wrap items-center gap-2 border-0 p-0">
          <legend className="pv-muted mb-1 text-sm">{t("Ne kadar geçerli olsun?")}</legend>
          {LIFETIMES.map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={hours === h}
              className={
                hours === h ? "pv-btn h-9 px-3 text-sm" : "pv-btn-secondary h-9 px-3 text-sm"
              }
              onClick={() => setHours(h)}
            >
              {t(LIFE_LABEL[h])}
            </button>
          ))}
        </fieldset>
        <label className="mt-1 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={toRoom}
            onChange={(e) => setToRoom(e.target.checked)}
          />
          <span>{t("İnternet gelince odaya da bırak (sunucu içini göremez).")}</span>
        </label>
        <button type="submit" className="pv-btn mt-2" disabled={busy || !canSeal}>
          <Stamp size={16} aria-hidden="true" /> {busy ? t("mühürleniyor…") : t("mühürle")}
        </button>
        {error && (
          <p role="alert" className="m-0 text-sm">
            {t(error)}
          </p>
        )}
      </form>
    </>
  );
}

const STATUS_TEXT: Record<DropStatus | "kapali", string> = {
  ok: "Odaya da bırakıldı.",
  ag_yok:
    "İnternet yok. Bağlantı gelince odaya kendiliğinden bırakılacak (bu sayfa ya da oda açıkken).",
  oda_yok:
    "Oda şu an paket almıyor (kapanmış olabilir ya da odadan henüz kimse girmedi). Sırada bekliyor.",
  yavasla: "Çok sık gönderim. Biraz sonra tekrar denenecek.",
  gecersiz: "Paket geçersiz.",
  kapali: "Yalnızca elle taşınacak; odaya bırakılmayacak.",
};

function SealedView({
  sealed,
  status,
  expires,
  onNew,
}: {
  sealed: Sealed;
  status: DropStatus | "kapali" | null;
  expires: string;
  onNew: () => void;
}) {
  const t = useT();
  const [gate, setGate] = useState(() => gateNumber());
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = linkFor(sealed.paket, window.location.origin);
  const parts = link.length <= 160 ? 1 : Math.ceil(link.length / 153);

  return (
    <>
      <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
        <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
      </p>
      <h1 className="pv-h1">{t("mühürlendi")}</h1>
      <p className="pv-muted mb-4">
        {t("Yalnızca bu odadakiler açabilir. {x} tarihine kadar geçerli.", { x: expires })}
      </p>
      <p className="m-0 mb-5 max-w-[480px] break-all rounded-[10px] border border-[#E2E2E2] px-3 py-2 font-mono text-xs">
        {link}
      </p>
      <div className="flex max-w-[480px] flex-col gap-2">
        <label className="text-sm" htmlFor="m-kapi">
          {t("Aktarıcı (B) numarası")}
        </label>
        <input
          id="m-kapi"
          type="tel"
          inputMode="tel"
          className="pv-input"
          placeholder={t("örn. güvendiğin birinin hattı")}
          value={gate}
          onChange={(e) => {
            setGate(e.target.value);
            setGateNumber(e.target.value);
          }}
        />
        <p className="pv-muted m-0 text-[13px]">
          {t(
            "Aktarıcı olarak seçtiğin hat: internete bağlı, güvendiğin bir cihaz. Bu cihazda hatırlanır. Boş bırakırsan alıcıyı SMS uygulamasında seçersin.",
          )}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a className="pv-btn no-underline" href={smsHref(gate, link)}>
            <MessageSquare size={16} aria-hidden="true" /> {t("SMS ile gönder")}
          </a>
          <button
            type="button"
            className="pv-btn-secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                // panoya erişilemedi
              }
            }}
          >
            {copied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}{" "}
            {copied ? t("kopyalandı") : t("kopyala")}
          </button>
          <button
            type="button"
            className="pv-btn-secondary"
            aria-expanded={!!qr}
            onClick={async () => {
              if (qr) return setQr("");
              setQr(
                await QRCode.toDataURL(link, { errorCorrectionLevel: "L", margin: 2, width: 640 }),
              );
            }}
          >
            <QrCode size={16} aria-hidden="true" /> {t("QR")}
          </button>
        </div>
        <p className="pv-muted m-0 text-[13px]">
          {t("{n} karakter · {p} SMS", { n: link.length, p: parts })}
        </p>
        {qr && (
          <img
            src={qr}
            alt={t("Mühürlü mesajın QR kodu")}
            className="mt-2 w-full max-w-[320px] rounded-[10px] border border-[#E2E2E2]"
          />
        )}
        {status && (
          <p className="m-0 mt-2 text-sm" aria-live="polite">
            {t(STATUS_TEXT[status])}
          </p>
        )}
        <button type="button" className="pv-btn-secondary mt-4 self-start" onClick={onNew}>
          {t("yeni mesaj")}
        </button>
      </div>
    </>
  );
}

function Receive({
  paket,
  onQueued,
  onNew,
}: {
  paket: string;
  onQueued: () => void;
  onNew: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
  const kutu = packetMailbox(paket);
  const from = getLastRoom();
  const [code, setCode] = useState(from);
  const [password, setPassword] = useState(() => (from ? (roomPassword(from) ?? "") : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Opened | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [seenAt, setSeenAt] = useState<number | null>(null);
  const [fwd, setFwd] = useState<DropStatus | "sirada" | null>(null);

  const show = (o: Opened) => {
    setSeenAt(seenBefore(o.id, o.expiresAt));
    setOpened(o);
    setPending(null);
    // Paket adres çubuğunda kalmasın.
    history.replaceState(null, "", "/m");
  };

  if (!kutu)
    return (
      <>
        <h1 className="pv-h1">{t("bağlantı bozuk")}</h1>
        <p className="pv-muted">{t("Bu bağlantı eksik ya da bozuk. Gönderenden tekrar iste.")}</p>
        <button type="button" className="pv-btn-secondary" onClick={onNew}>
          {t("yeni mesaj yaz")}
        </button>
      </>
    );

  if (opened) {
    const expired = opened.expiresAt < Date.now();
    return (
      <>
        <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
          <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
        </p>
        {expired ? (
          <>
            <h1 className="pv-h1">{t("süresi dolmuş")}</h1>
            <p className="pv-muted">
              {t("Bu mesajın süresi {x} tarihinde doldu; gösterilmiyor.", {
                x: fmt(opened.expiresAt),
              })}
            </p>
          </>
        ) : (
          <div className="mt-2 max-w-[520px] rounded-[14px] border-[1.5px] border-dashed border-[#111] px-4 py-3">
            <p className="m-0 mb-2 text-sm">
              <strong>{opened.name}</strong>{" "}
              <span className="pv-muted">
                · {t("doğrulandı")} · {fmt(opened.sentAt)}
              </span>
            </p>
            <p className="m-0 whitespace-pre-wrap break-words text-[17px]">
              <SecretText text={opened.text} seed={opened.id} />
            </p>
            <p className="pv-muted m-0 mt-3 text-xs">
              {t(
                "Oda parolasını bilen biri mühürledi ve yolda değiştirilmedi. {x} tarihinde geçersiz olur.",
                { x: fmt(opened.expiresAt) },
              )}
            </p>
          </div>
        )}
        {seenAt && (
          <p className="m-0 mt-3 text-sm" role="alert">
            {t(
              "Dikkat: bu mesaj bu cihazda daha önce de açıldı ({x}). Aynı paket tekrar gönderilmiş olabilir.",
              {
                x: fmt(seenAt),
              },
            )}
          </p>
        )}
        <p className="pv-muted mt-4 text-[13px]">{t("Okuduktan sonra SMS'i de silebilirsin.")}</p>
        <button type="button" className="pv-btn-secondary mt-2" onClick={onNew}>
          {t("yeni mesaj yaz")}
        </button>
      </>
    );
  }

  return (
    <>
      <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
        <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
      </p>
      <h1 className="pv-h1">{t("mühürlü bir mesaj geldi")}</h1>
      <p className="pv-muted mb-6">
        {t("İçini yalnızca odadakiler açabilir. Aktarıcıysan açamazsın ama odaya iletebilirsin.")}
      </p>

      <h2 className="m-0 mb-2 text-base font-semibold">{t("odadaysan aç")}</h2>
      {pending ? (
        <div className="flex max-w-[480px] flex-col items-start gap-3">
          <p className="pv-muted m-0 text-sm">
            {t("Parola doğru. 2. adım: bu cihazda Face ID ya da parmak izinle onayla.")}
          </p>
          <button
            type="button"
            className="pv-btn h-[50px]"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              if (await confirmLock()) show(pending);
              else setError("Onaylanamadı. Tekrar dene.");
              setBusy(false);
            }}
          >
            <Fingerprint size={18} aria-hidden="true" /> {t("Face ID / parmak iziyle onayla")}
          </button>
        </div>
      ) : (
        <form
          className="flex max-w-[480px] flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const c = toCode(code);
            if (c.length < 3 || !validPassword(password)) return;
            setBusy(true);
            setError(null);
            const o = await openPacket(await roomSecrets(c, password), paket);
            setBusy(false);
            if (!o)
              return setError(
                "Bu oda bilgileriyle açılmadı: ya başka bir odanın mesajı, ya parola yanlış, ya da paket yolda değiştirilmiş.",
              );
            if (lockReady()) setPending(o);
            else show(o);
          }}
        >
          <RoomFields code={code} password={password} setCode={setCode} setPassword={setPassword} />
          <button type="submit" className="pv-btn" disabled={busy}>
            {t("aç")}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="m-0 mt-2 max-w-[480px] text-sm">
          {t(error)}
        </p>
      )}

      <h2 className="m-0 mt-8 mb-2 text-base font-semibold">{t("aktarıcıysan odaya ilet")}</h2>
      <p className="pv-muted m-0 mb-3 max-w-[480px] text-sm">
        {t(
          "Aktarıcı (B) olarak bu mesajı aldıysan odaya bırak. Ne sen ne sunucu içini görebilir; odadakiler mesajı odada görür.",
        )}
      </p>
      <button
        type="button"
        className="pv-btn-secondary"
        disabled={busy || fwd === "ok"}
        onClick={async () => {
          setBusy(true);
          const r = await dropPacket(kutu, paket);
          if (r === "ag_yok") {
            addToOutbox({ kutu, paket, expiresAt: Date.now() + 72 * 3600_000, at: Date.now() });
            onQueued();
            setFwd("sirada");
          } else setFwd(r);
          setBusy(false);
        }}
      >
        <Send size={16} aria-hidden="true" /> {fwd === "ok" ? t("iletildi") : t("odaya ilet")}
      </button>
      {fwd && (
        <p className="m-0 mt-2 text-sm" aria-live="polite">
          {fwd === "ok"
            ? t("İletildi. Odadakiler mesajı odada görecek.")
            : fwd === "sirada"
              ? t("İnternet yok; bağlantı gelince iletilecek.")
              : t(STATUS_TEXT[fwd])}
        </p>
      )}
    </>
  );
}
