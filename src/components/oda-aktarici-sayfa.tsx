import { Check, Copy, LogOut, Send, Server, Share2, Users } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SecretText, SecretToggle, setForcedSecret } from "@/components/gizli";
import { cleanName, validName } from "@/lib/ad";
import { fromFile, shareLink } from "@/lib/adres";
import { useLang, useT } from "@/lib/dil";
import { cleanRelay } from "@/lib/mandal";
import { checkRelay } from "@/lib/muhur-aktarici";
import { myRelay } from "@/lib/muhur-kisiler";
import {
  connectRoom,
  MAX_ROOM_TEXT,
  newRelayRoom,
  openRoomMsg,
  parseRoomLinkCode,
  pollRoom,
  postRoom,
  ROOM_HOURS,
  roomLinkCode,
  sealRoomMsg,
  textBytes,
  type RelayRoom,
  type RoomConn,
  type RoomHours,
  type RoomMsg,
} from "@/lib/oda-aktarici";

// Oda · kendi aktarıcım. Sunucu, kullanıcının çalıştırdığı aktarıcıdır. Bu sayfa yalnızca o
// aktarıcıya, yalnızca şifreli paket gönderir. Oda bilgisi (kod, parola) yalnızca bellekte durur;
// sayfa kapanınca cihazda hiçbir şey kalmaz. Yalnızca aktarıcı adresi hatırlanır.

const RELAY_KEY = "pervay-oda-aktarici";
const HOUR_LABEL: Record<RoomHours, string> = { 1: "1 saat", 6: "6 saat", 24: "24 saat" };

type Stage =
  | { s: "kur" }
  | { s: "katil"; room: RelayRoom }
  | { s: "aciliyor" }
  | { s: "oda"; conn: RoomConn; me: string }
  | { s: "hata"; msg: string };

const hostOf = (relay: string) => {
  try {
    return new URL(relay).host;
  } catch {
    return relay;
  }
};

function savedRelay() {
  try {
    return localStorage.getItem(RELAY_KEY) ?? myRelay() ?? "";
  } catch {
    return "";
  }
}

const newMsgId = () => crypto.randomUUID().slice(0, 18);

export function OdaAktariciSayfa({ back }: { back?: ReactNode }) {
  const t = useT();
  const [stage, setStage] = useState<Stage | null>(null);

  useEffect(() => {
    const fromHash = (first: boolean) => {
      const room = window.location.hash.length > 1 ? parseRoomLinkCode(window.location.hash) : null;
      // Bağlantı parolayı taşır: adres çubuğunda ve geçmişte kalmasın.
      if (window.location.hash.length > 1) history.replaceState(null, "", window.location.pathname);
      if (room) setStage({ s: "katil", room });
      else if (first) setStage({ s: "kur" });
    };
    fromHash(true);
    // Sayfa açıkken başka bir oda bağlantısı açılırsa (aynı sekme) ona geç.
    const onHash = () => fromHash(false);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const enter = useCallback(async (room: RelayRoom, me: string) => {
    setStage({ s: "aciliyor" });
    try {
      const conn = await connectRoom(room);
      setStage({ s: "oda", conn, me });
    } catch {
      setStage({ s: "hata", msg: "Oda açılamadı. Sayfayı yenileyip tekrar dene." });
    }
  }, []);

  if (!stage) return null;
  return (
    <section className="pt-4 max-sm:pt-0">
      {stage.s !== "oda" && back}
      <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
        <Server size={14} aria-hidden="true" /> {t("oda · kendi aktarıcım")}
      </p>
      {stage.s === "kur" && (
        <Create onEnter={enter} onJoin={(room) => setStage({ s: "katil", room })} />
      )}
      {stage.s === "katil" && <Join room={stage.room} onEnter={enter} />}
      {stage.s === "aciliyor" && <p className="pv-muted">{t("oda açılıyor…")}</p>}
      {stage.s === "oda" && (
        <Room conn={stage.conn} me={stage.me} onLeave={() => setStage({ s: "kur" })} />
      )}
      {stage.s === "hata" && (
        <>
          <h1 className="pv-h1">{t("olmadı")}</h1>
          <p className="pv-muted mb-4">{t(stage.msg)}</p>
          <button type="button" className="pv-btn-secondary" onClick={() => setStage({ s: "kur" })}>
            {t("baştan başla")}
          </button>
        </>
      )}
    </section>
  );
}

function Risks() {
  const t = useT();
  return (
    <div className="mt-6 max-w-[560px] rounded-[12px] border border-[#D6D6D6] px-4 py-3 text-[13px]">
      <p className="m-0 mb-1.5 font-medium">{t("göze aldıkların")}</p>
      <ul className="pv-muted m-0 flex list-disc flex-col gap-1 pl-4">
        <li>
          {t(
            "Aktarıcıyı işleten, bağlananların IP adreslerini, mesajların zamanını ve boyunu görür; içini göremez.",
          )}
        </li>
        <li>{t("Katılma bağlantısı odanın parolasını taşır: gören herkes odaya girer.")}</li>
        <li>
          {t(
            "Odanın anahtarı değişmez. Parolayı öğrenen, aktarıcıda bekleyen bütün mesajları okur.",
          )}
        </li>
        <li>
          {t(
            "Mesajlar seçtiğin süre boyunca aktarıcının belleğinde şifreli bekler, sonra silinir.",
          )}
        </li>
        <li>
          {t(
            "Herkes için gizli mod yalnızca uygulamada uygulanır; değiştirilmiş bir uygulama kullanan onu atlayabilir. Ekran görüntüsünü engellemez, zorlaştırır.",
          )}
        </li>
      </ul>
    </div>
  );
}

function NameInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <>
      <label htmlFor="oa-ad" className="text-sm font-medium">
        {t("mahlas")}
      </label>
      <input
        id="oa-ad"
        className="pv-input"
        placeholder={t("odada görünecek adın")}
        autoComplete="off"
        spellCheck={false}
        maxLength={24}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </>
  );
}

