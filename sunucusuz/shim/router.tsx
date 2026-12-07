// Sunucusuz pakette @tanstack/react-router yerine kullanılan çok küçük karşılık. Yalnızca gizli
// oda sayfasının (src/routes/oda.$kod.tsx) kullandığı üç şeyi sağlar. Sayfa adresi:
// oda/supabase/?kod=<kod>. "/" odanın giriş sayfasına döner. Odaya bağlı mühürlü mesaj (/m)
// sunucusuz pakette yoktur; o bağlantı gösterilmez.
import type { MouseEventHandler, ReactNode } from "react";

const here = () => window.location.href.split(/[?#]/)[0]!;

type To = { to: string; params?: Record<string, string> };

function target({ to, params }: To) {
  if (to === "/oda/$kod" && params?.["kod"])
    return `${here()}?kod=${encodeURIComponent(params["kod"])}`;
  return here();
}

// Oda kodu sayfa açılırken bir kez okunur; sayfa adresi sonradan değişse de aynı kalır.
const kod = new URLSearchParams(window.location.search).get("kod") ?? "";

export function createFileRoute(_path: string) {
  return <O extends object>(options: O) => ({
    options,
    useParams: () => ({ kod }),
  });
}

export function useNavigate() {
  return (o: To) => {
    window.location.href = target(o);
  };
}

export function Link({
  to,
  params,
  className,
  onClick,
  children,
}: To & { className?: string; onClick?: MouseEventHandler; children?: ReactNode }) {
  if (to === "/m") return null;
  return (
    <a href={target({ to, ...(params ? { params } : {}) })} className={className} onClick={onClick}>
      {children}
    </a>
  );
}
