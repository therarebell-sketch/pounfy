// Dil (tr/en) ve tema (açık/koyu) tercihi. Tercih yalnızca bu cihazda, tarayıcıda saklanır.
import { useCallback, useSyncExternalStore } from "react";
import { EN } from "./en";

export type Lang = "tr" | "en";
export type Theme = "light" | "dark";

const LANG_KEY = "pervay-dil";
const THEME_KEY = "pervay-tema";
const listeners = new Set<() => void>();

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // gizli sekmede saklanamayabilir; bu oturum için yine de geçerli
  }
}

let lang: Lang = "tr";
let theme: Theme = "light";
if (typeof window !== "undefined") {
  const l = read(LANG_KEY);
  lang =
    l === "en" || l === "tr" ? l : navigator.language?.toLowerCase().startsWith("tr") ? "tr" : "en";
  theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
}

const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function setLang(next: Lang) {
  lang = next;
  write(LANG_KEY, next);
  document.documentElement.lang = next;
  emit();
}

export function setTheme(next: Theme) {
  theme = next;
  write(THEME_KEY, next);
  document.documentElement.classList.toggle("dark", next === "dark");
  emit();
}

/** Ekrana çizilmeden önce çalışır: kayıtlı tema/dil yoksa cihazın ayarına uyar. */
export const prefsScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark");var l=localStorage.getItem("${LANG_KEY}");if(l==="en"||(!l&&!/^tr/i.test(navigator.language)))document.documentElement.lang="en";}catch(e){}})();`;

function format(text: string, vars?: Record<string, string | number>) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}

/** Şu anki dile çevirir (React dışı kullanım için; değişince kendiliğinden güncellenmez). */
export function tNow(text: string, vars?: Record<string, string | number>) {
  return format(lang === "en" ? (EN[text] ?? text) : text, vars);
}

export function useLang(): Lang {
  return useSyncExternalStore(
    subscribe,
    () => lang,
    () => "tr",
  );
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => theme,
    () => "light",
  );
}

/** Bileşen içinde metin çevirisi; dil değişince bileşen yeniden çizilir. */
export function useT() {
  const l = useLang();
  return useCallback(
    (text: string, vars?: Record<string, string | number>) =>
      format(l === "en" ? (EN[text] ?? text) : text, vars),
    [l],
  );
}
