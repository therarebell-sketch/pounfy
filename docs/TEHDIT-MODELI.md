# Tehdit modeli: neye karşı korur, neye karşı korumaz

[English](THREAT-MODEL.md) · **Türkçe**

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

## Mühür · parolayla (varsayılan, eşleşme yok)

Kod: `src/lib/parola-muhur.ts`, `src/components/muhur-sayfa.tsx` (`SealBox`, `WordOpen`).

- Parolayı cihaz üretir: 512 kelimelik listeden 7 kelime (63 bit). Anahtar:
  PBKDF2-SHA256(sadeleştirilmiş parola, rastgele 16 bayt tuz, 600.000 tur) → HKDF-SHA256
  ("pervay/parola-muhur/v1") → AES-256-GCM (AAD "pm1"). Her mesajın tuzu ve anahtarı ayrıdır.
- Yazı 64/128/176/240 bayta tamamlanır ve `pm1~` bağlantısına dönüşür (en çok 3 SMS). Ses bir
  dosyadır (`PNFY1` + aynı biçim); boyu gizlenmez.
- Sayfa `connect-src 'none'` ile gelir. `src/test/parola-muhur.test.ts` içinde tarifi yalnızca
  `node:crypto` ile uygulayan bağımsız bir açıcı vardır.

**Korur:** bağlantıyı ya da dosyayı taşıyan (operatör, uygulama, aracı) parolayı bilmiyorsa içini
okuyamaz, değiştiremez. Taşıyan kime gönderildiğini görür.

**Korumaz / bilinen zayıflıklar**

- **Parola ile bağlantı birlikte ele geçerse mesaj açılır.** İleri gizlilik yoktur. Parola
  mesajla aynı kanaldan gönderilirse koruma kalmaz.
- **Kaba kuvvet:** bağlantıyı ele geçiren parolayı çevrimdışı deneyebilir. 63 bit ve her deneme
  için 600.000 tur PBKDF2 bunu çok pahalı kılar ama devlet ölçeğinde bir saldırgana karşı
  eşleşmeli yol daha güvenlidir.
- **Tekrar açma:** süresi dolana kadar parolayı bilen istediği kadar açar; "bir kez açılır"
  yalnızca eşleşmeli yolda geçerlidir. Süre, gönderenin cihaz saatine dayanır.
- **Kimlik:** "parolayı bilen biri mühürledi" demektir; kimin gönderdiğini kanıtlamaz.
- Ses dosyasının boyu, kaydın yaklaşık uzunluğunu belli eder.

## Mühür (eşleşmeyle, sunucusuz mühürlü mesaj)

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

## Mühür · aktarıcıyla (isteğe bağlı aktarıcı)

Kod: `aktarici/sunucu.mjs` (aktarıcı), `src/lib/muhur-aktarici.ts` (sayfanın aktarıcıyla konuşan
tek dosyası), `sunucusuz/aktarici/` (sayfa). Şifreleme Mühür'ün aynısıdır; değişen yalnızca
paketin taşınma yoludur.

**Nasıl çalışır**

- Aktarıcı, kullanıcının ya da güvendiği birinin çalıştırdığı küçük bir programdır. pounfy bir
  aktarıcı işletmez. Adresinde bir erişim anahtarı bulunur (`…/a/<anahtar>`).
- Davet, aktarıcının adresini taşır. Eşleşmenin iki posta kutusu (yön başına bir tane) ortak
  sırdan türetilir: `HKDF(sk, "pervay/mandal/kutu")` → `HMAC(…, 1 | 2)`'nin ilk 16 baytı.
  Eşleşme yanıtı, davetteki açık anahtarın özetinden türetilen bir kutuya bırakılır.
- Mühürlü paket bağlantı yerine aktarıcıdaki kutuya bırakılır; karşı taraf sayfayı açınca alır,
  kendi cihazına yazar ve aktarıcıdan siler. Paketler aktarıcıda yalnızca bellekte, en çok 72
  saat durur.
