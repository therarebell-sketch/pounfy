"""Parolayla mühürü gerçek bir tarayıcıda dener (eşleşme yok).

Kullanım: dene.py ile aynı (önce `npm run sunucusuz` ve 4173 portunda statik sunucu).
    python3 sunucusuz/dene-parola.py [ekran-goruntusu-klasoru]      (DIL=en: İngilizce)

İki tarayıcı profili: gönderen yazıyı mühürler, bağlantıyı ve parolayı alır; alıcı bağlantıyı
açar, yanlış parolayla açamaz, doğru parolayla (büyük harf ve Türkçe harf farkıyla) açar. Sonra
gönderen ses kaydeder (sahte mikrofon), mühürlü dosyayı indirir; alıcı dosyayı açar. Sayfa ağa
hiçbir istek göndermez.
"""
import asyncio
import os
import sys
import tempfile

from playwright.async_api import async_playwright

B = "http://localhost:4173"
S = sys.argv[1] if len(sys.argv) > 1 else None
EN = os.environ.get("DIL") == "en"
L = {
    "seal": "seal" if EN else "mühürle",
    "open": "open" if EN else "mesajı aç",
    "rec": "record voice" if EN else "ses kaydet",
    "stop": "stop recording" if EN else "kaydı bitir",
    "dl": "download the file" if EN else "dosyayı indir",
    "file": "open a sealed file" if EN else "mühürlü dosya aç",
    "wrong": "Couldn't open it" if EN else "Açılamadı",
    "done": "done" if EN else "bitti",
}
SECRET = "kırmızı araba evin önünde"


async def shot(page, name):
    if S:
        await page.screenshot(path=f"{S}/{name}.png", full_page=True)


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        o = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR",
                 permissions=["microphone"], accept_downloads=True)
        ca, cb = await br.new_context(**o), await br.new_context(**o)
        reqs = []
        for c in (ca, cb):
            c.on("request", lambda r: reqs.append(r.url))
            if EN:
                await c.add_init_script("localStorage.setItem('pervay-dil','en')")
        a, b = await ca.new_page(), await cb.new_page()
        errs = []
        for pg in (a, b):
            pg.on("pageerror", lambda e: errs.append(str(e)))

        # --- yazı ---
        await a.goto(B + "/muhur/")
        await a.fill("#pm-metin", SECRET)
        await shot(a, "90-pm-yaz")
        await a.get_by_role("button", name=L["seal"], exact=True).click()
        await a.wait_for_selector("#pm-parola-goster", timeout=20000)
        password = (await a.inner_text("#pm-parola-goster")).strip()
        assert len(password.split()) == 7, password
        link = await a.locator("p.font-mono").first.inner_text()
        assert "/muhur/#pm1~" in link and "araba" not in link, link
        assert len(link) <= 3 * 153, len(link)
        await shot(a, "91-pm-muhurlendi")

        await b.goto(link)
        await b.wait_for_selector("#pm-parola")
        assert "#" not in b.url
        await b.fill("#pm-parola", "deniz kalem bulut cay kedi fener ada")
        await b.get_by_role("button", name=L["open"], exact=True).click()
        await b.wait_for_selector(f"text={L['wrong']}", timeout=20000)
        await b.fill("#pm-parola", "  " + password.upper().replace(" ", "   ") + " ")
        await shot(b, "92-pm-parola")
        await b.get_by_role("button", name=L["open"], exact=True).click()
        await b.wait_for_selector(f"text={SECRET}", timeout=20000)
        await shot(b, "93-pm-acildi")

        # --- ses ---
        await a.get_by_role("button", name=L["done"]).click()
        await a.get_by_role("button", name=L["rec"]).click()
        await a.wait_for_timeout(2500)
        await a.get_by_role("button", name=L["stop"]).click()
        await a.get_by_role("button", name=L["seal"], exact=True).click()
        await a.wait_for_selector("#pm-parola-goster", timeout=20000)
        password2 = (await a.inner_text("#pm-parola-goster")).strip()
        await shot(a, "94-pm-ses-muhurlendi")
        async with a.expect_download() as d:
            await a.get_by_role("link", name=L["dl"]).click()
        path = os.path.join(tempfile.mkdtemp(), "ses.pounfy")
        await (await d.value).save_as(path)
        head = open(path, "rb").read(5)
        assert head == b"PNFY1", head

        await b.goto(B + "/muhur/")
        await b.set_input_files("#pm-dosya", path)
        await b.wait_for_selector("#pm-parola")
        await b.fill("#pm-parola", password2)
        await b.get_by_role("button", name=L["open"], exact=True).click()
        await b.wait_for_selector("audio", timeout=20000)
        dur = await b.eval_on_selector("audio", "a => new Promise(r => { if (a.readyState >= 1) r(a.duration); else a.onloadedmetadata = () => r(a.duration); setTimeout(() => r(-1), 4000); })")
        await shot(b, "95-pm-ses-acildi")

        others = [u for u in reqs if not u.startswith(B) and not u.startswith("data:") and not u.startswith("blob:")]
        assert not others, others
        assert not errs, errs
        print(f"parolayla mühür tamam: yazı (bağlantı {len(link)} karakter) ve ses (süre {dur}); ağa istek yok")
        await br.close()


asyncio.run(main())
