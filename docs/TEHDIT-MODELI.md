# Tehdit modeli: neye karşı korur, neye karşı korumaz

Bu belge pounfy araçlarının güvenlik iddialarını ve sınırlarını yazar. Burada yazmayan bir
koruma vaat edilmiyor demektir.

**Durum: bağımsız bir güvenlik denetiminden geçmedi.** Şifreleme kodunun büyük kısmı bir
yapay zekâ asistanıyla yazıldı ve henüz hiçbir uzman tarafından incelenmedi. Hayatınız,
özgürlüğünüz ya da işiniz buna bağlıysa denetlenmiş, yerleşik araçları kullanın. İnceleme ve
hata bildirimi için bkz. [Açık bildirme](#açık-bildirme).

## Ortak sınırlar (bütün araçlar)

- **Ele geçmiş cihaz.** Cihazda casus yazılım varsa ya da kilidi açık cihaz başkasının elindeyse
  ekranda görünen her şeyi o da görür. Hiçbir araç bunu çözmez.
- **Ekran görüntüsü ve fotoğraf.** Engellenemez. "Ekstra gizli mod" yalnızca zorlaştırır;
  bir güvenlik sınırı değildir.
- **Karşı taraf.** Mesajı alan kişi onu kopyalayabilir, fotoğrafını çekebilir.
- **Kodun teslimi.** Bir web sayfası, kodunu her açılışta yayınlandığı yerden alır. Sayfayı
  yayınlayan (ya da yayın yerini ele geçiren) kodu değiştirebilir. Buna karşı: tek dosyalık
  sürümü (`pounfy.html`) indirip özetini karşılaştırın ve hep o dosyayı kullanın.
- **Tarayıcı deposu.** Anahtarlar tarayıcının yerel deposunda durur. Tarayıcı verilerini silmek
  eşleşmeleri de siler; aynı tarayıcı profilini kullanan başka biri onlara erişir.

## Mühür (sunucusuz mühürlü mesaj)

Kod: `src/lib/mandal.ts`, `src/lib/muhur-kisiler.ts`, `src/components/muhur-sayfa.tsx`.

**Nasıl çalışır**

- Eşleşme: iki cihaz birer X25519 anahtarı üretir, açık anahtarları QR ya da bağlantıyla değiş
  tokuş eder. Ortak sır HKDF-SHA256 ile türetilir.
- Mesajlar: Signal'in herkese açık Double Ratchet tarifi (başlık şifrelemesi olmadan).
  Her mesaj ayrı bir anahtarla, AES-256-GCM ile şifrelenir; yanıtlaştıkça DH anahtarları yenilenir.
- İçerik 64/128/192/256 bayta tamamlanır; bağlantı en çok 3 SMS uzunluğundadır.
- Sayfa `connect-src 'none'` içerik güvenlik politikasıyla yayınlanır: tarayıcı, sayfanın ağa
  veri göndermesini engeller.

**Korur**

- Bağlantıyı taşıyan ya da ele geçiren (operatör, mesajlaşma uygulaması, aracı kişi) içeriği
  okuyamaz, değiştiremez, sahtesini üretemez.
- İleri gizlilik: bir mesaj açıldıktan sonra anahtarı silinir. Cihaz sonradan ele geçse bile
  daha önce açılmış mesajların bağlantıları çözülemez.
- Tekrar: aynı bağlantı ikinci kez açılamaz.
- Mesajın uzunluğu (dört kademe dışında) sızmaz.

**Korumaz / bilinen zayıflıklar**

- **Eşleşme sırasında araya girme.** Davet ve yanıt güvenilmeyen bir kanaldan gönderilirse
  araya giren biri iki tarafla ayrı ayrı eşleşebilir. Bunu yalnızca **30 haneli güvenlik
  kodunu** karşılaştırmak ortaya çıkarır. Yüz yüze QR okutmak en güvenli yoldur.
- **Üst veri.** Bağlantıyı taşıyan kanal kimin kime ne zaman bir şey gönderdiğini görür.
  Paketin başında her yanıtlaşmada değişen bir açık anahtar ve sayaçlar açık durur; aynı
  yöndeki art arda mesajlar birbirine bağlanabilir.
- **Kaybolan mesajlar.** Aynı yönde 64'ten fazla mesaj kaybolursa sonrakiler açılamaz;
  yeniden eşleşmek gerekir.
- **Cihazdaki durum şifresizdir.** Oturum anahtarları tarayıcı deposunda açık durur. Cihazı ele
  geçiren, o andan sonraki mesajları okuyabilir ve sizin adınıza mesaj mühürleyebilir.
- **Kimlik.** "Doğrulandı" yalnızca "eşleştiğiniz cihazdan geldi" demektir; o cihazı kimin
  kullandığını kanıtlamaz.
- **Tek cihaz.** Eşleşme bir tarayıcıya bağlıdır; başka cihaza taşınamaz, yedeklenemez.
- Kuantum bilgisayarlara dayanıklı değildir (X25519).

## Yakın (internetsiz doğrudan sohbet)

Kod: `src/lib/yakin.ts`, `src/components/yakin-sayfa.tsx`.

- Aynı Wi-Fi ya da hotspot'taki cihazlar WebRTC veri kanalıyla (DTLS) doğrudan bağlanır.
  STUN/TURN sunucusu kullanılmaz; bağlantı bilgisi QR ile elden ele geçer.
- **Korur:** mesajlar hiçbir sunucuya uğramaz ve hiçbir yere yazılmaz; aynı ağdaki başka
  cihazlar içeriği okuyamaz.
- **Korumaz:** aynı ağdaki herkes iki cihazın birbiriyle konuştuğunu görebilir. Güvenlik
  kelimeleri yalnızca 4 kelimedir (24 bit): QR'ları yüz yüze okutmayan ve araya giren güçlü
  bir saldırgana karşı yeterli değildir; kodları yan yanayken okutun. Grupta mesajlar davet
  eden cihaz üzerinden dağıtılır; o cihaz gruptaki her mesajı görür.

## Gizli oda (sunucu ister)

Kod: `src/lib/sifre.ts`, `src/routes/oda.$kod.tsx`, `docs/oda.sql`.

- Oda parolasını cihaz üretir (yaklaşık 99 bit). Paroladan PBKDF2-SHA256 (600.000 tur) ve HKDF
  ile giriş anahtarı, AES-256-GCM anahtarı ve mahlas izi anahtarı türetilir. Sunucu yalnızca
  oda kodunun özetini, giriş anahtarının bcrypt özetini ve şifreli metinleri görür.
- **Korur:** sunucuyu işleten ya da veritabanını ele geçiren, mesajları ve mahlasları okuyamaz.
- **Korumaz / zayıflıklar:**
  - **Anahtar değişmez, ileri gizlilik yoktur.** Parolayı öğrenen, odadaki bütün mesajları
    okur ve odaya girer. Parola bağlantıyla paylaşılıyorsa bağlantıyı gören de öyle.
  - **Sunucuyu işleten** kodu değiştirip parolayı çalabilir (bkz. kodun teslimi); ayrıca kimin
    ne zaman hangi IP adresinden bağlandığını, odadaki kişi sayısını ve mesaj zamanlarını görür.
  - "Kilit zorunlu" ve "ekstra gizli mod" ayarları yalnızca tarayıcıda uygulanır.
  - Odadaki herkes aynı anahtarı bilir: bir üye başka bir mahlasla mesaj atabilir.
  - Odaya bağlı mühürlü mesaj (`/m`) da aynı oda anahtarını kullanır; ileri gizliliği yoktur.

## Çalışma alanı (sunucu ister)

Kod: `src/lib/sirket.ts`, `docs/sirket.sql`, ayrıntı: `docs/SIRKET.md`.

- Her cihazın dışarı aktarılamayan bir X25519 anahtarı vardır; kanal anahtarları üyelere ayrı
  ayrı sarılır, üye çıkarılınca yenilenir.
- **Korumaz:** sunucu alan adını, üyelerin adını ve rolünü, kanal adlarını, kimin hangi kanalda
  olduğunu ve mesaj zamanlarını görür. Her mesajda değişen anahtar yoktur. Yönetici onayı
  4 güvenlik kelimesine dayanır.

## Açık bildirme

Bir güvenlik açığı bulduysanız lütfen herkese açık bir kayıt açmadan önce depo sahibine özelden
ulaşın (GitHub'da "Security" sekmesi → "Report a vulnerability"). İnceleme yapan herkese
teşekkür borçluyuz; bulunan her açık bu belgeye ve sürüm notlarına yazılır.