- Yalnızca bu sayfanın içerik güvenlik politikası ağa izin verir (`connect-src https: http:`);
  betik, stil ve diğer kaynaklar yine yalnızca sayfanın kendisinden yüklenir. Yakın ve aktarıcısız
  Mühür sayfaları `connect-src 'none'` olarak kalır.

**Korur**

- Aktarıcı ve yoldaki herkes için içerik Mühür'deki kadar kapalıdır: açılamaz, değiştirilemez,
  sahtesi üretilemez. Aktarıcıya mesaj metni, ad ya da anahtar gitmez.
- İki taraf birbirine bağlanmaz; birbirinin IP adresini görmez.
- Aktarıcı ele geçse bile eski mesajlar okunamaz (anahtarlar orada değildir).

**Korumaz / bilinen zayıflıklar**

- **Aktarıcı üst veriyi görür.** Bağlananların IP adresini, hangi kutunun ne zaman kullanıldığını
  ve paket boyutlarını görür; bir eşleşmenin iki kutusunu zamanlamadan birbirine bağlayabilir.
  Depodaki program kayıt tutmaz ama işleten kişi programı değiştirebilir. IP adresinizi
  aktarıcıdan da gizlemek isterseniz aktarıcıya Tor ya da VPN üzerinden bağlanmanız gerekir;
  pounfy bunu sizin yerinize yapmaz.
- **Aktarıcı paketleri silebilir, geciktirebilir, sırasını bozabilir.** 64'ten fazla paket
  kaybolursa yeniden eşleşmek gerekir. Aktarıcı kapanırsa bekleyen paketler kaybolur.
- **Kutu kimliğini bilen kutuyu okuyup silebilir.** Kimlik gizli sırdan türetilir ve yalnızca
  iki cihazda durur; ama aktarıcı ve (https kullanılmıyorsa) yoldaki herkes onu görür. Bu
  kişiler paketleri silebilir ya da kutuya çöp bırakabilir; mesajı yine açamaz.
- **Erişim anahtarı bir parola değildir.** Davet bağlantısının içinde açık durur; daveti gören
  aktarıcıyı kullanabilir. Anahtar yalnızca aktarıcının herkese açık bir hizmete dönüşmesini
  zorlaştırır.
- **Eşleşme yanıtı aktarıcıdan gelir.** Daveti ele geçiren biri sizden önce yanıt bırakabilir;
  bunu, Mühür'deki gibi, yalnızca güvenlik kodunu karşılaştırmak ortaya çıkarır.
- **Aktarıcıyı davet eden seçer.** Davetteki adres ekranda gösterilir; eşleşirseniz sayfanız o
  adrese bağlanır. Tanımadığınız bir adres görürseniz eşleşmeyin.
- **http aktarıcı.** `http://` adresli bir aktarıcıda kutu kimlikleri ve şifreli paketler yolda
  görünür (içerik yine kapalıdır). İnternet üzerinden kullanım için https gerekir.
- Bu sayfa ağa açıktır: sayfadaki bir hata, `connect-src 'none'` sayfalarında mümkün olmayan
  bir sızıntıya yol açabilir. En sıkı koruma gerekiyorsa aktarıcısız Mühür'ü kullanın.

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

## Oda: sunucuyu kullanıcı seçer

Oda (birden çok kişiyle sohbet) her zaman bir sunucu ister. `oda/` sayfası üç seçenek sunar;
pounfy hiçbirini işletmez. Odayı açan, seçtiği sunucunun işletenidir.

### Oda · bu cihaz

Kod: `src/components/yakin-sayfa.tsx` (`remote` kipi), `src/lib/yakin.ts`, sayfa `oda/cihaz/`.

- Yakın'ın grup sohbetinin internet üzerinden çalışan hali. Odayı açan cihaz sunucudur:
  her üye ona WebRTC veri kanalıyla (DTLS) bağlanır, mesajlar onun üzerinden dağıtılır.
- Bağlantı bilgisi (`pu1~` kodları) bir mesajlaşma uygulamasıyla gidip gelir. Herkese açık
  adres bir STUN sunucusundan (Cloudflare, Google) öğrenilir; aktarma (TURN) sunucusu yoktur.
