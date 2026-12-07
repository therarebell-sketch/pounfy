# pounfy

[English](README.md) · **Türkçe**

[![pounfy tanıtım filmi (57 sn, sessiz)](media/pounfy-promo-tr.gif)](media/pounfy-promo-tr.mp4)

Tam video: [media/pounfy-promo-tr.mp4](media/pounfy-promo-tr.mp4)

İnternet ve sunucu olmadan da çalışan, açık kaynak şifreli iletişim araçları.
Hesap yok, kurulum yok, kazanç amacı yok.

> **Durum: deneysel.** Bağımsız bir güvenlik denetiminden geçmedi. Neye karşı koruduğu ve
> korumadığı [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md) dosyasında açıkça yazıyor.
> Hayati işler için denetlenmiş, yerleşik araçları kullanın.

pounfy bir **hizmet değil, yazılımdır.** Bu depo kimsenin mesajını taşımaz ya da saklamaz;
araçları isteyen kendi cihazında ya da kendi sunucusunda çalıştırır.

## Araçlar

| Araç                    | Ne yapar                                                                                                                                                                                                                                                    | Sunucu            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| **Yakın**               | Yan yanaki cihazlar QR okutarak internetsiz, doğrudan konuşur: mesaj, dosya, sesli not, grup.                                                                                                                                                               | Gerekmez          |
| **Mühür**               | Yazıyı ya da sesi cihazda şifreler. Yazı kısa bir bağlantıya (SMS, QR, istediğin uygulama), ses bir dosyaya dönüşür; cihazın ürettiği 7 kelimelik parolayı ayrıca söylersin. Biriyle bir kez eşleşirsen her mesajda anahtarı değişen daha güçlü yol açılır. | Gerekmez          |
| **Mühür · aktarıcıyla** | Aynı şifreleme, uzaktan: mühürlü paket bağlantı yerine sizin çalıştırdığınız küçük bir aktarıcıya bırakılır, karşı taraf oradan alır. Aktarıcı açamaz; IP adresini görür.                                                                                   | Kendi aktarıcınız |
| **Gizli oda**           | Birden çok kişiyle şifreli sohbet. Sunucu ister, sen seçersin: bu cihaz (telefon ya da bilgisayar), kendi aktarıcın ya da kendi Supabase projen. Sunucu içeriği göremez.                                                                                    | Gerekir           |
| **Çalışma alanı**       | Kalıcı şifreli kanallar ve görev takibi.                                                                                                                                                                                                                    | Gerekir           |

Emek **Yakın**, **Mühür** ve odalara veriliyor. Çalışma alanı çalışır durumda ama "olduğu gibi"
duruyor; kendi sunucusuna kurmak isteyenler için.

### Yakın

Şebeke çöktüğünde bile çalışır: bir telefon hotspot açar, diğeri bağlanır, QR okutulur.
Mesajlar hiçbir sunucuya uğramaz.

![Yakın: araçlar, güvenlik kelimeleri, sohbet](docs/gorsel/yakin.png)

### Mühür

"kırmızı araba evin önünde" cümlesi telefonunda şifrelenir ve kısa bir bağlantıya dönüşür;
sesli mesaj bir dosyaya. Telefon yalnızca şebeke çekiyorsa bağlantı SMS ile, hiç çekmiyorsa QR
ya da kâğıtla gider. Cihaz 7 kelimelik bir parola üretir; onu karşı tarafa ayrıca söylersin
(telefonla, yüz yüze). Taşıyan kime gönderdiğini görür, ne yazdığını göremez. Sık yazıştığın
biriyle bir kez eşleşirsen daha güçlü yol açılır: her mesajda yeni anahtar, her bağlantı bir kez.

![Mühür: yazı, parola ve mühürlü bağlantı, açılan mesaj](docs/gorsel/muhur.png)

## Hemen dene (sunucusuz araçlar)

```sh
npm install
npm run sunucusuz && npm run sunucusuz:tek
```

