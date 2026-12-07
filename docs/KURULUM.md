# Kurulum

[English](SETUP.md) · **Türkçe**

pounfy bir hizmet değil, yazılımdır. Bu depoyu kimse sizin için çalıştırmaz: kuran kişi,
kurduğu şeyin işleteni ve sorumlusudur (bkz. [Sorumluluk](#sorumluluk)).

Üç ayrı parça vardır. Çoğu kişinin yalnızca birincisine ihtiyacı olur.

| Parça                          | İçinde ne var                               | Sunucu                     | Veritabanı                   |
| ------------------------------ | ------------------------------------------- | -------------------------- | ---------------------------- |
| **A. Sunucusuz araçlar**       | Yakın, Mühür, oda · bu cihaz (STUN'a sorar) | Hayır                      | Hayır                        |
| **B. Sunucu isteyen araçlar**  | Gizli oda (Supabase), çalışma alanı         | Evet                       | Evet (Supabase / PostgreSQL) |
| **C. Aktarıcı** (isteğe bağlı) | Mühür · aktarıcıyla, oda · kendi aktarıcım  | Küçük bir Node.js programı | Hayır                        |

Gerekenler: [Node.js](https://nodejs.org) 20 ya da üstü ve bu deponun bir kopyası.

```sh
npm install
npm test          # şifreleme testleri; hepsi geçmeli
```

## A. Sunucusuz araçlar (Yakın + Mühür)

Kurulacak bir sunucu yoktur. İki seçenek var:

### A1. Tek dosya (en basit)

```sh
npm run sunucusuz && npm run sunucusuz:tek
```

`dist-sunucusuz/tek/pounfy.html` oluşur. Bu tek dosyayı bilgisayarda çift tıklayarak açın;
USB bellekle taşıyın, e-postayla gönderin. Ağ, sunucu ya da kurulum gerektirmez.

- Dosyadan açılan sayfa bağlantı yerine **kod** verir; karşı taraf kodu kendi sayfasındaki
  kutuya yapıştırır.
- Telefonlar yerel dosyadan betik çalıştırmayı çoğunlukla engeller; telefon için A2'yi kullanın.
- Dosyanın değişmediğinden emin olmak için özetini karşılaştırın: `sha256sum pounfy.html`.

### A2. Statik klasör (telefonlar için)

```sh
npm run sunucusuz
```

`dist-sunucusuz/` klasörü düz dosyalardan oluşur. Onu **https** sunan herhangi bir statik
barındırmaya koyun (GitHub Pages, Cloudflare Pages, kendi web sunucunuz). Tarayıcılar
şifreleme özelliklerini yalnızca https üzerinde (ya da `localhost`ta) açar.

- Sayfa bir kez açıldıktan sonra internetsiz de açılır ve ana ekrana eklenebilir.
- Sayfa `connect-src 'none'` politikasıyla gelir: tarayıcı, sayfanın ağa veri göndermesini engeller.
- Statik dosya yayınlamak bir iletişim hizmeti işletmek değildir; yine de yayınladığınız
  adresten siz sorumlusunuz.

**GitHub Pages ile (hazır):** depoda `.github/workflows/sunucusuz.yml` vardır. Depo herkese
açıkken _Settings → Pages → Build and deployment → Source_ ayarını **GitHub Actions** yapın;
`main` dalına her gönderimde testler çalışır, geçerse klasör
`https://<kullanıcı>.github.io/<depo>/` adresinde yayınlanır. Tek dosyalık sürüm de
`…/tek/pounfy.html` adresinden indirilebilir.

Kendi bilgisayarınızda denemek için:

```sh
python3 -m http.server 4173 -d dist-sunucusuz     # http://localhost:4173
python3 sunucusuz/dene.py                         # isteğe bağlı: tarayıcıda uçtan uca deneme
```

## B. Sunucu isteyen araçlar (gizli oda, çalışma alanı)

Bu parça bir veritabanı ister. Kuran kişi, başkalarının (şifreli) mesajlarını taşıyan bir
hizmetin işleteni olur.

**Yalnızca gizli oda için kısa yol:** B1'i yapın (veritabanı), sonra sunucusuz paketteki
`oda/` sayfasında "Supabase"i seçip proje adresini ve publishable anahtarı yazın. Sayfa projeyi
dener ve odayı açar; B2 ve B3 gerekmez. Çalışma alanı için B2 ve B3 gerekir.

### B1. Veritabanı

1. [supabase.com](https://supabase.com) üzerinde bir proje açın (ücretsiz plan yeter) ya da
   Supabase'i kendi sunucunuzda çalıştırın. Hesabı siz açarsınız; bunu bir yapay zekâ asistanı
   sizin yerinize yapamaz.
2. Projede **SQL Editor**'ü açın, `docs/kurulum.sql` dosyasının tamamını yapıştırıp çalıştırın.
3. **Project Settings → API** sayfasından proje adresini ve "publishable / anon" anahtarını alın.

Kurulum dosyasını gerçek bir veritabanına dokunmadan denemek için:

```sh
npm i --no-save @electric-sql/pglite
node docs/dene-sql.mjs
```

### B2. Ayarlar

Depodaki `.env` dosyası bu deponun bağlı olduğu Lovable projesini gösterir. Kendi kurulumunuz
için altı satırın hepsini kendi projenizin değerleriyle değiştirin:

```
SUPABASE_URL=https://<proje>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<publishable anahtar>
SUPABASE_PROJECT_ID=<proje>
VITE_SUPABASE_URL=https://<proje>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable anahtar>
VITE_SUPABASE_PROJECT_ID=<proje>
```

Bu anahtar gizli değildir (tarayıcıya gider). **service_role** anahtarını hiçbir yere yazmayın;
gerekmez.

### B3. Derleme ve çalıştırma

```sh
npm run build
cd .output && npx wrangler dev -c server/wrangler.json     # http://localhost:8787
```

- Bu, siteyi kendi bilgisayarınızda açar. Başka cihazların bağlanabilmesi için sitenin **https**
  ile yayınlanması gerekir: `npx wrangler deploy -c server/wrangler.json` (Cloudflare hesabı ister)
  ya da `.output/` klasörünü Cloudflare Workers uyumlu başka bir yere koyun.
- Konular sayfası (`/konular`) ayrı tablolar ister ve bu kurulumun parçası değildir.

## C. Aktarıcı (Mühür'ü uzaktan kullanmak için, isteğe bağlı)

Mühür'de bağlantıyı siz taşırsınız. Aktarıcı kurarsanız mühürlü paketler onun üzerinden gider:
karşı taraf sayfayı açınca mesaj gelen kutusuna düşer. Aktarıcı tek dosyadır, bağımlılığı ve
veritabanı yoktur, diske bir şey yazmaz. Mesajları açamaz; ama bağlananların IP adresini görür
(bkz. `docs/TEHDIT-MODELI.md`). **Aktarıcıyı çalıştıran kişi onun işletenidir.**

### C1. Çalıştırma

```sh
ERISIM=uzun-ve-tahmin-edilemez-bir-anahtar PORT=8790 node aktarici/sunucu.mjs
node aktarici/dene.mjs      # isteğe bağlı: aktarıcının kendi testi
```

Program adresini ekrana yazar: `http://localhost:8790/a/<anahtar>`. `ERISIM` vermezseniz her
açılışta yeni bir anahtar üretilir (eski eşleşmeler o aktarıcıyı bulamaz); kalıcı kullanım için
`ERISIM` verin. Anahtarı depoya yazmayın.

### C2. Dışarıdan erişim (https)

Telefonlar ve https ile açılan sayfalar yalnızca **https** adresli aktarıcıya bağlanabilir.
Aktarıcının önüne https sağlayan bir şey koyun; örnekler:

- Bir sunucuda (VPS) [Caddy](https://caddyserver.com): `caddy reverse-proxy --from aktarici.ornek.com --to localhost:8790`
  (alan adı ister; sertifikayı kendisi alır).
- Evdeki bilgisayarda bir tünel (ör. Cloudflare Tunnel, Tailscale Funnel): alan adı gerekmez,
  tünel size bir https adresi verir.

Araya giren bu hizmet de IP adreslerini görür. Hesap açmak ve alan adı almak size aittir.

### C3. Kullanma

Aynı aktarıcı odalar için de kullanılır: `oda/` sayfasında "kendi aktarıcım"ı seçin, adresi
yazın, odayı açın ve "davet et" bağlantısını gönderin.

Mühür için:

1. `dist-sunucusuz/aktarici/` sayfasını (ya da `dist-sunucusuz/tek/pounfy-aktarici.html` dosyasını)
   açın. Dosyadan açılan sayfa `http://` adresli bir aktarıcıya da bağlanabilir; yerel ağda
   denemek için bu yeter.
2. "aktarıcı" kutusuna adresi yazıp kaydedin. Sayfa adresi dener; aktarıcı bulunamazsa kaydetmez.
3. "kişi ekle" ile davet oluşturun ve bağlantıyı karşı tarafa gönderin. Karşı taraf bağlantıyı
   açıp eşleşince yanıt aktarıcıdan kendiliğinden gelir. **Güvenlik kodunu karşılaştırın.**

Tarayıcıda uçtan uca deneme: `python3 sunucusuz/dene-aktarici.py` (dosyanın başındaki adımlarla).

## Yapay zekâ asistanıyla kurulum

Depoyu bir kod asistanına (ör. Claude) açıp "KURULUM.md'yi izleyerek kur ve test et" diyebilirsiniz.
Asistan için kurallar `AGENTS.md` dosyasının "Kurulum" bölümündedir. Asistanın yapamayacağı,
sizin yapmanız gerekenler: hesap açmak, ödeme yapmak, parola belirlemek, izin isteyen adımları
onaylamak.

## Sorumluluk

- Yazılım "olduğu gibi" sunulur; hiçbir garanti verilmez (bkz. `LICENSE`).
- Bağımsız güvenlik denetiminden geçmedi (bkz. `docs/TEHDIT-MODELI.md`).
- Başkaları için sunucu işleten kişi, bulunduğu ülkenin kurallarına (kayıt saklama, kişisel
  veri, yetkilendirme vb.) karşı kendisi sorumludur. Emin değilseniz bir hukukçuya danışın.
- Bu yazılımı kimseye zarar vermek ya da yasa dışı bir iş için kullanmayın.
