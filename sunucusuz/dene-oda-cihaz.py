"""Odanın "bu cihaz sunucu" kipini gerçek bir tarayıcıda dener.

Kullanım: dene.py ile aynı (önce `npm run sunucusuz` ve 4173 portunda statik sunucu).
    python3 sunucusuz/dene-oda-cihaz.py [ekran-goruntusu-klasoru]      (DIL=en: İngilizce arayüz)

Üç tarayıcı profili: odayı açan (ayşe) ve iki üye (mert, zeynep). Davet ve cevap bağlantıları
bir mesajlaşma uygulamasıyla gidip geliyormuş gibi taşınır; cevap bağlantısı odayı açanın
cihazında ayrı bir sekmede açılır ve sohbet sekmesine kendiliğinden geçer. Bu ortamda STUN
sunucularına ulaşılamaz; bağlantı yerel adreslerle kurulur, akış aynıdır.
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

B = "http://localhost:4173"
S = sys.argv[1] if len(sys.argv) > 1 else None
EN = os.environ.get("DIL") == "en"
L = {
    "invite": "invite" if EN else "davet et",
    "join": "join" if EN else "katıl",
    "show": "show as text" if EN else "metin olarak göster",
    "code": "Connection code" if EN else "Bağlantı kodu",
    "same": "same, continue" if EN else "aynı, devam",
    "write": "write a message" if EN else "mesaj yaz",
    "send": "Send" if EN else "Gönder",
    "add": "Add person" if EN else "Kişi ekle",
    "paste": "Paste the code" if EN else "Kodu yapıştır",
    "use": "use code" if EN else "kodu kullan",
    "server": "This device is the room's server" if EN else "Bu cihaz odanın sunucusu",
}


async def shot(page, name):
    if S:
        await page.screenshot(path=f"{S}/{name}.png")


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=["--disable-features=WebRtcHideLocalIpsWithMdns"])
        o = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR")
        ctxs = [await br.new_context(**o) for _ in range(3)]
        if EN:
            for c in ctxs:
                await c.add_init_script("localStorage.setItem('pervay-dil','en')")
        a, b, z = [await c.new_page() for c in ctxs]
        errs = []
        for pg in (a, b, z):
            pg.on("pageerror", lambda e: errs.append(str(e)))

        # Seçim sayfası
        await a.goto(B + "/oda/")
        await shot(a, "60-oda-secim")
        await a.locator("a[href$='oda/cihaz/']").click()
        await a.wait_for_url("**/oda/cihaz/")
        await a.fill("#mahlas", "ayşe")
        await shot(a, "61-oda-cihaz")

        async def invite_and_join(guest, name, from_chat):
            if from_chat:
                await a.evaluate("window.scrollTo(0, 0)")
                await a.get_by_role("button", name=L["add"]).first.click()
            else:
                await a.get_by_role("button", name=L["invite"], exact=True).click()
            await a.get_by_role("button", name=L["show"]).first.click(timeout=20000)
            link = await a.get_by_label(L["code"]).first.input_value()
            assert "/oda/cihaz/#pu1~o~" in link, link
            await guest.goto(link)
            await guest.fill("#mahlas", name)
            await guest.get_by_role("button", name=L["join"], exact=True).click()
            await guest.get_by_role("button", name=L["show"]).first.click(timeout=20000)
            reply = await guest.get_by_label(L["code"]).first.input_value()
            assert "/oda/cihaz/#pu1~a~" in reply, reply
            return reply

        # mert: cevap bağlantısı, odayı açanın cihazında yeni bir sekmede açılır
        reply = await invite_and_join(b, "mert", False)
        await shot(a, "62-oda-davet")
        await shot(b, "63-oda-cevap")
        tab = await ctxs[0].new_page()
        await tab.goto(reply)
        await tab.wait_for_timeout(1500)
        await tab.close()
        await a.get_by_role("button", name=L["same"]).click(timeout=20000)
        await b.get_by_role("button", name=L["same"]).click(timeout=20000)
        await a.wait_for_selector(f"text={L['server']}")

        # zeynep: sohbetten "kişi ekle", cevap yapıştırılarak
        reply2 = await invite_and_join(z, "zeynep", True)
        await a.locator("summary").first.click()
        await a.get_by_label(L["paste"]).fill(reply2)
        await a.get_by_role("button", name=L["use"]).click()
        await a.get_by_role("button", name=L["same"]).click(timeout=20000)
        await z.get_by_role("button", name=L["same"]).click(timeout=20000)

        await b.get_by_placeholder(L["write"]).fill("herkes burada mı?")
        await b.get_by_role("button", name=L["send"], exact=True).click()
        await z.wait_for_selector("text=herkes burada mı?", timeout=10000)
        await a.wait_for_selector("text=herkes burada mı?", timeout=10000)
        await z.get_by_placeholder(L["write"]).fill("buradayım")
        await z.get_by_role("button", name=L["send"], exact=True).click()
        await b.wait_for_selector("text=buradayım", timeout=10000)
        await shot(a, "64-oda-sohbet-a")
        await shot(b, "65-oda-sohbet-b")

        # Odayı açan, ekstra gizli modu herkes için açar: üyelerde kilitli açılır.
        locked = ("Extra secret mode was turned on by the room admin" if EN
                  else "Ekstra gizli mod oda yöneticisi tarafından açıldı")
        await a.evaluate("window.scrollTo(0, 0)")
        await a.check("#yakin-gizli-herkes")
        await b.wait_for_selector(f"button[aria-label='{locked}'][disabled]", timeout=10000)
        await z.wait_for_selector(f"button[aria-label='{locked}'][disabled]", timeout=10000)
        assert await b.locator("text=buradayım").count() == 0  # metin artık karışık görünüyor
        await shot(b, "66-oda-gizli-b")
        await a.evaluate("window.scrollTo(0, 0)")
        await a.uncheck("#yakin-gizli-herkes")
        await b.wait_for_selector("text=buradayım", timeout=10000)
        assert not errs, errs
        print("oda (bu cihaz) tamam: 3 kişi, cevap sekmeden ve yapıştırarak")
        await br.close()


asyncio.run(main())
