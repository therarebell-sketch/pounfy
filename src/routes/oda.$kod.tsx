import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  ArrowRight,
  Copy,
  Ellipsis,
  Eye,
  Fingerprint,
  Flame,
  Lock,
  LogOut,
  Settings2,
  Share2,
  ShieldCheck,
  Stamp,
  Timer,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cleanName,
  db,
  forgetRoomPassword,
  memberId,
  rememberRoomName,
  rememberRoomPassword,
  roomName,
  roomPassword,
  setLastRoom,
  toCode,
  toneStyle,
  validName,
} from "@/lib/db";
import {
  confirmLock,
  lockReady,
  lockSkipped,
  lockSupported,
  setupLock,
  skipLock,
} from "@/lib/kilit";
import {
  forgetRoomSecrets,
  tidyPassword,
  validPassword,
  open,
  openName,
  roomSecrets,
  seal,
  sealName,
  type RoomSecrets,
} from "@/lib/sifre";
import { tNow, useT } from "@/lib/dil";
import { mailbox, openPacket } from "@/lib/muhur";
import { flushOutbox } from "@/lib/muhur-gonder";
import { SecretText, SecretToggle, setForcedSecret, useSecretMode } from "@/components/gizli";

export const Route = createFileRoute("/oda/$kod")({
  head: () => ({
    meta: [
      { title: "gizli oda — pounfy" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: RoomPage,
});

type Message = {
  id: number;
  name: string;
  body: string;
  tone: number;
  mine: boolean;
  created_at: string;
  expires_at?: string;
  muhur?: boolean; // mühürlü mesaj (internetsiz yazılıp sonradan odaya bırakılan)
  sentAt?: number;
};
type Member = { name: string; tone: number; me: boolean; rol?: Rol };
type Rol = "kurucu" | "yonetici" | "uye";
type Settings = { kilit: boolean; gizli: boolean; oda_saat: number; mesaj_sn: number };

const errorText = {
  kod_gecersiz: "Oda kodu 3–64 karakter olmalı; harf, rakam ve tire kullanılabilir.",
  parola_gecersiz: "Parola boş olamaz.",
  cok_fazla_deneme: "Bu odaya çok fazla yanlış parola denendi. Birkaç dakika sonra tekrar dene.",
  parola_yanlis: "Parola yanlış.",
  mahlas_gecersiz: "Mahlas 2–24 karakter olmalı.",
  mahlas_alinmis: "Bu mahlas odada başka biri tarafından kullanılıyor. Başka bir mahlas seç.",
  oda_silindi:
    "Oda silindi. Tüm mesajlar herkes için yok edildi. Bu kod birkaç dakika sonra yeniden kullanılabilir.",
  oda_suresi_doldu:
    "Odanın 2 günlük süresi doldu ve kapandı. Bu kod birkaç dakika sonra yeniden kullanılabilir.",
} as const;
const explain = (msg?: string) =>
  (msg && Object.entries(errorText).find(([k]) => msg.includes(k))?.[1]) ||
  "Bir sorun oldu, tekrar dene.";
const timeFmt = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

type Access = { id: string; auth: string; channel: string; sealedName: string };

const LOCK_HIDDEN_MS = 15_000; // sekme/uygulama bu kadar arka planda kalırsa kilitlenir
const LOCK_IDLE_MS = 3 * 60_000; // bu kadar dokunulmazsa kilitlenir

function RoomPage() {
  const { kod } = Route.useParams();
  const code = toCode(kod);
  const [creds, setCreds] = useState<{ password: string; name: string } | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [keys, setKeys] = useState<CryptoKey | null>(null);
  const [ready, setReady] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [linkPassword, setLinkPassword] = useState("");

  useEffect(() => {
    // Parolalı tek bağlantı: parola adresin # kısmında gelir (sunucuya gitmez); hemen adresten silinir.
    const m = /^#p=(.+)$/.exec(window.location.hash);
    if (m?.[1]) {
      try {
        setLinkPassword(decodeURIComponent(m[1]));
      } catch {
        // bozuk bağlantı: yok say
      }
      history.replaceState(null, "", window.location.pathname);
    }
    const p = roomPassword(code);
    const n = roomName(code);
    setCreds(p && n ? { password: p, name: n } : null);
    setReady(true);
  }, [code]);

  // Parola varken anahtarları türet. Kilitliyken parola boştur; erişim bilgisi (şifresiz içerik) kalır.
  useEffect(() => {
    if (!creds?.password) return;
    let gone = false;
    void (async () => {
      const sec = await roomSecrets(code, creds.password);
      const sealedName = await sealName(sec, creds.name);
      if (gone) return;
      setAccess((cur) =>
        cur && cur.id === sec.id && cur.auth === sec.auth
          ? cur
          : { id: sec.id, auth: sec.auth, channel: sec.channel, sealedName },
      );
      setKeys(sec.key);
    })();
    return () => {
      gone = true;
    };
  }, [code, creds]);

  const kicked = useCallback(
    (why?: string) => {
      forgetRoomPassword(code);
      if (creds?.password) forgetRoomSecrets(code, creds.password);
      setReason(why ?? null);
      setCreds(null);
      setAccess(null);
      setKeys(null);
    },
    [code, creds],
  );

  const lock = useCallback(async () => {
    if (!creds?.password) return;
    const pw = creds.password;
    forgetRoomPassword(code);
    forgetRoomSecrets(code, pw);
    setKeys(null);
    setCreds({ password: "", name: creds.name });
  }, [code, creds]);

  // 1. adım: parola doğru mu? (Oda açılmaz; kilit kuruluysa 2. adımda Face ID / parmak izi istenir.)
  const check = useCallback(
    async (pw: string) => {
      if (!access) return false;
      const sec = await roomSecrets(code, pw);
      if (sec.auth !== access.auth) {
        forgetRoomSecrets(code, pw);
        return false;
      }
      return true;
    },
    [code, access],
  );

  const unlock = useCallback(
    (pw: string) => {
      if (!creds) return;
      rememberRoomPassword(code, pw);
      setCreds({ password: pw, name: creds.name });
    },
    [code, creds],
  );

  // Kendiliğinden kilit: arka planda kalınca ya da uzun süre dokunulmayınca.
  const unlocked = !!keys;
  useEffect(() => {
    if (!unlocked) return;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    let idleTimer = setTimeout(() => void lock(), LOCK_IDLE_MS);
    const touch = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => void lock(), LOCK_IDLE_MS);
    };
    const vis = () => {
      clearTimeout(hiddenTimer);
      if (document.visibilityState === "hidden")
        hiddenTimer = setTimeout(() => void lock(), LOCK_HIDDEN_MS);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearTimeout(idleTimer);
      clearTimeout(hiddenTimer);
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", vis);
    };
  }, [unlocked, lock]);

  if (!ready) return null;
  if (!creds)
    return (
      <JoinForm
        code={code}
        initialName={roomName(code) ?? ""}
        initialPassword={linkPassword}
        initialError={reason}
        onJoined={(p, n) => {
          rememberRoomPassword(code, p);
          rememberRoomName(code, n);
          setReason(null);
          setCreds({ password: p, name: n });
        }}
      />
    );
  if (!access) return <p className="pv-muted pt-4">{tNow("oda açılıyor…")}</p>;
  return (
    <Room
      code={code}
      password={creds.password}
      access={access}
      keys={keys}
      name={creds.name}
      onKicked={kicked}
      onLock={() => void lock()}
      onCheck={check}
      onUnlock={unlock}
    />
  );
}

function BioStep({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p className="pv-muted m-0 text-sm">
        {t("Parola doğru. 2. adım: bu cihazda Face ID ya da parmak izinle onayla.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className="pv-btn h-[50px]"
          disabled={busy}
          autoFocus
          onClick={async () => {
            setBusy(true);
            setFailed(false);
            if (await confirmLock()) onDone();
            else setFailed(true);
            setBusy(false);
          }}
        >
          <Fingerprint size={18} aria-hidden="true" />{" "}
          {busy ? t("bekleniyor…") : t("Face ID / parmak iziyle onayla")}
        </button>
        <button className="pv-btn-secondary h-[50px]" disabled={busy} onClick={onBack}>
          {t("geri")}
        </button>
      </div>
      {failed && (
        <p role="alert" className="m-0 text-sm">
          {t("Onaylanamadı. Tekrar dene.")}
        </p>
      )}
    </div>
  );
}

function LockScreen({
  onCheck,
  onUnlock,
}: {
  onCheck: (password: string) => Promise<boolean>;
  onUnlock: (password: string) => void;
}) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step2, setStep2] = useState(false);

  return (
    <div className="mt-10 flex max-w-[420px] flex-col items-start gap-4">
      <span className="pv-icon-btn h-12 w-12 border-0 bg-[#111] text-white" aria-hidden="true">
        <Lock size={20} />
      </span>
      <h2 className="m-0 text-xl font-semibold">{t("Oda kilitli")}</h2>
      <p className="pv-muted m-0">{t("Mesajlar sen yokken gizlendi. Odadaki yerin korunuyor.")}</p>
      {step2 ? (
        <BioStep
          onDone={() => onUnlock(pw)}
          onBack={() => {
            setStep2(false);
            setPw("");
          }}
        />
      ) : (
        <form
          className="flex w-full gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pw) return;
            setBusy(true);
            setMsg(null);
            const ok = await onCheck(pw);
            setBusy(false);
            if (!ok) return setMsg("Parola yanlış.");
            if (lockReady()) setStep2(true);
            else onUnlock(pw);
          }}
        >
          <label className="sr-only" htmlFor="kilit-parola">
            {t("Parola")}
          </label>
          <input
            id="kilit-parola"
            type="password"
            autoFocus
            className="pv-input min-w-0 flex-1"
            placeholder={t("oda parolası")}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
          <button type="submit" className="pv-btn-secondary" disabled={busy || !pw}>
            {t("aç")}
          </button>
        </form>
      )}
      {msg && (
        <p role="alert" className="m-0 text-sm">
          {t(msg)}
        </p>
      )}
    </div>
  );
}

