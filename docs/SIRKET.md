# pounfy · şirket alanı

Şirket içi, uçtan uca şifreli yazışma. Mesajları sunucu okuyamaz; anahtarlar
çalışanların cihazında durur.

## Nasıl çalışır

- **Cihaz anahtarı.** Her cihaz kendi X25519 anahtar çiftini üretir. Gizli anahtar
  tarayıcıda dışa aktarılamaz biçimde (IndexedDB) durur; sunucuya yalnızca açık anahtar gider.
- **Kanal anahtarı.** Her kanalın rastgele bir AES-256 anahtarı vardır. Bu anahtar kanaldaki
  her kişinin açık anahtarıyla ayrı ayrı şifrelenir ("sarılır") ve öyle saklanır.
- **Katılım.** Yönetici kişiye özel, tek kullanımlık, 7 gün geçerli bir davet bağlantısı
  üretir. Bağlantının gizli kısmı adresin `#` bölümündedir ve sunucuya yalnızca özeti gider.
  Katılan kişi "onay bekliyor" durumunda kalır; yönetici, kişinin ekranındaki 4 güvenlik
  kelimesini kendi ekranındakiyle karşılaştırıp onaylar. Böylece bağlantıyı ele geçiren biri
  fark edilir.
- **Çıkarma.** Biri alandan ya da kanaldan çıkarılınca kanal anahtarı yenilenir; çıkan kişi
  yeni mesajları açamaz.
- **Saklama.** Yönetici mesajların ne kadar tutulacağını seçer: 1, 7, 30, 90 gün ya da süresiz.

## Görevler

- Müdür (yönetici) bir kanalda görev açar, kanaldaki birine atar, isterse son tarih koyar.
- Safhalar: **yapılacak → yapılıyor → kontrolde → tamamlandı**.
- Atanan kişi "başladım" ve "bitti, kontrole gönder" der; isterse not ekler.
- Müdür kontrol eder: **onaylar** ya da ne düzeltilmesi gerektiğini yazarak **geri gönderir**.
- Her adım kim, ne zaman, hangi notla bilgisiyle geçmişe kaydedilir.
- Görev başlığı, açıklaması ve notlar kanal anahtarıyla şifrelidir. Sunucu yalnızca kime
  atandığını, safhayı ve tarihleri görür.

## Sunucu neyi görür, neyi görmez

| Görür                                     | Göremez                           |
| ----------------------------------------- | --------------------------------- |
| alan adı, üye adları/unvanları/rolleri    | mesaj içerikleri                  |
| kanal adları, kim hangi kanalda           | kanal anahtarları                 |
| görevin kime atandığı, safhası, tarihleri | görev başlığı, açıklaması, notlar |
| kimin ne zaman yazdığı, IP adresleri      | cihazların gizli anahtarları      |

## Kendi sunucunuza kurma

1. Bir Supabase projesi açın (ya da pgcrypto eklentili herhangi bir PostgreSQL).
2. `docs/sirket.sql` dosyasının tamamını SQL Editor'da bir kez çalıştırın.
3. Bu depodaki siteyi `VITE_SUPABASE_URL` ve `VITE_SUPABASE_PUBLISHABLE_KEY` değerleriyle
   kendi projenize yönlendirip derleyin (`bun install && bun run build`) ve yayınlayın.
4. `/sirket` adresinden alanınızı kurun; kuran kişi yönetici olur.

## Bilinen sınırlar (1. aşama)

- Üyelik tek cihaza bağlıdır. Tarayıcı verisi silinirse ya da cihaz kaybolursa yönetici
  kişiyi çıkarıp yeniden davet eder.
- Sonradan katılan kişi, katılmadan önce yenilenmiş anahtarla yazılmış eski mesajları açamaz.
- Yönetici olmayan bir kanaldan biri çıkarılırsa, anahtar o kanaldaki bir üyenin sonraki
  işleminde yenilenmelidir (otomatik yenileme 2. aşamada).
- Kod henüz bağımsız bir güvenlik denetiminden geçmedi. Hassas kullanımdan önce incelettirin.
