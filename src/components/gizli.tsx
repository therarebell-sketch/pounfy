// Ekstra gizli mod: mesajlar ekranda rastgele rakamlar olarak durur; yalnızca parmağın (ya da
// basılı farenin) altındaki kelimeler o an okunur. Ekran görüntüsü kısayolunun ilk tuşlarına
// basılınca, sekme değişince ya da pencere odağı kaybolunca her şey anında yeniden karışır.
import { Eye, EyeOff } from "lucide-react";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useT } from "@/lib/dil";

const KEY = "pervay-gizli-mod";
const listeners = new Set<() => void>();
let secret = false;
if (typeof window !== "undefined") {
  try {
    secret = localStorage.getItem(KEY) === "1";
  } catch {
    secret = false;
  }
}

export function setSecretMode(on: boolean) {
  secret = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // önemli değil
  }
  listeners.forEach((f) => f());
}

// Bir oda yöneticisi gizli modu herkes için açtıysa (kaydedilmez, yalnızca o odadayken geçerli).
let forced = false;
export function setForcedSecret(on: boolean) {
  if (forced === on) return;
  forced = on;
  listeners.forEach((f) => f());
}

export function useSecretMode() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => secret || forced,
    () => false,
  );
}

// Ekran görüntüsü ihtimali olan anlarda true: Cmd/Win/Ctrl+Shift basılıyken, Print Screen,
// pencere odağını kaybettiğinde ya da sekme gizlendiğinde. Tüm sayfa için tek dinleyici.
let guard = false;
const guardListeners = new Set<() => void>();
let detach: (() => void) | null = null;

function setGuard(v: boolean) {
  if (guard === v) return;
  guard = v;
  guardListeners.forEach((f) => f());
}

function attachGuard() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const on = () => {
    clearTimeout(timer);
    setGuard(true);
  };
  const offSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => setGuard(false), 400);
  };
  const down = (e: KeyboardEvent) => {
    if (
      e.key === "Meta" ||
      e.key === "OS" ||
      e.key === "PrintScreen" ||
      (e.shiftKey && (e.metaKey || e.ctrlKey))
    )
      on();
  };
  const up = (e: KeyboardEvent) => {
    if (!e.metaKey && !(e.shiftKey && e.ctrlKey)) offSoon();
  };
  const vis = () => (document.visibilityState === "hidden" ? on() : offSoon());
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
  window.addEventListener("blur", on);
  window.addEventListener("focus", offSoon);
  document.addEventListener("visibilitychange", vis);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("blur", on);
    window.removeEventListener("focus", offSoon);
    document.removeEventListener("visibilitychange", vis);
  };
}

export function useScreenGuard() {
  return useSyncExternalStore(
    (f) => {
      guardListeners.add(f);
      detach ??= attachGuard();
      return () => {
        guardListeners.delete(f);
        if (guardListeners.size === 0) {
          detach?.();
          detach = null;
        }
      };
    },
    () => guard,
    () => false,
  );
}

export function SecretToggle({
  className = "",
  locked = false,
  labeled = false,
}: {
  className?: string;
  locked?: boolean;
  /** Simgenin altında adı da yazsın (oda araç çubuğu). */
  labeled?: boolean;
}) {
  const t = useT();
  const on = useSecretMode();
  return (
    <button
      disabled={locked}
      className={
        labeled
          ? `pv-tool ${className}`
          : on
            ? `pv-icon-btn h-10 w-10 border-[#111] bg-[#111] text-white ${className}`
            : `pv-icon-btn h-10 w-10 ${className}`
      }
      aria-pressed={on}
      aria-label={
        locked
          ? t("Ekstra gizli mod oda yöneticisi tarafından açıldı")
          : on
            ? t("Ekstra gizli modu kapat")
            : t("Ekstra gizli modu aç")
      }
      title={
        locked
          ? t("Ekstra gizli mod oda yöneticisi tarafından açıldı")
          : on
            ? t("Ekstra gizli modu kapat")
            : t("Ekstra gizli modu aç")
      }
      onClick={() => setSecretMode(!on)}
    >
      {on ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      {labeled && <span>{t("gizli mod")}</span>}
    </button>
  );
}

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const MASK = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789#$%&*+=?@!/";

/** Kelimeyi harf, rakam ve işaretlerden oluşan, mesaja göre sabit rastgele bir diziye çevirir.
 *  Uzunluğu da rastgeledir (3–9), böylece kelimelerin gerçek uzunluğu da ekrandan anlaşılmaz. */
function scramble(word: string, rnd: () => number) {
  if (/^\s+$/.test(word)) return " ";
  const len = 3 + Math.floor(rnd() * 7);
  return Array.from({ length: len }, () => MASK[Math.floor(rnd() * MASK.length)]).join("");
}

/** Gizli moddaysa (ya da ekran görüntüsü ihtimali varsa) karışık gösterilen mesaj metni. */
export function SecretText({ text, seed }: { text: string; seed: string }) {
  const on = useSecretMode();
  const guard = useScreenGuard();
  const [active, setActive] = useState<number | null>(null);
  const words = useMemo(() => text.split(/(\s+)/), [text]);
  const masked = useMemo(() => {
    const rnd = seeded(seed);
    return words.map((w) => scramble(w, rnd));
  }, [words, seed]);

  const pick = useCallback((e: React.PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const i = el?.dataset["i"];
    setActive(i === undefined ? null : Number(i));
  }, []);

  if (!on && !guard) return <>{text}</>;
  return (
    <span
      className="select-none [-webkit-touch-callout:none]"
      onPointerDown={(e) => {
        if (guard) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => {
        if (active !== null) pick(e);
      }}
      onPointerUp={() => setActive(null)}
      onPointerCancel={() => setActive(null)}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={on ? undefined : text}
    >
      {words.map((w, i) => {
        // Parmağın altındaki kelime ve iki yanındaki kelime açılır.
        const near = !guard && active !== null && Math.abs(i - active) <= 2;
        return (
          <span key={i} data-i={i} className={near ? "" : "font-mono tracking-tight"}>
            {near ? w : masked[i]}
          </span>
        );
      })}
    </span>
  );
}

/** Gizli modda fotoğraf ve videoları basılı tutulana kadar bulanık gösterir. */
export function SecretMedia({ children }: { children: React.ReactNode }) {
  const on = useSecretMode();
  const guard = useScreenGuard();
  const [hold, setHold] = useState(false);
  if (!on && !guard) return <>{children}</>;
  return (
    <div
      className="relative select-none [-webkit-touch-callout:none]"
      onPointerDown={() => !guard && setHold(true)}
      onPointerUp={() => setHold(false)}
      onPointerCancel={() => setHold(false)}
      onPointerLeave={() => setHold(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className={hold && !guard ? "" : "pointer-events-none blur-2xl"}>{children}</div>
    </div>
  );
}
