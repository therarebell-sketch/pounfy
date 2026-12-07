# Tanıtım filmi

57 saniyelik, 1920×1080 tanıtım filminin kaynağı; İngilizce ve Türkçe.
[HyperFrames](https://github.com/heygen-com/hyperframes) ile HTML'den videoya çevrilir
(Node.js 22+, FFmpeg ve Chrome gerekir). Film sessizdir.

```sh
cd tanitim
python3 uret.py en                         # ya da: tr → index.html üretilir
npx hyperframes check                      # düzen ve zamanlama denetimi
npx hyperframes snapshot --at 3,10,20,28,37,45,50
npx hyperframes render -o pounfy-promo-en.mp4
```

- Metinler `uret.py` içindeki sözlüktedir; `index.html` elle düzenlenmez.
- Telefon ekranları `assets/<dil>/` klasöründeki gerçek ekran görüntüleridir. Yakın ve Mühür
  görüntüleri `sunucusuz/dene.py`, `sunucusuz/dene-yakin.py` ve `sunucusuz/dene-aktarici.py` ile, oda görüntüleri sitenin
  yerel derlemesinde taklit edilmiş sunucu yanıtlarıyla alındı.
- Filmde söylenen her şey `docs/TEHDIT-MODELI.md` ile uyumlu kalmalıdır.
