"""Odanın "Supabase" kipini tarayıcıda dener. Gerçek bir Supabase projesi yerine, Supabase'in
uç noktaları Playwright ile taklit edilir (bu ortamdan Supabase'e ulaşılamaz). Gerçek bir
projeyle denemek için docs/KURULUM.md, B bölümü.

Kullanım:
    npm run sunucusuz
    python3 -m http.server 4173 -d dist-sunucusuz &
    python3 sunucusuz/dene-oda-supabase.py [ekran-goruntusu-klasoru]

Kontrol edilenler: proje adresi ve anahtar denenip kaydedilir; kurulum yapılmamış proje ve
yanlış anahtar açıkça söylenir; yeni odanın parolası bağlantıyla gelir ve adres çubuğundan
silinir; oda açılır, mesaj gönderilir; sunucuya giden isteklerde düz metin, mahlas ya da
parola yoktur; sayfa Supabase adresinden başka yere bağlanmaz.
"""
import asyncio
import datetime
import json
import re
import sys

from playwright.async_api import async_playwright

B = "http://localhost:4173"
SB = "https://ornek-proje.supabase.co"
S = sys.argv[1] if len(sys.argv) > 1 else None
now = datetime.datetime.now(datetime.timezone.utc)


async def shot(page, name):
    if S:
        await page.screenshot(path=f"{S}/{name}.png")


def poll():
    e = (now + datetime.timedelta(hours=1)).isoformat()
    return {
        "now": now.isoformat(),
        "ends_at": (now + datetime.timedelta(hours=47)).isoformat(),
        "ayarlar": {"kilit": False, "gizli": False, "oda_saat": 48, "mesaj_sn": 3600},
        "rol": "kurucu",
        "live_ids": [],
        "messages": [],
        "members": [{"name": "x", "tone": 0, "rol": "kurucu", "me": True}],
    }


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        ctx = await br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="tr-TR")
        reqs = []
        state = {"installed": False, "key_ok": True}

        async def rpc(route):
            u = route.request.url
            reqs.append((u, route.request.post_data or ""))
            if not state["key_ok"]:
                return await route.fulfill(status=401, content_type="application/json", body='{"message":"Invalid API key"}')
            if not state["installed"]:
                return await route.fulfill(status=404, content_type="application/json",
                                           body='{"code":"PGRST202","message":"Could not find the function"}')
            if "/rpc/room_join" in u:
                body = "true"
            elif "/rpc/room_poll" in u:
                d = json.loads(route.request.post_data or "{}")
                body = json.dumps({"error": "parola_yanlis"} if d.get("p_password") == "deneme" else poll())
            elif "/rpc/room_drops_get" in u:
                body = '{"drops":[]}'
            else:
                body = '"ok"'
            await route.fulfill(status=200, content_type="application/json", body=body)

        await ctx.route(re.compile(r"/rest/v1/rpc/"), rpc)
        await ctx.route(re.compile(r"/realtime/"), lambda r: r.abort())
        ctx.on("request", lambda r: reqs.append((r.url, r.post_data or "")))
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))

        await pg.goto(B + "/oda/")
        await pg.locator("a[href$='oda/supabase/']").click()
        await pg.wait_for_selector("#os-url")
        await pg.fill("#os-url", SB + "/")
        await pg.fill("#os-key", "sb_publishable_deneme")
        await pg.get_by_role("button", name="kaydet").click()
        await pg.wait_for_selector("text=Oda işlevleri bu projede yok")
        state["installed"] = True
        state["key_ok"] = False
        await pg.get_by_role("button", name="kaydet").click()
        await pg.wait_for_selector("text=Anahtar kabul edilmedi")
        state["key_ok"] = True
        await shot(pg, "80-os-ayar")
        await pg.get_by_role("button", name="kaydet").click()
        await pg.wait_for_selector("text=sunucu: ornek-proje.supabase.co")
        await shot(pg, "81-os-giris")

        await pg.get_by_role("button", name="yeni oda aç").click()
        await pg.wait_for_selector("#oda-mahlas", timeout=20000)
        assert "#" not in pg.url and "?kod=" in pg.url, pg.url
        password = await pg.input_value("#oda-parola")
        assert re.fullmatch(r"[a-z0-9]{4}(-[a-z0-9]{4}){4}-[a-z0-9]{2}", password), password
        await pg.fill("#oda-mahlas", "ayşe")
        await shot(pg, "82-os-katil")
        await pg.get_by_role("button", name=re.compile("^gir")).click()
        await pg.wait_for_selector("#mesaj", timeout=30000)
        skip = pg.get_by_role("button", name="geç", exact=True)
        if await skip.count():
            await skip.click()
        await pg.fill("#mesaj", "kırmızı araba evin önünde")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(1500)
        await shot(pg, "83-os-oda")

        sent = [d for (u, d) in reqs if "/rpc/room_send" in u]
        assert sent, "mesaj gönderilmedi"
        for u, d in reqs:
            if u.startswith(SB):
                for w in ("kırmızı", "araba", "ayşe", "ay\\u015fe", password):
                    assert w not in d, (w, u)
        other = [u for (u, _) in reqs if not u.startswith(B) and not u.startswith(SB) and not u.startswith("data:")
                 and not u.startswith("wss://ornek-proje")]
        assert not other, other
        assert not errs, errs
        print(f"oda (Supabase) tamam: ayar, kurulum ve anahtar uyarısı, oda, mesaj; {len(sent)} gönderim, düz metin yok")
        await br.close()


asyncio.run(main())