function LockRequired({ onReady }: { onReady: () => void }) {
  const t = useT();
  const [state, setState] = useState<"soru" | "kuruluyor" | "olmadi">("soru");
  return (
    <div className="mt-10 flex max-w-[440px] flex-col items-start gap-4">
      <span className="pv-icon-btn h-12 w-12 border-0 bg-[#111] text-white" aria-hidden="true">
        <Fingerprint size={20} />
      </span>
      <h2 className="m-0 text-xl font-semibold">{t("Bu odada kilit zorunlu")}</h2>
      <p className="pv-muted m-0">
        {t(
          "Oda yöneticisi, mesajlaşmak için herkesin cihazında Face ID ya da parmak izi kilidi kurmasını istiyor. Kurunca odaya parolanın ardından Face ID ya da parmak izinle girersin; uzaklaşınca oda kilitlenir.",
        )}
      </p>
      {state !== "olmadi" ? (
        <button
          className="pv-btn h-[50px]"
          disabled={state === "kuruluyor"}
          onClick={async () => {
            setState("kuruluyor");
            if (await setupLock()) onReady();
            else setState("olmadi");
          }}
        >
          <Fingerprint size={18} aria-hidden="true" />
          {state === "kuruluyor" ? t("kuruluyor…") : t("kilidi kur")}
        </button>
      ) : (
        <p role="alert" className="m-0 text-sm">
          {t(
            "Kilit kurulamadı. Bu cihaz ya da tarayıcı Face ID / parmak izi kilidini desteklemiyor olabilir; bu odada başka bir cihazdan mesajlaşabilirsin.",
          )}
        </p>
      )}
    </div>
  );
}

