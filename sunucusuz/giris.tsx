// Sunucusuz paketin giriş noktası: yönlendirici, veritabanı ve ağ çağrısı yok.
import { ArrowLeft, ArrowRight, Moon, Radio, Server, Stamp, Sun, Users } from "lucide-react";
import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Logo } from "@/components/logo";
import { MuhurSayfa, type RelayApi } from "@/components/muhur-sayfa";
import type { OdaAktariciSayfa as OdaAktariciT } from "@/components/oda-aktarici-sayfa";
import { NasilSayfa } from "@/components/nasil-sayfa";
import { OdaSayfa } from "@/components/oda-sayfa";
import { YakinSayfa } from "@/components/yakin-sayfa";
import { fromFile } from "@/lib/adres";
import { setLang, setTheme, useLang, useT, useTheme } from "@/lib/dil";
import "./stil.css";

/** Derleme sırasında belirlenir (sunucusuz/vite.config.ts): bu derlemede aktarıcı kodu var mı? */
declare const __AKTARICI__: boolean;
/** Derleme sırasında belirlenir: Supabase odası yalnızca klasör sürümünde vardır (tek dosyada yok). */
declare const __SUPABASE__: boolean;

const page = document.body.dataset.sayfa ?? "ana";
const root = document.body.dataset.kok ?? "./";
// Aktarıcılı sayfa mı? Yalnızca o sayfanın içerik güvenlik politikası ağ erişimine izin verir.
const withRelay = __AKTARICI__ && document.body.dataset.aktarici === "1";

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
        {page === "oda-supabase"
          ? t("hesap yok · bu sayfa yalnızca girdiğin Supabase adresine bağlanır")
          : withRelay && page === "oda-aktarici"
            ? t(
                "hesap yok · bu sayfa yalnızca seçtiğin aktarıcıya, yalnızca şifreli paket gönderir",
              )
            : withRelay
              ? t(
                  "hesap yok · bu sayfa yalnızca seçtiğin aktarıcıya, yalnızca mühürlü paket gönderir",
                )
              : page === "oda"
                ? t("hesap yok · sunucuyu sen seçersin · pounfy sunucu işletmez")
                : page === "oda-cihaz"
                  ? t("hesap yok · kayıt yok · bağlanmak için yalnızca bir STUN sunucusuna sorulur")
                  : t("sunucu yok · hesap yok · bu sayfa hiçbir yere veri göndermez")}
        <br />
        {t("açık kaynak (AGPL) · bağımsız güvenlik denetiminden geçmedi")}
      </footer>
    </>
  );
}

function Back({
  onClick,
  href = root,
  label = "araçlar",
}: {
  onClick?: () => void;
  href?: string;
  label?: string;
}) {
  const t = useT();
  const body = (
    <>
      <ArrowLeft size={15} aria-hidden="true" /> {t(label)}
    </>
  );
  // Tek dosyalık sürümde sayfa değişmez; araçlar aynı dosyanın içinde açılır.
  return onClick ? (
    <button
      type="button"
      className="pv-link pv-muted mb-6 inline-flex items-center gap-1.5 text-sm"
      onClick={onClick}
    >
      {body}
    </button>
  ) : (
    <a href={href} className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
      {body}
    </a>
  );
}

function Card({
  href,
  onClick,
  icon,
  title,
  text,
  tags,
  main = false,
}: {
  href: string;
  onClick?: (() => void) | undefined;
  icon: ReactNode;
  title: string;
  text: string;
  /** Kartın altında küçük etiketler (ör. odanın sunucu seçenekleri). */
  tags?: string[];
  /** Ana ürün kartı: daha büyük. */
  main?: boolean;
}) {
  // Siyah çerçeve; koyu temada sayfa ters çevrildiği için beyaz görünür.
  const cls = `flex w-full items-center gap-3 rounded-[14px] border-[1.5px] border-[#111] bg-white text-left no-underline hover:bg-[#FAFAFA] ${
    main ? "px-6 py-6" : "px-5 py-4"
  }`;
  const body = (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="flex-1">
        <span className={main ? "block text-[22px] font-semibold" : "block font-medium"}>
          {title}
        </span>
        <span className={main ? "pv-muted mt-1 block" : "pv-muted block text-sm"}>{text}</span>
        {tags && (
          <span className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((x) => (
              <span
                key={x}
                className="rounded-full border border-[#111] px-2.5 py-0.5 text-[12px] font-medium"
              >
                {x}
              </span>
            ))}
          </span>
        )}
      </span>
      <ArrowRight size={main ? 20 : 16} aria-hidden="true" />
    </>
  );
  return onClick ? (
    <button type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <a href={href} className={cls}>
      {body}
    </a>
  );
}

