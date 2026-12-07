# Kurulum

pounfy bir hizmet değil, yazılımdır. Bu depoyu kimse sizin için çalıştırmaz: kuran kişi,
kurduğu şeyin işleteni ve sorumlusudur (bkz. [Sorumluluk](#sorumluluk)).

İki ayrı parça vardır. Çoğu kişinin yalnızca birincisine ihtiyacı olur.

| Parça                         | İçinde ne var            | Sunucu | Veritabanı                   |
| ----------------------------- | ------------------------ | ------ | ---------------------------- |
| **A. Sunucusuz araçlar**      | Yakın, Mühür             | Hayır  | Hayır                        |
| **B. Sunucu isteyen araçlar** | Gizli oda, çalışma alanı | Evet   | Evet (Supabase / PostgreSQL) |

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

Bu parça bir veritabanı ve bir web sunucusu ister. Kuran kişi, başkalarının (şifreli)
mesajlarını taşıyan bir hizmetin işleteni olur.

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
