import {
  Check,
  Copy,
  Download,
  FileUp,
  Mic,
  Send,
  Share2,
  Square,
  X,
  Fingerprint,
  Inbox,
  MessageSquare,
  PenLine,
  Server,
  ShieldCheck,
  Stamp,
  Trash2,
  UserPlus,
} from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SecretMedia, SecretText } from "@/components/gizli";
import { cleanName, validName } from "@/lib/ad";
import { fromFile, shareLink } from "@/lib/adres";
import { useLang, useT } from "@/lib/dil";
import { confirmLock, lockReady } from "@/lib/kilit";
import {
  cleanRelay,
  looksLikePacket,
  MAX_TEXT_BYTES,
  parseInvite,
  textBytes,
  x25519Supported,
} from "@/lib/mandal";
import type { SyncResult } from "@/lib/muhur-aktarici";
import {
  looksLikeWordSealed,
  MAX_AUDIO,
  MAX_SEALED_TEXT,
  newWordPassword,
  openSealed,
  sealAudio,
  sealedBytes,
  sealText,
  type OpenedSealed,
} from "@/lib/parola-muhur";
import {
  acceptInvite,
  completeInvite,
  contact as findContact,
  contacts as listContacts,
  createInvite,
  incoming,
  myName,
  myRelay,
  openAny,
  outgoing,
  queuePacket,
  removeContact,
  sealFor,
  setMyRelay,
  type Contact,
  type OpenResult,
} from "@/lib/muhur-kisiler";

// Mühür: sunucusuz mühürlü mesaj. İki kişi bir kez eşleşir (QR ya da bağlantı); sonra her mesaj
// bu cihazda, her seferinde yeni bir anahtarla şifrelenir ve kısa bir bağlantıya dönüşür.
// Bağlantı SMS, QR, e-posta ya da elden taşınır. Bu sayfa hiçbir yere veri göndermez.
// Yönlendiriciden bağımsızdır: hem sitedeki /muhur yolunda hem sunucusuz pakette kullanılır.
//
// `relay` verilirse (yalnızca sunucusuz/aktarici sayfasında) eşleşmeler bir aktarıcı kullanabilir:
// mühürlü paketler bağlantı yerine kullanıcının seçtiği aktarıcıya bırakılır ve oradan alınır.
// Ağ kodu bu dosyada değildir; dışarıdan verilir. `relay` yokken sayfa hiçbir ağ çağrısı yapmaz.

/** Aktarıcıyla konuşan işlevler (src/lib/muhur-aktarici.ts). */
export type RelayApi = {
  sync: () => Promise<SyncResult>;
  check: (relay: string) => Promise<boolean>;
};

type Net = { unreachable: boolean; queued: number };
type InboxItem = ReturnType<typeof incoming>[number];

const hostOf = (relay: string) => {
  try {
    return new URL(relay).host;
  } catch {
    return relay;
  }
};

const LIFETIMES = [1, 24, 72] as const;
const LIFE_LABEL: Record<(typeof LIFETIMES)[number], string> = {
  1: "1 saat",
  24: "24 saat",
  72: "3 gün",
};

const pageUrl = () => window.location.href.split("#")[0]!;
const linkFor = shareLink;
const smsHref = (body: string) => `sms:?&body=${encodeURIComponent(body)}`;

type View =
  | { v: "ana" }
  | { v: "davet" }
  | { v: "katil"; invite: string; who: string; relay: string | null }
  | { v: "yanit"; reply: string; contact: Contact }
  | { v: "tamamla"; reply: string }
  | { v: "eslesti"; contact: Contact }
  | { v: "yaz"; id: string }
  | { v: "muhurlendi"; id: string; packet: string; expiresAt: number; viaRelay: boolean }
  | { v: "oku"; packet: string }
  | { v: "mesaj"; r: OpenResult }
  | { v: "pm-sonuc"; r: WordSealed }
  | { v: "pm-ac"; raw: Uint8Array<ArrayBuffer>; file: boolean }
  | { v: "hata"; msg: string };

function classify(input: string): View | null {
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  if (!code) return null;
  const inv = parseInvite(code);
  if (inv) return { v: "katil", invite: code, who: inv.name, relay: inv.relay };
  if (code.startsWith("pc1~")) return { v: "tamamla", reply: code };
  if (looksLikeWordSealed(code)) return { v: "pm-ac", raw: sealedBytes(code)!, file: false };
  if (looksLikePacket(code)) return { v: "oku", packet: code };
  return { v: "hata", msg: "Bu bağlantı tanınmadı: eksik ya da bozuk olabilir." };
}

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