- **Korur:** mesajlar hiçbir sunucuya uğramaz ve hiçbir yere yazılmaz; yoldaki kimse içeriği
  okuyamaz.
- **Korumaz:**
  - **STUN sunucusu** bağlanan cihazların IP adreslerini ve bir WebRTC bağlantısı kurulduğunu görür.
  - **Odayı açan ile her üye birbirinin IP adresini görür.** Üyeler birbirininkini görmez.
  - **Odayı açan cihaz bütün mesajları görür** (dağıtan odur).
  - Güvenlik kelimeleri 4 kelimedir (24 bit). Bağlantılar bir uygulamayla taşındığı için araya
    girme ihtimali yan yana QR okutmaktan yüksektir; kelimeleri telefonla arayıp karşılaştırın.
  - Ekran kapanırsa ya da sayfa arka plana giderse oda kopar. Bazı mobil ve şirket ağlarında
    bağlantı hiç kurulamaz.
  - Sayfa `connect-src 'none'` ile gelir, ama bu kural WebRTC'yi kapsamaz.
  - Odayı açan, ekstra gizli modu herkes için açabilir (Yakın'ın grubunda da). Bu yalnızca
    uygulamada uygulanır: değiştirilmiş bir uygulama kullanan üye onu kapatabilir.

### Oda · kendi aktarıcım

Kod: `src/lib/oda-aktarici.ts`, `src/components/oda-aktarici-sayfa.tsx`, `aktarici/sunucu.mjs`
(`/oda/` uçları), sayfa `oda/aktarici/`.

- Oda kodu ve parola cihazda üretilir. Anahtarlar Supabase odasındaki gibi türetilir
  (PBKDF2-SHA256 600.000 tur + HKDF). Aktarıcıdaki oda kutusunun kimliği
  `HMAC(iz anahtarı, "pervay/oda/aktarici/kutu")`'nun ilk 16 baytıdır; koddan tahmin edilemez.
- Mesaj ve mahlas birlikte AES-256-GCM ile şifrelenir (AAD: `pervay/oda/aktarici/v1|<kutu>`),
  256/512/1024/2048/4096 bayta tamamlanır. Aktarıcı paketleri seçilen süre (1, 6, 24 saat)
  boyunca bellekte tutar; okumak silmez, odadaki herkes okur. Oda başına en yeni 500 paket kalır.
- **Korur:** aktarıcı ve yoldakiler mesajı ve mahlası göremez, değiştiremez. Üyeler birbirinin
  IP adresini görmez.
- **Korumaz:**
  - **Anahtar değişmez, ileri gizlilik yoktur.** Parolayı öğrenen, aktarıcıda bekleyen bütün
    mesajları okur ve odaya yazabilir. **Katılma bağlantısı parolayı taşır.**
  - Odadaki herkes aynı anahtarı bilir: bir üye başka bir mahlasla yazabilir.
  - Aktarıcı IP adreslerini, kutu kimliğini, paket sayısını, boyunu ve zamanını görür;
    paketleri silebilir ya da geciktirebilir. Eski bir paketi yeniden sunarsa aynı mesaj
    kimliği yüzünden ikinci kez gösterilmez, ama aktarıcı yeniden başlatılırsa sıra baştan başlar.
  - Oda sayfası ağa açıktır (`connect-src https: http:`).
  - Odayı açan, ekstra gizli modu herkes için seçebilir; ayar katılma bağlantısında durur ve
    sonradan değişmez. Yalnızca uygulamada uygulanır.

### Gizli oda · Supabase (sunucu ister)

Kod: `src/lib/sifre.ts`, `src/routes/oda.$kod.tsx`, `docs/oda.sql`. Sunucusuz pakette
`oda/supabase/` sayfası aynı odayı açar: kullanıcı kendi Supabase proje adresini ve publishable
anahtarını girer (bu cihazda saklanır); yönlendirici ve istemci `sunucusuz/shim/` ile değiştirilir.
Bu sayfada odaya bağlı mühürlü mesaj (`/m`) yoktur.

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
