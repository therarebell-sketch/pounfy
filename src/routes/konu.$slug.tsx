import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { opinionsQuery, topicQuery } from "@/lib/db";

export const Route = createFileRoute("/konu/$slug")({
  loader: async ({ context, params }) => {
    const topic = await context.queryClient.ensureQueryData(topicQuery(params.slug));
    if (!topic) throw notFound();
    return { title: topic.title, definition: topic.definition };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.title} — pounfy` },
          { name: "robots", content: "noindex, nofollow" },
          { name: "description", content: loaderData.definition.slice(0, 150) || loaderData.title },
          { property: "og:title", content: loaderData.title },
          {
            property: "og:description",
            content: loaderData.definition.slice(0, 150) || loaderData.title,
          },
          { property: "og:type", content: "article" },
          { name: "twitter:card", content: "summary" },
        ]
      : [{ title: "Konu — pounfy" }, { name: "robots", content: "noindex" }],
  }),
  component: TopicPage,
  errorComponent: () => <p>Bu konu yüklenemedi.</p>,
  notFoundComponent: () => (
    <>
      <h1 className="pv-h1">Böyle bir konu yok</h1>
      <p className="pv-muted">
        <Link to="/konular">Konulara dön</Link>
      </p>
    </>
  ),
});

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function TopicPage() {
  const { slug } = Route.useParams();
  const { data: topic } = useSuspenseQuery(topicQuery(slug));
  const { data: entries } = useQuery({ ...opinionsQuery(topic?.id ?? ""), enabled: !!topic });
  if (!topic) return <p>Böyle bir konu yok.</p>;

  return (
    <article className="pt-4 max-sm:pt-0">
      <Link to="/konular" className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
        <ArrowLeft size={15} aria-hidden="true" /> konular
      </Link>
      <h1 className="pv-h1">{topic.title}</h1>
      {topic.definition && <p className="mt-4 whitespace-pre-wrap">{topic.definition}</p>}

      <div className="mt-6 border-t border-[#EDEDED]">
        {entries?.map((o) => (
          <div key={o.id} className="border-b border-[#EDEDED] py-6">
            <p className="pv-muted mb-3 text-[13px]">
              {o.author_name || "imzasız"} · {dateFmt.format(new Date(o.created_at))}
            </p>
            <div className="whitespace-pre-wrap text-[17px] leading-[1.7]">{o.body}</div>
          </div>
        ))}
      </div>
      <p className="pv-muted mt-6 text-[13px]">Bu sayfa yalnızca okunur; yeni yazı eklenmiyor.</p>
    </article>
  );
}
