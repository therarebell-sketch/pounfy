"""Sunucusuz paketteki Yakın'ı dener: iki tarayıcı profili gerçek bir WebRTC bağlantısı kurar.

Kullanım: dene.py ile aynı (önce `npm run sunucusuz` ve 4173 portunda statik sunucu).
    python3 sunucusuz/dene-yakin.py [ekran-goruntusu-klasoru]
"""
import asyncio
import sys

from playwright.async_api import async_playwright

B = "http://localhost:4173"
S = sys.argv[1] if len(sys.argv) > 1 else None


async def shot(page, name):
    if S:
        await page.screenshot(path=f"{S}/{name}.png")

async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(args=["--disable-features=WebRtcHideLocalIpsWithMdns","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
        o=dict(viewport={"width":390,"height":844},device_scale_factor=2,locale="tr-TR",permissions=["camera","microphone"])
        ca=await br.new_context(**o); cb=await br.new_context(**o)
        a=await ca.new_page(); b=await cb.new_page(); errs=[]
        for pg in (a,b): pg.on("pageerror",lambda e:errs.append(str(e)))
        await a.goto(B+"/yakin/"); await a.fill("#mahlas","ayşe")
        await shot(a, "20-yakin-basla")
        await a.get_by_role("button",name="davet et").click()
        await a.get_by_role("button",name="metin olarak göster").first.click()
        link=await a.get_by_label("Bağlantı kodu").first.input_value()
        await shot(a, "21-yakin-davet")
        await b.goto(link); await b.fill("#mahlas","mert"); await b.get_by_role("button",name="katıl",exact=True).click()
        await b.get_by_role("button",name="metin olarak göster").first.click(timeout=15000)
        ans=await b.get_by_label("Bağlantı kodu").first.input_value()
        await shot(b, "22-yakin-cevap")
        await a.locator("summary").first.click()
        await a.get_by_label("Kodu yapıştır").fill(ans); await a.get_by_role("button",name="kodu kullan").click()
        await a.wait_for_selector("text=Bağlandınız",timeout=20000)
        await b.wait_for_selector("text=Güvenlik kontrolü")
        await shot(a, "22b-yakin-kelimeler")
        await a.get_by_role("button",name="aynı, devam").click(); await b.get_by_role("button",name="aynı, devam").click()
        await a.get_by_placeholder("mesaj yaz").fill("sinyal yok ama konuşabiliyoruz"); await a.get_by_role("button",name="Gönder",exact=True).click()
        await b.wait_for_selector("text=sinyal yok ama konuşabiliyoruz",timeout=10000)
        await b.get_by_placeholder("mesaj yaz").fill("görüyorum. toplanma alanındayım"); await b.get_by_role("button",name="Gönder",exact=True).click()
        await a.wait_for_selector("text=toplanma alanındayım",timeout=10000)
        await a.get_by_placeholder("mesaj yaz").fill("tamam, yanına geliyorum"); await a.get_by_role("button",name="Gönder",exact=True).click()
        await b.wait_for_selector("text=yanına geliyorum")
        await shot(a, "23-yakin-sohbet-a"); await shot(b, "24-yakin-sohbet-b")
        print("yakin tamam", errs)
        await br.close()
asyncio.run(main())