function Home({ open, relay }: { open?: (tool: Tool) => void; relay?: boolean }) {
  const t = useT();
  if (relay && open)
    // Aktarıcılı tek dosya: yalnızca aktarıcılı Mühür ve açıklama sayfası vardır.
    return (
      <section className="pt-4 max-sm:pt-0">
        <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
          {t("Uzaktayken, kendi aktarıcınla")}
        </h1>
        <p className="pv-muted mb-8 max-w-[560px] text-lg">
          {t(
            "Bu dosya Mühür'ün ve odanın aktarıcılı sürümüdür: şifreli paketleri senin seçtiğin aktarıcıya bırakır ve oradan alır. Başka hiçbir yere bağlanmaz.",
          )}
        </p>
        <div className="flex max-w-[520px] flex-col gap-3">
          <Card
            main
            href=""
            onClick={() => open("oda")}
            icon={<Users size={26} aria-hidden="true" />}
            title={t("Oda · kendi aktarıcım")}
            text={t("Birden çok kişiyle, kendi aktarıcın üzerinden şifreli sohbet.")}
          />
          <Card
            href=""
            onClick={() => open("muhur")}
            icon={<Server size={20} aria-hidden="true" />}
            title={t("Mühür · aktarıcıyla")}
            text={t("Uzaktaki biriyle, kendi aktarıcın üzerinden mühürlü mesajlaş.")}
          />
        </div>
        <button type="button" className="pv-link mt-6 text-sm" onClick={() => open("nasil")}>
          {t("nasıl çalışır?")}
        </button>
      </section>
    );
  return (
    <section className="pt-4 max-sm:pt-0">
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        {t("İnternet yokken de konuş")}
      </h1>
      <p className="pv-muted mb-8 max-w-[560px] text-lg">
        {open
          ? t(
              "İki küçük araç. Sunucu yok, hesap yok, kurulum yok. Sayfa bir kez açıldıktan sonra internetsiz çalışır ve hiçbir yere veri göndermez.",
            )
          : t(
              "Küçük, açık kaynak araçlar. Hesap yok, kurulum yok. Yakın ve Mühür sunucusuz çalışır, bir kez açıldıktan sonra internetsiz de açılır ve hiçbir yere veri göndermez. Oda ve aktarıcı, senin seçtiğin bir sunucuyu kullanır.",
            )}
      </p>
      <div className="flex max-w-[520px] flex-col gap-3">
        {!open && (
          <Card
            main
            href={`${root}oda/`}
            icon={<Users size={26} aria-hidden="true" />}
            title={t("Gizli oda")}
            text={t(
              "Birden çok kişiyle şifreli sohbet. Sunucu gerekir; sen seçersin: bu cihaz, kendi aktarıcın ya da Supabase.",
            )}
            tags={[t("bu cihaz"), t("kendi aktarıcım"), t("Supabase")]}
          />
        )}
        <Card
          href={`${root}yakin/`}
          onClick={open && (() => open("yakin"))}
          icon={<Radio size={20} aria-hidden="true" />}
          title={t("Yakın")}
          text={t("Yan yanaysanız QR okutun; mesaj, dosya ve ses doğrudan cihazdan cihaza gitsin.")}
        />
        <Card
          href={`${root}muhur/`}
          onClick={open && (() => open("muhur"))}
          icon={<Stamp size={20} aria-hidden="true" />}
          title={t("Mühür")}
          text={t(
            "Yazıyı ya da sesi şifrele; SMS, QR ya da istediğin yoldan gönder, parolayı ayrıca söyle. Sunucu gerekmez.",
          )}
        />
        {!open && (
          <Card
            href={`${root}aktarici/`}
            icon={<Server size={20} aria-hidden="true" />}
            title={t("Mühür · aktarıcıyla")}
            text={t(
              "Uzaktaysanız: mühürlü mesajlar senin seçtiğin aktarıcıdan gider. Bu sayfa internete bağlanır.",
            )}
          />
        )}
      </div>
      {open ? (
        <button type="button" className="pv-link mt-6 text-sm" onClick={() => open("nasil")}>
          {t("nasıl çalışır?")}
        </button>
      ) : (
        <a href={`${root}nasil/`} className="mt-6 inline-block text-sm">
          {t("nasıl çalışır?")}
        </a>
      )}
      <p className="pv-muted mt-6 max-w-[560px] text-sm">
        {t(
          "Bu araçlar bir hizmet değildir: kimsenin mesajını taşımaz ya da saklamaz. Şifreleme cihazında yapılır; iletimi sen seçersin.",
        )}
      </p>
    </section>
  );
}