function Create({
  onEnter,
  onJoin,
}: {
  onEnter: (room: RelayRoom, me: string) => void;
  onJoin: (room: RelayRoom) => void;
}) {
  const t = useT();
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState(false);
  const [relay, setRelay] = useState(savedRelay);
  const [hours, setHours] = useState<RoomHours>(24);
  const [secret, setSecret] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h1 className="pv-h1">{t("aktarıcında bir oda aç")}</h1>
      <p className="pv-muted mb-6 max-w-[560px]">
        {t(
          "Senin ya da güvendiğin birinin çalıştırdığı aktarıcı, odanın sunucusu olur. Mesajlar bu cihazda şifrelenir; aktarıcı yalnızca şifreli paketleri tutar. Odanın kodu ve parolası bu cihazda üretilir.",
        )}
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-1.5"
        onSubmit={async (e) => {
          e.preventDefault();
          const url = cleanRelay(relay);
          if (!url) {
            setError("Adres http:// ya da https:// ile başlamalı.");
            return;
          }
          if (!validName(name)) return;
          setBusy(true);
          setError(null);
          if (!(await checkRelay(url))) {
            setBusy(false);
            setError(
              "Bu adreste bir pounfy aktarıcısı bulunamadı. Adresi ve içindeki erişim anahtarını kontrol et. https ile açılan sayfa yalnızca https aktarıcıya bağlanabilir.",
            );
            return;
          }
          try {
            localStorage.setItem(RELAY_KEY, url);
          } catch {
            // depolama kapalı; adres bir dahaki sefere yeniden yazılır
          }
          const room = newRelayRoom(url, hours, secret);
          if (room) onEnter(room, cleanName(name));
        }}
      >
        <label htmlFor="oa-aktarici" className="text-sm font-medium">
          {t("aktarıcı adresi")}
        </label>
        <input
          id="oa-aktarici"
          className="pv-input"
          placeholder={t("aktarıcı adresi (https://…/a/…)")}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          inputMode="url"
          value={relay}
          onChange={(e) => setRelay(e.target.value)}
        />
        <p className="pv-muted m-0 text-[13px]">
          {t("Aktarıcı nasıl kurulur: depodaki docs/KURULUM.md, C bölümü.")}
        </p>
        <fieldset className="m-0 mt-3 flex flex-wrap items-center gap-2 border-0 p-0">
          <legend className="mb-1 text-sm font-medium">{t("mesajlar ne kadar kalsın?")}</legend>
          {ROOM_HOURS.map((h) => (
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
              {t(HOUR_LABEL[h])}
            </button>
          ))}
        </fieldset>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            id="oa-gizli"
            type="checkbox"
            className="mt-1"
            checked={secret}
            onChange={(e) => setSecret(e.target.checked)}
          />
          <span>
            {t("ekstra gizli mod herkes için")}
            <span className="pv-muted block text-[13px]">
              {t(
                "Mesajlar herkesin ekranında karışık görünür, basılı tutunca okunur; üyeler kapatamaz. Oda açıldıktan sonra değiştirilemez.",
              )}
            </span>
          </span>
        </label>
        <div className="mt-3 flex flex-col gap-1.5">
          <NameInput value={name} onChange={setName} />
        </div>
        <button
          type="submit"
          className="pv-btn mt-4 h-[50px]"
          disabled={busy || !relay.trim() || !validName(name)}
        >
          <Users size={16} aria-hidden="true" /> {busy ? t("deneniyor…") : t("odayı aç")}
        </button>
        {error && (
          <p role="alert" className="m-0 mt-2 text-sm">
            {t(error)}
          </p>
        )}
      </form>

      <h2 className="m-0 mt-10 mb-2 text-base font-semibold">{t("katılma bağlantın mı var?")}</h2>
      <form
        className="flex max-w-[480px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const room = parseRoomLinkCode(paste);
          setPasteError(!room);
          if (room) onJoin(room);
        }}
      >
        <label className="sr-only" htmlFor="oa-yapistir">
          {t("Katılma bağlantısı")}
        </label>
        <input
          id="oa-yapistir"
          className="pv-input min-w-0 flex-1"
          placeholder={t("bağlantıyı buraya yapıştır")}
          autoComplete="off"
          spellCheck={false}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        <button type="submit" className="pv-btn-secondary" disabled={!paste.trim()}>
          {t("aç")}
        </button>
      </form>
      {pasteError && (
        <p role="alert" className="m-0 mt-2 text-sm">
          {t("Bu bağlantı tanınmadı: eksik ya da bozuk olabilir.")}
        </p>
      )}
      <Risks />
    </>
  );
}

