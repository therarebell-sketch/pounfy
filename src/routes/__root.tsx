import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { BookOpen, Lock } from "lucide-react";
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
    ],
    links: [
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

const tabs = [
  { to: "/", label: "oda", Icon: Lock, match: (p: string) => p === "/" || p.startsWith("/oda/") },
  { to: "/konular", label: "konular", Icon: BookOpen, match: (p: string) => p.startsWith("/konu") },
] as const;

function NavTabs({ bottom }: { bottom?: boolean }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const base = bottom ? "pv-bottom-tab" : "pv-tab";
  return (
    <>
      {tabs.map(({ to, label, Icon, match }) => {
        const active = match(path);
        return (
          <Link
            key={to}
            to={to}
            className={active ? `${base} is-active` : base}
            aria-current={active ? "page" : undefined}
          >
            <Icon size={bottom ? 22 : 16} strokeWidth={2} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-[#EDEDED]">
        <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <Link
              to="/"
              className="flex flex-col items-center gap-1 no-underline"
              aria-label="pervay ana sayfa"
            >
              <img src="/logo.svg" alt="" width={22} height={40} className="h-10 w-auto" />
              <span className="text-[15px] font-semibold leading-none tracking-tight">pervay</span>
            </Link>
            <span className="pv-muted text-[13px]">
              bilerek basit yapıldı, yoksa nasıl site yapıldığını biliyorum
            </span>
          </div>
          <nav aria-label="Ana menü" className="pv-tabs max-sm:hidden">
            <NavTabs />
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pb-12 pt-10 max-sm:pb-28">{children}</main>
      <footer className="pv-muted mx-auto max-w-[720px] px-6 pb-10 text-[13px] max-sm:pb-28">
        hesap yok · kayıt yok · iz yok
      </footer>
      <nav aria-label="Ana menü" className="pv-bottom-nav sm:hidden">
        <NavTabs bottom />
      </nav>
    </>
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
