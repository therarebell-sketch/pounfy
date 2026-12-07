// Sunucusuz pakette src/integrations/supabase/client.ts yerine kullanılır. Supabase adresi ve
// "publishable / anon" anahtarı depodan değil, kullanıcının oda/supabase/ sayfasında girdiği
// değerlerden gelir (bu cihazda localStorage'da durur). Bu anahtar gizli değildir.
import { createClient } from "@supabase/supabase-js";

export const SUPABASE_KEY = "pervay-supabase";

function config(): { url: string; key: string } {
  try {
    const v = JSON.parse(localStorage.getItem(SUPABASE_KEY) ?? "null") as {
      url?: unknown;
      key?: unknown;
    } | null;
    if (v && typeof v.url === "string" && typeof v.key === "string")
      return { url: v.url, key: v.key };
  } catch {
    // bozuk kayıt
  }
  return { url: "https://ayarlanmamis.invalid", key: "yok" };
}

const { url, key } = config();
const opaque = key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");

export const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      // Yeni Supabase anahtarları JWT değildir; Bearer olarak gönderilmez.
      if (opaque && headers.get("Authorization") === `Bearer ${key}`)
        headers.delete("Authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    },
  },
});
