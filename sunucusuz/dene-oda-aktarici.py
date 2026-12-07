"""Odanın "kendi aktarıcım" kipini gerçek bir tarayıcıda, gerçek bir aktarıcıyla dener.

Kullanım:
    npm run sunucusuz
    python3 -m http.server 4173 -d dist-sunucusuz &
    PORT=8790 ERISIM=deneme-anahtari-123 node aktarici/sunucu.mjs &
    python3 sunucusuz/dene-oda-aktarici.py [ekran-goruntusu-klasoru]     (DIL=en: İngilizce)

Üç tarayıcı profili aynı odada konuşur. Kontrol edilenler: katılma bağlantısı adres
çubuğundan silinir; aktarıcıya giden hiçbir istekte düz metin, mahlas, oda kodu ya da parola
yoktur; aktarıcıya ulaşılamazken mesaj kuyrukta bekler ve sonra gider; sonradan katılan, önceki
mesajları görür.
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

BASE = "http://localhost:4173"
RELAY = "http://localhost:8790/a/deneme-anahtari-123"
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
EN = os.environ.get("DIL") == "en"
L = {
    "open": "open the room" if EN else "odayı aç",
    "join": "join" if EN else "katıl",
    "invite": "Invite to the room" if EN else "Odaya davet et",
    "write": "write a message" if EN else "mesaj yaz",
    "send": "Send" if EN else "Gönder",
    "joined": "joined" if EN else "katıldı",
    "offline": "can't be reached" if EN else "ulaşılamıyor",
    "leave": "Leave room" if EN else "Odadan çık",
    "left": "left" if EN else "ayrıldı",
}


async def shot(page, name):
    if SHOTS:
        await page.screenshot(path=f"{SHOTS}/{name}.png")


async def say(page, text):
    await page.fill("#oa-mesaj", text)
    await page.get_by_role("button", name=L["send"], exact=True).click()


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        o = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR")
        ctxs = [await br.new_context(**o) for _ in range(3)]
        reqs = []
        for c in ctxs:
            c.on("request", lambda r: reqs.append((r.url, r.post_data or "")))
            if EN:
                await c.add_init_script("localStorage.setItem('pervay-dil','en')")
        a, b, z = [await c.new_page() for c in ctxs]
        errs = []
        for pg in (a, b, z):
            pg.on("pageerror", lambda e: errs.append(str(e)))

        await a.goto(BASE + "/oda/")
        await a.locator("a[href$='oda/aktarici/']").click()
        await a.wait_for_url("**/oda/aktarici/")
        await a.fill("#oa-aktarici", RELAY)
        await a.fill("#oa-ad", "ayşe")
        await shot(a, "70-oa-kur")
        await a.get_by_role("button", name=L["open"]).click()
        await a.wait_for_selector("#oa-mesaj", timeout=20000)
        code = await a.locator("h1").inner_text()
        await a.get_by_role("button", name=L["invite"]).click()
        link = await a.locator("p.font-mono").inner_text()
        assert "/oda/aktarici/#ok1~" in link, link
        await shot(a, "71-oa-davet")
        await a.get_by_role("button", name=L["invite"]).click()
        await say(a, "kırmızı araba evin önünde")

        await b.goto(link)
        await b.wait_for_selector("#oa-ad")
        assert "#" not in b.url, b.url  # parola adres çubuğunda kalmaz
        await b.fill("#oa-ad", "mert")
        await shot(b, "72-oa-katil")
        await b.get_by_role("button", name=L["join"], exact=True).click()
        await b.wait_for_selector("text=kırmızı araba evin önünde", timeout=20000)  # önceki mesaj
        await say(b, "gördüm, geliyorum")
        await a.wait_for_selector("text=gördüm, geliyorum", timeout=20000)

        # zeynep katılır; aktarıcıya ulaşılamazken ayşe yazar
        await z.goto(link)
        await z.fill("#oa-ad", "zeynep")
        await z.get_by_role("button", name=L["join"], exact=True).click()
        await z.wait_for_selector("text=gördüm, geliyorum", timeout=20000)
        await ctxs[0].route("http://localhost:8790/**", lambda r: r.abort())
        await say(a, "bağlantı yokken yazıldı")
        await a.wait_for_selector(f"text={L['offline']}", timeout=20000)
        await shot(a, "73-oa-kuyruk")
        await ctxs[0].unroute("http://localhost:8790/**")
        await z.wait_for_selector("text=bağlantı yokken yazıldı", timeout=30000)
        await b.wait_for_selector("text=bağlantı yokken yazıldı", timeout=30000)
        await shot(a, "74-oa-sohbet-a")
        await shot(b, "75-oa-sohbet-b")

        await z.get_by_role("button", name=L["leave"]).click()
        await a.wait_for_selector(f"text=zeynep {L['left']}", timeout=20000)

        # Herkes için gizli modla açılan oda: katılanda kilitli açılır.
        locked = ("Extra secret mode was turned on by the room admin" if EN
                  else "Ekstra gizli mod oda yöneticisi tarafından açıldı")
        await z.goto(BASE + "/oda/aktarici/")
        await z.fill("#oa-aktarici", RELAY)
        await z.check("#oa-gizli")
        await z.fill("#oa-ad", "zeynep")
        await z.get_by_role("button", name=L["open"]).click()
        await z.wait_for_selector(f"button[aria-label='{locked}'][disabled]", timeout=20000)
        await z.get_by_role("button", name=L["invite"]).click()
        link2 = await z.locator("p.font-mono").inner_text()
        await b.goto(link2)
        await b.fill("#oa-ad", "mert")
        await b.get_by_role("button", name=L["join"], exact=True).click()
        await b.wait_for_selector(f"button[aria-label='{locked}'][disabled]", timeout=20000)
        await shot(b, "76-oa-gizli")

        relay_reqs = [(u, d) for (u, d) in reqs if u.startswith("http://localhost:8790/")]
        other = [u for (u, _) in reqs if not u.startswith(BASE) and not u.startswith("http://localhost:8790/")
                 and not u.startswith("data:")]
        assert not other, other
        secret_words = ["kırmızı", "araba", "gördüm", "geliyorum", "yazıldı", "ayşe", "mert", "zeynep",
                        "ay%C5%9Fe", code]
        for u, d in relay_reqs:
            assert u.startswith(RELAY + "/oda/") or u == RELAY, u
            for w in secret_words:
                assert w not in u and w not in d, (w, u)
        assert not errs, errs
        print(f"oda (kendi aktarıcım) tamam: 3 kişi; aktarıcıya {len(relay_reqs)} istek, hiçbirinde düz metin yok")
        await br.close()


asyncio.run(main())
