import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/new")({
  head: () => ({
    meta: [
      { title: "Write a post — Pervay" },
      { name: "description", content: "Write a post on Pervay about anything." },
      { property: "og:title", content: "Write a post — Pervay" },
      { property: "og:description", content: "Write a post on Pervay about anything." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewPost,
});

const field = "w-full border border-border bg-background p-2";

function NewPost() {
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("posts")
        .insert({ author_name: name.trim(), title: title.trim(), body: body.trim() })
        .select("id")
        .single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["posts"] });
      navigate({ to: "/posts/$id", params: { id } });
    },
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <h1 className="text-2xl font-bold">Write a post</h1>
      <label className="block">Your name<input className={field} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block">Title<input className={field} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="block">Text<textarea className={field} required rows={12} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {m.isError && <p>Could not publish. Please try again.</p>}
      <button type="submit" disabled={m.isPending} className="border border-border bg-primary px-4 py-2 text-primary-foreground">
        {m.isPending ? "Publishing..." : "Publish"}
      </button>
    </form>
  );
}