- `dist-sunucusuz/tek/pounfy.html`: iki araç tek dosyada, ağa kapalı. Bilgisayarda çift tıklayıp açın.
- `dist-sunucusuz/tek/pounfy-aktarici.html`: aktarıcılı Mühür, tek dosyada.
- `node aktarici/sunucu.mjs`: kendi aktarıcınız (isteğe bağlı; bkz. KURULUM.md → C).
- `dist-sunucusuz/`: aynı araçların statik klasörü. https sunan herhangi bir yere koyun;
  telefonlarda böyle kullanılır, bir kez açıldıktan sonra internetsiz çalışır.

**Tarayıcılar:** Mühür, WebCrypto'da X25519 ister: Chrome 133+, Safari / iOS 17+, Firefox 130+,
Samsung Internet 29+. Daha eski bir tarayıcıda sayfa çalışmak yerine bunu söyler.

Ayrıntı, sunucu isteyen araçların kurulumu ve yapay zekâ asistanıyla kurulum:
[docs/KURULUM.md](docs/KURULUM.md).

## Nasıl çalışır (kısaca)

- **Mühür:** X25519 ile eşleşme; mesajlarda Signal'in herkese açık
  [Double Ratchet](https://signal.org/docs/specifications/doubleratchet/) tarifi
  (HKDF-SHA256, HMAC-SHA256, AES-256-GCM). Yeni bir protokol icat edilmedi. Kod küçük ve tek
  dosyada: [`src/lib/mandal.ts`](src/lib/mandal.ts). Testlerden biri paketi bu kodu hiç
  kullanmadan, yalnızca tarife göre açar.
- **Yakın:** WebRTC veri kanalı (DTLS), STUN/TURN sunucusu olmadan; bağlantı bilgisi QR ile.
- **Ağ kilidi:** sunucusuz sayfalar `connect-src 'none'` politikasıyla gelir; tarayıcı,
  sayfanın ağa veri göndermesini engeller.
- **Odalar:** "bu cihaz", Yakın'ın grup sohbetinin internet üzerinden çalışan halidir (WebRTC;
  herkese açık adres için bir STUN sunucusuna sorulur; üyeler ile odayı açan birbirinin IP
  adresini görür). "Kendi aktarıcım", şifreli oda paketlerini aktarıcında 1–24 saat tutar.
  Ayrıntı: [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md#oda-sunucuyu-kullanıcı-seçer).
- **Gizli oda (Supabase):** parolayı cihaz üretir; PBKDF2 (600.000 tur) + HKDF + AES-256-GCM. Sunucu
  yalnızca şifreli metni ve özetleri görür.

Yalnızca tarayıcının kendi şifreleme kitaplığı (WebCrypto) kullanılır.

## Test

```sh
npm test                                  # birim testleri (şifreleme dahil)
node docs/dene-sql.mjs                    # veritabanı kurulumu (bkz. KURULUM.md)
python3 sunucusuz/dene.py                 # tarayıcıda uçtan uca (Mühür, eşleşmeyle)
python3 sunucusuz/dene-parola.py          # tarayıcıda uçtan uca (Mühür, parolayla; yazı ve ses)
python3 sunucusuz/dene-yakin.py           # tarayıcıda uçtan uca (Yakın)
node aktarici/dene.mjs                    # aktarıcı
python3 sunucusuz/dene-aktarici.py        # tarayıcıda uçtan uca (Mühür + aktarıcı)
python3 sunucusuz/dene-oda-cihaz.py       # oda · bu cihaz (3 kişi)
python3 sunucusuz/dene-oda-aktarici.py    # oda · kendi aktarıcım (3 kişi)
python3 sunucusuz/dene-oda-supabase.py    # oda · Supabase (Supabase taklit edilerek)
```

## Katkı ve inceleme

En çok ihtiyaç duyulan şey şifreleme kodunun incelenmesi. `src/lib/mandal.ts` yaklaşık 550
satırdır. Güvenlik açığı bildirmek için: [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md#açık-bildirme).

## Lisans ve sorumluluk

[AGPL-3.0-or-later](LICENSE). Yazılım "olduğu gibi" sunulur, hiçbir garanti verilmez.
Kendi sunucusunda başkalarına hizmet veren kişi, o hizmetin işleteni ve bulunduğu ülkenin
kurallarına karşı sorumlusudur. Bu yazılımı kimseye zarar vermek için kullanmayın.
