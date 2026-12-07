// Gizli odanın paylaşılan adresi. Sitede /oda/<kod>; sunucusuz pakette bu dosyanın yerine
// sunucusuz/shim/oda-adres.ts kullanılır (oda/supabase/?kod=<kod>).
export function roomUrl(code: string) {
  return typeof window === "undefined" ? `/oda/${code}` : `${window.location.origin}/oda/${code}`;
}