function RoomSettings({
  settings,
  members,
  onSave,
  onRole,
}: {
  settings: Settings;
  members: Member[];
  onSave: (next: Settings) => Promise<void>;
  onRole: (tone: number, rol: "yonetici" | "uye") => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const save = async (patch: Partial<Settings>) => {
    setBusy(true);
    await onSave({ ...settings, ...patch });
    setBusy(false);
  };
  const choice = (active: boolean) =>
    active ? "pv-btn h-9 px-3 text-sm" : "pv-btn-secondary h-9 px-3 text-sm";

  return (
    <section
      aria-label={t("Oda ayarları")}
      className="mt-5 flex flex-col gap-5 rounded-[14px] border border-[#E2E2E2] bg-[#FAFAFA] p-5"
    >
      <h2 className="m-0 text-base font-semibold">{t("Oda ayarları")}</h2>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={settings.kilit}
          disabled={busy}
          onChange={(e) => void save({ kilit: e.target.checked })}
        />
        <span>
          <span className="block font-medium">{t("Face ID / parmak izi kilidi zorunlu")}</span>
          <span className="pv-muted block">
            {t("Açıksa herkes kendi cihazında kilidi kurmadan mesajları göremez ve yazamaz.")}
          </span>
        </span>
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={settings.gizli}
          disabled={busy}
          onChange={(e) => void save({ gizli: e.target.checked })}
        />
        <span>
          <span className="block font-medium">{t("Ekstra gizli mod herkes için açık")}</span>
          <span className="pv-muted block">
            {t("Mesajlar herkesin ekranında karışık görünür; yalnızca basılı tutulan yer okunur.")}
          </span>
        </span>
      </label>

      <div className="flex flex-col gap-2 text-sm">
        <span className="font-medium">{t("Mesajlar ne zaman silinsin?")}</span>
        <div role="radiogroup" aria-label={t("Mesaj ömrü")} className="flex flex-wrap gap-2">
          {MESSAGE_LIFE.map((o) => (
            <button
              key={o.s}
              role="radio"
              aria-checked={settings.mesaj_sn === o.s}
              disabled={busy}
              className={choice(settings.mesaj_sn === o.s)}
              onClick={() => void save({ mesaj_sn: o.s })}
            >
              {t(o.label)}
            </button>
          ))}
        </div>
        <span className="pv-muted text-xs">{t("Yeni gönderilen mesajlar için geçerlidir.")}</span>
      </div>

      <div className="flex flex-col gap-2 text-sm">
        <span className="font-medium">{t("Oda ne zaman kapansın? (açıldığı andan itibaren)")}</span>
        <div role="radiogroup" aria-label={t("Oda ömrü")} className="flex flex-wrap gap-2">
          {ROOM_LIFE.map((o) => (
            <button
              key={o.h}
              role="radio"
              aria-checked={settings.oda_saat === o.h}
              disabled={busy}
              className={choice(settings.oda_saat === o.h)}
              onClick={() => void save({ oda_saat: o.h })}
            >
              {t(o.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 text-sm">
        <span className="font-medium">{t("Yetkiler")}</span>
        <span className="pv-muted text-xs">
          {t("Yöneticiler ayarları değiştirebilir, yetki verebilir ve odayı dağıtabilir.")}
        </span>
        {members
          .filter((m) => !m.me)
          .map((m) => (
            <div key={m.tone} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-4 w-4 rounded-full"
                style={toneStyle(m.tone)}
              />
              <span className="flex-1">{m.name}</span>
              {m.rol === "kurucu" ? (
                <span className="pv-muted text-xs">{t("kurucu")}</span>
              ) : (
                <button
                  className="pv-btn-secondary h-8 px-3 text-xs"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await onRole(m.tone, m.rol === "yonetici" ? "uye" : "yonetici");
                    setBusy(false);
                  }}
                >
                  {m.rol === "yonetici" ? t("yetkiyi al") : t("yönetici yap")}
                </button>
              )}
            </div>
          ))}
        {members.filter((m) => !m.me).length === 0 && (
          <span className="pv-muted text-xs">{t("Odada senden başka kimse yok.")}</span>
        )}
      </div>
    </section>
  );
}

function LockSetup() {
  const t = useT();
  const [state, setState] = useState<"gizli" | "soru" | "kuruluyor" | "tamam" | "olmadi">("gizli");
  useEffect(() => {
    if (lockReady() || lockSkipped()) return;
    void lockSupported().then((ok) => ok && setState("soru"));
  }, []);
  if (state === "gizli") return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[12px] border border-[#E2E2E2] px-4 py-3 text-sm">
      <Fingerprint size={18} className="shrink-0" aria-hidden="true" />
      <p className="m-0 min-w-[200px] flex-1">
        {state === "soru" &&
          t(
            "Bu cihazda kilit kur: odaya girerken paroladan sonra Face ID ya da parmak izi de sorulsun, uzaklaşınca oda kilitlensin.",
          )}
        {state === "kuruluyor" && t("kuruluyor…")}
        {state === "tamam" && t("Kilit kuruldu. Bir daha sorulmayacak.")}
        {state === "olmadi" && t("Bu cihaz desteklemiyor. Kilitlenince oda parolasıyla açarsın.")}
      </p>
      {state === "soru" && (
        <>
          <button
            className="pv-btn h-10"
            onClick={async () => {
              setState("kuruluyor");
              const ok = await setupLock();
              if (!ok) skipLock();
              setState(ok ? "tamam" : "olmadi");
            }}
          >
            {t("kur")}
          </button>
          <button
            className="pv-btn-secondary h-10"
            onClick={() => {
              skipLock();
              setState("gizli");
            }}
          >
            {t("geç")}
          </button>
        </>
      )}
    </div>
  );
}

function JoinForm({
  code,
  initialName,
  initialPassword,
  initialError,
  onJoined,
}: {
  code: string;
  initialName: string;
  initialPassword: string;
  initialError: string | null;
  onJoined: (password: string, name: string) => void;
}) {
  const t = useT();
  const [password, setPassword] = useState(initialPassword);
  const [name, setName] = useState(initialName);
  useEffect(() => {
    if (initialPassword) setPassword(initialPassword);
  }, [initialPassword]);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const [step2, setStep2] = useState(false);

  return (
    <section className="pt-4 max-sm:pt-0">
      <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
        <Lock size={14} aria-hidden="true" /> {t("gizli oda")}
      </p>
      <h1 className="pv-h1 break-all">{code}</h1>
      <p className="pv-muted mb-6">
        {t("Bu odaya girmek için parolayı ve mahlasını yaz. Oda yoksa bu parolayla açılır.")}
      </p>
      {step2 ? (
        <div className="max-w-[480px]">
          <BioStep
            onDone={() => onJoined(password, cleanName(name))}
            onBack={() => setStep2(false)}
          />
        </div>
      ) : (
        <form
          className="flex max-w-[480px] flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!validPassword(password) || !validName(name)) return;
            setBusy(true);
            setError(null);
            const sec = await roomSecrets(code, password);
            const { data, error: err } = await db.rpc("room_join", {
              p_code: sec.id,
              p_password: sec.auth,
              p_member: memberId(),
              p_name: await sealName(sec, cleanName(name)),
            });
            setBusy(false);
            if (err) return setError(explain(err.message));
            if (data !== true) return setError(errorText.parola_yanlis);
            // Bu cihazda kilit kuruluysa parolanın ardından 2. adım: Face ID / parmak izi.
            if (lockReady()) setStep2(true);
            else onJoined(password, cleanName(name));
          }}
        >
          <label className="sr-only" htmlFor="oda-parola">
            {t("Parola")}
          </label>
          <input
            id="oda-parola"
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="pv-input"
            placeholder={t("parola")}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(tidyPassword(e.target.value))}
          />
          {password && !validPassword(password) && (
            <p className="pv-muted text-[13px]">
              {t(
                "Bu parola sistemin ürettiği biçimde değil. Sana verilen parolayı eksiksiz yapıştır.",
              )}
            </p>
          )}
          {initialPassword && password === initialPassword && (
            <p className="pv-muted text-[13px]">{t("Parola bağlantıdan alındı.")}</p>
          )}
          <label className="sr-only" htmlFor="oda-mahlas">
            {t("Mahlas")}
          </label>
          <input
            id="oda-mahlas"
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="pv-input"
            placeholder={t("mahlas (odada görünecek adın)")}
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            className="pv-btn"
            disabled={busy || !validPassword(password) || !validName(name)}
          >
            {t("gir")} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
      )}
      {error && <p className="mt-3 text-sm">{t(error)}</p>}
    </section>
  );
}

function SharePanel({
  code,
  password,
  onClose,
}: {
  code: string;
  password: string;
  onClose: () => void;
}) {
  const t = useT();
  const base =
    typeof window === "undefined" ? `/oda/${code}` : `${window.location.origin}/oda/${code}`;
  const [withPassword, setWithPassword] = useState(false);
  const link = withPassword ? `${base}#p=${encodeURIComponent(password)}` : base;
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <section
      aria-label={t("Odayı paylaş")}
      className="mt-5 flex flex-col gap-3 rounded-[14px] border border-[#E2E2E2] bg-[#FAFAFA] p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{t("Bu bağlantıyı gönder")}</h2>
        <button
          className="pv-icon-btn h-9 w-9 border-0 bg-transparent"
          aria-label={t("Paylaşmayı kapat")}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div role="radiogroup" aria-label={t("Bağlantı türü")} className="grid grid-cols-2 gap-2">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            role="radio"
            aria-checked={withPassword === v}
            className={
              withPassword === v
                ? "pv-btn h-auto min-h-11 py-2 text-sm"
                : "pv-btn-secondary h-auto min-h-11 py-2 text-sm"
            }
            onClick={() => setWithPassword(v)}
          >
            {v ? t("parolalı tek bağlantı") : t("parolasız bağlantı")}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="baglanti">
          {t("Oda bağlantısı")}
        </label>
        <input
          id="baglanti"
          readOnly
          value={link}
          className="pv-input min-w-0 flex-[1_1_240px]"
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          className="pv-btn-secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setCopied(false);
            }
          }}
        >
          <Copy size={16} aria-hidden="true" />
          {copied ? t("kopyalandı") : t("kopyala")}
        </button>
        {canShare && (
          <button
            className="pv-btn"
            onClick={() => {
              navigator.share({ title: t("pounfy gizli oda"), url: link }).catch(() => {});
            }}
          >
            <Share2 size={16} aria-hidden="true" />
            {t("paylaş…")}
          </button>
        )}
      </div>
      <p className="pv-muted flex items-start gap-2 text-[13px]">
        <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        {withPassword
          ? t(
              "Bu bağlantıyı alan herkes odaya girer. Sadece güvendiğin bir yoldan gönder. Parola adresin # kısmında durur, sunucuya gitmez.",
            )
          : t("Parola bağlantıda yok. Parolayı başka bir yoldan, ayrıca ilet.")}
      </p>
    </section>
  );
}

