import { ArrowRight, Database, KeyRound, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useT } from "@/lib/dil";
import { newRoomCode, validRoomCode } from "@/lib/oda-aktarici";
import { strongPassword } from "@/lib/sifre";

// Oda · Supabase: giriş. Kullanıcı kendi Supabase projesinin adresini ve "publishable / anon"
// anahtarını girer (bu cihazda saklanır, gizli değildir), sonra oda açar ya da bir odaya katılır.
// Odanın kendisi sitedeki gizli odanın aynısıdır (src/routes/oda.$kod.tsx).

export const SUPABASE_KEY = "pervay-supabase";
export type SupabaseConfig = { url: string; key: string };

export function supabaseConfig(): SupabaseConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(SUPABASE_KEY) ?? "null") as {
      url?: unknown;
      key?: unknown;
    } | null;
    return v && typeof v.url === "string" && typeof v.key === "string"
      ? { url: v.url, key: v.key }
      : null;
  } catch {
    return null;
  }
}

const cleanUrl = (input: string) => {
  const url = input.trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+$/.test(url) ? url : null;
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Projeye ulaşılıyor mu, anahtar kabul ediliyor mu, oda işlevleri kurulmuş mu? */
async function checkProject(url: string, key: string): Promise<string | null> {
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) headers["Authorization"] = `Bearer ${key}`;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/room_poll`, {
      method: "POST",
      headers,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      body: JSON.stringify({
        p_code: "0".repeat(64),
        p_password: "deneme",
        p_member: "00000000-0000-0000-0000-000000000000",
        p_after: 0,
      }),
    });
    const body = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
    if (res.status === 401 || res.status === 403)
      return "Anahtar kabul edilmedi. Project Settings → API sayfasındaki publishable (anon) anahtarı yapıştır.";
    if (body?.code === "PGRST202" || res.status === 404)
      return "Oda işlevleri bu projede yok. Depodaki docs/kurulum.sql dosyasını projenin SQL Editor'ünde çalıştır.";
    if (body?.error === "parola_yanlis") return null;
    return "Proje beklenmeyen bir yanıt verdi. Kurulum dosyasının tamamını çalıştırdığından emin ol.";
  } catch {
    return "Bu adrese ulaşılamadı. Adresi kontrol et.";
  }
}

export function OdaSupabaseGiris({ back }: { back?: ReactNode }) {
  const t = useT();
  const [config, setConfig] = useState(supabaseConfig);
  const [editing, setEditing] = useState(!config);
  const [url, setUrl] = useState(config?.url ?? "");
  const [key, setKey] = useState(config?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const here = () => window.location.href.split(/[?#]/)[0]!;
  const go = (roomCode: string, password?: string) => {
    window.location.href = `${here()}?kod=${encodeURIComponent(roomCode)}${
      password ? `#p=${encodeURIComponent(password)}` : ""
    }`;
  };

  return (
    <section className="pt-4 max-sm:pt-0">
      {back}
      <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
        <Database size={14} aria-hidden="true" /> {t("oda · Supabase")}
      </p>
      <h1 className="pv-h1">{t("kendi Supabase projende oda")}</h1>
      <p className="pv-muted mb-6 max-w-[560px]">
        {t(
          "Odanın sunucusu senin Supabase projendir. Odanın bütün özellikleri burada: roller, oda ayarları, herkes için silme. Mesajlar ve mahlaslar bu cihazda şifrelenir; sunucu yalnızca şifreli metni görür.",
        )}
      </p>

      {editing ? (
        <form
          className="flex max-w-[480px] flex-col gap-1.5"
          onSubmit={async (e) => {
            e.preventDefault();
            const u = cleanUrl(url);
            const k = key.trim();
            if (!u) {
              setError("Adres https:// ile başlamalı, ör. https://abcd.supabase.co");
              return;
            }
            setBusy(true);
            setError(null);
            const problem = await checkProject(u, k);
            setBusy(false);
            if (problem) {
              setError(problem);
              return;
            }
            const c = { url: u, key: k };
            try {
              localStorage.setItem(SUPABASE_KEY, JSON.stringify(c));
            } catch {
              // depolama kapalı
            }
            setConfig(c);
            setEditing(false);
          }}
        >
          <label htmlFor="os-url" className="text-sm font-medium">
            {t("Supabase proje adresi")}
          </label>
          <input
            id="os-url"
            className="pv-input"
            placeholder="https://abcd.supabase.co"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <label htmlFor="os-key" className="mt-3 text-sm font-medium">
            {t("publishable (anon) anahtar")}
          </label>
          <input
            id="os-key"
            className="pv-input font-mono text-sm"
            placeholder="sb_publishable_…"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <p className="pv-muted m-0 text-[13px]">
            {t(
              "İkisi de Project Settings → API sayfasında. Bu anahtar gizli değildir. service_role anahtarını asla girme.",
            )}
          </p>
          <div className="mt-3 flex gap-2">
            <button type="submit" className="pv-btn" disabled={busy || !url.trim() || !key.trim()}>
              {busy ? t("deneniyor…") : t("kaydet")}
            </button>
            {config && (
              <button type="button" className="pv-btn-secondary" onClick={() => setEditing(false)}>
                {t("vazgeç")}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="m-0 mt-2 text-sm">
              {t(error)}
            </p>
          )}
          <p className="pv-muted m-0 mt-4 text-[13px]">
            {t(
              "Henüz projen yoksa: supabase.com'da ücretsiz bir proje aç, depodaki docs/kurulum.sql dosyasını SQL Editor'de çalıştır. Ayrıntı: docs/KURULUM.md, B bölümü.",
            )}
          </p>
        </form>
      ) : (
        config && (
          <>
            <p className="m-0 mb-6 flex max-w-[480px] items-center gap-2 rounded-[10px] border border-[#E2E2E2] px-3 py-2 text-sm">
              <Database size={15} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">
                {t("sunucu: {x}", { x: hostOf(config.url) })}
              </span>
              <button type="button" className="pv-link text-sm" onClick={() => setEditing(true)}>
                {t("değiştir")}
              </button>
            </p>
            <div className="flex max-w-[480px] flex-col gap-3">
              <button
                type="button"
                className="pv-btn h-[50px]"
                onClick={() => go(newRoomCode(), strongPassword())}
              >
                <Plus size={16} aria-hidden="true" /> {t("yeni oda aç")}
              </button>
              <p className="pv-muted m-0 text-[13px]">
                {t("Oda kodu ve parola bu cihazda üretilir; sonraki adımda mahlasını yazarsın.")}
              </p>
              <form
                className="mt-4 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const c = code.trim().toLowerCase();
                  if (validRoomCode(c)) go(c);
                }}
              >
                <label className="sr-only" htmlFor="os-kod">
                  {t("oda kodu")}
                </label>
                <input
                  id="os-kod"
                  className="pv-input min-w-0 flex-1"
                  placeholder={t("katılacağın odanın kodu")}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button
                  type="submit"
                  className="pv-btn-secondary"
                  disabled={!validRoomCode(code.trim().toLowerCase())}
                >
                  <KeyRound size={16} aria-hidden="true" /> {t("katıl")}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </form>
            </div>
          </>
        )
      )}

      <div className="mt-8 max-w-[560px] rounded-[12px] border border-[#D6D6D6] px-4 py-3 text-[13px]">
        <p className="m-0 mb-1.5 font-medium">{t("göze aldıkların")}</p>
        <ul className="pv-muted m-0 flex list-disc flex-col gap-1 pl-4">
          <li>
            {t(
              "Supabase projesinin sahibi odanın işletenidir. Sunucu, kimin ne zaman hangi IP adresinden bağlandığını, odadaki kişi sayısını ve mesaj zamanlarını görür.",
            )}
          </li>
          <li>{t("Odanın anahtarı değişmez. Parolayı öğrenen, odadaki bütün mesajları okur.")}</li>
          <li>{t("Bu sayfa yalnızca girdiğin Supabase adresine bağlanır.")}</li>
        </ul>
      </div>
    </section>
  );
}
