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
      <Link to="/">ana sayfaya dön</Link>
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
        content: "Hesapsız gizli odalar ve herkesin birlikte yazdığı konular.",
      },
      { property: "og:title", content: "pervay" },
      {
        property: "og:description",
        content: "Hesapsız gizli odalar ve herkesin birlikte yazdığı konular.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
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
    <div className="mx-auto max-w-[680px] px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0">
          <Link to="/" className="font-semibold no-underline">
            pervay
          </Link>
          <span className="pv-muted text-[13px]">
            bilerek basit yapıldı, yoksa nasıl site yapıldığını biliyorum
          </span>
        </div>
        <nav className="flex gap-5 text-[15px]">
          <Link to="/" hash="konular">
            konular
          </Link>
          <Link to="/" hash="oda">
            oda
          </Link>
        </nav>
      </header>
      <main className="pb-12 pt-10">{children}</main>
      <footer className="pv-muted pb-10 text-[13px]">hesap yok · kayıt yok · iz yok</footer>
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Shell>
        <Outlet />
      </Shell>
    </QueryClientProvider>
  );
}
