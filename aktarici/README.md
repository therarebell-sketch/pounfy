# pounfy relay

**English** · [Türkçe](#türkçe)

A small program that carries Seal's sealed packets between two devices that are far apart. It is
optional: Seal also works without a relay (you carry the link by SMS, QR code or hand).

```sh
ERISIM=a-long-and-unguessable-key node aktarici/sunucu.mjs
node aktarici/dene.mjs      # test
```

`ERISIM` ("access") is the access key that becomes part of the address; `PORT` (default 8790),
`ADRES` (bind address, default 0.0.0.0) and `SAAT` (hours a packet may wait, default and
maximum 72) are optional.

- One file, no dependencies (Node.js 20+), no database, writes nothing to disk, keeps no logs.
- Packets stay in memory; they are deleted once picked up, otherwise they wait at most 72 hours.
- It **cannot open, change or forge** messages. It **does see** the **IP addresses** of whoever
  connects, mailbox ids, packet sizes and timing; it can delete or delay packets.
- Anyone who knows the address (`…/a/<ERISIM>`) can use the relay.
- Whoever runs this program is the operator of the relay and is responsible under the rules of
  their own country. pounfy does not operate a relay.

Setup and https: [docs/SETUP.md](../docs/SETUP.md) → C. What it protects and what it does not:
[docs/THREAT-MODEL.md](../docs/THREAT-MODEL.md).

## Endpoints

| Request                            | What it does                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /a/<key>`                     | `{"pounfy-aktarici":1}`                                                                          |
| `POST /a/<key>/kutu/<mailbox>`     | Leaves the encrypted packet in the body in the mailbox (201).                                    |
| `GET /a/<key>/kutu/<mailbox>`      | `{"paketler":[{"n":1,"p":"…"}]}` (`paketler` = packets)                                          |
| `POST /a/<key>/kutu/<mailbox>/sil` | Deletes the packets numbered `[n,…]` in the body (`sil` = delete).                               |
| `POST /a/<key>/oda/<room>?saat=h`  | Leaves an encrypted room packet for `h` hours (1–72, default 24). `oda` = room.                  |
| `GET /a/<key>/oda/<room>?sonra=n`  | Packets after number `n` (`sonra` = after). Reading does not delete: everyone in the room reads. |

`<mailbox>` is a 22-character id derived from the shared secret of the two paired devices.
Limits: a mailbox packet is at most 700 characters and a room packet 6,000; 100 packets per mailbox, the newest 500 per room; 240 requests per minute per IP (`ORAN`).

---

## Türkçe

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

### Uçlar

| İstek                                | Ne yapar                                                            |
| ------------------------------------ | ------------------------------------------------------------------- |
| `GET /a/<anahtar>`                   | `{"pounfy-aktarici":1}`                                             |
| `POST /a/<anahtar>/kutu/<kutu>`      | Gövdedeki şifreli paketi kutuya bırakır (201).                      |
| `GET /a/<anahtar>/kutu/<kutu>`       | `{"paketler":[{"n":1,"p":"…"}]}`                                    |
| `POST /a/<anahtar>/kutu/<kutu>/sil`  | Gövdedeki `[n,…]` numaralı paketleri siler.                         |
| `POST /a/<anahtar>/oda/<oda>?saat=h` | Şifreli oda paketini `h` saat bekletir (1–72, varsayılan 24).       |
| `GET /a/<anahtar>/oda/<oda>?sonra=n` | `n` numaradan sonraki paketler. Okumak silmez: odadaki herkes okur. |

`<kutu>` 22 karakterlik bir kimliktir; eşleşen iki cihazın ortak sırrından türetilir.
Sınırlar: kutu paketi en çok 700, oda paketi 6.000 karakter; kutu başına 100 paket, oda başına en yeni 500 paket; IP başına dakikada 240 istek (`ORAN`).
