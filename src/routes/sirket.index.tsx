import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Building2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "@/lib/dil";
import { createSpace, listMemberships, type Membership } from "@/lib/sirket";

export const Route = createFileRoute("/sirket/")({
  head: () => ({
    meta: [{ title: "şirket alanı — pervay" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: SpaceHome,
});

function SpaceHome() {
  const t = useT();
  const navigate = useNavigate();
  const [mine, setMine] = useState<Membership[] | null>(null);
  const [alanAd, setAlanAd] = useState("");
  const [ad, setAd] = useState("");
  const [unvan, setUnvan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listMemberships()
      .then(setMine)
      .catch(() => setMine([]));
  }, []);

  const valid = alanAd.trim().length >= 2 && ad.trim().length >= 2;

  return (
    <section className="pt-4 max-sm:pt-0">
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        {t("Şirket alanı")}
      </h1>
      <p className="pv-muted mb-8 text-lg">
        {t(
          "Şirket içi yazışma. Mesajlar uçtan uca şifreli: anahtarlar çalışanların cihazında durur, sunucu okuyamaz.",
        )}
      </p>

      {mine && mine.length > 0 && (
        <div className="mb-10 flex max-w-[480px] flex-col gap-2">
          <h2 className="pv-muted m-0 text-sm font-medium">{t("bu cihazdaki alanların")}</h2>
          {mine.map((m) => (
            <Link
              key={m.alan}
              to="/sirket/$alan"
              params={{ alan: m.alan }}
              className="flex items-center gap-3 rounded-[12px] border border-[#E2E2E2] px-4 py-3 no-underline hover:bg-[#FAFAFA]"
            >
              <Building2 size={18} aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-medium">{m.alanAd}</span>
                <span className="pv-muted block text-sm">{m.ad}</span>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      <form
        className="flex max-w-[480px] flex-col gap-1.5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          setBusy(true);
          setError(null);
          try {
            const m = await createSpace(alanAd.trim(), ad.trim(), unvan.trim());
            await navigate({ to: "/sirket/$alan", params: { alan: m.alan } });
          } catch {
            setError("Alan kurulamadı. Bu tarayıcı gerekli şifrelemeyi desteklemiyor olabilir.");
            setBusy(false);
          }
        }}
      >
        <h2 className="m-0 mb-2 text-base font-semibold">{t("Yeni alan kur")}</h2>
        <label htmlFor="alan-ad" className="text-sm font-medium">
          {t("şirket ya da ekip adı")}
        </label>
        <input
          id="alan-ad"
          className="pv-input"
          maxLength={60}
          autoComplete="off"
          value={alanAd}
          onChange={(e) => setAlanAd(e.target.value)}
        />
        <label htmlFor="uye-ad" className="mt-3 text-sm font-medium">
          {t("adın")}
        </label>
        <input
          id="uye-ad"
          className="pv-input"
          maxLength={40}
          autoComplete="off"
          value={ad}
          onChange={(e) => setAd(e.target.value)}
        />
        <label htmlFor="uye-unvan" className="mt-3 text-sm font-medium">
          {t("unvanın (isteğe bağlı)")}
        </label>
        <input
          id="uye-unvan"
          className="pv-input"
          maxLength={60}
          autoComplete="off"
          value={unvan}
          onChange={(e) => setUnvan(e.target.value)}
        />
        <button type="submit" className="pv-btn mt-4 h-[50px]" disabled={!valid || busy}>
          {busy ? t("kuruluyor…") : t("alanı kur")} <ArrowRight size={16} aria-hidden="true" />
        </button>
        {error && (
          <p role="alert" className="mt-2 text-sm">
            {t(error)}
          </p>
        )}
      </form>

      <ul className="pv-muted mt-10 flex max-w-[480px] list-none flex-col gap-3 border-t border-[#EDEDED] p-0 pt-6 text-sm">
        <li className="flex gap-2.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t(
            "Kuran kişi yönetici olur. Çalışanlar yöneticinin gönderdiği davet bağlantısıyla katılır ve yönetici onaylar.",
          )}
        </li>
        <li className="flex gap-2.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t(
            "Üyelik bu cihaza bağlıdır. Tarayıcı verisini silersen ya da cihazı kaybedersen yönetici seni yeniden davet eder.",
          )}
        </li>
        <li className="flex gap-2.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t(
            "Sunucu üye adlarını, kanal adlarını ve kimin ne zaman yazdığını görür; mesajların içeriğini göremez. Şirketler kendi sunucusuna kurabilir.",
          )}
        </li>
      </ul>
    </section>
  );
}