export function MuhurSayfa({ back, relay }: { back?: ReactNode; relay?: RelayApi }) {
  const t = useT();
  const [view, setView] = useState<View | null>(null);
  const [people, setPeople] = useState<Contact[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [net, setNet] = useState<Net>({ unreachable: false, queued: 0 });
  const refresh = useCallback(() => {
    setPeople(listContacts());
    setInbox(incoming());
  }, []);
  const viewRef = useRef<View | null>(null);
  viewRef.current = view;
  // null: henüz bakılmadı. false: bu tarayıcıda Mühür çalışamaz.
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    void x25519Supported().then(setSupported);
  }, []);

  // Aktarıcıyla eşitle: bekleyenleri gönder, gelenleri al. `relay` yoksa hiçbir şey yapmaz.
  const sync = useCallback(async () => {
    if (!relay) return;
    const r = await relay.sync();
    refresh();
    setNet({ unreachable: r.unreachable, queued: outgoing().length });
    // Davet ekranı açıkken yanıt aktarıcıdan geldiyse eşleşmeyi göster.
    if (r.paired.length && viewRef.current?.v === "davet") {
      setView({ v: "eslesti", contact: r.paired[0]! });
    }
  }, [relay, refresh]);

  const pairing = view?.v === "davet" || view?.v === "yanit";
  useEffect(() => {
    if (!relay) return;
    void sync();
    // Eşleşme sürerken sık, sonra seyrek sor.
    const timer = setInterval(() => void sync(), pairing ? 4000 : 15000);
    const wake = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [relay, sync, pairing]);

  const go = useCallback(
    async (next: View) => {
      if (next.v === "tamamla") {
        // Yanıt kodu: bu cihazda bekleyen davetle tamamla.
        const c = await completeInvite(next.reply).catch(() => null);
        refresh();
        setView(
          c
            ? { v: "eslesti", contact: c }
            : {
                v: "hata",
                msg: "Bu yanıt bu cihazdaki bir davete uymuyor. Yanıtı, daveti oluşturduğun cihazda ve tarayıcıda aç. Davetler 24 saat geçerlidir.",
              },
        );
        return;
      }
      setView(next);
    },
    [refresh],
  );

  useEffect(() => {
    refresh();
    const fromHash = () => {
      const next = classify(window.location.hash);
      // Kod adres çubuğunda ve geçmişte kalmasın.
      if (next) history.replaceState(null, "", pageUrl());
      void go(next ?? { v: "ana" });
    };
    fromHash();
    const onHash = () => {
      if (window.location.hash.length > 1) fromHash();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [go, refresh]);

  if (!view || supported === null) return null;
  if (!supported)
    return (
      <section className="pt-4 max-sm:pt-0">
        {back}
        <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
          <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
        </p>
        <Unsupported />
      </section>
    );
  const home = () => {
    refresh();
    setView({ v: "ana" });
  };

  return (
    <section className="pt-4 max-sm:pt-0">
      {back}
      <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
        <Stamp size={14} aria-hidden="true" /> {t("mühürlü mesaj")}
      </p>
      {view.v === "ana" && (
        <Home
          people={people}
          relay={relay}
          inbox={inbox}
          net={net}
          onOpen={(packet) => void go({ v: "oku", packet })}
          onSealed={(r) => setView({ v: "pm-sonuc", r })}
          onFile={(raw) => setView({ v: "pm-ac", raw, file: true })}
          onInvite={() => setView({ v: "davet" })}
          onWrite={(id) => setView({ v: "yaz", id })}
          onPaste={(text) => {
            const next = classify(text);
            if (next) void go(next);
          }}
          onRemove={async (id) => {
            await removeContact(id);
            refresh();
          }}
        />
      )}
      {view.v === "davet" && (
        <Invite
          relay={relay ? myRelay() : null}
          onReply={(text) => void go(classify(text)!)}
          onBack={home}
        />
      )}
      {view.v === "katil" && (
        <Join
          who={view.who}
          invite={view.invite}
          relay={view.relay}
          relayPage={!!relay}
          onDone={(c, reply) => {
            refresh();
            setView({ v: "yanit", reply, contact: c });
            void sync();
          }}
          onBack={home}
        />
      )}
      {view.v === "yanit" && (
        <ReplyCard contact={view.contact} reply={view.reply} net={net} onDone={home} />
      )}
      {view.v === "eslesti" && (
        <Paired
          contact={view.contact}
          onWrite={() => setView({ v: "yaz", id: view.contact.id })}
          onDone={home}
        />
      )}
      {view.v === "yaz" && (
        <Compose
          id={view.id}
          relayPage={!!relay}
          onSealed={(packet, expiresAt, viaRelay) => {
            setView({ v: "muhurlendi", id: view.id, packet, expiresAt, viaRelay });
            if (viaRelay) void sync();
          }}
          onBack={home}
        />
      )}
      {view.v === "muhurlendi" && (
        <SealedCard
          packet={view.packet}
          expiresAt={view.expiresAt}
          viaRelay={view.viaRelay}
          net={net}
          who={findContact(view.id)?.name ?? ""}
          onAgain={() => setView({ v: "yaz", id: view.id })}
          onDone={home}
        />
      )}
      {view.v === "oku" && (
        <Opening packet={view.packet} onResult={(r) => setView({ v: "mesaj", r })} />
      )}
      {view.v === "mesaj" && (
        <Message r={view.r} onReply={(id) => setView({ v: "yaz", id })} onDone={home} />
      )}
      {view.v === "pm-sonuc" && <WordSealedCard r={view.r} onAgain={home} onDone={home} />}
      {view.v === "pm-ac" && <WordOpen raw={view.raw} file={view.file} onDone={home} />}
      {view.v === "hata" && (
        <>
          <h1 className="pv-h1">{t("olmadı")}</h1>
          <p className="pv-muted mb-4 max-w-[520px]">{t(view.msg)}</p>
          <button type="button" className="pv-btn-secondary" onClick={home}>
            {t("kişilerime dön")}
          </button>
        </>
      )}
    </section>
  );
}

/** Tarayıcı X25519'u desteklemiyorsa: ne olduğunu ve ne yapılacağını söyler. */
function Unsupported() {
  const t = useT();
  return (
    <>
      <h1 className="pv-h1">{t("bu tarayıcı mühür'ü açamıyor")}</h1>
      <p className="pv-muted mb-4 max-w-[560px]">
        {t(
          "Mühür, tarayıcının kendi şifreleme özelliklerinden birini (X25519) kullanır. Bu tarayıcıda o özellik yok; bu yüzden davet ve mesaj oluşturulamaz.",
        )}
      </p>
      <ul className="m-0 mb-4 flex max-w-[560px] list-disc flex-col gap-1 pl-5 text-[15px]">
        <li>{t("Tarayıcını ya da telefonunun yazılımını güncelle.")}</li>
        <li>
          {t(
            "Şu sürümler çalışır: Chrome 133 ve üstü, Safari / iPhone iOS 17 ve üstü, Firefox 130 ve üstü, Samsung Internet 29 ve üstü.",
          )}
        </li>
        <li>
          {t(
            'Bağlantıyı bir uygulamanın içinden (WhatsApp, Instagram vb.) açtıysan, menüden "tarayıcıda aç" de.',
          )}
        </li>
      </ul>
    </>
  );
}

/** Beklenmeyen bir hatayı kullanıcıya gösterilecek kısa bir metne çevirir. */
function failText(e: unknown) {
  return e instanceof DOMException && e.name === "QuotaExceededError"
    ? "Bu cihazda kayıt yapılamadı: tarayıcının deposu dolu ya da gizli sekmede kapalı. Normal bir sekmede tekrar dene."
    : "Bir şeyler ters gitti. Sayfayı yenileyip tekrar dene; olmazsa tarayıcını güncelle.";
}

function Home({
  people,
  relay,
  inbox,
  net,
  onOpen,
  onSealed,
  onFile,
  onInvite,
  onWrite,
  onPaste,
  onRemove,
}: {
  people: Contact[];
  relay?: RelayApi | undefined;
  inbox: InboxItem[];
  net: Net;
  onOpen: (packet: string) => void;
  onSealed: (r: WordSealed) => void;
  onFile: (raw: Uint8Array<ArrayBuffer>) => void;
  onInvite: () => void;
  onWrite: (id: string) => void;
  onPaste: (text: string) => void;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState<string | null>(null);
  const [showCode, setShowCode] = useState<string | null>(null);
  const fmt = useFmt();
  return (
    <>
      {relay ? (
        <>
          <h1 className="pv-h1">{t("uzaktayken, kendi aktarıcınla")}</h1>
          <p className="pv-muted mb-6 max-w-[560px]">
            {t(
              "Biriyle bir kez eşleş. Sonra yazdığın her mesaj bu cihazda, her seferinde yeni bir anahtarla mühürlenir ve seçtiğin aktarıcıya bırakılır; karşı taraf oradan alır. Aktarıcı mesajı açamaz. Bu sayfa yalnızca seçtiğin aktarıcıya, yalnızca mühürlü paket gönderir.",
            )}
          </p>
          <NetStatus net={net} />
          <h2 className="m-0 mb-2 flex items-center gap-1.5 text-base font-semibold">
            <Inbox size={16} aria-hidden="true" /> {t("gelen kutusu")}
          </h2>
          {inbox.length === 0 ? (
            <p className="pv-muted mb-6 text-sm">{t("Yeni mesaj yok.")}</p>
          ) : (
            <ul className="m-0 mb-6 flex max-w-[560px] list-none flex-col gap-2 p-0">
              {inbox.map((m) => (
                <li
                  key={m.mark}
                  className="flex items-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-[#111] px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate">
                    <strong>{m.name}</strong>{" "}
                    <span className="pv-muted text-sm">
                      · {t("mühürlü mesaj")} · {fmt(m.at)}
                    </span>
                  </span>
                  <button type="button" className="pv-btn h-10 px-3" onClick={() => onOpen(m.p)}>
                    {t("mesajı aç")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <h1 className="pv-h1">{t("mühürle, istediğin yoldan gönder")}</h1>
          <p className="pv-muted mb-6 max-w-[560px]">
            {t(
              "Yazını ya da sesini bu cihazda şifrele. Yazı kısa bir bağlantıya, ses bir dosyaya dönüşür; SMS, QR ya da istediğin uygulamayla gönder. Açmak için gereken parolayı ayrıca söyle. Taşıyan kime gönderdiğini görür, ne yazdığını göremez. Bu sayfa hiçbir yere veri göndermez.",
            )}
          </p>
          <SealBox onSealed={onSealed} />
          <OpenBox onPaste={onPaste} onFile={onFile} />
          <h2 className="m-0 mt-12 mb-1 text-base font-semibold">{t("eşleşmeyle (daha güçlü)")}</h2>
          <p className="pv-muted m-0 mb-4 max-w-[560px] text-sm">
            {t(
              "Sık yazıştığın biriyle bir kez eşleşirsen parola gerekmez; her mesajın anahtarı değişir ve açılan mesaj bir daha açılamaz.",
            )}
          </p>
        </>
      )}

      <h2 className="m-0 mb-2 text-base font-semibold">{t("kişilerim")}</h2>
      {people.length === 0 ? (
        <p className="pv-muted mb-3 text-sm">{t("Henüz kimseyle eşleşmedin.")}</p>
      ) : (
        <ul className="m-0 mb-3 flex max-w-[560px] list-none flex-col gap-2 p-0">
          {people.map((c) => (
            <li key={c.id} className="rounded-[12px] border border-[#E2E2E2] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">
                  {c.name}
                  {c.relay && (
                    <span className="pv-muted ml-2 text-xs font-normal">{t("aktarıcılı")}</span>
                  )}
                </span>
                <button
                  type="button"
                  className="pv-icon-btn h-10 w-10"
                  aria-label={t("{x} için güvenlik kodu", { x: c.name })}
                  aria-expanded={showCode === c.id}
                  onClick={() => setShowCode(showCode === c.id ? null : c.id)}
                >
                  <ShieldCheck size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="pv-icon-btn h-10 w-10"
                  aria-label={t("{x} ile eşleşmeyi sil", { x: c.name })}
                  onClick={() => setAsking(c.id)}
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
                <button type="button" className="pv-btn h-10 px-3" onClick={() => onWrite(c.id)}>
                  <PenLine size={16} aria-hidden="true" /> {t("yaz")}
                </button>
              </div>
              {showCode === c.id && <SafetyCode code={c.code} />}
              {asking === c.id && (
                <div role="alertdialog" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1">
                    {t("Eşleşme silinsin mi? Bu kişiden gelen mesajlar artık açılamaz.")}
                  </span>
                  <button
                    type="button"
                    className="pv-btn h-9 px-3 text-sm"
                    onClick={() => {
                      setAsking(null);
                      onRemove(c.id);
                    }}
                  >
                    {t("sil")}
                  </button>
                  <button
                    type="button"
                    className="pv-btn-secondary h-9 px-3 text-sm"
                    onClick={() => setAsking(null)}
                  >
                    {t("vazgeç")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="pv-btn-secondary" onClick={onInvite}>
        <UserPlus size={16} aria-hidden="true" /> {t("kişi ekle")}
      </button>

      {relay && <OpenBox onPaste={onPaste} onFile={onFile} />}
      {relay && <RelaySetting relay={relay} />}
    </>
  );
}

function NetStatus({ net }: { net: Net }) {
  const t = useT();
  if (!net.unreachable && net.queued === 0) return null;
  return (
    <p
      role="status"
      className="mb-5 max-w-[560px] rounded-[10px] border border-[#E2E2E2] px-3 py-2 text-sm"
    >
      {net.unreachable ? t("Aktarıcıya şu an ulaşılamıyor.") : t("Aktarıcıya gönderiliyor…")}{" "}
      {net.queued > 0 &&
        t("{n} paket bu cihazda kuyrukta; bağlantı gelince kendiliğinden gönderilir.", {
          n: net.queued,
        })}
    </p>
  );
}

/** Yeni eşleşmelerde kullanılacak aktarıcının adresi. Yalnızca bu cihazda durur. */
function RelaySetting({ relay }: { relay: RelayApi }) {
  const t = useT();
  const [current, setCurrent] = useState(() => myRelay());
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h2 className="m-0 mt-8 mb-2 flex items-center gap-1.5 text-base font-semibold">
        <Server size={16} aria-hidden="true" /> {t("aktarıcı")}
      </h2>
      <p className="pv-muted m-0 mb-3 max-w-[560px] text-sm">
        {current
          ? t("Yeni eşleşmeler şu aktarıcıyı kullanır: {x}", { x: hostOf(current) })
          : t(
              "Henüz bir aktarıcı seçmedin. Aktarıcı, senin ya da güvendiğin birinin çalıştırdığı küçük bir programdır; adresini buraya yaz.",
            )}{" "}
        {t(
          "Aktarıcıyı işleten kişi mesajları açamaz; ama IP adresini ve ne zaman paket bıraktığını görebilir.",
        )}
      </p>
      <form
        className="flex max-w-[560px] gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const url = cleanRelay(value);
          if (!url) {
            setError("Adres http:// ya da https:// ile başlamalı.");
            return;
          }
          setBusy(true);
          setError(null);
          if (await relay.check(url)) {
            await setMyRelay(url);
            setCurrent(url);
            setValue("");
          } else {
            setError(
              "Bu adreste bir pounfy aktarıcısı bulunamadı. Adresi ve içindeki erişim anahtarını kontrol et. https ile açılan sayfa yalnızca https aktarıcıya bağlanabilir.",
            );
          }
          setBusy(false);
        }}
      >
        <label className="sr-only" htmlFor="mu-aktarici">
          {t("Aktarıcı adresi")}
        </label>
        <input
          id="mu-aktarici"
          className="pv-input min-w-0 flex-1"
          placeholder={t("aktarıcı adresi (https://…/a/…)")}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          inputMode="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="pv-btn-secondary" disabled={busy || !value.trim()}>
          {busy ? t("deneniyor…") : t("kaydet")}
        </button>
      </form>
      {error && (
        <p role="alert" className="m-0 mt-2 max-w-[560px] text-sm">
          {t(error)}
        </p>
      )}
      {current && (
        <button
          type="button"
          className="pv-link mt-3 text-sm"
          onClick={async () => {
            await setMyRelay("");
            setCurrent(null);
          }}
        >
          {t("aktarıcıyı kaldır")}
        </button>
      )}
    </>
  );
}

// ── parolayla mühür ────────────────────────────────────────────────────────────────────────

export type WordSealed = {
  password: string;
  expiresAt: number;
  /** Yazı: "pm1~…" kodu. */
  code?: string;
  /** Ses: mühürlü dosyanın baytları. */
  file?: Uint8Array<ArrayBuffer>;
};

const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];
const MAX_RECORD_S = 120;

/** Yaz ya da ses kaydet, mühürle. Parolayı cihaz üretir. */
function SealBox({ onSealed }: { onSealed: (r: WordSealed) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const [hours, setHours] = useState<(typeof LIFETIMES)[number]>(24);
  const [audio, setAudio] = useState<{ blob: Blob; secs: number } | null>(null);
  const [recSecs, setRecSecs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const bytes = textBytes(text.trim());

  useEffect(() => {
    if (recSecs === null) return;
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setRecSecs(s);
      if (s >= MAX_RECORD_S) rec.current?.stop();
    }, 250);
    return () => clearInterval(timer);
  }, [recSecs]);

  const record = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = AUDIO_TYPES.find((x) => MediaRecorder.isTypeSupported(x));
      const r = new MediaRecorder(stream, {
        audioBitsPerSecond: 24_000,
        ...(type ? { mimeType: type } : {}),
      });
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((x) => x.stop());
        rec.current = null;
        const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        setRecSecs(null);
        if (parts.length)
          setAudio({ blob: new Blob(parts, { type: r.mimeType || "audio/webm" }), secs });
        else setError("Ses kaydedilemedi. Tekrar dene.");
      };
      rec.current = r;
      started.current = Date.now();
      // Tek parça: parça parça kaydedilen webm dosyasında süre bilgisi olmuyor.
      r.start();
      setRecSecs(0);
    } catch {
      setError("Mikrofon açılamadı. Tarayıcıya mikrofon izni ver.");
    }
  };

  const seal = async () => {
    setBusy(true);
    setError(null);
    try {
      const password = newWordPassword();
      const now = Date.now();
      const expiresAt = now + hours * 3600_000;
      if (audio) {
        const raw = new Uint8Array(await audio.blob.arrayBuffer());
        if (raw.length > MAX_AUDIO) throw new Error("cok_uzun");
        onSealed({
          password,
          expiresAt,
          file: await sealAudio(password, raw, audio.blob.type, hours, now),
        });
      } else {
        onSealed({ password, expiresAt, code: await sealText(password, text.trim(), hours, now) });
      }
    } catch {
      setError("Mühürlenemedi. Kısaltıp tekrar dene.");
      setBusy(false);
    }
  };

  const ready = audio ? true : bytes >= 1 && bytes <= MAX_SEALED_TEXT;
  return (
    <div className="mb-8 flex max-w-[560px] flex-col gap-2 rounded-[14px] border-[1.5px] border-[#111] p-4">
      {audio ? (
        <div className="flex items-center gap-2 rounded-[10px] bg-[#F4F4F4] px-3 py-2 text-sm">
          <Mic size={16} aria-hidden="true" />
          <span className="flex-1">{t("sesli mesaj · {s} sn", { s: audio.secs })}</span>
          <button
            type="button"
            className="pv-icon-btn h-9 w-9 border-0 bg-transparent"
            aria-label={t("Sesi sil")}
            onClick={() => setAudio(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <>
          <label className="sr-only" htmlFor="pm-metin">
            {t("Mesaj")}
          </label>
          <textarea
            id="pm-metin"
            className="pv-input min-h-[110px] resize-y py-3"
            placeholder={t("mühürlenecek mesaj")}
            value={text}
            disabled={recSecs !== null}
            onChange={(e) => setText(e.target.value)}
          />
          <p className={`m-0 text-right text-xs ${bytes > MAX_SEALED_TEXT ? "" : "pv-muted"}`}>
            {bytes > MAX_SEALED_TEXT
              ? t("SMS'e sığmaz: kısalt ya da ses kaydet.")
              : t("{n} / {max}", { n: bytes, max: MAX_SEALED_TEXT })}
          </p>
        </>
      )}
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
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="pv-btn"
          disabled={busy || recSecs !== null || !ready}
          onClick={() => void seal()}
        >
          <Stamp size={16} aria-hidden="true" /> {busy ? t("mühürleniyor…") : t("mühürle")}
        </button>
        {!audio &&
          (recSecs === null ? (
            <button
              type="button"
              className="pv-btn-secondary"
              disabled={busy || !!text.trim()}
              onClick={() => void record()}
            >
              <Mic size={16} aria-hidden="true" /> {t("ses kaydet")}
            </button>
          ) : (
            <button
              type="button"
              className="pv-btn-secondary border-[#111]"
              onClick={() => rec.current?.stop()}
            >
              <Square size={14} aria-hidden="true" /> {t("kaydı bitir · {s} sn", { s: recSecs })}
            </button>
          ))}
      </div>
      {error && (
        <p role="alert" className="m-0 text-sm">
          {t(error)}
        </p>
      )}
    </div>
  );
}

/** Gelen bağlantı ya da mühürlü dosya. */
function OpenBox({
  onPaste,
  onFile,
}: {
  onPaste: (text: string) => void;
  onFile: (raw: Uint8Array<ArrayBuffer>) => void;
}) {
  const t = useT();
  const [paste, setPaste] = useState("");
  const [wrong, setWrong] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <h2 className="m-0 mt-2 mb-2 text-base font-semibold">
        {t("gelen bir bağlantın ya da dosyan mı var?")}
      </h2>
      <form
        className="flex max-w-[560px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (paste.trim()) onPaste(paste);
          setPaste("");
        }}
      >
        <label className="sr-only" htmlFor="mu-yapistir">
          {t("Bağlantıyı yapıştır")}
        </label>
        <input
          id="mu-yapistir"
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
      <input
        ref={picker}
        id="pm-dosya"
        type="file"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const raw =
            f.size <= MAX_AUDIO + 1000 ? sealedBytes(new Uint8Array(await f.arrayBuffer())) : null;
          setWrong(!raw);
          if (raw) onFile(raw);
        }}
      />
      <button
        type="button"
        className="pv-link mt-3 inline-flex items-center gap-1.5 text-sm"
        onClick={() => picker.current?.click()}
      >
        <FileUp size={15} aria-hidden="true" /> {t("mühürlü dosya aç")}
      </button>
      {wrong && (
        <p role="alert" className="m-0 mt-2 text-sm">
          {t("Bu bir pounfy mühürlü dosyası değil.")}
        </p>
      )}
    </>
  );
}

function WordSealedCard({
  r,
  onAgain,
  onDone,
}: {
  r: WordSealed;
  onAgain: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const fileName = "pounfy-sesli-mesaj.pounfy";
  const file = useMemo(
    () => (r.file ? new File([r.file], fileName, { type: "application/octet-stream" }) : null),
    [r.file],
  );
  const fileUrl = useMemo(() => (file ? URL.createObjectURL(file) : ""), [file]);
  useEffect(() => () => URL.revokeObjectURL(fileUrl), [fileUrl]);
  const canShareFile =
    !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  return (
    <>
      <h1 className="pv-h1">{t("mühürlendi")}</h1>
      <p className="pv-muted mb-5 max-w-[520px]">
        {t("{x} tarihine kadar geçerli.", { x: fmt(r.expiresAt) })}
      </p>
      <h2 className="m-0 mb-2 text-base font-semibold">{t("1. parolayı ayrıca söyle")}</h2>
      <div className="max-w-[520px] rounded-[14px] border-[1.5px] border-[#111] px-4 py-3">
        <p id="pm-parola-goster" className="m-0 text-[22px] leading-snug font-semibold break-words">
          {r.password}
        </p>
        <button
          type="button"
          className="pv-link mt-2 inline-flex items-center gap-1.5 text-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(r.password);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              // panoya erişilemedi; parola yukarıda yazıyor
            }
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{" "}
          {copied ? t("kopyalandı") : t("parolayı kopyala")}
        </button>
      </div>
      <p className="pv-muted m-0 mt-2 mb-8 max-w-[520px] text-[13px]">
        {t(
          "Parolayı mesajla aynı yoldan gönderme: telefonla söyle ya da yüz yüze ver. Parolayı bilmeyen açamaz; ikisini birlikte ele geçiren açar. Bu ekrandan çıkınca parola bir daha gösterilmez.",
        )}
      </p>
      <h2 className="m-0 mb-2 text-base font-semibold">{t("2. mühürlü mesajı gönder")}</h2>
      {r.code ? (
        <ShareCard code={r.code} sms />
      ) : (
        file && (
          <div className="flex max-w-[520px] flex-col gap-3">
            <p className="pv-muted m-0 text-sm">
              {t(
                'Ses SMS\'e sığmaz. Dosyayı WhatsApp, e-posta ya da istediğin bir yoldan gönder; karşı taraf Mühür sayfasında "mühürlü dosya aç" ile açar.',
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {canShareFile && (
                <button
                  type="button"
                  className="pv-btn"
                  onClick={() => void navigator.share({ files: [file] }).catch(() => {})}
                >
                  <Share2 size={16} aria-hidden="true" /> {t("dosyayı paylaş")}
                </button>
              )}
              <a
                className={canShareFile ? "pv-btn-secondary no-underline" : "pv-btn no-underline"}
                href={fileUrl}
                download={fileName}
                onClick={() => setSaved(true)}
              >
                <Download size={16} aria-hidden="true" /> {t("dosyayı indir")}
              </a>
            </div>
            <p className="pv-muted m-0 text-[13px]">
              {saved
                ? t("İndirildi: {x}", { x: fileName })
                : t("{n} KB · içinde ne olduğu dışarıdan anlaşılmaz", {
                    n: Math.max(1, Math.round(file.size / 1024)),
                  })}
            </p>
          </div>
        )
      )}
      <div className="mt-8 flex gap-2">
        <button type="button" className="pv-btn-secondary" onClick={onAgain}>
          <Send size={16} aria-hidden="true" /> {t("yeni mesaj")}
        </button>
        <button type="button" className="pv-btn-secondary" onClick={onDone}>
          {t("bitti")}
        </button>
      </div>
    </>
  );
}

function WordOpen({
  raw,
  file,
  onDone,
}: {
  raw: Uint8Array<ArrayBuffer>;
  file: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [opened, setOpened] = useState<OpenedSealed | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl],
  );

  if (opened) {
    const expired = opened.expiresAt < Date.now();
    return (
      <>
        {expired ? (
          <>
            <h1 className="pv-h1">{t("süresi dolmuş")}</h1>
            <p className="pv-muted max-w-[520px]">
              {t("Bu mesajın süresi {y} tarihinde doldu; gösterilmiyor.", {
                y: fmt(opened.expiresAt),
              })}
            </p>
          </>
        ) : (
          <div className="mt-2 max-w-[520px] rounded-[14px] border-[1.5px] border-dashed border-[#111] px-4 py-3">
            <p className="pv-muted m-0 mb-2 text-sm">
              {t("mühürlü mesaj")} · {fmt(opened.sentAt)}
            </p>
            {opened.kind === "yazi" ? (
              <p className="m-0 text-[17px] break-words whitespace-pre-wrap">
                <SecretText text={opened.text ?? ""} seed={String(opened.sentAt)} />
              </p>
            ) : (
              audioUrl && (
                <SecretMedia>
                  <audio controls src={audioUrl} className="w-full" />
                </SecretMedia>
              )
            )}
            <p className="pv-muted m-0 mt-3 text-xs">
              {t(
                "Parolayı bilen biri mühürledi ve yolda değiştirilmedi. Kimin gönderdiğini kanıtlamaz. Bu mesaj saklanmaz.",
              )}
            </p>
          </div>
        )}
        <button type="button" className="pv-btn-secondary mt-5" onClick={onDone}>
          {t("bitti")}
        </button>
      </>
    );
  }

  return (
    <>
      <h1 className="pv-h1">{file ? t("mühürlü bir dosya") : t("mühürlü bir mesaj geldi")}</h1>
      <p className="pv-muted mb-5 max-w-[520px]">
        {t("Açmak için gönderenin sana ayrıca söylediği parolayı yaz.")}
      </p>
      <form
        className="flex max-w-[520px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setWrong(false);
          const o = await openSealed(password, raw);
          setBusy(false);
          if (!o) {
            setWrong(true);
            return;
          }
          if (o.audio)
            setAudioUrl(URL.createObjectURL(new Blob([o.audio.bytes], { type: o.audio.mime })));
          setOpened(o);
        }}
      >
        <label htmlFor="pm-parola" className="text-sm font-medium">
          {t("parola")}
        </label>
        <input
          id="pm-parola"
          className="pv-input"
          placeholder={t("7 kelime, aralarında boşluk")}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="mt-2 flex gap-2">
          <button type="submit" className="pv-btn" disabled={busy || !password.trim()}>
            {busy ? t("açılıyor…") : t("mesajı aç")}
          </button>
          <button type="button" className="pv-btn-secondary" onClick={onDone}>
            {t("vazgeç")}
          </button>
        </div>
        {wrong && (
          <p role="alert" className="m-0 text-sm">
            {t("Açılamadı: parola yanlış ya da mesaj bozuk. Kelimeleri kontrol et.")}
          </p>
        )}
      </form>
    </>
  );
}

function SafetyCode({ code }: { code: string }) {
  const t = useT();
  return (
    <div className="mt-2">
      <p className="m-0 font-mono text-[15px] tracking-wide">{code}</p>
      <p className="pv-muted m-0 mt-1 text-[13px]">
        {t(
          "Güvenlik kodu. İkinizin ekranında aynı olmalı. Yüz yüze QR okuttuysanız yeterlidir; bağlantıyla eşleştiyseniz kodu sesli arayarak karşılaştırın.",
        )}
      </p>
    </div>
  );
}

function ShareCard({ code, sms }: { code: string; sms?: boolean }) {
  const t = useT();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = linkFor(code);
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
    <div className="flex max-w-[480px] flex-col gap-3">
      {qr && (
        <img
          src={qr}
          alt={t("QR kodu")}
          className="w-full max-w-[300px] rounded-[10px] border border-[#E2E2E2]"
        />
      )}
      <p className="m-0 max-h-[92px] overflow-auto break-all rounded-[10px] border border-[#E2E2E2] px-3 py-2 font-mono text-xs">
        {link}
      </p>
      {fromFile() && (
        <p className="pv-muted m-0 text-[13px]">
          {t(
            "Bu sayfa diskteki dosyadan açıldı; bu yüzden bağlantı yerine kod veriliyor. Karşı taraf kodu kendi sayfasındaki kutuya yapıştırır.",
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {sms && (
          <a className="pv-btn no-underline" href={smsHref(link)}>
            <MessageSquare size={16} aria-hidden="true" /> {t("SMS ile gönder")}
          </a>
        )}
        <button
          type="button"
          className={sms ? "pv-btn-secondary" : "pv-btn"}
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
      {sms && (
        <p className="pv-muted m-0 text-[13px]">
          {t("{n} karakter · {p} SMS", {
            n: link.length,
            p: link.length <= 160 ? 1 : Math.ceil(link.length / 153),
          })}
        </p>
      )}
    </div>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <>
      <label className="text-sm" htmlFor="mu-ad">
        {t("Karşı taraf seni hangi adla görsün?")}
      </label>
      <input
        id="mu-ad"
        className="pv-input"
        placeholder={t("adın ya da mahlasın")}
        autoComplete="off"
        maxLength={24}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </>
  );
}

function Invite({
  relay,
  onReply,
  onBack,
}: {
  /** Aktarıcılı sayfada seçili aktarıcının adresi; yoksa null. */
  relay: string | null;
  onReply: (text: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(() => myName());
  const [code, setCode] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [useRelay, setUseRelay] = useState(!!relay);
  const [error, setError] = useState<string | null>(null);
  const viaRelay = !!relay && useRelay;
  if (!code)
    return (
      <>
        <h1 className="pv-h1">{t("kişi ekle")}</h1>
        <p className="pv-muted mb-5 max-w-[520px]">
          {t("Eşleşme bir kez yapılır. En güvenlisi yan yanayken QR okutmaktır.")}
        </p>
        <form
          className="flex max-w-[480px] flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!validName(name)) return;
            setError(null);
            try {
              setCode(await createInvite(cleanName(name), viaRelay ? relay : null));
            } catch (err) {
              setError(failText(err));
            }
          }}
        >
          <NameField value={name} onChange={setName} />
          {relay && (
            <label className="mt-2 flex items-start gap-2 text-sm">
              <input
                id="mu-aktarici-kullan"
                type="checkbox"
                className="mt-1"
                checked={useRelay}
                onChange={(e) => setUseRelay(e.target.checked)}
              />
              <span>
                {t("Bu eşleşme aktarıcıyı kullansın: {x}", { x: hostOf(relay) })}
                <span className="pv-muted block text-[13px]">
                  {t(
                    "Davet aktarıcının adresini taşır; mesajlar bağlantı yerine aktarıcıdan gider.",
                  )}
                </span>
              </span>
            </label>
          )}
          <div className="mt-2 flex gap-2">
            <button type="submit" className="pv-btn" disabled={!validName(name)}>
              {t("davet oluştur")}
            </button>
            <button type="button" className="pv-btn-secondary" onClick={onBack}>
              {t("vazgeç")}
            </button>
          </div>
          {error && (
            <p role="alert" className="m-0 text-sm">
              {t(error)}
            </p>
          )}
        </form>
      </>
    );
  return (
    <>
      <h1 className="pv-h1">{t("1. bunu karşı tarafa göster")}</h1>
      <p className="pv-muted mb-4 max-w-[520px]">
        {t(
          "Telefonunun kamerasıyla bu QR'ı okutsun ya da bağlantıyı ona gönder. Bu kod gizli değildir; ama doğru kişiye ulaştığından emin ol.",
        )}
      </p>
      <ShareCard code={code} />
      <h2 className="m-0 mt-8 mb-2 text-base font-semibold">
        {viaRelay ? t("2. yanıtı aktarıcıdan bekle") : t("2. onun yanıtını aç")}
      </h2>
      <p className="pv-muted m-0 mb-3 max-w-[520px] text-sm">
        {viaRelay
          ? t(
              "Karşı taraf daveti kabul edince yanıtı aktarıcıdan kendiliğinden gelir ve eşleşme tamamlanır. Bu sayfayı açık tutabilir ya da sonra geri dönebilirsin; davet bu cihazda 24 saat bekler. Yanıtı elden aldıysan aşağıya yapıştır.",
            )
          : t(
              "Onun ekranında bir yanıt QR'ı çıkacak. Onu bu cihazın kamerasıyla okut ya da yanıt bağlantısını buraya yapıştır. Davet bu cihazda 24 saat bekler; sayfayı kapatabilirsin.",
            )}
      </p>
      <form
        className="flex max-w-[480px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (paste.trim()) onReply(paste);
        }}
      >
        <label className="sr-only" htmlFor="mu-yanit">
          {t("Yanıt bağlantısı")}
        </label>
        <input
          id="mu-yanit"
          className="pv-input min-w-0 flex-1"
          placeholder={t("yanıt bağlantısını yapıştır")}
          autoComplete="off"
          spellCheck={false}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        <button type="submit" className="pv-btn-secondary" disabled={!paste.trim()}>
          {t("tamamla")}
        </button>
      </form>
      <button type="button" className="pv-link mt-6 text-sm" onClick={onBack}>
        {t("kişilerime dön")}
      </button>
    </>
  );
}

function Join({
  who,
  invite,
  relay,
  relayPage,
  onDone,
  onBack,
}: {
  who: string;
  invite: string;
  /** Davetin taşıdığı aktarıcı adresi; yoksa null. */
  relay: string | null;
  /** Bu sayfa aktarıcıya bağlanabiliyor mu? */
  relayPage: boolean;
  onDone: (c: Contact, reply: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(() => myName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <h1 className="pv-h1">{t("{x} seninle eşleşmek istiyor", { x: who })}</h1>
      <p className="pv-muted mb-5 max-w-[520px]">
        {t(
          "Eşleşince birbirinize mühürlü mesaj gönderebilirsiniz. Bu daveti gerçekten o kişiden aldığından emin ol.",
        )}
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!validName(name)) return;
          setBusy(true);
          try {
            const r = await acceptInvite(invite, cleanName(name), relayPage);
            if (r) onDone(r.contact, r.reply);
            else setError(true);
          } catch {
            setError(true);
          }
          setBusy(false);
        }}
      >
        <NameField value={name} onChange={setName} />
        {relay && (
          <p className="m-0 mt-2 rounded-[10px] border border-[#E2E2E2] px-3 py-2 text-sm">
            {relayPage
              ? t(
                  "Bu eşleşme şu aktarıcıyı kullanacak: {x}. Mesajların oraya mühürlü olarak bırakılır. Aktarıcıyı işleten kişi mesajları açamaz; ama IP adresini ve ne zaman paket bıraktığını görebilir. Aktarıcıya güvenmiyorsan eşleşme.",
                  { x: hostOf(relay) },
                )
              : t(
                  "Bu davet bir aktarıcı kullanıyor ({x}) ama bu sayfa ağa kapalı. Eşleşirsen mesajları bağlantıyla elden taşırsın. Aktarıcıyı kullanmak için daveti aktarıcılı sayfada aç.",
                  { x: hostOf(relay) },
                )}
          </p>
        )}
        <div className="mt-2 flex gap-2">
          <button type="submit" className="pv-btn" disabled={busy || !validName(name)}>
            {t("eşleş")}
          </button>
          <button type="button" className="pv-btn-secondary" onClick={onBack}>
            {t("vazgeç")}
          </button>
        </div>
        {error && (
          <p role="alert" className="m-0 text-sm">
            {t("Davet geçersiz. Karşı taraftan yeni bir davet iste.")}
          </p>
        )}
      </form>
    </>
  );
}

function ReplyCard({
  contact,
  reply,
  net,
  onDone,
}: {
  contact: Contact;
  reply: string;
  net: Net;
  onDone: () => void;
}) {
  const t = useT();
  if (contact.relay)
    return (
      <>
        <h1 className="pv-h1">{t("{x} ile eşleştin", { x: contact.name })}</h1>
        <p className="pv-muted mb-4 max-w-[520px]">
          {net && outgoing().some((g) => g.p === reply)
            ? t(
                "Yanıtın aktarıcıya verilmek üzere kuyrukta. Aktarıcıya ulaşılınca {x} tarafında da eşleşme tamamlanır.",
                { x: contact.name },
              )
            : t(
                "Yanıtın aktarıcıya verildi. {x} sayfasını açınca onun tarafında da eşleşme tamamlanır.",
                { x: contact.name },
              )}
        </p>
        <SafetyCode code={contact.code} />
        <details className="mt-5 max-w-[520px] text-sm">
          <summary className="cursor-pointer">{t("yanıtı elden götür")}</summary>
          <div className="mt-3">
            <ShareCard code={reply} />
          </div>
        </details>
        <button type="button" className="pv-btn-secondary mt-5" onClick={onDone}>
          {t("tamam")}
        </button>
      </>
    );
  return (
    <>
      <h1 className="pv-h1">{t("son adım: yanıtı {x} kişisine göster", { x: contact.name })}</h1>
      <p className="pv-muted mb-4 max-w-[520px]">
        {t(
          "Bu QR'ı daveti oluşturduğu cihazın kamerasıyla okutsun ya da bağlantıyı ona gönder. O açınca eşleşme tamamlanır.",
        )}
      </p>
      <ShareCard code={reply} />
      <SafetyCode code={contact.code} />
      <button type="button" className="pv-btn-secondary mt-5" onClick={onDone}>
        {t("tamam")}
      </button>
    </>
  );
}

function Paired({
  contact,
  onWrite,
  onDone,
}: {
  contact: Contact;
  onWrite: () => void;
  onDone: () => void;
}) {
  const t = useT();
  return (
    <>
      <h1 className="pv-h1">{t("{x} ile eşleştin", { x: contact.name })}</h1>
      <SafetyCode code={contact.code} />
      <div className="mt-5 flex gap-2">
        <button type="button" className="pv-btn" onClick={onWrite}>
          <PenLine size={16} aria-hidden="true" /> {t("mesaj yaz")}
        </button>
        <button type="button" className="pv-btn-secondary" onClick={onDone}>
          {t("kişilerime dön")}
        </button>
      </div>
    </>
  );
}

function Compose({
  id,
  relayPage,
  onSealed,
  onBack,
}: {
  id: string;
  relayPage: boolean;
  onSealed: (packet: string, expiresAt: number, viaRelay: boolean) => void;
  onBack: () => void;
}) {
  const t = useT();
  const c = findContact(id);
  const [text, setText] = useState("");
  const [hours, setHours] = useState<(typeof LIFETIMES)[number]>(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const bytes = textBytes(text.trim());
  if (!c)
    return (
      <button type="button" className="pv-btn-secondary" onClick={onBack}>
        {t("kişilerime dön")}
      </button>
    );
  const viaRelay = relayPage && !!c.relay;
  return (
    <>
      <h1 className="pv-h1">{t("{x} kişisine yaz", { x: c.name })}</h1>
      {c.relay && !relayPage && (
        <p className="pv-muted m-0 mt-2 max-w-[480px] text-sm">
          {t(
            "Bu eşleşme aktarıcı kullanıyor ama bu sayfa ağa kapalı. Mesajı bağlantıyla elden ilet ya da aktarıcılı sayfayı aç.",
          )}
        </p>
      )}
      <form
        className="mt-4 flex max-w-[480px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (bytes < 1 || bytes > MAX_TEXT_BYTES) return;
          setBusy(true);
          setError(false);
          try {
            const out = await sealFor(id, text.trim(), hours);
            const viaRelay = relayPage && (await queuePacket(id, out.packet));
            onSealed(out.packet, out.expiresAt, viaRelay);
          } catch {
            setError(true);
            setBusy(false);
          }
        }}
      >
        <label className="sr-only" htmlFor="mu-metin">
          {t("Mesaj")}
        </label>
        <textarea
          id="mu-metin"
          className="pv-input min-h-[120px] resize-y py-3"
          placeholder={t("kısa ve önemli mesaj")}
          autoFocus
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
        <div className="mt-2 flex gap-2">
          <button
            type="submit"
            className="pv-btn"
            disabled={busy || bytes < 1 || bytes > MAX_TEXT_BYTES}
          >
            <Stamp size={16} aria-hidden="true" />{" "}
            {busy ? t("mühürleniyor…") : viaRelay ? t("mühürle ve gönder") : t("mühürle")}
          </button>
          <button type="button" className="pv-btn-secondary" onClick={onBack}>
            {t("vazgeç")}
          </button>
        </div>
        {error && (
          <p role="alert" className="m-0 text-sm">
            {t("Mühürlenemedi. Metni kısaltıp tekrar dene.")}
          </p>
        )}
      </form>
    </>
  );
}

function SealedCard({
  packet,
  expiresAt,
  viaRelay,
  net,
  who,
  onAgain,
  onDone,
}: {
  packet: string;
  expiresAt: number;
  viaRelay: boolean;
  /** Her eşitlemede yenilenir; kuyruğa yeniden bakmayı tetikler. */
  net: Net;
  who: string;
  onAgain: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
  if (viaRelay) {
    // `net` her eşitlemede yenilenir; kuyruğa o zaman yeniden bakılır.
    const waiting = outgoing().some((g) => g.p === packet);
    return (
      <>
        <h1 className="pv-h1">
          {!waiting
            ? t("aktarıcıya verildi")
            : net.unreachable
              ? t("mühürlendi, kuyrukta")
              : t("gönderiliyor…")}
        </h1>
        <p className="pv-muted mb-4 max-w-[520px]" role="status">
          {!waiting
            ? t(
                "{x} sayfasını açtığında mesaj gelen kutusuna düşer. Yalnızca o, yalnızca bir kez açabilir. {y} tarihine kadar geçerli.",
                { x: who, y: fmt(expiresAt) },
              )
            : net.unreachable
              ? t(
                  "Aktarıcıya şu an ulaşılamıyor. Mühürlü mesaj bu cihazda kuyrukta; bağlantı gelince kendiliğinden gönderilir (en çok 3 gün bekler).",
                )
              : t("Mühürlü mesaj aktarıcıya veriliyor.")}
        </p>
        <details className="max-w-[520px] text-sm">
          <summary className="cursor-pointer">
            {t("başka yoldan da ilet (SMS, QR, bağlantı)")}
          </summary>
          <div className="mt-3">
            <ShareCard code={packet} sms />
          </div>
        </details>
        <div className="mt-6 flex gap-2">
          <button type="button" className="pv-btn-secondary" onClick={onAgain}>
            {t("yeni mesaj")}
          </button>
          <button type="button" className="pv-btn-secondary" onClick={onDone}>
            {t("kişilerime dön")}
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <h1 className="pv-h1">{t("mühürlendi")}</h1>
      <p className="pv-muted mb-4 max-w-[520px]">
        {t(
          "Bu bağlantıyı istediğin yoldan ilet. Yalnızca eşleştiğin kişi, yalnızca bir kez açabilir. {x} tarihine kadar geçerli.",
          { x: fmt(expiresAt) },
        )}
      </p>
      <ShareCard code={packet} sms />
      <div className="mt-6 flex gap-2">
        <button type="button" className="pv-btn-secondary" onClick={onAgain}>
          {t("yeni mesaj")}
        </button>
        <button type="button" className="pv-btn-secondary" onClick={onDone}>
          {t("kişilerime dön")}
        </button>
      </div>
    </>
  );
}

function Opening({ packet, onResult }: { packet: string; onResult: (r: OpenResult) => void }) {
  const t = useT();
  const [needLock] = useState(() => lockReady());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!needLock)
      void openAny(packet)
        .catch((): OpenResult => ({ kind: "taninmadi" }))
        .then(onResult);
  }, [needLock, packet, onResult]);
  if (!needLock) return <p className="pv-muted">{t("açılıyor…")}</p>;
  return (
    <>
      <h1 className="pv-h1">{t("mühürlü bir mesaj geldi")}</h1>
      <p className="pv-muted mb-4 max-w-[520px]">
        {t("Bu cihazda kilit kurulu. Mesajı açmak için Face ID ya da parmak izinle onayla.")}
      </p>
      <button
        type="button"
        className="pv-btn h-[50px]"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          if (await confirmLock())
            onResult(await openAny(packet).catch((): OpenResult => ({ kind: "taninmadi" })));
          else setFailed(true);
          setBusy(false);
        }}
      >
        <Fingerprint size={18} aria-hidden="true" /> {t("Face ID / parmak iziyle onayla")}
      </button>
      {failed && (
        <p role="alert" className="m-0 mt-2 text-sm">
          {t("Onaylanamadı. Tekrar dene.")}
        </p>
      )}
    </>
  );
}

function Message({
  r,
  onReply,
  onDone,
}: {
  r: OpenResult;
  onReply: (id: string) => void;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
  if (r.kind === "ok") {
    const expired = r.expiresAt < Date.now();
    return (
      <>
        {expired ? (
          <>
            <h1 className="pv-h1">{t("süresi dolmuş")}</h1>
            <p className="pv-muted max-w-[520px]">
              {t("{x} kişisinden gelen bu mesajın süresi {y} tarihinde doldu; gösterilmiyor.", {
                x: r.contact.name,
                y: fmt(r.expiresAt),
              })}
            </p>
          </>
        ) : (
          <div className="mt-2 max-w-[520px] rounded-[14px] border-[1.5px] border-dashed border-[#111] px-4 py-3">
            <p className="m-0 mb-2 text-sm">
              <strong>{r.contact.name}</strong>{" "}
              <span className="pv-muted">
                · {t("doğrulandı")} · {fmt(r.sentAt)}
              </span>
            </p>
            <p className="m-0 text-[17px] break-words whitespace-pre-wrap">
              <SecretText text={r.text} seed={String(r.sentAt)} />
            </p>
            <p className="pv-muted m-0 mt-3 text-xs">
              {t(
                "Eşleştiğin cihazdan geldi ve yolda değiştirilmedi. Bu mesaj saklanmaz: sayfayı kapatınca bir daha açılamaz.",
              )}
            </p>
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <button type="button" className="pv-btn" onClick={() => onReply(r.contact.id)}>
            <PenLine size={16} aria-hidden="true" /> {t("yanıtla")}
          </button>
          <button type="button" className="pv-btn-secondary" onClick={onDone}>
            {t("kişilerime dön")}
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <h1 className="pv-h1">
        {r.kind === "acilmis" ? t("bu mesaj zaten açıldı") : t("açılamadı")}
      </h1>
      <p className="pv-muted mb-4 max-w-[520px]">
        {r.kind === "acilmis"
          ? t(
              "Bu bağlantı bu cihazda {x} tarihinde açıldı. Her mühürlü mesaj yalnızca bir kez açılır.",
              { x: fmt(r.at) },
            )
          : t(
              "Bu mesaj bu cihazda eşleştiğin birinden gelmiyor, yolda değiştirilmiş ya da daha önce açılmış. Eşleşmeyi yaptığın cihazda ve tarayıcıda açmayı dene.",
            )}
      </p>
      <button type="button" className="pv-btn-secondary" onClick={onDone}>
        {t("kişilerime dön")}
      </button>
    </>
  );
}
