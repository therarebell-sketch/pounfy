import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { postsQuery } from "@/lib/posts";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pervay" },
      { name: "description", content: "A simple blog where anyone can write about anything." },
      { property: "og:title", content: "Pervay" },
      { property: "og:description", content: "A simple blog where anyone can write about anything." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(postsQuery),
  component: Index,
  errorComponent: () => <p>Could not load posts.</p>,
  notFoundComponent: () => <p>Not found.</p>,
});

function Index() {
  const { data } = useSuspenseQuery(postsQuery);
  if (data.length === 0) return <p>No posts yet. <Link to="/new" className="underline">Write the first one.</Link></p>;
  return (
    <ul className="space-y-4">
      {data.map((p) => (
        <li key={p.id}>
          <Link to="/posts/$id" params={{ id: p.id }} className="text-lg underline">{p.title}</Link>
          <p className="text-sm text-muted-foreground">by {p.author_name} · {new Date(p.created_at).toLocaleDateString()}</p>
        </li>
      ))}
    </ul>
  );
}
