import { ArrowRight, Radio, Server, ShieldCheck, Stamp, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/dil";

// "Nasıl çalışır": araçların ne yaptığını ve teknik olarak nasıl çalıştığını anlatan sayfa.
// Buradaki her iddia docs/TEHDIT-MODELI.md ile ve kodla uyumlu olmalı; birini değiştiren
// diğerini de değiştirir. Yönlendiriciden bağımsızdır: sitede /nasil, sunucusuz pakette nasil/.

type Row = [term: string, text: string];

function Tech({ rows }: { rows: Row[] }) {
  const t = useT();
  return (
    <dl className="pv-tech">
      {rows.map(([term, text]) => (
        <div key={term} className="contents">
          <dt>{t(term)}</dt>
          <dd>{t(text)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Tool({
  id,
  icon,
  title,
  text,
  rows,
  href,
  cta,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  rows: Row[];
  href?: string | undefined;
  cta?: string;
}) {
  const t = useT();
  return (
    <section id={id} className="mb-14 scroll-mt-6">
      <div className="mb-3 flex items-center gap-3">
        <span
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#111] text-white"
          aria-hidden="true"
        >
          {icon}
        </span>
        <h2 className="m-0 text-[22px] font-semibold">{t(title)}</h2>
      </div>
      <p className="mt-0 mb-4 leading-relaxed">{t(text)}</p>
      <Tech rows={rows} />
      {href && cta && (
        <a href={href} className="pv-btn mt-4 no-underline">
          {t(cta)} <ArrowRight size={16} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

const YAKIN: Row[] = [
  [
    "bağlantı",
    "WebRTC veri kanalı, DTLS ile şifreli. STUN/TURN sunucusu kullanılmaz; bağlantı yalnızca aynı Wi-Fi ya da hotspot içinde kurulur.",
  ],
  [
    "eşleşme",
    "İki kısa kod QR ile değiş tokuş edilir. Kod adresin # kısmında durur; bu kısım hiçbir sunucuya gönderilmez.",
  ],
  [
    "güvenlik kelimeleri",
    "İki tarafın DTLS parmak izinden 4 kelime. İki ekranda aynıysa araya giren yoktur. Kodları yan yanayken okutmak en güvenlisidir.",
  ],
  [
    "grup",
    "Davet eden cihaz herkese bağlıdır ve mesajları aktarır; gruptaki her mesajı o cihaz görür.",
  ],
  ["dosya ve ses", "25 MB'a kadar dosya ve sesli not, parçalara bölünerek gider."],
  ["kayıt", "Mesajlar hiçbir yere yazılmaz; sayfa kapanınca gider."],
];

const MUHUR: Row[] = [
  [
    "parolayla (varsayılan)",
    "Eşleşme gerekmez. Yazı ya da ses bu cihazda, cihazın ürettiği 7 kelimelik paroladan (63 bit) türetilen anahtarla şifrelenir: PBKDF2-SHA256 600.000 tur + HKDF + AES-256-GCM. Yazı en çok 3 SMS'lik bir bağlantıya, ses bir dosyaya dönüşür. Parola ayrıca söylenir.",
  ],
  [
    "parolanın sınırı",
    "İleri gizlilik yoktur: parolayı ve bağlantıyı birlikte ele geçiren açar. Süresi dolana kadar istenildiği kadar açılabilir. Kimin gönderdiğini kanıtlamaz; yalnızca parolayı bileni.",
  ],
  ["eşleşmeyle", "Sık yazışılan biri için daha güçlü yol: aşağıdaki satırlar bu yol içindir."],
  [
    "eşleşme",
    "İki cihaz birer X25519 anahtarı üretir; açık anahtarlar QR ya da bağlantıyla değiş tokuş edilir. Bir kez yapılır.",
  ],
  [
    "güvenlik kodu",
    "İki ekranda aynı çıkması gereken 30 haneli kod. Bağlantıyla eşleştiyseniz sesli arayarak karşılaştırın; araya gireni yalnızca bu ortaya çıkarır.",
  ],
  [
    "şifreleme",
    "Signal'in herkese açık Double Ratchet tarifi: HKDF-SHA256, HMAC-SHA256, AES-256-GCM. Her mesajın anahtarı ayrıdır; yanıtlaştıkça anahtarlar yenilenir.",
  ],
  [
    "ileri gizlilik",
    "Açılan mesajın anahtarı silinir. Cihaz sonradan ele geçse bile daha önce açılmış bağlantılar çözülemez.",
  ],
  ["tek kullanım", "Her bağlantı yalnızca bir kez açılır; mesaj metni saklanmaz."],
  [
    "boyut",
    "İçerik 64, 128, 192 ya da 256 bayta tamamlanır; mesajın uzunluğu sızmaz. En uzun bağlantı 3 SMS'e sığar.",
  ],
  [
    "taşıma",
    "Bağlantıyı siz taşırsınız: SMS, QR, e-posta, kâğıt. Taşıyan içini göremez, değiştiremez; yalnızca kimin kime bir şey gönderdiğini görür.",
  ],
  ["saklama", "Eşleşme ve anahtarlar yalnızca bu tarayıcıda durur; başka cihaza taşınamaz."],
];

const AKTARICI: Row[] = [
  [
    "ne işe yarar",
    "Uzaktaki iki cihaz birbirine doğrudan bağlanmaz. Mühürlü paket aktarıcıya bırakılır, karşı taraf oradan alır. İki taraf da yalnızca aktarıcıyla konuşur; birbirinin IP adresini görmez.",
  ],
  [
    "kim çalıştırır",
    "Sen ya da güvendiğin biri. Depodaki tek dosyalık küçük bir programdır (Node.js). pounfy bir aktarıcı işletmez. Adresin içinde bir erişim anahtarı vardır; adresi bilen aktarıcıyı kullanabilir.",
  ],
  [
    "ne taşır",
    "Yalnızca Mühür'ün şifreli paketlerini ve eşleşme yanıtını. Mesaj metni, ad ya da anahtar aktarıcıya gitmez.",
  ],
  [
    "kutular",
    "Her eşleşmenin, yön başına bir posta kutusu vardır. Kutu kimliği iki cihazın ortak sırrından türetilir; mesaj anahtarlarıyla ilişkisi yoktur.",
  ],
  [
    "saklama",
    "Paketler aktarıcının belleğinde durur, diske yazılmaz. Alınınca silinir; alınmazsa en çok 72 saat bekler. Program kayıt (log) tutmaz.",
  ],
  [
    "aktarıcı ne görür",
    "Bağlananların IP adresini, hangi kutunun ne zaman kullanıldığını ve paketlerin boyutunu. Paketleri silebilir ya da geciktirebilir; açamaz, değiştiremez, sahtesini üretemez. İşleten kişi programı değiştirip kayıt tutabilir; aktarıcıya güvenmen gerekir.",
  ],
  [
    "bağlantı kesilirse",
    "Mühürlü paket cihazda kuyrukta bekler; aktarıcıya ulaşılınca kendiliğinden gönderilir. Aynı paketi istersen SMS ya da QR ile de iletebilirsin.",
  ],
  [
    "eşleşme",
    "Davet bağlantısı aktarıcının adresini taşır; yanıt aktarıcıdan kendiliğinden gelir. Araya gireni yine yalnızca güvenlik kodunu karşılaştırmak ortaya çıkarır.",
  ],
];

const ODA_SECIM: Row[] = [
  [
    "bu cihaz",
    "Odayı açan telefon ya da bilgisayar sunucu olur; diğerleri ona WebRTC (DTLS) ile doğrudan bağlanır. Herkese açık adresi bulmak için bir STUN sunucusuna (Cloudflare, Google) sorulur; aktarma (TURN) sunucusu yoktur, bu yüzden bazı ağlarda bağlantı kurulamaz. Odayı açan cihaz bütün mesajları görür ve üyelerle IP adreslerini karşılıklı görür. Ekran kapanınca oda biter; mesajlar hiçbir yere yazılmaz.",
  ],
  [
    "kendi aktarıcım",
    "Anahtarlar Supabase odasındaki gibi paroladan türetilir. Mesaj ve mahlas AES-256-GCM ile şifrelenir, 256–4096 bayta tamamlanır ve aktarıcının belleğinde seçilen süre (1, 6 ya da 24 saat) kadar bekler. Aktarıcı kutu kimliğini, şifreli paketleri, zamanları ve IP adreslerini görür; üyeler birbirinin IP adresini görmez.",
  ],
  [
    "Supabase",
    'Kendi Supabase projen; odanın bütün özellikleri (roller, ayarlar, herkes için silme). Aşağıdaki "gizli oda · Supabase" ayrıntıları bu seçenek içindir.',
  ],
  [
    "katılma bağlantısı",
    "Aktarıcı ve Supabase odasında bağlantı parolayı taşıyabilir: gören odaya girer. Parola adresin # kısmındadır ve açılınca adres çubuğundan silinir.",
  ],
];

const ODA: Row[] = [
  [
    "anahtar",
    "Oda parolasını cihaz üretir (yaklaşık 99 bit). Paroladan PBKDF2-SHA256 (600.000 tur) ve HKDF ile giriş, şifreleme ve mahlas anahtarları türetilir.",
  ],
  [
    "şifreleme",
    "AES-256-GCM; her mesajda yeni rastgele IV. Anahtar oda boyunca değişmez: parolayı öğrenen odadaki mesajları okur.",
  ],
  [
    "sunucu ne görür",
    "Oda kodunun özetini, giriş anahtarının bcrypt özetini, şifreli metni, bağlantı zamanlarını ve IP adreslerini. Parolayı, mahlası ve mesajı görmez.",
  ],
  [
    "süreler ve yetkiler",
    "Mesajlar 30 saniye ile 24 saat, oda 6 saat ile 3 gün arasında silinir. Kurucu ve yöneticiler ayarları değiştirir, odayı herkes için siler.",
  ],
];

const ALAN: Row[] = [
  [
    "cihaz anahtarı",
    "Her cihazda dışarı aktarılamayan bir X25519 anahtarı. Kanal anahtarı her üye için ayrı sarılır; biri çıkarılınca yenilenir.",
  ],
  [
    "sunucu ne görür",
    "Alan ve kanal adlarını, üyelerin adını ve rolünü, mesaj zamanlarını. Mesaj içeriklerini görmez.",
  ],
];

const LIMITS = [
  "Bağımsız bir güvenlik denetiminden geçmedi. Hayati işler için denetlenmiş, yerleşik araçları kullanın.",
  "Cihazda casus yazılım varsa ya da kilidi açık cihaz başkasının elindeyse, ekranda ne görünüyorsa o da görür.",
  "Ekran görüntüsü engellenemez; ekstra gizli mod yalnızca zorlaştırır.",
  "Bir web sayfası kodunu yayınlandığı yerden alır; yayınlayan kodu değiştirebilir. Tek dosyalık sürümü indirip hep onu kullanmak bu riski azaltır.",
  "Bağlantıyı taşıyan kanal (operatör, mesajlaşma uygulaması) içeriği göremez ama kimin kime ne zaman bir şey gönderdiğini görür.",
  "Anahtarlar tarayıcının deposunda durur; tarayıcı verilerini silmek eşleşmeleri de siler.",
  "Mühür yeni tarayıcı sürümleri ister (Chrome 133+, Safari / iOS 17+, Firefox 130+, Samsung Internet 29+). Eski tarayıcıda sayfa bunu söyler ve çalışmaz.",
  'Odanın "bu cihaz" seçeneğinde bağlanmak için bir STUN sunucusuna sorulur; odayı açan ile üyeler birbirinin IP adresini görür.',
  "Aktarıcı kullanırsan onu işleten kişi IP adresini ve ne zaman, hangi kutuya paket bıraktığını ya da aldığını görür; paketleri silebilir ya da geciktirebilir. Mesajı açamaz.",
];

export function NasilSayfa({
  back,
  yakin,
  muhur,
  aktarici,
  oda,
}: {
  back?: ReactNode;
  /** Araçların bu kurulumdaki adresleri. */
  yakin?: string;
  muhur?: string;
  aktarici?: string;
  oda?: string;
}) {
  const t = useT();
  return (
    <article className="pt-4 max-sm:pt-0">
      {back}
      <p className="pv-muted mb-2 flex items-center gap-1.5 text-sm">
        <ShieldCheck size={14} aria-hidden="true" /> {t("nasıl çalışır")}
      </p>
      <h1 className="pv-h1">{t("pounfy nasıl çalışır")}</h1>
      <p className="pv-muted mb-6 text-[17px] leading-relaxed">
        {t(
          "pounfy bir hizmet değil, araçtır: kimsenin mesajını taşımaz ya da saklamaz. Şifreleme senin cihazında yapılır. Aşağıda her aracın ne işe yaradığı ve teknik olarak nasıl çalıştığı var.",
        )}
      </p>
      <nav aria-label={t("Bu sayfada")} className="pv-tabs mb-12 flex-wrap">
        {[
          ["#yakin", "yakın"],
          ["#muhur", "mühür"],
          ["#aktarici", "aktarıcı"],
          ["#oda", "oda"],
          ["#ag", "ağ kilidi"],
          ["#sunucu", "sunucu isteyenler"],
          ["#sinirlar", "sınırlar"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="pv-tab">
            {t(label!)}
          </a>
        ))}
      </nav>

      <Tool
        id="yakin"
        icon={<Radio size={20} />}
        title="yakın"
        text="İnternet yokken, aynı Wi-Fi'daki ya da bir telefonun hotspot'una bağlı cihazlar doğrudan konuşur. QR okutarak bağlanılır; grup, dosya ve sesli not desteklenir. Arada sunucu yoktur."
        rows={YAKIN}
        href={yakin}
        cta="yakın'ı aç"
      />
      <Tool
        id="muhur"
        icon={<Stamp size={20} />}
        title="mühür"
        text="Yazını ya da sesini cihazında şifrelersin. Yazı kısa bir bağlantıya, ses bir dosyaya dönüşür; istediğin yoldan gönderirsin: telefon yalnızca şebeke çekiyorsa SMS ile, hiç çekmiyorsa QR ya da kâğıtla. Açmak için gereken parolayı ayrıca söylersin. Taşıyan kime gönderildiğini görür, içini göremez. Sık yazıştığın biriyle eşleşirsen parola gerekmez ve her mesajın anahtarı değişir."
        rows={MUHUR}
        href={muhur}
        cta="mühür'ü aç"
      />

      <Tool
        id="aktarici"
        icon={<Server size={20} />}
        title="mühür · aktarıcıyla"
        text="Uzaktaki biriyle mesajlaşmak için. Şifreleme Mühür'ün aynısıdır; fark, bağlantıyı elden taşımak yerine mühürlü paketin senin seçtiğin bir aktarıcıya bırakılmasıdır. Bu sayfa internete bağlanır."
        rows={AKTARICI}
        href={aktarici}
        cta="aktarıcılı mühür'ü aç"
      />

      <Tool
        id="oda"
        icon={<Users size={20} />}
        title="gizli oda"
        text="Birden çok kişiyle şifreli sohbet. Oda, mesajları dağıtan bir sunucu ister; sunucuyu sen seçersin: bu cihaz, kendi aktarıcın ya da kendi Supabase projen. pounfy sunucu işletmez; odayı açan, seçtiği sunucunun işletenidir."
        rows={ODA_SECIM}
        href={oda}
        cta="oda aç"
      />

      <section id="ag" className="mb-14 scroll-mt-6">
        <h2 className="mt-0 mb-2 text-[22px] font-semibold">{t("ağ kilidi")}</h2>
        <p className="mt-0 mb-3 leading-relaxed">
          {t(
            'Yakın ve Mühür sayfaları, tarayıcıya "bu sayfa ağa veri gönderemez" diyen bir kuralla yayınlanır. Kural tarayıcı tarafından uygulanır; sayfadaki bir hata bile mesajını bir sunucuya gönderemez.',
          )}
        </p>
        <p className="m-0 overflow-x-auto rounded-[10px] border border-[#E2E2E2] px-3 py-2 font-mono text-[13px] whitespace-nowrap">
          Content-Security-Policy: connect-src 'none'
        </p>
        <p className="pv-muted mt-3 mb-0 text-[15px] leading-relaxed">
          {t(
            'İstisnalar, seçtiğin sunucuyla konuşması gereken sayfalardır: aktarıcılı Mühür, aktarıcı odası ve Supabase odası. Bunlar yalnızca ağa veri gönderebilir; başka yerden kod ya da dosya yükleyemez. "Bu cihaz" odası da ağa istek göndermez ama WebRTC bağlantısı için bir STUN sunucusuna sorar.',
          )}
        </p>
      </section>

      <section id="sunucu" className="mb-14 scroll-mt-6">
        <div className="mb-3 flex items-center gap-3">
          <span
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#D6D6D6]"
            aria-hidden="true"
          >
            <Server size={20} />
          </span>
          <h2 className="m-0 text-[22px] font-semibold">{t("sunucu isteyen araçlar")}</h2>
        </div>
        <p className="mt-0 mb-5 leading-relaxed">
          {t(
            "Gizli odanın Supabase seçeneği ve çalışma alanı bir veritabanı ister. Kodları açıktır; isteyen kendi projesine kurar ve o sunucunun işleteni olur.",
          )}
        </p>
        <h3 className="mt-0 mb-1 text-base font-semibold">{t("gizli oda · Supabase")}</h3>
        <p className="pv-muted mt-0 mb-3 text-[15px]">
          {t("Kod ve parolayla açılan geçici, şifreli sohbet odası.")}
        </p>
        <Tech rows={ODA} />
        <h3 className="mt-7 mb-1 text-base font-semibold">{t("çalışma alanı")}</h3>
        <p className="pv-muted mt-0 mb-3 text-[15px]">
          {t("Kalıcı şifreli kanallar ve görev takibi; alana yalnızca davet edilenler girer.")}
        </p>
        <Tech rows={ALAN} />
      </section>

      <section
        id="sinirlar"
        className="mb-10 scroll-mt-6 rounded-[12px] border border-[#D6D6D6] p-5"
      >
        <h2 className="mt-0 mb-1 text-[22px] font-semibold">{t("sınırlar")}</h2>
        <p className="pv-muted mt-0 mb-3 text-[15px]">
          {t("Hiçbir araç her şeyi çözmez. Neyi koruyamadığımızı açıkça yazıyoruz.")}
        </p>
        <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed">
          {LIMITS.map((x) => (
            <li key={x}>{t(x)}</li>
          ))}
        </ul>
      </section>

      <p className="pv-muted m-0 text-sm">
        {t(
          "Açık kaynak (AGPL). Kodu inceleyebilir, kendi cihazında ya da sunucunda çalıştırabilirsin. Yazılım olduğu gibi sunulur; garanti verilmez.",
        )}
      </p>
    </article>
  );
}
