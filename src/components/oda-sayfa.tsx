import { ArrowRight, Database, MonitorSmartphone, Server, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/dil";

// Oda: birden çok kişinin aynı anda konuştuğu şifreli sohbet. Bir oda her zaman bir sunucu
// ister; bu sayfa sunucunun ne olacağını kullanıcıya seçtirir. pounfy sunucu işletmez: odayı
// açan kişi seçtiği sunucunun işletenidir.
//
// Yönlendiriciden bağımsızdır. Her seçenek ayrı bir sayfadır, böylece her sayfanın içerik
// güvenlik politikası yalnızca gerektiği kadar ağa izin verir.

export type ServerChoice = {
  id: "cihaz" | "aktarici" | "supabase";
  /** Seçeneğin sayfası; yoksa henüz hazır değildir. */
  href?: string | undefined;
};

const CHOICES: Record<
  ServerChoice["id"],
  { icon: ReactNode; title: string; text: string; pros: string[]; cons: string[] }
> = {
  cihaz: {
    icon: <MonitorSmartphone size={20} aria-hidden="true" />,
    title: "bu cihaz",
    text: "Odayı açan telefon ya da bilgisayar sunucu olur. Kurulum yok.",
    pros: ["Hesap, kurulum, ek program yok.", "Mesajlar hiçbir yere kaydedilmez."],
    cons: [
      "Açan cihazın ekranı açık kalmalı; kapanırsa oda biter.",
      "Odayı açan ile üyeler birbirinin IP adresini görür.",
      "Bazı mobil ağlarda bağlantı kurulamaz.",
    ],
  },
  aktarici: {
    icon: <Server size={20} aria-hidden="true" />,
    title: "kendi aktarıcım",
    text: "Senin çalıştırdığın aktarıcı (bir bilgisayardaki küçük program) sunucu olur.",
    pros: [
      "Telefonlar uyusa da mesajlar aktarıcıda bekler.",
      "Üyeler birbirinin IP adresini görmez.",
    ],
    cons: [
      "Bir bilgisayarın açık kalması gerekir.",
      "Telefonlar için https adresi gerekir.",
      "Aktarıcıyı işleten IP adreslerini görür.",
    ],
  },
  supabase: {
    icon: <Database size={20} aria-hidden="true" />,
    title: "Supabase",
    text: "Kendi Supabase projen sunucu olur. Odanın bütün özellikleri burada.",
    pros: ["Roller, oda ayarları, herkes için silme.", "Cihazlar kapalıyken de çalışır."],
    cons: [
      "Supabase hesabı açıp kurulum dosyasını yüklemek gerekir.",
      "Sunucuyu işleten IP adreslerini ve mesaj zamanlarını görür.",
    ],
  },
};

export function OdaSayfa({ back, choices }: { back?: ReactNode; choices: ServerChoice[] }) {
  const t = useT();
  return (
    <section className="pt-4 max-sm:pt-0">
      {back}
      <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
        <Users size={14} aria-hidden="true" /> {t("gizli oda")}
      </p>
      <h1 className="pv-h1">{t("oda için bir sunucu seç")}</h1>
      <p className="pv-muted mb-6 max-w-[560px]">
        {t(
          "Odada birden çok kişi aynı anda konuşur. Bunun için mesajları dağıtan bir sunucu gerekir. pounfy sunucu işletmez: sunucuyu sen seçersin, odayı açan kişi o sunucunun işletenidir. Hangisini seçersen seç mesajlar cihazlarda şifrelenir.",
        )}
      </p>
      <div className="flex max-w-[560px] flex-col gap-3">
        {choices.map((c) => {
          const d = CHOICES[c.id];
          const body = (
            <>
              <div className="flex items-center gap-3">
                <span className="shrink-0">{d.icon}</span>
                <span className="flex-1">
                  <span className="block font-medium">{t(d.title)}</span>
                  <span className="pv-muted block text-sm">{t(d.text)}</span>
                </span>
                {c.href ? (
                  <ArrowRight size={16} aria-hidden="true" />
                ) : (
                  <span className="pv-muted shrink-0 text-xs">{t("hazırlanıyor")}</span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-[13px] max-sm:grid-cols-1">
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {d.pros.map((x) => (
                    <li key={x}>+ {t(x)}</li>
                  ))}
                </ul>
                <ul className="pv-muted m-0 flex list-none flex-col gap-1 p-0">
                  {d.cons.map((x) => (
                    <li key={x}>− {t(x)}</li>
                  ))}
                </ul>
              </div>
            </>
          );
          const cls =
            "block w-full rounded-[14px] border-[1.5px] border-[#111] bg-white px-5 py-4 text-left no-underline";
          return c.href ? (
            <a key={c.id} href={c.href} className={`${cls} hover:bg-[#FAFAFA]`}>
              {body}
            </a>
          ) : (
            <div key={c.id} className={`${cls} opacity-60`} aria-disabled="true">
              {body}
            </div>
          );
        })}
      </div>
      <p className="pv-muted mt-6 max-w-[560px] text-sm">
        {t(
          "Hiçbir seçenek bağımsız bir güvenlik denetiminden geçmedi. Hayati işler için denetlenmiş araçları kullan.",
        )}
      </p>
    </section>
  );
}
