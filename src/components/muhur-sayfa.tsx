import {
  Check,
  Copy,
  Fingerprint,
  MessageSquare,
  PenLine,
  ShieldCheck,
  Stamp,
  Trash2,
  UserPlus,
} from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { SecretText } from "@/components/gizli";
import { cleanName, validName } from "@/lib/ad";
import { fromFile, shareLink } from "@/lib/adres";
import { useLang, useT } from "@/lib/dil";
import { confirmLock, lockReady } from "@/lib/kilit";
import { looksLikePacket, MAX_TEXT_BYTES, parseInvite, textBytes } from "@/lib/mandal";
import {
  acceptInvite,
  completeInvite,
  contact as findContact,
  contacts as listContacts,
  createInvite,
  myName,
  openAny,
  removeContact,
  sealFor,
  type Contact,
  type OpenResult,
} from "@/lib/muhur-kisiler";

// Mühür: sunucusuz mühürlü mesaj. İki kişi bir kez eşleşir (QR ya da bağlantı); sonra her mesaj
// bu cihazda, her seferinde yeni bir anahtarla şifrelenir ve kısa bir bağlantıya dönüşür.
// Bağlantı SMS, QR, e-posta ya da elden taşınır. Bu sayfa hiçbir yere veri göndermez.
// Yönlendiriciden bağımsızdır: hem sitedeki /muhur yolunda hem sunucusuz pakette kullanılır.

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
  | { v: "katil"; invite: string; who: string }
  | { v: "yanit"; reply: string; contact: Contact }
  | { v: "tamamla"; reply: string }
  | { v: "eslesti"; contact: Contact }
  | { v: "yaz"; id: string }
  | { v: "muhurlendi"; id: string; packet: string; expiresAt: number }
  | { v: "oku"; packet: string }
  | { v: "mesaj"; r: OpenResult }
  | { v: "hata"; msg: string };

function classify(input: string): View | null {
  let code = input.trim();
  const hash = code.indexOf("#");
  if (hash >= 0) code = code.slice(hash + 1);
  if (!code) return null;
  const inv = parseInvite(code);
  if (inv) return { v: "katil", invite: code, who: inv.name };
  if (code.startsWith("pc1~")) return { v: "tamamla", reply: code };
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

export function MuhurSayfa({ back }: { back?: ReactNode }) {
  const t = useT();
  const [view, setView] = useState<View | null>(null);
  const [people, setPeople] = useState<Contact[]>([]);
  const refresh = useCallback(() => setPeople(listContacts()), []);

  const go = useCallback(
    async (next: View) => {
      if (next.v === "tamamla") {
        // Yanıt kodu: bu cihazda bekleyen davetle tamamla.
        const c = await completeInvite(next.reply);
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

  if (!view) return null;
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
      {view.v === "davet" && <Invite onReply={(text) => void go(classify(text)!)} onBack={home} />}
      {view.v === "katil" && (
        <Join
          who={view.who}
          invite={view.invite}
          onDone={(c, reply) => {
            refresh();
            setView({ v: "yanit", reply, contact: c });
          }}
          onBack={home}
        />
      )}
      {view.v === "yanit" && <ReplyCard contact={view.contact} reply={view.reply} onDone={home} />}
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
          onSealed={(packet, expiresAt) =>
            setView({ v: "muhurlendi", id: view.id, packet, expiresAt })
          }
          onBack={home}
        />
      )}
      {view.v === "muhurlendi" && (
        <SealedCard
          packet={view.packet}
          expiresAt={view.expiresAt}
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

function Home({
  people,
  onInvite,
  onWrite,
  onPaste,
  onRemove,
}: {
  people: Contact[];
  onInvite: () => void;
  onWrite: (id: string) => void;
  onPaste: (text: string) => void;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const [paste, setPaste] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [showCode, setShowCode] = useState<string | null>(null);
  return (
    <>
      <h1 className="pv-h1">{t("internet olmadan, sunucu olmadan")}</h1>
      <p className="pv-muted mb-6 max-w-[560px]">
        {t(
          "Biriyle bir kez eşleş. Sonra yazdığın her mesaj bu cihazda, her seferinde yeni bir anahtarla mühürlenir ve kısa bir bağlantıya dönüşür. Bağlantıyı SMS, QR ya da istediğin yoldan ilet; yalnızca eşleştiğin kişi açabilir. Bu sayfa hiçbir yere veri göndermez.",
        )}
      </p>

      <h2 className="m-0 mb-2 text-base font-semibold">{t("kişilerim")}</h2>
      {people.length === 0 ? (
        <p className="pv-muted mb-3 text-sm">{t("Henüz kimseyle eşleşmedin.")}</p>
      ) : (
        <ul className="m-0 mb-3 flex max-w-[560px] list-none flex-col gap-2 p-0">
          {people.map((c) => (
            <li key={c.id} className="rounded-[12px] border border-[#E2E2E2] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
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

      <h2 className="m-0 mt-8 mb-2 text-base font-semibold">{t("gelen bir bağlantın mı var?")}</h2>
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

function Invite({ onReply, onBack }: { onReply: (text: string) => void; onBack: () => void }) {
  const t = useT();
  const [name, setName] = useState(() => myName());
  const [code, setCode] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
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
            if (validName(name)) setCode(await createInvite(cleanName(name)));
          }}
        >
          <NameField value={name} onChange={setName} />
          <div className="mt-2 flex gap-2">
            <button type="submit" className="pv-btn" disabled={!validName(name)}>
              {t("davet oluştur")}
            </button>
            <button type="button" className="pv-btn-secondary" onClick={onBack}>
              {t("vazgeç")}
            </button>
          </div>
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
      <h2 className="m-0 mt-8 mb-2 text-base font-semibold">{t("2. onun yanıtını aç")}</h2>
      <p className="pv-muted m-0 mb-3 max-w-[520px] text-sm">
        {t(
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
  onDone,
  onBack,
}: {
  who: string;
  invite: string;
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
          const r = await acceptInvite(invite, cleanName(name));
          setBusy(false);
          if (r) onDone(r.contact, r.reply);
          else setError(true);
        }}
      >
        <NameField value={name} onChange={setName} />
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
  onDone,
}: {
  contact: Contact;
  reply: string;
  onDone: () => void;
}) {
  const t = useT();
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
  onSealed,
  onBack,
}: {
  id: string;
  onSealed: (packet: string, expiresAt: number) => void;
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
  return (
    <>
      <h1 className="pv-h1">{t("{x} kişisine yaz", { x: c.name })}</h1>
      <form
        className="mt-4 flex max-w-[480px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (bytes < 1 || bytes > MAX_TEXT_BYTES) return;
          setBusy(true);
          setError(false);
          try {
            const out = await sealFor(id, text.trim(), hours);
            onSealed(out.packet, out.expiresAt);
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
            <Stamp size={16} aria-hidden="true" /> {busy ? t("mühürleniyor…") : t("mühürle")}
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
  onAgain,
  onDone,
}: {
  packet: string;
  expiresAt: number;
  onAgain: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFmt();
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
    if (!needLock) void openAny(packet).then(onResult);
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
          if (await confirmLock()) onResult(await openAny(packet));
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