function Join({ room, onEnter }: { room: RelayRoom; onEnter: (r: RelayRoom, me: string) => void }) {
  const t = useT();
  const [name, setName] = useState("");
  return (
    <>
      <h1 className="pv-h1">{t("{x} odasına katıl", { x: room.code })}</h1>
      <p className="pv-muted mb-5 max-w-[560px]">
        {t(
          "Bu oda şu aktarıcıda: {x}. Mesajların oraya şifreli olarak bırakılır. Aktarıcıyı tanımıyorsan katılma.",
          { x: hostOf(room.relay) },
        )}
        {room.secret && <> {t("Bu odada ekstra gizli mod herkes için açık.")}</>}
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (validName(name)) onEnter(room, cleanName(name));
        }}
      >
        <NameInput value={name} onChange={setName} />
        <button type="submit" className="pv-btn mt-4 h-[50px]" disabled={!validName(name)}>
          {t("katıl")}
        </button>
      </form>
      <Risks />
    </>
  );
}

function ShareRoom({ room }: { room: RelayRoom }) {
  const t = useT();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = shareLink(roomLinkCode(room));
  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(link, { errorCorrectionLevel: "L", margin: 2, width: 640 }).then(
      (url) => alive && setQr(url),
    );
    return () => {
      alive = false;
    };
  }, [link]);
  return (
    <div className="mt-4 rounded-[14px] border border-[#E2E2E2] p-4">
      <p className="m-0 mb-3 text-sm">
        {t(
          "Bu bağlantı odanın parolasını taşır: gören herkes odaya girer. Yalnızca odaya alacağın kişilere gönder.",
        )}
      </p>
      {qr && (
        <img
          src={qr}
          alt={t("QR kodu")}
          className="w-full max-w-[260px] rounded-[10px] border border-[#E2E2E2]"
        />
      )}
      <p className="mt-3 mb-3 max-h-[92px] overflow-auto break-all rounded-[10px] border border-[#E2E2E2] px-3 py-2 font-mono text-xs">
        {link}
      </p>
      <button
        type="button"
        className="pv-btn-secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            // panoya erişilemedi; bağlantı yukarıda seçilebilir
          }
        }}
      >
        {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{" "}
        {copied ? t("kopyalandı") : fromFile() ? t("kodu kopyala") : t("bağlantıyı kopyala")}
      </button>
    </div>
  );
}

