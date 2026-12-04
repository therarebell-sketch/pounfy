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

function NotFoundComponent() {
  return (
    <Shell>
      <h1 className="pv-h1">Burada bir şey yok</h1>
      <p className="pv-muted mb-6">Aradığın sayfa yok ya da kaldırılmış.</p>
      <Link to="/">gizli odaya dön</Link>
    </Shell>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <Shell>
      <h1 className="pv-h1">Sayfa yüklenemedi</h1>
      <p className="pv-muted mb-6">Bir şeyler ters gitti. Yeniden deneyebilirsin.</p>
      <button
        className="pv-btn"
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        yeniden dene
      </button>
    </Shell>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "pervay" },
      {
        name: "description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:title", content: "pervay" },
      {
        property: "og:description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "theme-color", content: "#ffffff" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "pervay" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap",
      },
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

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-[#EDEDED]">
        <div className="mx-auto flex max-w-[720px] items-center justify-center px-6 py-3.5">
          <Link to="/" className="flex items-center no-underline" aria-label="pervay ana sayfa">
            <img src="/logo.svg" alt="pervay" width={16} height={28} className="h-7 w-auto" />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pb-12 pt-10">{children}</main>
      <footer className="pv-muted mx-auto max-w-[720px] px-6 pb-10 text-[13px]">
        hesap yok · kayıt yok · iz yok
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
