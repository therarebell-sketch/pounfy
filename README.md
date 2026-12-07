# pounfy

İnternet ve sunucu olmadan da çalışan, açık kaynak şifreli iletişim araçları.
Hesap yok, kurulum yok, kazanç amacı yok.

> **Durum: deneysel.** Bağımsız bir güvenlik denetiminden geçmedi. Neye karşı koruduğu ve
> korumadığı [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md) dosyasında açıkça yazıyor.
> Hayati işler için denetlenmiş, yerleşik araçları kullanın.

pounfy bir **hizmet değil, yazılımdır.** Bu depo kimsenin mesajını taşımaz ya da saklamaz;
araçları isteyen kendi cihazında ya da kendi sunucusunda çalıştırır.

## Araçlar

| Araç                    | Ne yapar                                                                                                                                                                  | Sunucu            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| **Yakın**               | Yan yanaki cihazlar QR okutarak internetsiz, doğrudan konuşur: mesaj, dosya, sesli not, grup.                                                                             | Gerekmez          |
| **Mühür**               | İki kişi bir kez eşleşir; sonra her mesaj cihazda yeni bir anahtarla şifrelenip kısa bir bağlantıya dönüşür. Bağlantı SMS, QR, e-posta ya da elden taşınır.               | Gerekmez          |
| **Mühür · aktarıcıyla** | Aynı şifreleme, uzaktan: mühürlü paket bağlantı yerine sizin çalıştırdığınız küçük bir aktarıcıya bırakılır, karşı taraf oradan alır. Aktarıcı açamaz; IP adresini görür. | Kendi aktarıcınız |
| **Gizli oda**           | Kod ve parolayla açılan geçici, şifreli sohbet odası; sunucu içeriği göremez.                                                                                             | Gerekir           |
| **Çalışma alanı**       | Kalıcı şifreli kanallar ve görev takibi.                                                                                                                                  | Gerekir           |

Emek **Yakın** ve **Mühür**'e veriliyor. Gizli oda ve çalışma alanı çalışır durumda ama
"olduğu gibi" duruyor; kendi sunucusuna kurmak isteyenler için.

### Yakın

Şebeke çöktüğünde bile çalışır: bir telefon hotspot açar, diğeri bağlanır, QR okutulur.
Mesajlar hiçbir sunucuya uğramaz.

![Yakın: araçlar, güvenlik kelimeleri, sohbet](docs/gorsel/yakin.png)

### Mühür

"kırmızı araba evin önünde" cümlesi, yalnızca eşleştiğiniz kişinin bir kez açabileceği kısa
bir bağlantıya dönüşür. Telefon yalnızca şebeke çekiyorsa SMS ile, hiç çekmiyorsa QR ya da
kâğıtla gider. Taşıyan kişi ya da operatör içini göremez.

![Mühür: eşleşme, mühürlenmiş bağlantı, açılan mesaj](docs/gorsel/muhur.png)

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
- **Gizli oda:** parolayı cihaz üretir; PBKDF2 (600.000 tur) + HKDF + AES-256-GCM. Sunucu
  yalnızca şifreli metni ve özetleri görür.

Yalnızca tarayıcının kendi şifreleme kitaplığı (WebCrypto) kullanılır.

## Test

```sh
npm test                                  # birim testleri (şifreleme dahil)
node docs/dene-sql.mjs                    # veritabanı kurulumu (bkz. KURULUM.md)
python3 sunucusuz/dene.py                 # tarayıcıda uçtan uca (Mühür)
python3 sunucusuz/dene-yakin.py           # tarayıcıda uçtan uca (Yakın)
```

## Katkı ve inceleme

En çok ihtiyaç duyulan şey şifreleme kodunun incelenmesi. `src/lib/mandal.ts` yaklaşık 470
satırdır. Güvenlik açığı bildirmek için: [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md#açık-bildirme).

## Lisans ve sorumluluk

[AGPL-3.0-or-later](LICENSE). Yazılım "olduğu gibi" sunulur, hiçbir garanti verilmez.
Kendi sunucusunda başkalarına hizmet veren kişi, o hizmetin işleteni ve bulunduğu ülkenin
kurallarına karşı sorumlusudur. Bu yazılımı kimseye zarar vermek için kullanmayın.

---

**English, briefly.** pounfy is a set of open-source (AGPL) encrypted communication tools that
work without internet and without a server. _Nearby_ connects devices on the same Wi-Fi/hotspot
directly over WebRTC using QR codes. _Seal_ pairs two people once, then turns each message into
a short link encrypted with a fresh key (Signal's public Double Ratchet recipe on WebCrypto);
you carry the link by SMS, QR, email or paper. Build with `npm run sunucusuz` (static folder)
or `npm run sunucusuz:tek` (single HTML file). **Experimental and not independently audited** —
see [docs/TEHDIT-MODELI.md](docs/TEHDIT-MODELI.md). The UI is available in Turkish and English.

Bu depo [Lovable](https://lovable.dev) ile de düzenlenebilir; `main` dalına gönderilen
değişiklikler oraya yansır.
