import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ago, db, opinionsQuery, revisionsQuery, topicQuery, type Topic } from "@/lib/db";

export const Route = createFileRoute("/konu/$slug")({
  loader: async ({ context, params }) => {
    const topic = await context.queryClient.ensureQueryData(topicQuery(params.slug));
    if (!topic) throw notFound();
    return { title: topic.title, definition: topic.definition };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.title} — pervay` },
          { name: "description", content: loaderData.definition.slice(0, 150) || loaderData.title },
          { property: "og:title", content: loaderData.title },
          {
            property: "og:description",
            content: loaderData.definition.slice(0, 150) || loaderData.title,
          },
          { property: "og:type", content: "article" },
          { name: "twitter:card", content: "summary" },
        ]
      : [{ title: "Konu — pervay" }, { name: "robots", content: "noindex" }],
  }),
  component: TopicPage,
  errorComponent: () => <p>Bu konu yüklenemedi.</p>,
  notFoundComponent: () => (
    <>
      <h1 className="pv-h1">Böyle bir konu yok</h1>
      <p className="pv-muted">
        <Link to="/" hash="konular">
          Konulara dön
        </Link>{" "}
        ve aynı başlıkla yenisini aç.
      </p>
    </>
  ),
});

function TopicPage() {
  const { slug } = Route.useParams();
  const { data: topic } = useSuspenseQuery(topicQuery(slug));
  if (!topic) return <p>Böyle bir konu yok.</p>;
  return (
    <>
      <Definition topic={topic} />
      <hr className="my-10 border-0 border-t border-[#E5E5E5]" />
      <Opinions topicId={topic.id} />
      <p className="mt-10">
        <Link to="/" hash="oda">
          Bu konuyu gizli odada konuş →
        </Link>
      </p>
    </>
  );
}

function Definition({ topic }: { topic: Topic }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"read" | "edit" | "history">("read");
  const [draft, setDraft] = useState(topic.definition);

  const save = useMutation({
    mutationFn: async (text: string) => {
      const { error } = await db.rpc("update_definition", {
        p_topic_id: topic.id,
        p_definition: text,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["topic", topic.slug] });
      await qc.invalidateQueries({ queryKey: ["revisions", topic.id] });
      await qc.invalidateQueries({ queryKey: ["topics"] });
      setMode("read");
    },
  });

  return (
    <section>
      <h1 className="pv-h1 mb-1.5">{topic.title}</h1>
      <p className="pv-muted mb-7 text-sm">
        {topic.edit_count} düzenleme · son: {ago(topic.updated_at)} ·{" "}
        <button
          className="pv-link pv-muted"
          onClick={() => {
            setDraft(topic.definition);
            setMode(mode === "edit" ? "read" : "edit");
          }}
        >
          düzenle
        </button>{" "}
        ·{" "}
        <button
          className="pv-link pv-muted"
          onClick={() => setMode(mode === "history" ? "read" : "history")}
        >
          geçmiş
        </button>
      </p>

      {mode === "edit" ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(draft);
          }}
        >
          <label className="sr-only" htmlFor="tanim">
            Ortak tanım
          </label>
          <textarea
            id="tanim"
            className="pv-input h-auto min-h-48 py-3"
            maxLength={20000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Bu konu nedir? Herkesin üzerinde anlaşabileceği şekilde yaz."
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="pv-btn" disabled={save.isPending}>
              kaydet
            </button>
            <button type="button" className="pv-link" onClick={() => setMode("read")}>
              vazgeç
            </button>
            {save.isError && <span className="pv-muted text-sm">kaydedilemedi, tekrar dene</span>}
          </div>
          <p className="pv-muted text-[13px]">
            Herkes düzenleyebilir. Önceki hâllere geçmişten dönülebilir.
          </p>
        </form>
      ) : topic.definition ? (
        <div className="whitespace-pre-wrap">{topic.definition}</div>
      ) : (
        <p className="pv-muted">
          Bu konunun henüz tanımı yok.{" "}
          <button className="pv-link" onClick={() => setMode("edit")}>
            İlk tanımı sen yaz.
          </button>
        </p>
      )}

      {mode === "history" && (
        <History topicId={topic.id} onRestore={(text) => save.mutate(text)} busy={save.isPending} />
      )}
    </section>
  );
}

function History({
  topicId,
  onRestore,
  busy,
}: {
  topicId: string;
  onRestore: (text: string) => void;
  busy: boolean;
}) {
  const { data, isLoading } = useQuery(revisionsQuery(topicId));
  if (isLoading) return null;
  if (!data?.length) return <p className="pv-muted mt-6 text-sm">Henüz düzenleme yok.</p>;
  return (
    <div className="mt-8">
      <h2 className="mb-2 font-semibold">Geçmiş</h2>
      <ul>
        {data.map((r, i) => (
          <li key={r.id} className="border-b border-[#E5E5E5] py-3">
            <p className="pv-muted mb-1 text-[13px]">
              {ago(r.created_at)}
              {i === 0 ? (
                " · şu anki hâli"
              ) : (
                <>
                  {" · "}
                  <button
                    className="pv-link pv-muted"
                    disabled={busy}
                    onClick={() => onRestore(r.definition)}
                  >
                    bu hâline dön
                  </button>
                </>
              )}
            </p>
            <p className="line-clamp-3 whitespace-pre-wrap text-sm">{r.definition || "(boş)"}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Opinions({ topicId }: { topicId: string }) {
  const qc = useQueryClient();
  const { data, isError } = useQuery(opinionsQuery(topicId));
  const [body, setBody] = useState("");
  const [name, setName] = useState("");

  const post = useMutation({
    mutationFn: async () => {
      const { error } = await db.from("opinions").insert({
        topic_id: topicId,
        body: body.trim(),
        author_name: name.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setBody("");
      await qc.invalidateQueries({ queryKey: ["opinions", topicId] });
    },
  });

  return (
    <section>
      <h2 className="mb-1 text-xl font-semibold">Görüşler</h2>
      <p className="pv-muted mb-2 text-sm">Tanımın parçası değil, kişisel yorumlar.</p>

      {isError && <p className="pv-muted">Görüşler yüklenemedi.</p>}
      {data?.length === 0 && <p className="pv-muted py-4">Henüz görüş yok.</p>}
      {data?.map((o) => (
        <div key={o.id} className="border-b border-[#E5E5E5] py-4">
          <p className="mb-1 whitespace-pre-wrap">{o.body}</p>
          <p className="pv-muted text-[13px]">
            {o.author_name || "imzasız"} · {ago(o.created_at)}
          </p>
        </div>
      ))}

      <form
        className="mt-6 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) post.mutate();
        }}
      >
        <label className="sr-only" htmlFor="gorus">
          Görüşün
        </label>
        <textarea
          id="gorus"
          rows={3}
          className="pv-input h-auto py-3"
          placeholder="görüşünü yaz"
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="ad">
            Takma ad
          </label>
          <input
            id="ad"
            className="pv-input min-w-0 flex-[1_1_200px]"
            placeholder="takma ad (isteğe bağlı)"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="pv-btn" disabled={post.isPending || !body.trim()}>
            paylaş
          </button>
        </div>
        {post.isError && <p className="pv-muted text-sm">Paylaşılamadı, tekrar dene.</p>}
      </form>
    </section>
  );
}
