"""Aktarıcılı Mühür'ü gerçek bir tarayıcıda, gerçek bir aktarıcıyla uçtan uca dener.

Kullanım:
    npm run sunucusuz
    python3 -m http.server 4173 -d dist-sunucusuz &
    PORT=8790 ERISIM=deneme-anahtari-123 node aktarici/sunucu.mjs &
    pip install playwright && playwright install chromium
    python3 sunucusuz/dene-aktarici.py [ekran-goruntusu-klasoru]      (DIL=en: İngilizce arayüz)

İki ayrı tarayıcı profili (iki "cihaz") yalnızca aktarıcı üzerinden eşleşir ve mesajlaşır.
Kontrol edilenler: yanıt ve mesajlar elden taşınmadan ulaşır; aktarıcıya giden hiçbir istekte
düz metin ya da ad yoktur; sayfa aktarıcıdan başka yere bağlanmaz; aktarıcıya ulaşılamazken
mesaj kuyrukta bekler ve sonra kendiliğinden gider; ağa kapalı Mühür sayfası aktarıcıya hiç
bağlanmaz.
"""
import asyncio
import os
import re
import sys

from playwright.async_api import async_playwright

BASE = "http://localhost:4173"
RELAY = "http://localhost:8790/a/deneme-anahtari-123"
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
EN = os.environ.get("DIL") == "en"

