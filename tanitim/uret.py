"""Tanıtım filminin HyperFrames kaynağını (index.html) seçilen dilde üretir.

    python3 uret.py en        # ya da: tr
    npx hyperframes check
    npx hyperframes render -o pounfy-promo-en.mp4

Metinler aşağıdaki sözlüktedir; telefon ekranları assets/<dil>/ klasöründeki gerçek ekran
görüntüleridir. Filmde söylenen her şey docs/TEHDIT-MODELI.md ile uyumlu olmalıdır.
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).parent
LANG = sys.argv[1] if len(sys.argv) > 1 else "en"

T = {
    "en": {
        "claim": ["no internet. no server.", "talk anyway."],
        "nearby": {
            "label": "nearby",
            "h2": "side by side?<br />talk directly",
            "lines": ["scan a QR, connect", "messages, files, voice notes", "nothing touches a server"],
            "chip": "works in airplane mode · Wi‑Fi or a hotspot is enough",
        },
        "seal": {
            "label": "seal",
            "h2": "seal it. carry it<br />any way you like",
            "lines": ["write and seal", "a fresh key for every message", "carry it by SMS, QR or paper", "only they can open it, only once"],
            "chip": "the carrier can’t read or change it",
            "via": ["SMS", "QR", "paper"],
        },
        "relay": {
            "label": "seal · with your own relay",
            "h2": "far apart?<br />run your own relay",
            "lines": ["one small file on a computer you control", "sealed messages wait there until picked up", "the relay can’t open, change or forge them", "the two of you never connect directly"],
            "chip": "the relay sees IP addresses, not messages · pounfy runs no relay",
        },
        "room": {
            "label": "secret room",
            "h2": "a room that cleans<br />up after itself",
            "lines": ["the password is generated on your device", "messages vanish: 30 seconds to 24 hours", "founder and admins set the rules", "delete the room for everyone, instantly"],
            "chip": "no data? a relay phone passes a sealed SMS into the room",
        },
        "secret": {
            "label": "extra secret mode",
            "h2": "keep it from<br />wandering eyes",
            "lines": ["text shows as scrambled characters", "press and hold to read a few words", "scrambles on screenshot keys and lost focus", "admins can turn it on for everyone"],
            "chip": "a deterrent, not a guarantee",
        },
        "facts": ["nearby &amp; seal need no server.", "no accounts. no sign-up.", "you run the relay and the rooms."],
        "note": "without a relay, the pages can’t send data: connect-src 'none'",
        "end": ["open source · AGPL · single file: pounfy.html", "run it on your own device", "experimental · not independently security-audited"],
    },
    "tr": {
        "claim": ["internet yok. sunucu yok.", "yine de konuş."],
        "nearby": {
            "label": "yakın",
            "h2": "yan yanaysan,<br />doğrudan konuş",
            "lines": ["QR okut, bağlan", "mesaj, dosya, sesli not", "hiçbir sunucuya uğramaz"],
            "chip": "uçak modunda · Wi‑Fi ya da hotspot yeter",
        },
        "seal": {
            "label": "mühür",
            "h2": "şifreli mesajı<br />istediğin yoldan taşı",
            "lines": ["yaz ve mühürle", "her mesajda yeni anahtar", "SMS, QR ya da kâğıtla taşı", "yalnızca o, yalnızca bir kez açar"],
            "chip": "taşıyan içini göremez, değiştiremez",
            "via": ["SMS", "QR", "kâğıt"],
        },
        "relay": {
            "label": "mühür · kendi aktarıcınla",
            "h2": "uzaktaysan,<br />kendi aktarıcını kur",
            "lines": ["senin yönettiğin bir bilgisayarda tek küçük dosya", "mühürlü mesaj orada bekler, karşı taraf alır", "aktarıcı açamaz, değiştiremez, sahtesini üretemez", "iki taraf birbirine doğrudan bağlanmaz"],
            "chip": "aktarıcı IP adreslerini görür, mesajları görmez · pounfy aktarıcı işletmez",
        },
        "room": {
            "label": "gizli oda",
            "h2": "arkasını kendi<br />toplayan oda",
            "lines": ["parolayı cihazın üretir", "mesajlar silinir: 30 saniye ile 24 saat arası", "kuralları kurucu ve yöneticiler koyar", "odayı herkes için anında sil"],
            "chip": "internet yoksa: aktarıcı telefon mühürlü SMS’i odaya iletir",
        },
        "secret": {
            "label": "ekstra gizli mod",
            "h2": "meraklı gözlerden<br />sakla",
            "lines": ["yazılar karışık karakterlerle görünür", "basılı tut, birkaç kelimeyi oku", "ekran görüntüsü tuşlarında ve odak kaybında karışır", "yönetici herkes için açabilir"],
            "chip": "caydırır, garanti etmez",
        },
        "facts": ["yakın ve mühür sunucu istemez.", "hesap yok. kayıt yok.", "aktarıcıyı ve odayı sen kurarsın."],
        "note": "aktarıcısız sayfalar veri gönderemez: connect-src 'none'",
        "end": ["açık kaynak · AGPL · tek dosya: pounfy.html", "kendi cihazında çalıştır", "deneysel · bağımsız güvenlik denetiminden geçmedi"],
    },
}[LANG]

A = f"assets/{LANG}"
logo = (HERE / "assets/logo.html").read_text()
css = (HERE / "assets/film.css").read_text()

# (kimlik, sözlük anahtarı, başlangıç, süre, [telefon 1 görselleri], telefon 2 görseli)
SCENES = [
    ("s2", "nearby", 4.2, 7.2, ["21-yakin-davet"], "23-yakin-sohbet-a"),
    ("s4", "relay", 21.8, 7.8, ["36-aktarici-verildi"], "37-aktarici-gelen"),
    ("s5", "room", 29.6, 8.4, ["30-oda"], "31-oda-ayar"),
    ("s6", "secret", 38.0, 8.0, ["32-oda-gizli"], "33-oda-gizli-oku"),
]
NUM = {"nearby": 1, "seal": 2, "relay": 3, "room": 4, "secret": 5}


def column(sid, key):
    d = T[key]
    last = len(d["lines"]) - 1
    rows = "\n".join(
        f'          <div class="line {sid}-b"{" style=\"border-bottom: 2px solid var(--line)\"" if i == last else ""}><span>{i + 1}</span> {x}</div>'
        for i, x in enumerate(d["lines"])
    )
    return f"""        <div class="col">
          <div class="label {sid}-t"><b>{NUM[key]}</b> {d["label"]}</div>
          <h2 class="{sid}-t">{d["h2"]}</h2>
{rows}
        </div>"""


def simple_scene(sid, key, start, dur, p1, p2):
    return f"""      <section id="{sid}" class="clip" data-start="{start}" data-duration="{dur}" data-track-index="1">
{column(sid, key)}
        <div id="{sid}-p1" class="phone" style="left: 960px; top: 150px"><img src="{A}/{p1[0]}.png" alt="" /></div>
        <div id="{sid}-p2" class="phone" style="left: 1400px; top: 110px"><img src="{A}/{p2}.png" alt="" /></div>
        <div id="{sid}-chip" class="chip dark" style="left: 140px; top: 950px">{T[key]["chip"]}</div>
      </section>"""


def simple_timeline(sid, key, start, dur):
    n = len(T[key]["lines"])
    step = min(0.9, (dur - 3.4) / max(1, n - 1))
    return f"""
      // {key} ({start} – {start + dur})
      show(".{sid}-t", {start + 0.1:.2f}, {{ stagger: 0.12 }});
      show(".{sid}-b", {start + 1.3:.2f}, {{ stagger: {step:.2f} }});
      rise("#{sid}-p1", {start + 0.4:.2f});
      rise("#{sid}-p2", {start + 2.2:.2f});
      pop("#{sid}-chip", {start + dur - 3.0:.2f});
      hide("#{sid}", {start + dur - 0.4:.2f});"""


seal = T["seal"]
scenes_html = "\n\n".join(simple_scene(*s) for s in SCENES)
scenes_js = "".join(simple_timeline(s[0], s[1], s[2], s[3]) for s in SCENES)
TOTAL = 57.2

html = f"""<!doctype html>
<html lang="{LANG}" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <!-- Bu dosya uret.py tarafından üretilir; elle düzenlemeyin. -->
    <script src="assets/gsap.min.js"></script>
    <style>
{css}
      h2 {{ font-size: 72px; }}
      .line {{ font-size: 34px; padding: 18px 0; }}
      .col {{ width: 740px; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{TOTAL}" data-width="1920" data-height="1080">
      <section id="s1" class="clip center" data-start="0" data-duration="4.2" data-track-index="0">
        <div id="s1-brand" class="center">
          {logo.replace("LG", "lg1")}
          <div id="s1-word" class="wordmark">pounfy</div>
        </div>
        <div id="s1-claim" class="center" style="position:absolute; inset:0">
          <div id="s1-l1" class="big">{T["claim"][0]}</div>
          <div id="s1-l2" class="big muted">{T["claim"][1]}</div>
        </div>
      </section>

      <section id="s3" class="clip" data-start="11.4" data-duration="10.4" data-track-index="2">
{column("s3", "seal")}
        <div id="s3-p1" class="phone" style="left: 930px; top: 130px">
          <img id="s3-yaz" src="{A}/06-yaz.png" alt="" />
          <img id="s3-muhur" src="{A}/07-muhurlendi.png" alt="" />
        </div>
        <div id="s3-p2" class="phone" style="left: 1440px; top: 130px"><img src="{A}/09-mesaj.png" alt="" /></div>
        <div id="s3-via1" class="via" style="left: 1326px; top: 396px">{seal["via"][0]}</div>
        <div id="s3-via2" class="via" style="left: 1326px; top: 446px">{seal["via"][1]}</div>
        <div id="s3-via3" class="via" style="left: 1326px; top: 496px">{seal["via"][2]}</div>
        <div id="s3-packet" class="packet mono" style="left: 990px; top: 560px">#AmHONqvr1TQPTKv…</div>
        <div id="s3-chip" class="chip dark" style="left: 140px; top: 950px">{seal["chip"]}</div>
      </section>

{scenes_html}

      <section id="s7" class="clip center" data-start="46" data-duration="5.2" data-track-index="3" style="align-items: flex-start; padding-left: 200px">
        <div class="fact s7-f">{T["facts"][0]}</div>
        <div class="fact s7-f">{T["facts"][1]}</div>
        <div class="fact s7-f">{T["facts"][2]}</div>
        <div id="s7-note" class="note mono">{T["note"]}</div>
      </section>

      <section id="s8" class="clip center" data-start="51.2" data-duration="6" data-track-index="4">
        {logo.replace("LG", "lg2")}
        <div id="s8-word" class="wordmark">pounfy</div>
        <div id="s8-a" class="end-small">{T["end"][0]}</div>
        <div id="s8-b" class="end-small muted">{T["end"][1]}</div>
        <div id="s8-warn" class="warn">{T["end"][2]}</div>
      </section>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      const show = (sel, at, extra) => tl.fromTo(sel, {{ opacity: 0, y: 46 }}, Object.assign({{ opacity: 1, y: 0, duration: 0.55, ease: "power3.out" }}, extra || {{}}), at);
      const hide = (sel, at) => tl.to(sel, {{ opacity: 0, duration: 0.35, ease: "power2.in" }}, at);
      const rise = (sel, at) => tl.fromTo(sel, {{ opacity: 0, y: 140 }}, {{ opacity: 1, y: 0, duration: 0.8, ease: "power3.out" }}, at);
      const pop = (sel, at) => tl.fromTo(sel, {{ opacity: 0, scale: 0.9 }}, {{ opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.8)" }}, at);

      // açılış (0 – 4.2)
      tl.fromTo(".lg1", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.35, ease: "power2.out", stagger: 0.11 }}, 0.15);
      tl.fromTo("#s1 .logo", {{ scale: 0.86 }}, {{ scale: 1, duration: 1.1, ease: "power3.out" }}, 0.15);
      show("#s1-word", 0.75);
      hide("#s1-brand", 1.75);
      tl.set(["#s1-l1", "#s1-l2"], {{ opacity: 0 }}, 0);
      show("#s1-l1", 2.0);
      show("#s1-l2", 2.75);
      hide("#s1-claim", 3.8);

      // mühür (11.4 – 21.8)
      show(".s3-t", 11.5, {{ stagger: 0.12 }});
      tl.set(".s3-b", {{ opacity: 0 }}, 0);
      tl.set(["#s3-muhur", "#s3-packet", "#s3-via1", "#s3-via2", "#s3-via3", "#s3-p2", "#s3-chip"], {{ opacity: 0 }}, 0);
      rise("#s3-p1", 11.8);
      show(".s3-b:nth-of-type(2)", 12.6);
      tl.to("#s3-muhur", {{ opacity: 1, duration: 0.45, ease: "power2.inOut" }}, 14.2);
      show(".s3-b:nth-of-type(3)", 14.4);
      tl.fromTo("#s3-packet", {{ opacity: 0, scale: 0.8, x: 0 }}, {{ opacity: 1, scale: 1, duration: 0.4, ease: "back.out(1.8)" }}, 15.8);
      show(".s3-b:nth-of-type(4)", 16.2);
      tl.to(["#s3-via1", "#s3-via2", "#s3-via3"], {{ opacity: 1, duration: 0.3, stagger: 0.18 }}, 16.3);
      rise("#s3-p2", 16.8);
      tl.to("#s3-packet", {{ x: 470, duration: 1.5, ease: "power2.inOut" }}, 17.2);
      tl.to("#s3-packet", {{ opacity: 0, scale: 0.85, duration: 0.3 }}, 18.7);
      show(".s3-b:nth-of-type(5)", 18.8);
      tl.to("#s3-chip", {{ opacity: 1, duration: 0.4 }}, 19.4);
      hide("#s3", 21.4);
{scenes_js}

      // üç gerçek (46 – 51.2)
      show(".s7-f", 46.2, {{ stagger: 0.6 }});
      show("#s7-note", 47.9);
      hide("#s7", 50.8);

      // kapanış (51.2 – 57.2)
      tl.fromTo(".lg2", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.35, ease: "power2.out", stagger: 0.09 }}, 51.3);
      tl.fromTo("#s8 .logo", {{ scale: 0.86 }}, {{ scale: 1, duration: 1, ease: "power3.out" }}, 51.3);
      show("#s8-word", 51.8);
      show("#s8-a", 52.3);
      show("#s8-b", 52.7);
      show("#s8-warn", 53.2);
      tl.to({{}}, {{ duration: 0.1 }}, {TOTAL - 0.1});

      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
"""
(HERE / "index.html").write_text(html)
print(f"index.html yazıldı ({LANG}, {TOTAL} sn)")
