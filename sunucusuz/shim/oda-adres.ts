// Sunucusuz paketteki gizli oda (Supabase) adresi: oda/supabase/?kod=<kod>.
// src/lib/oda-adres.ts yerine kullanılır (sunucusuz/vite.config.ts → resolve.alias).
export function roomUrl(code: string) {
  return `${window.location.href.split(/[?#]/)[0]}?kod=${encodeURIComponent(code)}`;
}