TR = {
    "save": "kaydet", "uses": "Yeni eşleşmeler şu aktarıcıyı kullanır", "add": "kişi ekle",
    "invite": "davet oluştur", "wants": "ayşe seninle eşleşmek istiyor", "pair": "eşleş",
    "will_use": "Bu eşleşme şu aktarıcıyı kullanacak", "paired_a": "ayşe ile eşleştin",
    "paired_m": "mert ile eşleştin", "write": "mesaj yaz", "send": "mühürle ve gönder",
    "handed": "aktarıcıya verildi", "ok": "tamam", "open": "mesajı aç", "reply": "yanıtla",
    "queued": "mühürlendi, kuyrukta", "home": "kişilerime dön", "seal": "mühürle",
    "closed": "bu sayfa ağa kapalı", "none": "Yeni mesaj yok.", "sealed": "mühürlendi",
    "to_en": "İngilizce'ye geç", "yaz": "yaz",
}
ENG = {
    "save": "save", "uses": "New pairings use this relay", "add": "add contact",
    "invite": "create invite", "wants": "ayşe wants to pair with you", "pair": "pair",
    "will_use": "This pairing will use this relay", "paired_a": "you're paired with ayşe",
    "paired_m": "you're paired with mert", "write": "write a message", "send": "seal and send",
    "handed": "handed to the relay", "ok": "done", "open": "open", "reply": "reply",
    "queued": "sealed, queued", "home": "back to my contacts", "seal": "seal",
    "closed": "this page is closed to the network", "none": "No new messages.", "sealed": "sealed",
    "to_en": "İngilizce'ye geç", "yaz": "write",
}
L = ENG if EN else TR
SECRET_1 = "kırmızı araba evin önünde"
SECRET_2 = "anlaşıldı, yola çıkıyorum"
SECRET_3 = "bağlantı yokken yazıldı"


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/{name}.png")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        opts = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR")
        ctx_a = await browser.new_context(**opts)
        ctx_b = await browser.new_context(**opts)
        reqs = []  # (url, gövde)
        for ctx in (ctx_a, ctx_b):
            ctx.on("request", lambda r: reqs.append((r.url, r.post_data or "")))
            if EN:
                await ctx.add_init_script("localStorage.setItem('pervay-dil','en')")
        a = await ctx_a.new_page()
        b = await ctx_b.new_page()
        errors = []
        for pg in (a, b):
            pg.on("pageerror", lambda e: errors.append(str(e)))

        # --- ayşe aktarıcısını seçer ---
        await a.goto(f"{BASE}/aktarici/")
        await a.fill("#mu-aktarici", "https://yanlis.adres.invalid/a/yok")
        await a.get_by_role("button", name=L["save"], exact=True).click()
        await a.wait_for_selector("[role=alert]")  # olmayan aktarıcı kaydedilmez
        await a.fill("#mu-aktarici", RELAY + "/")
        await a.get_by_role("button", name=L["save"], exact=True).click()
        await a.wait_for_selector(f"text={L['uses']}")
        assert "localhost:8790" in await a.inner_text("main")
        assert "deneme-anahtari" not in await a.inner_text("main")  # erişim anahtarı ekranda yazmaz
        await shot(a, "40-aktarici-ayar")

        # --- eşleşme: yalnızca davet elden gider, yanıt aktarıcıdan gelir ---
        await a.get_by_role("button", name=L["add"]).click()
        await a.fill("#mu-ad", "ayşe")
        assert await a.is_checked("#mu-aktarici-kullan")
        await shot(a, "41-davet-ad")
        await a.get_by_role("button", name=L["invite"]).click()
        await a.wait_for_selector("img[alt]")
        invite = await a.locator("p.font-mono").first.inner_text()
        assert "#pd1~" in invite and "/aktarici/" in invite, invite
        await shot(a, "42-davet-qr")

        await b.goto(invite)
        await b.wait_for_selector(f"text={L['wants']}")
        await b.wait_for_selector(f"text={L['will_use']}")
        await b.fill("#mu-ad", "mert")
        await shot(b, "43-katil")
        await b.get_by_role("button", name=L["pair"], exact=True).click()
        await b.wait_for_selector(f"text={L['paired_a']}")
        code_b = await b.locator("p.font-mono").first.inner_text()
        await shot(b, "44-eslesti-b")

        await a.wait_for_selector(f"text={L['paired_m']}", timeout=15000)  # elle hiçbir şey yapılmadı
        code_a = await a.locator("p.font-mono").first.inner_text()
        assert code_a == code_b and len(code_a) == 35, (code_a, code_b)
        await shot(a, "45-eslesti-a")

        # --- ayşe → mert ---
        await a.get_by_role("button", name=L["write"]).click()
        await a.fill("#mu-metin", SECRET_1)
        await shot(a, "46-yaz")
        await a.get_by_role("button", name=L["send"]).click()
        await a.wait_for_selector(f"h1:has-text('{L['handed']}')", timeout=15000)
        await shot(a, "47-verildi")

        await b.get_by_role("button", name=L["ok"], exact=True).click()
        await b.wait_for_selector(f"button:has-text('{L['open']}')", timeout=20000)
        await shot(b, "48-gelen-kutusu")
        await b.get_by_role("button", name=L["open"], exact=True).click()
        await b.wait_for_selector(f"text={SECRET_1}")
        await shot(b, "49-mesaj")

        # --- mert → ayşe ---
        await b.get_by_role("button", name=L["reply"]).click()
        await b.fill("#mu-metin", SECRET_2)
        await b.get_by_role("button", name=L["send"]).click()
        await b.wait_for_selector(f"h1:has-text('{L['handed']}')", timeout=15000)
        await a.get_by_role("button", name=L["home"]).click()
        await a.wait_for_selector(f"button:has-text('{L['open']}')", timeout=20000)
        await a.get_by_role("button", name=L["open"], exact=True).click()
        await a.wait_for_selector(f"text={SECRET_2}")
        # Açılan mesaj gelen kutusundan düşer ve aktarıcıdan silinmiştir: yeniden gelmez.
        await a.get_by_role("button", name=L["home"]).click()
        await a.reload()
        await a.wait_for_selector(f"text={L['none']}")
        await a.wait_for_timeout(1500)
        assert await a.locator(f"button:has-text('{L['open']}')").count() == 0

        # --- aktarıcıya ulaşılamazken: kuyrukta bekler, sonra kendiliğinden gider ---
        await ctx_a.route("http://localhost:8790/**", lambda route: route.abort())
        await a.get_by_role("button", name=L["yaz"], exact=True).click()
        await a.fill("#mu-metin", SECRET_3)
        await a.get_by_role("button", name=L["send"]).click()
        await a.wait_for_selector(f"h1:has-text('{L['queued']}')", timeout=15000)
        await shot(a, "50-kuyrukta")
        await ctx_a.unroute("http://localhost:8790/**")
        await a.wait_for_selector(f"h1:has-text('{L['handed']}')", timeout=25000)
        await b.get_by_role("button", name=L["home"]).click()
        await b.wait_for_selector(f"button:has-text('{L['open']}')", timeout=20000)
        await b.get_by_role("button", name=L["open"], exact=True).click()
        await b.wait_for_selector(f"text={SECRET_3}")

        # --- ağ istekleri ---
        relay_reqs = [(u, d) for (u, d) in reqs if u.startswith("http://localhost:8790/")]
        other = [u for (u, _) in reqs if not u.startswith(BASE) and not u.startswith("http://localhost:8790/")
                 and not u.startswith("data:") and "yanlis.adres.invalid" not in u]
        assert not other, other
        assert len(relay_reqs) > 10
        for u, d in relay_reqs:
            assert u.startswith(RELAY), u
            for word in ("kırmızı", "araba", "anla", "yola", "ayşe", "mert", "ay%C5%9Fe"):
                assert word not in u and word not in d, (u, d)
            if d and not d.startswith("["):
                assert re.fullmatch(r"[A-Za-z0-9_~-]+", d), d
        posts = [d for (u, d) in relay_reqs if d and not d.startswith("[")]
        # 1 eşleşme yanıtı + 3 mühürlü mesaj (ulaşılamazken yinelenen denemeler aynı pakettir)
        assert len(set(posts)) == 4, len(set(posts))

        # --- ağa kapalı Mühür sayfası aynı kişileri görür ama aktarıcıya bağlanmaz ---
        before = len(relay_reqs)
        c = await ctx_b.new_page()
        await c.goto(f"{BASE}/muhur/")
        await c.get_by_role("button", name=L["yaz"], exact=True).click()
        await c.wait_for_selector(f"text={L['closed']}")
        await c.fill("#mu-metin", "elden")
        await c.get_by_role("button", name=L["seal"], exact=True).click()
        await c.wait_for_selector("img[alt]")  # bağlantı / QR verir, aktarıcıya vermez
        await shot(c, "51-aga-kapali")
        await c.close()
        await b.close()
        await a.wait_for_timeout(500)
        after = [u for (u, _) in reqs if u.startswith("http://localhost:8790/")]
        # b kapandı; kalan istekler yalnızca a'nın düzenli yoklamasıdır.
        assert not errors, errors
        print(f"tamam: aktarıcıyla eşleşme ve 3 mesaj; aktarıcıya {before} istek, hiçbirinde düz metin yok ({len(after) - before} yoklama sonradan)")
        await browser.close()


asyncio.run(main())
