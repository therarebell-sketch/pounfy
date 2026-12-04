import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { db, rememberRoomPassword, toCode, topicsQuery } from "@/lib/db";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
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
  }),
  component: Index,
});

function Index() {
  return (
    <>
      <RoomEntry />
      <hr className="my-12 border-0 border-t border-[#E5E5E5]" />
      <Topics />
    </>
  );
}

function RoomEntry() {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const navigate = useNavigate();
  const normalized = toCode(code);
  const valid = normalized.length >= 3 && normalized.length <= 64 && password.length > 0;

  return (
    <section id="oda">
      <h1 className="pv-h1">Gizli oda</h1>
      <p className="pv-muted mb-5">Kodu ve parolayı bilenler konuşur. Hesap yok, kayıt yok.</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          rememberRoomPassword(normalized, password);
          navigate({ to: "/oda/$kod", params: { kod: normalized } });
        }}
      >
        <label className="sr-only" htmlFor="kod">
          Oda kodu
        </label>
        <input
          id="kod"
          className="pv-input min-w-0 flex-[1_1_180px]"
          placeholder="oda kodu"
          autoComplete="off"
          maxLength={64}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <label className="sr-only" htmlFor="parola">
          Parola
        </label>
        <input
          id="parola"
          type="password"
          className="pv-input min-w-0 flex-[1_1_160px]"
          placeholder="parola"
          autoComplete="off"
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="pv-btn" disabled={!valid}>
          gir
        </button>
      </form>
      {code && normalized !== code && normalized.length >= 3 && (
        <p className="pv-muted mt-2 text-[13px]">kod şöyle kullanılacak: {normalized}</p>
      )}
      <p className="pv-muted mt-3 text-[13px]">
        Bu kodla oda yoksa yenisi açılır. Son kişi çıkınca mesajlar silinir.
      </p>
    </section>
  );
}

function Topics() {
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  const { data, isLoading, isError } = useQuery(topicsQuery(search));
  const title = search.trim().replace(/\s+/g, " ");
  const exact = data?.some(
    (t) => t.title.toLocaleLowerCase("tr") === title.toLocaleLowerCase("tr"),
  );

  const create = useMutation({
    mutationFn: async () => {
      const { data: slug, error } = await db.rpc("create_topic", {
        p_title: title,
        p_definition: "",
      });
      if (error) throw error;
      return slug as string;
    },
    onSuccess: (slug) => navigate({ to: "/konu/$slug", params: { slug } }),
  });

  return (
    <section id="konular">
      <h2 className="mb-4 text-xl font-semibold">Konular</h2>
      <label className="sr-only" htmlFor="ara">
        Konu ara
      </label>
      <input
        id="ara"
        type="search"
        className="pv-input w-full"
        placeholder="konu ara ya da yenisini aç"
        maxLength={120}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {title && !exact && !isLoading && (
        <p className="mt-3">
          <button className="pv-link" disabled={create.isPending} onClick={() => create.mutate()}>
            “{title}” konusunu aç
          </button>
          {create.isError && <span className="pv-muted ml-2 text-sm">açılamadı, tekrar dene</span>}
        </p>
      )}

      {isError && <p className="pv-muted mt-4">Konular yüklenemedi.</p>}
      {data && data.length === 0 && !title && (
        <p className="pv-muted mt-4">Henüz konu yok. Yukarıya bir başlık yazıp ilkini sen aç.</p>
      )}

      <ul className="mt-4">
        {data?.map((t) => (
          <li key={t.id} className="border-b border-[#E5E5E5] py-3">
            <Link to="/konu/$slug" params={{ slug: t.slug }}>
              {t.title}
            </Link>
            {t.definition && <p className="pv-muted line-clamp-1 text-sm">{t.definition}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