function Room({ conn, me, onLeave }: { conn: RoomConn; me: string; onLeave: () => void }) {
  const t = useT();
  const lang = useLang();
  const [msgs, setMsgs] = useState<RoomMsg[]>([]);
  const [text, setText] = useState("");
  const [share, setShare] = useState(false);
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const after = useRef(0);
  const queue = useRef<string[]>([]);
  const mine = useRef(new Set<string>());
  const bottom = useRef<HTMLDivElement>(null);

  // Odayı açan herkes için gizli modu seçtiyse, bu odadayken kapatılamaz.
  useEffect(() => {
    setForcedSecret(!!conn.room.secret);
    return () => setForcedSecret(false);
  }, [conn.room.secret]);

  const add = useCallback((list: RoomMsg[]) => {
    if (!list.length) return;
    setMsgs((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const next = [...prev, ...list.filter((m) => !seen.has(m.id))];
      return next.sort((a, b) => a.at - b.at);
    });
  }, []);

  const push = useCallback(
    async (msg: RoomMsg) => {
      const packet = await sealRoomMsg(conn, msg);
      mine.current.add(msg.id);
      add([msg]);
      queue.current.push(packet);
      setQueued(queue.current.length);
    },
    [conn, add],
  );

  // Gönder ve al: önce kuyruktakiler, sonra yeni paketler. Ulaşılamazsa kuyruk bekler.
  const sync = useCallback(async () => {
    try {
      while (queue.current.length) {
        await postRoom(conn, queue.current[0]!);
        queue.current.shift();
      }
      const { items, last } = await pollRoom(conn, after.current);
      // Aktarıcı yeniden başlatıldıysa numaralar baştan başlar.
      if (last < after.current) after.current = 0;
      const opened = await Promise.all(items.map((x) => openRoomMsg(conn, x.p)));
      add(opened.filter((m): m is RoomMsg => !!m && !mine.current.has(m.id)));
      if (items.length) after.current = items[items.length - 1]!.n;
      setOffline(false);
    } catch {
      setOffline(true);
    }
    setQueued(queue.current.length);
  }, [conn, add]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await sync();
      if (alive) timer = setTimeout(loop, document.visibilityState === "visible" ? 3000 : 15000);
    };
    const now = Date.now();
    void push({
      t: "k",
      id: newMsgId(),
      ad: me,
      at: now,
      exp: now + conn.room.hours * 3600_000,
    }).then(loop);
    const wake = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
    // Odaya girişte bir kez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Süresi dolan mesajlar ekrandan da kalkar.
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setMsgs((prev) => (prev.some((m) => m.exp < now) ? prev.filter((m) => m.exp >= now) : prev));
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [msgs.length]);

  const fmt = (ms: number) =>
    new Date(ms).toLocaleTimeString(lang === "en" ? "en-GB" : "tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const names = [...new Set(msgs.filter((m) => m.t !== "c").map((m) => m.ad))];
  const bytes = textBytes(text.trim());

  const send = async () => {
    const body = text.trim();
    if (!body || bytes > MAX_ROOM_TEXT) return;
    const now = Date.now();
    try {
      await push({
        t: "m",
        id: newMsgId(),
        ad: me,
        m: body,
        at: now,
        exp: now + conn.room.hours * 3600_000,
      });
      setText("");
      setError(null);
      void sync();
    } catch {
      setError("Mesaj çok uzun. Kısaltıp tekrar dene.");
    }
  };

  const leave = async () => {
    const now = Date.now();
    try {
      const packet = await sealRoomMsg(conn, {
        t: "c",
        id: newMsgId(),
        ad: me,
        at: now,
        exp: now + conn.room.hours * 3600_000,
      });
      await postRoom(conn, packet);
    } catch {
      // ayrılma notu gidemedi; önemli değil
    }
    onLeave();
  };

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 truncate text-[24px] leading-tight font-semibold tracking-tight">
            {conn.room.code}
          </h1>
          <p className="pv-muted mt-1 text-sm">
            {t("aktarıcı: {x} · mesajlar {y} kalır", {
              x: hostOf(conn.room.relay),
              y: t(HOUR_LABEL[conn.room.hours]),
            })}
          </p>
          {conn.room.secret && (
            <p className="pv-muted mt-0.5 text-sm">{t("ekstra gizli mod odada zorunlu")}</p>
          )}
          {names.length > 0 && (
            <p className="pv-muted mt-0.5 truncate text-sm">
              {t("odada görülenler: {x}", { x: names.join(", ") })}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <SecretToggle locked={!!conn.room.secret} />
          <button
            type="button"
            className={
              share
                ? "pv-icon-btn h-10 w-10 border-[#111] bg-[#111] text-white"
                : "pv-icon-btn h-10 w-10"
            }
            aria-label={t("Odaya davet et")}
            title={t("Odaya davet et")}
            aria-expanded={share}
            onClick={() => setShare((v) => !v)}
          >
            <Share2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pv-icon-btn h-10 w-10"
            aria-label={t("Odadan çık")}
            title={t("Odadan çık")}
            onClick={() => void leave()}
          >
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {share && <ShareRoom room={conn.room} />}
      {(offline || queued > 0) && (
        <p role="status" className="mt-3 rounded-[10px] bg-[#F4F4F4] px-3 py-2 text-[13px]">
          {offline ? t("Aktarıcıya şu an ulaşılamıyor.") : t("Aktarıcıya gönderiliyor…")}{" "}
          {queued > 0 &&
            t("{n} paket bu cihazda kuyrukta; bağlantı gelince kendiliğinden gönderilir.", {
              n: queued,
            })}
        </p>
      )}

      <div className="mt-5 flex flex-col gap-2">
        {msgs.map((m) =>
          m.t === "m" ? (
            <div
              key={m.id}
              className={
                m.ad === me && mine.current.has(m.id) ? "self-end text-right" : "self-start"
              }
            >
              <p className="pv-muted m-0 mb-0.5 text-xs">
                {m.ad === me && mine.current.has(m.id) ? t("{x} (sen)", { x: m.ad }) : m.ad} ·{" "}
                {fmt(m.at)}
              </p>
              <p
                className={
                  m.ad === me && mine.current.has(m.id)
                    ? "m-0 inline-block max-w-[480px] rounded-[16px] bg-[#111] px-4 py-2 text-left break-words whitespace-pre-wrap text-white"
                    : "m-0 inline-block max-w-[480px] rounded-[16px] bg-[#E4E4E4] px-4 py-2 break-words whitespace-pre-wrap"
                }
              >
                <SecretText text={m.m ?? ""} seed={m.id} />
              </p>
            </div>
          ) : (
            <p key={m.id} className="pv-muted m-0 text-center text-xs">
              {m.t === "k"
                ? t("{x} katıldı · {y}", { x: m.ad, y: fmt(m.at) })
                : t("{x} ayrıldı · {y}", { x: m.ad, y: fmt(m.at) })}
            </p>
          ),
        )}
        <div ref={bottom} />
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm">
          {t(error)}
        </p>
      )}
      <form
        className="mt-5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="oa-mesaj">
          {t("Mesaj")}
        </label>
        <input
          id="oa-mesaj"
          className="pv-input min-w-0 flex-1"
          placeholder={t("mesaj yaz")}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="pv-btn h-[46px] w-[46px] px-0"
          aria-label={t("Gönder")}
          disabled={!text.trim() || bytes > MAX_ROOM_TEXT}
        >
          <Send size={17} aria-hidden="true" />
        </button>
      </form>
      {bytes > MAX_ROOM_TEXT * 0.8 && (
        <p className="pv-muted m-0 mt-1 text-right text-xs">
          {t("{n} / {max}", { n: bytes, max: MAX_ROOM_TEXT })}
        </p>
      )}
    </div>
  );
}
