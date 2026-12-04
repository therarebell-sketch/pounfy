import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { postQuery } from "@/lib/posts";

export const Route = createFileRoute("/posts/$id")({
  loader: async ({ context, params }) => {
    const post = await context.queryClient.ensureQueryData(postQuery(params.id));
    if (!post) throw notFound();
    return post;
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.title} — Pervay` },
          { name: "description", content: loaderData.body.slice(0, 150) },
          { property: "og:title", content: loaderData.title },
          { property: "og:description", content: loaderData.body.slice(0, 150) },
          { property: "og:type", content: "article" },
          { name: "twitter:card", content: "summary" },
        ]
      : [{ title: "Post — Pervay" }, { name: "robots", content: "noindex" }],
  }),
  component: PostPage,
  errorComponent: () => <p>Could not load this post.</p>,
  notFoundComponent: () => <p>Post not found.</p>,
});

function PostPage() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(postQuery(id));
  if (!data) return <p>Post not found.</p>;
  return (
    <article>
      <h1 className="text-3xl font-bold">{data.title}</h1>
      <p className="mb-6 text-sm text-muted-foreground">by {data.author_name} · {new Date(data.created_at).toLocaleDateString()}</p>
      <div className="whitespace-pre-wrap leading-relaxed">{data.body}</div>
    </article>
  );
}
