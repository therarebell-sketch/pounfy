import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Moon, Sun } from "lucide-react";
import { prefsScript, setLang, setTheme, useLang, useT, useTheme } from "@/lib/dil";

function NotFoundComponent() {
  const t = useT();
  return (
    <Shell>
      <h1 className="pv-h1">{t("Burada bir şey yok")}</h1>
      <p className="pv-muted mb-6">{t("Aradığın sayfa yok ya da kaldırılmış.")}</p>
      <Link to="/">{t("gizli odaya dön")}</Link>
    </Shell>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const t = useT();
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <Shell>
      <h1 className="pv-h1">{t("Sayfa yüklenemedi")}</h1>
      <p className="pv-muted mb-6">{t("Bir şeyler ters gitti. Yeniden deneyebilirsin.")}</p>
      <button
        className="pv-btn"
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        {t("yeniden dene")}
      </button>
    </Shell>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "pounfy" },
      {
        name: "description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:title", content: "pounfy" },
      {
        property: "og:description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "theme-color", content: "#ffffff" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "pounfy" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/logo.svg", type: "image/svg+xml" },
      { rel: "alternate icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Yayındaki sitede sayfa yalnızca kendi kodunu çalıştırır ve yalnızca kendi veritabanıyla konuşur.
// Lovable önizlemesinde (id-preview--) düzenleyicinin araçları bozulmasın diye uygulanmaz.
const SUPABASE = String(import.meta.env["VITE_SUPABASE_URL"] ?? "");
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  `connect-src 'self' ${SUPABASE} ${SUPABASE.replace(/^https:/, "wss:")}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");
const cspScript = `(function(){if(/^id-preview--|^localhost$|^127\\./.test(location.hostname))return;var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.content=${JSON.stringify(CSP)};document.head.prepend(m);})();`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: prefsScript + cspScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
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
        title={theme === "dark" ? t("Açık tema") : t("Koyu tema")}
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
        title={lang === "en" ? t("Türkçe'ye geç") : t("İngilizce'ye geç")}
        onClick={() => setLang(lang === "en" ? "tr" : "en")}
      >
        {lang === "en" ? "TR" : "EN"}
      </button>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <>
      <header className="border-b border-[#EDEDED]">
        <div className="relative mx-auto flex max-w-[720px] items-center justify-center px-6 py-3.5">
          <Link
            to="/"
            className="flex items-center no-underline"
            aria-label={t("pounfy ana sayfa")}
          >
            <img
              src="/logo.svg"
              alt="pounfy"
              width={16}
              height={28}
              className="pv-logo h-7 w-auto"
            />
          </Link>
          <Prefs />
        </div>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pb-12 pt-10">{children}</main>
      <footer className="pv-muted mx-auto max-w-[720px] px-6 pb-10 text-[13px]">
        {t("hesap yok · kayıt yok · iz yok")}
      </footer>
    </>
  );
}

function useOfflineSupport() {
  useEffect(() => {
    if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        // Her açılışta internetsiz sayfanın kopyasını tazele.
        if (navigator.onLine) reg.active?.postMessage("guncelle");
      })
      .catch(() => {});
  }, []);
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useOfflineSupport();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Shell>
        <Outlet />
      </Shell>
    </QueryClientProvider>
  );
}
