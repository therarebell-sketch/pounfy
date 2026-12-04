import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "@/lib/dil";
import { inviteInfo, joinSpace, loadMembership, parseInvite } from "@/lib/sirket";

export const Route = createFileRoute("/sirket/katil")({
  head: () => ({
    meta: [
      { title: "şirket alanına katıl — pervay" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Join,
});

function Join() {
  const t = useT();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<{ alan: string; davet: string } | null>(null);
  const [alanAd, setAlanAd] = useState<string | null>(null);
  const [state, setState] = useState<"yukleniyor" | "gecersiz" | "form">("yukleniyor");
  const [ad, setAd] = useState("");
  const [unvan, setUnvan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Davet gizli bilgisi adresin # kısmında gelir (sunucuya gitmez) ve hemen adresten silinir.
    const inv = parseInvite(window.location.hash);
    history.replaceState(null, "", window.location.pathname);
    if (!inv) {
      setState("gecersiz");
      return;
    }
    setInvite(inv);
    void (async () => {
      if (await loadMembership(inv.alan).catch(() => undefined)) {
        await navigate({ to: "/sirket/$alan", params: { alan: inv.alan } });
        return;
      }
      try {
        const info = await inviteInfo(inv.davet);
        setAlanAd(info.ad);
        setState("form");
      } catch {
        setState("gecersiz");
      }
    })();
  }, [navigate]);

  if (state === "yukleniyor")
    return <p className="pv-muted pt-4">{t("davet kontrol ediliyor…")}</p>;
  if (state === "gecersiz")
    return (
      <section className="pt-4">
        <h1 className="pv-h1">{t("Davet geçersiz")}</h1>
        <p className="pv-muted">
          {t(
            "Bu davet bağlantısı kullanılmış, süresi dolmuş ya da eksik. Yöneticinden yeni bir bağlantı iste.",
          )}
        </p>
      </section>
    );

  return (
    <section className="pt-4 max-sm:pt-0">
      <p className="pv-muted mb-2 text-sm">{t("şirket alanına davet")}</p>
      <h1 className="pv-h1 break-words">{alanAd}</h1>
      <p className="pv-muted mb-6">
        {t("Adını yaz ve katıl. Yöneticin onayladıktan sonra kanalları görürsün.")}
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-1.5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!invite || !alanAd || ad.trim().length < 2) return;
          setBusy(true);
          setError(null);
          try {
            const m = await joinSpace(invite.davet, alanAd, ad.trim(), unvan.trim());
            await navigate({ to: "/sirket/$alan", params: { alan: m.alan } });
          } catch {
            setError(
              "Katılamadın. Davet bu arada kullanılmış olabilir; yöneticinden yeni bağlantı iste.",
            );
            setBusy(false);
          }
        }}
      >
        <label htmlFor="katil-ad" className="text-sm font-medium">
          {t("adın")}
        </label>
        <input
          id="katil-ad"
          className="pv-input"
          maxLength={40}
          autoComplete="off"
          value={ad}
          onChange={(e) => setAd(e.target.value)}
        />
        <label htmlFor="katil-unvan" className="mt-3 text-sm font-medium">
          {t("unvanın (isteğe bağlı)")}
        </label>
        <input
          id="katil-unvan"
          className="pv-input"
          maxLength={60}
          autoComplete="off"
          value={unvan}
          onChange={(e) => setUnvan(e.target.value)}
        />
        <button
          type="submit"
          className="pv-btn mt-4 h-[50px]"
          disabled={busy || ad.trim().length < 2}
        >
          {t("katıl")} <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && (
          <p role="alert" className="mt-2 text-sm">
            {t(error)}
          </p>
        )}
      </form>
    </section>
  );
}
