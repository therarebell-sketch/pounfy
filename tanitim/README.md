# Tanıtım filmi

33 saniyelik, 1920×1080 tanıtım filminin kaynağı. [HyperFrames](https://github.com/heygen-com/hyperframes)
ile HTML'den videoya çevrilir (Node.js 22+, FFmpeg ve Chrome gerekir). Filmdeki telefon ekranları
gerçek ekran görüntüleridir: `sunucusuz/dene.py` ve `sunucusuz/dene-yakin.py` ile üretilir.

```sh
cd tanitim
npx hyperframes check                      # düzen ve zamanlama denetimi
npx hyperframes snapshot --at 3,10,18,25   # kare örnekleri
npx hyperframes render -o pounfy-tanitim.mp4
```

Film sessizdir. Metinleri `index.html` içinde değiştirebilirsiniz; görseller `assets/` klasöründedir.