type Tool = "yakin" | "muhur" | "oda" | "nasil";

/** Tek dosyalık sürüm: araçlar aynı dosyada; aralarında sayfa yüklenmeden geçilir. */
function Single({ relay, oda }: { relay?: RelayApi | undefined; oda?: typeof OdaAktariciT }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const back = <Back onClick={() => setTool(null)} />;
  if (tool === "yakin" && !relay) return <YakinSayfa back={back} />;
  if (tool === "muhur") return <MuhurSayfa back={back} relay={relay} />;
  if (tool === "oda" && oda) {
    const Oda = oda;
    return <Oda back={back} />;
  }
  // Tek dosyada araçlar arası geçiş bağlantıyla olmaz; sayfa yalnızca bilgi verir.
  if (tool === "nasil") return <NasilSayfa back={back} />;
  return <Home open={setTool} relay={!!relay} />;
}

function render(relay?: RelayApi, oda?: typeof OdaAktariciT, supabase?: () => ReactNode) {
  const Oda = oda;
  createRoot(document.getElementById("kok")!).render(
    <StrictMode>
      <Shell>
        {page === "tek" ? (
          <Single relay={relay} oda={oda} />
        ) : page === "yakin" ? (
          <YakinSayfa back={<Back />} />
        ) : page === "muhur" ? (
          <MuhurSayfa back={<Back />} />
        ) : page === "aktarici" ? (
          <MuhurSayfa back={<Back />} relay={relay} />
        ) : page === "oda" ? (
          <OdaSayfa
            back={<Back />}
            choices={[
              { id: "cihaz", href: `${root}oda/cihaz/` },
              { id: "aktarici", href: `${root}oda/aktarici/` },
              { id: "supabase", href: `${root}oda/supabase/` },
            ]}
          />
        ) : page === "oda-cihaz" ? (
          <YakinSayfa remote back={<Back href={`${root}oda/`} label="oda" />} />
        ) : page === "oda-aktarici" && Oda ? (
          <Oda back={<Back href={`${root}oda/`} label="oda" />} />
        ) : page === "oda-supabase" && supabase ? (
          supabase()
        ) : page === "nasil" ? (
          <NasilSayfa
            back={<Back />}
            yakin={`${root}yakin/`}
            muhur={`${root}muhur/`}
            aktarici={`${root}aktarici/`}
            oda={`${root}oda/`}
          />
        ) : (
          <Home />
        )}
      </Shell>
    </StrictMode>,
  );
}

// Ağ kodu (muhur-aktarici, oda-aktarici, Supabase odası) yalnızca ağa açık sayfalarda yüklenir.
// Ağa kapalı tek dosyada __AKTARICI__ ve __SUPABASE__ derleme sırasında false olur ve bu kod
// dosyaya hiç girmez.
async function boot() {
  let relay: RelayApi | undefined;
  let oda: typeof OdaAktariciT | undefined;
  let supabase: (() => ReactNode) | undefined;
  if (withRelay) {
    const [m, o] = await Promise.all([
      import("@/lib/muhur-aktarici"),
      page === "oda-aktarici" || page === "tek" ? import("@/components/oda-aktarici-sayfa") : null,
    ]);
    relay = { sync: m.syncRelay, check: m.checkRelay };
    oda = o?.OdaAktariciSayfa;
  }
  if (__SUPABASE__ && page === "oda-supabase") {
    const g = await import("@/components/oda-supabase-giris");
    const kod = new URLSearchParams(window.location.search).get("kod");
    if (kod && g.supabaseConfig()) {
      // Sitedeki gizli odanın aynısı; yönlendirici ve istemci sunucusuz/shim/ ile değiştirilir.
      const r = await import("@/routes/oda.$kod");
      const Room = (r.Route as unknown as { options: { component: () => ReactNode } }).options
        .component;
      supabase = () => <Room />;
    } else {
      const Giris = g.OdaSupabaseGiris;
      supabase = () => <Giris back={<Back href={`${root}oda/`} label="oda" />} />;
    }
  }
  render(relay, oda, supabase);
}
void boot();
