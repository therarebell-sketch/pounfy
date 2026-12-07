import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { YakinSayfa } from "@/components/yakin-sayfa";
import { useT } from "@/lib/dil";

export const Route = createFileRoute("/yakin")({
  head: () => ({
    meta: [
      { title: "sunucusuz konuş — pounfy" },
      {
        name: "description",
        content: "Yan yanaysanız mesajlar sunucuya uğramadan doğrudan telefondan telefona gider.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});

function Page() {
  const t = useT();
  return (
    <YakinSayfa
      back={
        <Link to="/" className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft size={15} aria-hidden="true" /> {t("gizli oda")}
        </Link>
      }
    />
  );
}
