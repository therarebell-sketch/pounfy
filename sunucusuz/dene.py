"""Sunucusuz paketi gerçek bir tarayıcıda uçtan uca dener (Mühür).

Kullanım:
    npm run sunucusuz
    python3 -m http.server 4173 -d dist-sunucusuz &
    pip install playwright && playwright install chromium
    python3 sunucusuz/dene.py [ekran-goruntusu-klasoru]

İki ayrı tarayıcı profili (iki "cihaz") eşleşir, karşılıklı mühürlü mesaj gönderir; bozuk ve
tekrar açılan bağlantıların reddedildiğini, sayfanın ağa hiçbir istek göndermediğini ve
internetsiz açıldığını kontrol eder.
"""
import asyncio
import sys

from playwright.async_api import async_playwright

BASE = "http://localhost:4173"
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/{name}.png")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        opts = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR")
        ctx_a = await browser.new_context(**opts)
        ctx_b = await browser.new_context(**opts)
        requests = []
        for ctx in (ctx_a, ctx_b):
            ctx.on("request", lambda r: requests.append(r.url))
        a = await ctx_a.new_page()
        b = await ctx_b.new_page()
        errors = []
        for pg in (a, b):
            pg.on("pageerror", lambda e: errors.append(str(e)))

        # --- eşleşme ---
        await a.goto(f"{BASE}/muhur/")
        await a.get_by_role("button", name="kişi ekle").click()
        await a.fill("#mu-ad", "ayşe")
        await shot(a, "01-davet-ad")
        await a.get_by_role("button", name="davet oluştur").click()
        await a.wait_for_selector("img[alt='QR kodu']")
        invite = await a.locator("p.font-mono").first.inner_text()
        assert "#pd1~" in invite, invite
        await shot(a, "02-davet-qr")

        await b.goto(invite)
        await b.wait_for_selector("text=ayşe seninle eşleşmek istiyor")
        await b.fill("#mu-ad", "mert")
        await shot(b, "03-katil")
        await b.get_by_role("button", name="eşleş", exact=True).click()
        await b.wait_for_selector("img[alt='QR kodu']")
        reply = await b.locator("p.font-mono").first.inner_text()
        code_b = await b.locator("p.font-mono").nth(1).inner_text()
        assert "#pc1~" in reply
        await shot(b, "04-yanit-qr")

        await a.fill("#mu-yanit", reply)
        await a.get_by_role("button", name="tamamla").click()
        await a.wait_for_selector("text=mert ile eşleştin")
        code_a = await a.locator("p.font-mono").first.inner_text()
        assert code_a == code_b and len(code_a) == 35, (code_a, code_b)
        await shot(a, "05-eslesti")

        # --- ayşe → mert ---
        await a.get_by_role("button", name="mesaj yaz").click()
        await a.fill("#mu-metin", "kırmızı araba evin önünde")
        await shot(a, "06-yaz")
        await a.get_by_role("button", name="mühürle").click()
        await a.wait_for_selector("text=mühürlendi")
        link1 = await a.locator("p.font-mono").first.inner_text()
        await shot(a, "07-muhurlendi")
        assert "kırmızı" not in link1 and "araba" not in link1

        await b.goto(f"{BASE}/muhur/")  # önce kişiler, sonra bağlantı yapıştırılır
        await shot(b, "08-kisiler")
        await b.fill("#mu-yapistir", link1)
        await b.get_by_role("button", name="aç", exact=True).click()
        await b.wait_for_selector("text=kırmızı araba evin önünde")
        assert await b.locator("text=doğrulandı").count() == 1
        await shot(b, "09-mesaj")
        assert "#" not in b.url  # paket adres çubuğunda kalmaz

        # aynı bağlantı ikinci kez açılmaz
        b2 = await ctx_b.new_page()
        await b2.goto(link1)
        await b2.wait_for_selector("text=bu mesaj zaten açıldı")
        await b2.close()

        # --- mert → ayşe (yanıt; anahtar değişir) ---
        await b.get_by_role("button", name="yanıtla").click()
        await b.fill("#mu-metin", "anlaşıldı, geliyorum")
        await b.get_by_role("button", name="mühürle").click()
        await b.wait_for_selector("text=mühürlendi")
        link2 = await b.locator("p.font-mono").first.inner_text()
        a2 = await ctx_a.new_page()
        await a2.goto(link2)  # bağlantıya dokunarak açma
        await a2.wait_for_selector("text=anlaşıldı, geliyorum")
        await shot(a2, "10-yanit")

        # değiştirilmiş bağlantı ve yabancı cihaz
        i = len(link2) - 25
        bad = link2[:i] + ("B" if link2[i] != "B" else "C") + link2[i + 1 :]
        await a2.goto(f"{BASE}/muhur/")
        await a2.fill("#mu-yapistir", bad)
        await a2.get_by_role("button", name="aç", exact=True).click()
        await a2.wait_for_selector("text=açılamadı")
        ctx_c = await browser.new_context(**opts)
        c = await ctx_c.new_page()
        await c.goto(link1)
        await c.wait_for_selector("text=açılamadı")

        # --- ağ ve internetsiz çalışma ---
        outside = [u for u in requests if not u.startswith(BASE) and not u.startswith("data:")]
        assert not outside, outside
        await a.goto(f"{BASE}/")
        await shot(a, "00-araclar")
        await a.evaluate("navigator.serviceWorker.ready.then(() => new Promise(r => setTimeout(r, 1500)))")
        await ctx_a.set_offline(True)
        await a.goto(f"{BASE}/muhur/")
        await a.wait_for_selector("text=mert")
        await a.goto(f"{BASE}/yakin/")
        await a.wait_for_selector("h1")
        await shot(a, "11-yakin")
        assert not errors, errors
        await browser.close()
        print("tamam: eşleşme, karşılıklı mesaj, tekrar/bozuk/yabancı reddi, ağsız çalışma")


asyncio.run(main())
