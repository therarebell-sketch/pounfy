// Sunucusuz paketin giriş noktası: yönlendirici, veritabanı ve ağ çağrısı yok.
import { ArrowLeft, ArrowRight, Moon, Radio, Stamp, Sun } from "lucide-react";
import { StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Logo } from "@/components/logo";
import { MuhurSayfa } from "@/components/muhur-sayfa";
import { YakinSayfa } from "@/components/yakin-sayfa";
import { fromFile } from "@/lib/adres";
import { setLang, setTheme, useLang, useT, useTheme } from "@/lib/dil";
import "./stil.css";

const page = document.body.dataset.sayfa ?? "ana";
const root = document.body.dataset.kok ?? "./";

// Tema ve dil tercihi yalnızca bu cihazda durur.
try {
  const theme = localStorage.getItem("pervay-tema");
  if (theme === "dark" || (!theme && matchMedia("(prefers-color-scheme: dark)").matches))
    document.documentElement.classList.add("dark");
  const lang = localStorage.getItem("pervay-dil");
  if (lang === "en" || (!lang && !/^tr/i.test(navigator.language)))
    document.documentElement.lang = "en";
} catch {
  // depolama kapalı
}

function Prefs() {
  const t = useT();
  const lang = useLang();
  const theme = useTheme();
  return (
    <div className="absolute top-1/2 right-6 flex -translate-y-1/2 gap-1">
      <button
        className="pv-icon-btn h-9 w-9 border-0 bg-transparent"
        aria-label={theme === "dark" ? t("Açık tema") : t("Koyu tema")}
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      >
        {theme === "dark" ? (
          <Sun size={17} aria-hidden="true" />
        ) : (
          <Moon size={17} aria-hidden="true" />
        )}
      </button>
      <button
        className="pv-icon-btn h-9 w-9 border-0 bg-transparent text-xs font-semibold"
        aria-label={lang === "en" ? t("Türkçe'ye geç") : t("İngilizce'ye geç")}
        onClick={() => setLang(lang === "en" ? "tr" : "en")}
      >
        {lang === "en" ? "TR" : "EN"}
      </button>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const t = useT();
  useEffect(() => {
    // İnternetsiz açılabilsin diye dosyaları cihazda sakla (yalnızca http/https üzerinden).
    if (import.meta.env.DEV || fromFile() || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(new URL(`${root}sw.js`, window.location.href)).catch(() => {});
  }, []);
  const logo = <Logo label="pounfy" className="pv-logo h-7 w-7" />;
  return (
    <>
      <header className="border-b border-[#EDEDED]">
        <div className="relative mx-auto flex max-w-[720px] items-center justify-center px-6 py-3.5">
          {fromFile() ? (
            logo
          ) : (
            <a
              href={root}
              className="flex items-center no-underline"
              aria-label={t("pounfy ana sayfa")}
            >
              {logo}
            </a>
          )}
          <Prefs />
        </div>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pt-10 pb-12">{children}</main>
      <footer className="pv-muted mx-auto max-w-[720px] px-6 pb-10 text-[13px]">
        {t("sunucu yok · hesap yok · bu sayfa hiçbir yere veri göndermez")}
        <br />
        {t("açık kaynak (AGPL) · bağımsız güvenlik denetiminden geçmedi")}
      </footer>
    </>
  );
}

function Back() {
  const t = useT();
  if (fromFile()) return null;
  return (
    <a href={root} className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
      <ArrowLeft size={15} aria-hidden="true" /> {t("araçlar")}
    </a>
  );
}

function Card({
  href,
  icon,
  title,
  text,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <a
      href={href}
      className="flex items-center gap-3 rounded-[14px] border border-[#E2E2E2] px-5 py-4 no-underline hover:bg-[#FAFAFA]"
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1">
        <span className="block font-medium">{title}</span>
        <span className="pv-muted block text-sm">{text}</span>
      </span>
      <ArrowRight size={16} aria-hidden="true" />
    </a>
  );
}

function Home() {
  const t = useT();
  return (
    <section className="pt-4 max-sm:pt-0">
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        {t("İnternet yokken de konuş")}
      </h1>
      <p className="pv-muted mb-8 max-w-[560px] text-lg">
        {t(
          "İki küçük araç. Sunucu yok, hesap yok, kurulum yok. Sayfa bir kez açıldıktan sonra internetsiz çalışır ve hiçbir yere veri göndermez.",
        )}
      </p>
      <div className="flex max-w-[520px] flex-col gap-3">
        <Card
          href={`${root}yakin/`}
          icon={<Radio size={20} aria-hidden="true" />}
          title={t("Yakın")}
          text={t("Yan yanaysanız QR okutun; mesaj, dosya ve ses doğrudan cihazdan cihaza gitsin.")}
        />
        <Card
          href={`${root}muhur/`}
          icon={<Stamp size={20} aria-hidden="true" />}
          title={t("Mühür")}
          text={t(
            "Bir kez eşleş; şifreli mesajı SMS, QR ya da istediğin yoldan ilet. Sunucu gerekmez.",
          )}
        />
      </div>
      <p className="pv-muted mt-10 max-w-[560px] text-sm">
        {t(
          "Bu araçlar bir hizmet değildir: kimsenin mesajını taşımaz ya da saklamaz. Şifreleme cihazında yapılır; iletimi sen seçersin.",
        )}
      </p>
    </section>
  );
}

createRoot(document.getElementById("kok")!).render(
  <StrictMode>
    <Shell>
      {page === "yakin" ? (
        <YakinSayfa back={<Back />} />
      ) : page === "muhur" ? (
        <MuhurSayfa back={<Back />} />
      ) : (
        <Home />
      )}
    </Shell>
  </StrictMode>,
);
