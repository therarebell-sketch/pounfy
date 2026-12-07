# pounfy aktarıcısı

Mühür'ün mühürlü paketlerini uzaktaki iki cihaz arasında taşıyan küçük program. İsteğe bağlıdır:
Mühür aktarıcı olmadan da (bağlantıyı SMS, QR ya da elden taşıyarak) çalışır.

```sh
ERISIM=uzun-ve-tahmin-edilemez-bir-anahtar node aktarici/sunucu.mjs
node aktarici/dene.mjs      # test
```

- Tek dosya, bağımlılık yok (Node.js 20+), veritabanı yok, diske yazmaz, kayıt tutmaz.
- Paketler bellekte durur; alınınca silinir, alınmazsa en çok 72 saat bekler.
- Mesajları **açamaz, değiştiremez, sahtesini üretemez**. Bağlananların **IP adresini**, kutu
  kimliklerini, paket boyutlarını ve zamanını **görür**; paketleri silebilir ya da geciktirebilir.
- Adresi (`…/a/<ERISIM>`) bilen herkes aktarıcıyı kullanabilir.
- Bu programı çalıştıran kişi aktarıcının işletenidir ve bulunduğu ülkenin kurallarına karşı
  kendisi sorumludur. pounfy bir aktarıcı işletmez.

Kurulum ve https: [docs/KURULUM.md](../docs/KURULUM.md) → C. Neyi korur, neyi korumaz:
[docs/TEHDIT-MODELI.md](../docs/TEHDIT-MODELI.md).

## Uçlar

| İstek                               | Ne yapar                                       |
| ----------------------------------- | ---------------------------------------------- |
| `GET /a/<anahtar>`                  | `{"pounfy-aktarici":1}`                        |
| `POST /a/<anahtar>/kutu/<kutu>`     | Gövdedeki şifreli paketi kutuya bırakır (201). |
| `GET /a/<anahtar>/kutu/<kutu>`      | `{"paketler":[{"n":1,"p":"…"}]}`               |
| `POST /a/<anahtar>/kutu/<kutu>/sil` | Gövdedeki `[n,…]` numaralı paketleri siler.    |

`<kutu>` 22 karakterlik bir kimliktir; eşleşen iki cihazın ortak sırrından türetilir.
Sınırlar: paket en çok 700 karakter, kutu başına 100 paket, IP başına dakikada 240 istek.
