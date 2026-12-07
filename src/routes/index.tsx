import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Dices,
  Eye,
  EyeOff,
  Radio,
  ShieldCheck,
  Share2,
  Shuffle,
  Stamp,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  randomRoomCode,
  rememberRoomName,
  rememberRoomPassword,
  toCode,
  validName,
} from "@/lib/db";
import { useT } from "@/lib/dil";
import { strongPassword, tidyPassword, validPassword } from "@/lib/sifre";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "pounfy — gizli oda" },
      {
        name: "description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:title", content: "pounfy — gizli oda" },
      {
        property: "og:description",
        content: "Kod ve parolayla açılan gizli odalar. Hesap yok, kayıt yok.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const t = useT();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [name, setName] = useState("");
  const navigate = useNavigate();
  // Parolayı insan seçmez: sayfa açılınca cihaz üretir. Var olan bir odaya giren, kendisine
  // verilen parolayı bunun üzerine yapıştırır.
  useEffect(() => {
    setPassword((p) => p || strongPassword());
    setShow(true);
  }, []);
  const normalized = toCode(code);
  const valid =
    normalized.length >= 3 && normalized.length <= 64 && validPassword(password) && validName(name);

  return (
    <section className="pt-4 max-sm:pt-0">
      <h1 className="mb-2.5 text-[40px] leading-[1.15] font-semibold tracking-tight max-sm:text-[32px]">
        {t("Gizli oda")}
      </h1>
      <p className="pv-muted mb-8 text-lg">
        {t(
          "Bir kod ve parola belirle. İkisini de bilen herkes aynı odada konuşur. Hesap yok, kayıt yok.",
        )}
      </p>

      <form
        className="flex max-w-[480px] flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          rememberRoomPassword(normalized, password);
          rememberRoomName(normalized, name);
          navigate({ to: "/oda/$kod", params: { kod: normalized } });
        }}
      >
        <label htmlFor="kod" className="text-sm font-medium">
          {t("oda kodu")}
        </label>
        <div className="flex gap-2">
          <input
            id="kod"
            className="pv-input min-w-0 flex-1"
            placeholder={t("ör. mavi-vapur-27")}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            maxLength={64}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button
            type="button"
            className="pv-icon-btn"
            aria-label={t("Rastgele kod üret")}
            title={t("Rastgele kod üret")}
            onClick={() => setCode(randomRoomCode())}
          >
            <Shuffle size={18} aria-hidden="true" />
          </button>
        </div>
        {code && normalized !== code && normalized.length >= 3 && (
          <p className="pv-muted text-[13px]">
            {t("kod şöyle kullanılacak: {x}", { x: normalized })}
          </p>
        )}
        <label htmlFor="parola" className="mt-3 text-sm font-medium">
          {t("parola")}
        </label>
        <div className="flex gap-2">
          <input
            id="parola"
            type={show ? "text" : "password"}
            className="pv-input min-w-0 flex-1"
            placeholder={t("sana verilen parolayı yapıştır")}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(tidyPassword(e.target.value))}
          />
          <button
            type="button"
            className="pv-icon-btn"
            aria-label={show ? t("Parolayı gizle") : t("Parolayı göster")}
            title={show ? t("Parolayı gizle") : t("Parolayı göster")}
            onClick={() => setShow((v) => !v)}
          >
            {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="pv-icon-btn"
            aria-label={t("Yeni parola üret")}
            title={t("Yeni parola üret")}
            onClick={() => {
              setPassword(strongPassword());
              setShow(true);
            }}
          >
            <Dices size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="pv-muted text-[13px]">
          {password && !validPassword(password)
            ? t(
                "Bu parola sistemin ürettiği biçimde değil. Sana verilen parolayı eksiksiz yapıştır.",
              )
            : t(
                "Parolayı cihazın üretir; kendin yazamazsın. Yeni oda için bu parolayı kullan, var olan odaya girmek için sana verileni yapıştır. Parola cihazından çıkmaz.",
              )}
        </p>
        <label htmlFor="mahlas" className="mt-3 text-sm font-medium">
          {t("mahlas")}
        </label>
        <input
          id="mahlas"
          className="pv-input"
          placeholder={t("odada görünecek adın")}
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          maxLength={24}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <p className="pv-muted text-[13px]">
          {t("Zorunlu, 2–24 karakter. Odada başka biri aynı mahlası kullanıyorsa başkasını seç.")}
        </p>
        <button type="submit" className="pv-btn mt-4 h-[50px]" disabled={!valid}>
          {t("odaya gir")} <ArrowRight size={16} aria-hidden="true" />
        </button>
        <p className="pv-muted mt-1 text-[13px]">{t("Bu kodla oda yoksa yenisi açılır.")}</p>
      </form>

      <Link
        to="/yakin"
        className="mt-10 flex max-w-[480px] items-center gap-3 rounded-[14px] border border-[#E2E2E2] px-5 py-4 no-underline hover:bg-[#FAFAFA]"
      >
        <Radio size={20} className="shrink-0" aria-hidden="true" />
        <span className="flex-1">
          <span className="block font-medium">{t("Sunucusuz konuş")}</span>
          <span className="pv-muted block text-sm">
            {t("Yan yanaysanız mesajlar doğrudan telefondan telefona gitsin. İnternet gerekmez.")}
          </span>
        </span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>

      <Link
        to="/muhur"
        className="mt-3 flex max-w-[480px] items-center gap-3 rounded-[14px] border border-[#E2E2E2] px-5 py-4 no-underline hover:bg-[#FAFAFA]"
      >
        <Stamp size={20} className="shrink-0" aria-hidden="true" />
        <span className="flex-1">
          <span className="block font-medium">{t("Mühürlü mesaj")}</span>
          <span className="pv-muted block text-sm">
            {t(
              "Bir kez eşleş; şifreli mesajı SMS, QR ya da istediğin yoldan ilet. Sunucu gerekmez.",
            )}
          </span>
        </span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>

      <Link to="/nasil" className="mt-5 inline-block text-sm">
        {t("nasıl çalışır?")}
      </Link>

      <ul className="pv-muted mt-10 grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-5 border-t border-[#EDEDED] pt-6 text-sm">
        <li className="flex items-start gap-2.5">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#111]" aria-hidden="true" />
          {t("Mesajlar parolayla uçtan uca şifrelenir; biz bile okuyamayız.")}
        </li>
        <li className="flex items-start gap-2.5">
          <Share2 size={18} className="mt-0.5 shrink-0 text-[#111]" aria-hidden="true" />
          {t("Bağlantıyı paylaş, parolayı ayrıca ilet.")}
        </li>
        <li className="flex items-start gap-2.5">
          <Trash2 size={18} className="mt-0.5 shrink-0 text-[#111]" aria-hidden="true" />
          {t("Mesajlar en geç 1 günde, oda 2 günde silinir.")}
        </li>
      </ul>
    </section>
  );
}