const MESSAGE_LIFE = [
  { s: 30, label: "30 sn" },
  { s: 300, label: "5 dk" },
  { s: 3600, label: "1 saat" },
  { s: 86400, label: "24 saat" },
] as const;
const ROOM_LIFE = [
  { h: 6, label: "6 saat" },
  { h: 12, label: "12 saat" },
  { h: 24, label: "1 gün" },
  { h: 48, label: "2 gün" },
  { h: 72, label: "3 gün" },
] as const;

function left(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return tNow("{n} sn", { n: s });
  if (s < 3600) return tNow("{n} dk", { n: Math.round(s / 60) });
  if (s < 86400) return tNow("{n} sa", { n: Math.round(s / 3600) });
  return tNow("{n} gün", { n: Math.round(s / 86400) });
}

function Room({
  code,
  password,
  access,
  keys,
  name,
  onKicked,
  onLock,
  onCheck,
  onUnlock,
}: {
  code: string;
  password: string;
  access: Access;
  keys: CryptoKey | null;
  name: string;
  onKicked: (why?: string) => void;
  onLock: () => void;
  onCheck: (password: string) => Promise<boolean>;
  onUnlock: (password: string) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const me = useRef(memberId());
  const lastId = useRef(0);
  const skew = useRef(0); // sunucu saati - cihaz saati
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [drops, setDrops] = useState<Message[]>([]);
  const lastDrop = useRef(0);
  const dropIds = useRef(new Set<string>());
  const messageLife = useRef(86_400);
  messageLife.current = settings?.mesaj_sn ?? 86_400;
  const [rol, setRol] = useState<Rol>("uye");
  const [showSettings, setShowSettings] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !menuBox.current?.contains(e.target as Node)
      )
        setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);
  const [lockOk, setLockOk] = useState(() => lockReady());
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const [panic, setPanic] = useState(false);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const live = useRef(false); // anlık kanal açık mı
  const channel = useRef<RealtimeChannel | null>(null);
  const lastTyping = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const secretOn = useSecretMode();
  const admin = rol === "kurucu" || rol === "yonetici";
  // Yönetici odada ekstra gizli modu açtıysa herkeste zorunlu olur.
  useEffect(() => {
    setForcedSecret(!!settings?.gizli);
    return () => setForcedSecret(false);
  }, [settings?.gizli]);
  const lockNeeded = !!settings?.kilit && !lockOk;

  // Kilitlenince ekrandaki her şey silinir; açılınca baştan çekilir.
  useEffect(() => {
    if (keys) return;
    lastId.current = 0;
    setMessages([]);
    setTyping({});
    setShare(false);
    setPanic(false);
    setText("");
  }, [keys]);

  const kick = useCallback(
    (msg?: string) => {
      const hit = msg && Object.keys(errorText).find((k) => msg.includes(k));
      if (hit === "oda_silindi" || hit === "oda_suresi_doldu") {
        forgetRoomSecrets(code, password);
        onKicked(errorText[hit]);
        return true;
      }
      return false;
    },
    [code, password, onKicked],
  );

  const join = useCallback(async () => {
    const res = await db.rpc("room_join", {
      p_code: access.id,
      p_password: access.auth,
      p_member: me.current,
      p_name: access.sealedName,
    });
    if (res.error?.message.includes("mahlas_alinmis")) onKicked(errorText.mahlas_alinmis);
    else kick(res.error?.message);
    return res;
  }, [access, onKicked, kick]);

  const poll = useCallback(async () => {
    const { data, error } = await db.rpc("room_poll", {
      p_code: access.id,
      p_password: access.auth,
      p_member: me.current,
      p_after: keys ? lastId.current : 9_007_199_254_740_991,
    });
    if (error) {
      if (!kick(error.message)) setNotice("Bağlantı koptu, yeniden deneniyor…");
      return;
    }
    if (data?.error === "odada_degilsin") {
      await join();
      return;
    }
    if (data?.error) {
      onKicked();
      return;
    }
    setNotice(null);
    if (data.now) skew.current = new Date(data.now).getTime() - Date.now();
    if (data.ends_at) setEndsAt(new Date(data.ends_at).getTime());
    if (data.ayarlar) setSettings(data.ayarlar as Settings);
    if (data.rol) setRol(data.rol as Rol);
    if (!keys) {
      // Kilitliyken yalnızca odada kalınır; hiçbir şey çözülmez.
      setMembers((data.members as Member[]).map((m) => ({ ...m, name: "•••" })));
      return;
    }
    const key = keys;
    const raw = (data.messages as Message[]).filter((m) => m.id > lastId.current);
    const fresh = await Promise.all(
      raw.map(async (m) => ({
        ...m,
        name: await openName(keys, m.name),
        body: (await open(key, m.body)) ?? tNow("🔒 çözülemeyen mesaj"),
      })),
    );
    const newest = fresh.at(-1);
    if (newest) lastId.current = Math.max(lastId.current, newest.id);
    const alive = new Set<number>((data.live_ids as number[] | undefined) ?? []);
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const merged = [...prev, ...fresh.filter((m) => !seen.has(m.id))];
      return data.live_ids ? merged.filter((m) => alive.has(m.id)) : merged;
    });
    setMembers(
      await Promise.all(
        (data.members as Member[]).map(async (m) => ({ ...m, name: await openName(keys, m.name) })),
      ),
    );
  }, [access, keys, join, onKicked, kick]);

  // Anlık kanal: yeni mesaj dürtmesi ve "yazıyor" bildirimi. Kanal adı kod+paroladan türetilir.
  useEffect(() => {
    let gone = false;
    void (async () => {
      const id = access.channel;
      if (gone) return;
      const key = keys;
      const ch = db.channel(`pervay-${id}`, { config: { broadcast: { self: false } } });
      ch.on("broadcast", { event: "yeni" }, () => void poll());
      ch.on("broadcast", { event: "yaziyor" }, async ({ payload }) => {
        const who = key && typeof payload?.n === "string" ? await open(key, payload.n) : null;
        if (who) setTyping((t) => ({ ...t, [who]: Date.now() }));
      });
      ch.subscribe((status) => {
        live.current = status === "SUBSCRIBED";
      });
      channel.current = ch;
    })();
    return () => {
      gone = true;
      live.current = false;
      if (channel.current) void db.removeChannel(channel.current);
      channel.current = null;
    };
  }, [access, keys, poll]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await poll();
      if (alive) timer = setTimeout(loop, live.current ? 5000 : 2000);
    };
    join().then(loop);
    const leave = () => {
      void db.rpc("room_leave", {
        p_code: access.id,
        p_password: access.auth,
        p_member: me.current,
      });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
    };
  }, [access, join, poll]);

  // Mühürlü mesajlar: odanın kutusuna bırakılan paketleri al ve bu cihazda aç.
  // Ayrıca bu cihazda bekleyen mühürlü paketler varsa onları da gönder.
  useEffect(() => {
    if (!keys || !password) return;
    let gone = false;
    const tick = async () => {
      const s = await roomSecrets(code, password);
      const { data, error } = await db.rpc("room_drops_get", {
        p_code: access.id,
        p_password: access.auth,
        p_member: me.current,
        p_kutu: await mailbox(s),
        p_after: lastDrop.current,
      });
      if (gone || error || !data || data.error) return;
      const fresh: Message[] = [];
      for (const d of data.drops as { id: number; paket: string; created_at: string }[]) {
        lastDrop.current = Math.max(lastDrop.current, d.id);
        const o = await openPacket(s, d.paket);
        if (!o || dropIds.current.has(o.id)) continue;
        dropIds.current.add(o.id);
        const roomEnd = new Date(d.created_at).getTime() + messageLife.current * 1000;
        fresh.push({
          id: -d.id,
          name: o.name,
          body: o.text,
          tone: -1,
          mine: false,
          created_at: d.created_at,
          expires_at: new Date(Math.min(o.expiresAt, roomEnd)).toISOString(),
          muhur: true,
          sentAt: o.sentAt,
        });
      }
      if (!gone && fresh.length) setDrops((p) => [...p, ...fresh]);
      void flushOutbox();
    };
    void tick();
    const iv = setInterval(() => void tick(), 8000);
    return () => {
      gone = true;
      clearInterval(iv);
    };
  }, [keys, password, code, access]);

  // Süreli mesajlar ve "yazıyor" için saniyelik saat
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew.current), 1000);
    return () => clearInterval(t);
  }, []);

  const shown = [...messages, ...drops]
    .filter((m) => !m.expires_at || new Date(m.expires_at).getTime() > now)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const typers = Object.entries(typing)
    .filter(([n, at]) => n !== name && now - skew.current - at < 4000)
    .map(([n]) => n);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [shown.length]);

  const sendTyping = async () => {
    const t = Date.now();
    if (!channel.current || !live.current || t - lastTyping.current < 2500) return;
    if (!keys) return;
    lastTyping.current = t;
    const key = keys;
    void channel.current.send({
      type: "broadcast",
      event: "yaziyor",
      payload: { n: await seal(key, name) },
    });
  };

  const leaveRoom = async () => {
    await db.rpc("room_leave", {
      p_code: access.id,
      p_password: access.auth,
      p_member: me.current,
    });
    forgetRoomPassword(code);
    forgetRoomSecrets(code, password);
    navigate({ to: "/" });
  };

  const destroy = async () => {
    const { data, error } = await db.rpc("room_destroy", {
      p_code: access.id,
      p_password: access.auth,
      p_member: me.current,
    });
    if (error || data !== "ok") return setNotice("Oda silinemedi, tekrar dene.");
    void channel.current?.send({ type: "broadcast", event: "yeni", payload: {} });
    forgetRoomSecrets(code, password);
    onKicked(errorText.oda_silindi);
  };

  return (
    <section className="-mt-6 max-sm:-mt-8">
      <div className="sticky top-0 z-10 -mx-6 border-b border-[#EDEDED] bg-white px-6 py-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="pv-muted m-0 flex items-center gap-1.5 text-xs">
              <Lock size={12} aria-hidden="true" /> {t("gizli oda")}
            </p>
            <h1
              className="truncate text-[22px] leading-tight font-semibold tracking-tight"
              title={code}
            >
              {code}
            </h1>
          </div>
          <div className="relative shrink-0" ref={menuBox}>
            <button
              className={
                menu
                  ? "pv-icon-btn h-11 w-11 border-[#111] bg-[#111] text-white"
                  : "pv-icon-btn h-11 w-11"
              }
              aria-label={t("Diğer işlemler")}
              title={t("Diğer işlemler")}
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
            >
              <Ellipsis size={18} aria-hidden="true" />
            </button>
            {menu && (
              <div
                role="menu"
                aria-label={t("Diğer işlemler")}
                className="absolute top-[52px] right-0 z-20 w-[250px] rounded-[12px] border border-[#D6D6D6] bg-white py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
              >
                {keys && admin && (
                  <>
                    <p className="pv-muted m-0 px-3.5 pt-1 pb-0.5 text-[11px] font-medium">
                      {t("kurucu ve yöneticiler")}
                    </p>
                    <button
                      role="menuitem"
                      className="pv-menu-item"
                      onClick={() => {
                        setMenu(false);
                        setShowSettings((v) => !v);
                      }}
                    >
                      <Settings2 size={18} aria-hidden="true" />
                      <span>
                        {t("Oda ayarları")}
                        <span className="pv-muted block text-xs font-normal">
                          {t("kilit, gizli mod, süreler, yetkiler")}
                        </span>
                      </span>
                    </button>
                    <button
                      role="menuitem"
                      className="pv-menu-item"
                      onClick={() => {
                        setMenu(false);
                        setPanic(true);
                      }}
                    >
                      <Flame size={18} aria-hidden="true" />
                      <span>
                        {t("Odayı herkes için sil")}
                        <span className="pv-muted block text-xs font-normal">
                          {t("geri alınamaz")}
                        </span>
                      </span>
                    </button>
                    <div className="my-1.5 h-px bg-[#EDEDED]" />
                  </>
                )}
                <button
                  role="menuitem"
                  className="pv-menu-item"
                  onClick={() => {
                    setMenu(false);
                    leaveRoom();
                  }}
                >
                  <LogOut size={18} aria-hidden="true" />
                  {t("Odadan çık")}
                </button>
              </div>
            )}
          </div>
        </div>
        <p className="pv-muted mt-1.5 mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck size={13} aria-hidden="true" /> {t("uçtan uca şifreli")}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users size={13} aria-hidden="true" /> {t("{n} kişi", { n: members.length })}
          </span>
          {(endsAt || settings) && (
            <span className="inline-flex items-center gap-1">
              <Timer size={13} aria-hidden="true" />
              {endsAt && t("{x} sonra kapanır", { x: left(endsAt - now) })}
              {endsAt && settings && " · "}
              {settings &&
                t("mesajlar {x} sonra silinir", {
                  x: t(MESSAGE_LIFE.find((o) => o.s === settings.mesaj_sn)?.label ?? ""),
                })}
            </span>
          )}
        </p>
        <div className="grid grid-cols-4 gap-2">
          <button
            disabled={!keys}
            className="pv-tool"
            aria-expanded={share}
            onClick={() => setShare((v) => !v)}
          >
            <Share2 size={18} aria-hidden="true" />
            <span>{t("paylaş")}</span>
          </button>
          <Link to="/m" className="pv-tool" onClick={() => setLastRoom(code)}>
            <Stamp size={18} aria-hidden="true" />
            <span>{t("mühürlü")}</span>
          </Link>
          {keys ? (
            <SecretToggle labeled locked={!!settings?.gizli} />
          ) : (
            <button disabled className="pv-tool">
              <Eye size={18} aria-hidden="true" />
              <span>{t("gizli mod")}</span>
            </button>
          )}
          <button disabled={!keys} className="pv-tool" onClick={onLock}>
            <Lock size={18} aria-hidden="true" />
            <span>{t("kilitle")}</span>
          </button>
        </div>
        {panic && (
          <div
            role="alertdialog"
            aria-label={t("Odayı sil")}
            className="mt-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-[#111] px-4 py-3 text-white"
          >
            <p className="m-0 flex-1 text-sm">
              {t("Oda ve tüm mesajlar herkes için şimdi silinsin mi? Geri alınamaz.")}
            </p>
            <button
              className="pv-btn h-10 border border-white bg-white text-[#111]"
              onClick={destroy}
            >
              {t("sil")}
            </button>
            <button
              className="pv-btn h-10 border border-white/40 bg-transparent"
              onClick={() => setPanic(false)}
            >
              {t("vazgeç")}
            </button>
          </div>
        )}
      </div>

      {keys && share && (
        <SharePanel code={code} password={password} onClose={() => setShare(false)} />
      )}
      {keys && admin && showSettings && settings && (
        <RoomSettings
          settings={settings}
          members={members}
          onSave={async (next) => {
            const { data, error } = await db.rpc("room_settings", {
              p_code: access.id,
              p_password: access.auth,
              p_member: me.current,
              p_kilit: next.kilit,
              p_gizli: next.gizli,
              p_oda_saat: next.oda_saat,
              p_mesaj_sn: next.mesaj_sn,
            });
            if (error || data !== "ok") return setNotice("Ayar kaydedilemedi.");
            setSettings(next);
            if (next.kilit && !lockReady()) setLockOk(false);
          }}
          onRole={async (tone, r) => {
            const { data, error } = await db.rpc("room_role", {
              p_code: access.id,
              p_password: access.auth,
              p_member: me.current,
              p_tone: tone,
              p_rol: r,
            });
            if (error || data !== "ok") return setNotice("Yetki değiştirilemedi.");
            await poll();
          }}
        />
      )}
      {keys && !settings?.kilit && <LockSetup />}

      {!keys ? (
        <LockScreen onCheck={onCheck} onUnlock={onUnlock} />
      ) : lockNeeded ? (
        <LockRequired onReady={() => setLockOk(true)} />
      ) : (
        <>
          <div
            className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2"
            aria-label={t("Odadakiler")}
          >
            <span className="pv-muted mr-1 text-xs">{t("odadakiler")}</span>
            {members.map((m) => (
              <span
                key={`${m.tone}-${m.name}`}
                className="inline-flex items-center gap-1.5 text-sm"
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-[18px] w-[18px] rounded-full ${m.me ? "outline-2 outline-offset-2 outline-[#111]" : ""}`}
                  style={toneStyle(m.tone)}
                />
                {m.name}
                {m.me && <span className="pv-muted">{t("(sen)")}</span>}
                {m.rol && m.rol !== "uye" && (
                  <span className="rounded-full border border-[#E2E2E2] px-1.5 text-[11px]">
                    {m.rol === "kurucu" ? t("kurucu") : t("yönetici")}
                  </span>
                )}
              </span>
            ))}
          </div>

          <div className="mt-5 flex flex-col gap-1.5 border-t border-[#EDEDED] pt-5">
            {shown.length === 0 && (
              <p className="pv-muted py-2">
                {t(
                  "Henüz mesaj yok. Bağlantıyı paylaş, parolayı ayrıca ilet. Mesajlar en geç 1 gün sonra silinir.",
                )}
              </p>
            )}
            {shown.map((m, i) => {
              const prev = shown[i - 1];
              const first = !prev || m.muhur || prev.tone !== m.tone || prev.mine !== m.mine;
              const exp = m.expires_at ? new Date(m.expires_at).getTime() : null;
              const short = exp !== null && exp - new Date(m.created_at).getTime() < 86_000_000;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.mine ? "items-end" : "items-start"} ${first ? "mt-2" : ""}`}
                >
                  {first && (
                    <span className="pv-muted mb-1 inline-flex items-center gap-1 text-xs">
                      {m.muhur && <Stamp size={11} aria-hidden="true" />}
                      {m.mine ? t("{x} (sen)", { x: m.name }) : m.name} ·{" "}
                      {m.muhur && m.sentAt
                        ? t("mühürlü · yazıldı {x}", {
                            x: timeFmt(new Date(m.sentAt).toISOString()),
                          })
                        : timeFmt(m.created_at)}
                    </span>
                  )}
                  <p
                    className={`m-0 max-w-[78%] whitespace-pre-wrap break-words px-3.5 py-2.5 ${m.mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"} ${m.muhur ? "border-[1.5px] border-dashed border-[#111]" : ""}`}
                    style={
                      m.muhur ? { backgroundColor: "#ffffff", color: "#111111" } : toneStyle(m.tone)
                    }
                  >
                    <SecretText text={m.body} seed={String(m.id)} />
                  </p>
                  {short && exp && (
                    <span className="pv-muted mt-0.5 inline-flex items-center gap-1 text-[11px]">
                      <Timer size={11} aria-hidden="true" /> {left(exp - now)}
                    </span>
                  )}
                </div>
              );
            })}
            <div ref={bottom} className="scroll-mb-24" />
          </div>

          <div className="sticky bottom-0 z-10 -mx-6 mt-4 border-t border-[#EDEDED] bg-white px-6 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
            <p className="pv-muted m-0 h-5 text-xs" aria-live="polite">
              {typers.length > 0 && t("{x} yazıyor…", { x: typers.join(", ") })}
            </p>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const body = text.trim();
                if (!body) return;
                setSending(true);
                if (!keys) return;
                const key = keys;
                const { data, error } = await db.rpc("room_send", {
                  p_code: access.id,
                  p_password: access.auth,
                  p_member: me.current,
                  p_body: await seal(key, body),
                });
                setSending(false);
                if (error || data !== "ok") {
                  if (kick(error?.message)) return;
                  if (data === "odada_degilsin") await join();
                  return setNotice("Mesaj gönderilemedi, tekrar dene.");
                }
                setText("");
                void channel.current?.send({ type: "broadcast", event: "yeni", payload: {} });
                await poll();
              }}
            >
              <label className="sr-only" htmlFor="mesaj">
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
                onChange={(e) => {
                  setText(e.target.value);
                  void sendTyping();
                }}
              />
              <button
                type="submit"
                className="pv-icon-btn border-0 bg-[#111] text-white"
                aria-label={t("Gönder")}
                disabled={sending || !text.trim()}
              >
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </form>
          </div>
        </>
      )}
      {notice && <p className="mt-3 text-sm">{t(notice)}</p>}
    </section>
  );
}
