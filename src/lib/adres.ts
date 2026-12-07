// Paylaşılan kodların bağlantıya çevrilmesi. Kod hep # işaretinden sonra durur; bu kısım
// tarayıcıdan sunucuya hiç gönderilmez.

/** Sayfa diskteki tek bir dosyadan mı açıldı? (O zaman bağlantı başka cihazda işe yaramaz.) */
export const fromFile = () => typeof window !== "undefined" && window.location.protocol === "file:";

/**
 * Kodu, bu sayfayı açan bir bağlantıya çevirir: sitede /yakin ya da /muhur, sunucusuz pakette
 * klasörün adresi. Sayfa diskteki dosyadan açıldıysa yalnızca kodu döndürür; karşı taraf onu
 * kendi sayfasına yapıştırır.
 */
export function shareLink(code: string) {
  if (fromFile()) return code;
  return `${window.location.href.split("#")[0]}#${code}`;
}
