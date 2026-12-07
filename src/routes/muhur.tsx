import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { MuhurSayfa } from "@/components/muhur-sayfa";
import { useT } from "@/lib/dil";

// Sunucusuz mühürlü mesaj. Kodlar ve paketler adresin # kısmında durur, sunucuya gitmez.
export const Route = createFileRoute("/muhur")({
  head: () => ({
    meta: [
      { title: "mühürlü mesaj — pounfy" },
      {
        name: "description",
        content:
          "İnternet ve sunucu olmadan şifreli mesaj: bir kez eşleş, bağlantıyı istediğin yoldan ilet.",
      },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Page,
});

function Page() {
  const t = useT();
  return (
    <MuhurSayfa
      back={
        <Link to="/" className="pv-muted mb-6 inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft size={15} aria-hidden="true" /> {t("gizli oda")}
        </Link>
      }
    />
  );
}
