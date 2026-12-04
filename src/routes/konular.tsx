import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Lock } from "lucide-react";
import { topicsQuery } from "@/lib/db";

export const Route = createFileRoute("/konular")({
  head: () => ({
    meta: [
      { title: "konular — pounfy" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "Pervay'de daha önce yazılanlar." },
      { property: "og:title", content: "konular — pounfy" },
      { property: "og:description", content: "Pervay'de daha önce yazılanlar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Topics,
});

function Topics() {
  const { data, isLoading, isError } = useQuery(topicsQuery(""));

  return (
    <section className="pt-4 max-sm:pt-0">
      <h1 className="pv-h1">Konular</h1>
      <p className="pv-muted mb-8">
        Daha önce yazılanlar burada okunmaya açık duruyor. Yeni konu açılmıyor; Pervay'in işi artık
        gizli oda.
      </p>

      {isError && <p className="pv-muted">Konular yüklenemedi.</p>}
      {!isLoading && data?.length === 0 && <p className="pv-muted">Burada henüz bir şey yok.</p>}
      <ul className="border-t border-[#EDEDED]">
        {data?.map((t) => (
          <li key={t.id} className="border-b border-[#EDEDED]">
            <Link
              to="/konu/$slug"
              params={{ slug: t.slug }}
              className="flex items-center justify-between gap-4 py-5 no-underline"
            >
              <span className="min-w-0">
                <span className="block text-xl font-semibold">{t.title}</span>
                {t.definition && (
                  <span className="pv-muted line-clamp-1 text-sm">{t.definition}</span>
                )}
              </span>
              <ChevronRight size={18} className="shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      <Link
        to="/"
        className="mt-10 flex items-center gap-3.5 rounded-[14px] border border-[#E2E2E2] bg-[#FAFAFA] px-5 py-4 no-underline"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#111]">
          <Lock size={18} color="#fff" aria-hidden="true" />
        </span>
        <span className="flex-1">
          <strong className="block font-semibold">Gizli oda aç</strong>
          <span className="pv-muted text-sm">Kodu ve parolayı bilenlerle konuş.</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </section>
  );
}
