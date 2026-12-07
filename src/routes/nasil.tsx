import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { NasilSayfa } from "@/components/nasil-sayfa";
import { useT } from "@/lib/dil";

export const Route = createFileRoute("/nasil")({
  head: () => ({
    meta: [
      { title: "nasıl çalışır — pounfy" },
      {
        name: "description",
        content: "pounfy araçları ne yapar, teknik olarak nasıl çalışır, neyi koruyamaz.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const t = useT();
  return (
    <NasilSayfa
      yakin="/yakin"
      muhur="/muhur"
      back={
        <Link to="/" className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft size={15} aria-hidden="true" /> {t("gizli oda")}
        </Link>
      }
    />
  );
}
