<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

- No accounts by user choice. Topics (`topics`, `topic_revisions`, `opinions`) are read from the browser via RLS; topics are created and definitions edited only through the `create_topic` / `update_definition` functions. Private rooms (`rooms`, `room_members`, `room_messages`) are closed to the browser and reached only through `room_join` / `room_poll` / `room_send` / `room_leave`, which check the bcrypt room password. Rooms are server-blind (`src/lib/sifre.ts`): the browser derives PBKDF2(password, code) → HKDF into an auth key (sent as `p_password`), an AES-GCM key and an HMAC tag key that never leave the device; `p_code` is SHA-256 of the human code; pen names are stored as `<16-char tag>.e1:<ciphertext>` (`room_name_key()` compares tags). Rooms auto-lock after 15 s hidden / 3 min idle (`src/lib/kilit.ts`). If this device has a lock (passkey PRF → X25519), entering or unlocking a room is two-step: room password first, then Face ID / fingerprint (`confirmLock` checks the PRF-derived key against the stored public key). Room roles: the first member to join is `kurucu`; admins (`kurucu`/`yonetici`, granted via `room_role` by tone) can change room settings (`room_settings`: lock required, room-wide secret mode, room lifetime 6–72 h, message lifetime 30 s–24 h) and dissolve the room; `room_send` takes message lifetime from the room, not the sender. If no admin is left, the oldest member is promoted (`room_ensure_admin`). The lock requirement is enforced in the client only. Extra secret mode and the screenshot guard live in `src/components/gizli.tsx`. A strict CSP is injected at runtime on the published host (not on id-preview). Messages expire (`expires_at`, max 1 day, sender can pick shorter); rooms close after 2 days (`ended = 'oda_suresi_doldu'`) or via `room_destroy` (`ended = 'oda_silindi'`), leaving a 3-minute tombstone so open tabs don't recreate them. Typing and new-message pings go over a Supabase Realtime broadcast channel named from a hash of code+password. These tables and functions were created with direct SQL on 4 Dec 2026, not through a Drizzle migration; their types are not in `src/integrations/supabase/types.ts`, so `src/lib/db.ts` uses an untyped client. The old `posts` table is unused and empty.
- The product is branded **pounfy** (pounfy.com). Internal identifiers keep the old `pervay` prefix on purpose (localStorage/IndexedDB keys, `pv1` signal codes, crypto salts and HKDF info strings such as `pervay:`/`pervay/…`): changing them would break existing rooms, locks and company-space keys.
- UI is deliberately minimal: white, black, Inter, single 680px column. Copy is Turkish, lowercase. English is available via `useT()` (`src/lib/dil.ts`); the Turkish source string is the dictionary key in `src/lib/en.ts`, so add an entry there whenever you add or change UI text. Dark mode inverts the grayscale page (`html.dark` filter in styles.css; images/video are re-inverted, the inline SVG logo `src/components/logo.tsx` has `pv-logo`, a soft drop shadow, and rotates block colors every 3 s; shades of black in light mode, shades of white in dark mode). Theme/language preferences live only in localStorage.
- Sealed messages (`/m`, `src/lib/muhur.ts`, `docs/muhur.sql`): written offline, sealed with the room's AES key (AAD `pervay/muhur/v1` + 8-byte mailbox id from the room's HMAC tag key), padded to fixed sizes, and carried as a link `/m#<packet>` by SMS, QR or hand (longest fits 3 SMS). The relay number (B, shown as "aktarıcı") is chosen by the user and kept only in localStorage. A relay (B) can forward a packet with `muhur_birak(kutu, paket)` without the password; room members fetch with `room_drops_get` (the first member to call it binds `rooms.kutu`) and see drops inline with a dashed border. Packets wait in a localStorage outbox until online. `room_drops` and these functions were created with direct SQL on 5 Dec 2026. `/m` is cached by `public/sw.js` to open offline.
- Seal's default mode is password sealing (`src/lib/parola-muhur.ts`): no pairing; the device generates a 7-word password (512-word list, 63 bits), PBKDF2-SHA256 600k + HKDF ("pervay/parola-muhur/v1") + AES-256-GCM (AAD "pm1"); text becomes a `pm1~` link padded to 64/128/176/240 bytes (≤3 SMS), voice becomes a `PNFY1` file. The password is shown once and must be told separately. Pairing (below) stays as the stronger option. Tests: `src/test/parola-muhur.test.ts` (includes an independent `node:crypto` opener), `sunucusuz/dene-parola.py`.
- Standalone Seal (`/muhur`, `src/lib/mandal.ts`, `src/lib/muhur-kisiler.ts`, `src/components/muhur-sayfa.tsx`) needs no server: two devices pair once (X25519 public keys exchanged as `pd1~…` invite / `pc1~…` reply codes by QR or link; both screens show the same 30-digit safety code), then every message is sealed with Signal's public Double Ratchet recipe (HKDF-SHA256, HMAC-SHA256, AES-256-GCM, no header encryption), padded to 64/128/192/256 bytes and carried as a link `…#<packet>` (version byte 2; longest fits 3 SMS). Session state lives in localStorage `pervay-muhur-kisiler`; plaintext is never stored and a packet opens once. `src/test/mandal.test.ts` includes an independent decryptor written against the documented recipe with `node:crypto`; if you change the construction, that test and `docs/TEHDIT-MODELI.md` must change with it. The older room-bound sealed message stays at `/m`.
- Serverless package (`sunucusuz/`): a separate static Vite build of Yakın + Mühür with no router, database or network calls (`npm run sunucusuz` → `dist-sunucusuz/`, `npm run sunucusuz:tek` → single file `dist-sunucusuz/tek/pounfy.html`, run in that order because the first empties the folder). Pages ship with CSP `connect-src 'none'`. `src/components/yakin-sayfa.tsx` and `muhur-sayfa.tsx` are router-free and shared with the site routes; keep them free of `@tanstack/react-router`, `@/lib/db` and Supabase imports (name helpers live in `src/lib/ad.ts`, link building in `src/lib/adres.ts`). Browser end-to-end checks: `sunucusuz/dene.py`, `sunucusuz/dene-yakin.py` (Playwright).
- `src/components/nasil-sayfa.tsx` ("nasıl çalışır", site route `/nasil`, static `nasil/`) states what each tool does and its limits; every claim there must match the code and `docs/TEHDIT-MODELI.md`. `.github/workflows/sunucusuz.yml` runs the tests and deploys `dist-sunucusuz/` to GitHub Pages. The room header (`src/routes/oda.$kod.tsx`) shows the room name on one truncated line, four labelled tools (`.pv-tool`: paylaş, mühürlü, gizli mod, kilitle) and a `⋯` menu for settings, delete-for-everyone and leave.
- Room passwords are generated by the device, not typed (`strongPassword` / `validPassword` in `src/lib/sifre.ts`: 20 random characters ≈ 99 bits plus 2 check characters); forms reject anything else. Room key derivation is PBKDF2-SHA256 with 600,000 iterations.
- Relay for Seal (`aktarici/sunucu.mjs`, `src/lib/muhur-aktarici.ts`, static page `sunucusuz/aktarici/`, single file `pounfy-aktarici.html`): an optional, self-hosted, dependency-free Node store-and-forward server (memory only, no logs, 72 h TTL, access key in the path `/a/<key>`, routes `GET|POST /kutu/<id>` and `POST /kutu/<id>/sil`). The invite carries the relay address; two per-direction mailbox ids are derived from the pairing secret (`pervay/mandal/kutu`), the pairing reply goes to a mailbox derived from the inviter's public key (`replyBox`). `MuhurSayfa` only talks to a relay when given the `relay` prop (the network code is injected, never imported by the component); only the relay page has `connect-src https: http:`, every other serverless page stays `connect-src 'none'`, and the strict single file is built with `__AKTARICI__ = false` so it contains no relay code (`tek-dosya.mjs` checks). We do not host a relay. Tests: `node aktarici/dene.mjs`, `sunucusuz/dene-aktarici.py`.
- Rooms in the serverless package (`sunucusuz/oda/`): the user picks the server. `oda/cihaz/` renders `YakinSayfa remote` (the opener's device is the host; `pu1~` codes travel by link, STUN servers in `src/lib/yakin.ts` → `STUN_SERVERS`, no TURN, 30-minute invites, screen wake lock); the local Yakın page stays `iceServers: []`. `oda/aktarici/` uses `src/lib/oda-aktarici.ts` + `src/components/oda-aktarici-sayfa.tsx` (keys from `roomSecrets`, mailbox `HMAC(tagKey,"pervay/oda/aktarici/kutu")[0:16]`, AES-GCM with AAD `pervay/oda/aktarici/v1|<box>`, padded 256–4096, join link `ok1~` carries the password) and the relay's `/oda/` routes. `oda/supabase/` asks for the user's Supabase URL + publishable key (`pervay-supabase` in localStorage) and then renders the site's `src/routes/oda.$kod.tsx` with Vite aliases to `sunucusuz/shim/` (router, Supabase client, `@/lib/oda-adres`). Single-file builds exclude relay rooms (strict file) and the Supabase room (both files) via `__AKTARICI__` / `__SUPABASE__`; `tek-dosya.mjs` checks. Tests: `sunucusuz/dene-oda-cihaz.py`, `dene-oda-aktarici.py`, `dene-oda-supabase.py`, `src/test/oda-aktarici.test.ts`.
- Nearby chat (`/yakin`) works without internet: two devices on the same Wi-Fi/hotspot connect directly over WebRTC (no STUN/TURN, `iceServers: []`). Signaling is two short `pv1~…` codes exchanged by QR as links `/yakin#<code>` (the code stays in the URL fragment, never sent to the server); an answer link opened in another tab is handed to the inviting tab via BroadcastChannel (see `src/lib/yakin.ts`); nothing touches the server. Groups are a star: the inviter (host) holds one connection per guest and relays messages/files (`uyeler`, `msj`, `dosya`/`parca`/`son` wire messages, base64 chunks, max 25 MB). Voice notes are MediaRecorder blobs sent as files. Safety words come from both DTLS fingerprints. `public/sw.js` caches `/yakin` and its assets so the page opens offline; offline navigations redirect there. Keep `/yakin` free of network calls and lazy imports.

## Kurulum (yapay zekâ asistanları için)

Birisi bu depoyu açıp "kur" derse `docs/KURULUM.md` dosyasını izle. Kısaca:

1. `npm install`, sonra `npm test`. Testler geçmeden devam etme.
2. Yalnızca sunucusuz araçlar isteniyorsa: `npm run sunucusuz && npm run sunucusuz:tek`. Çıktı
   `dist-sunucusuz/` klasörü ve `dist-sunucusuz/tek/pounfy.html` dosyasıdır. Denemek için
   `python3 -m http.server 4173 -d dist-sunucusuz`, isteğe bağlı `python3 sunucusuz/dene.py`.
3. Sunucu isteyen araçlar için: kullanıcı kendi Supabase projesini açar (hesabı sen açamazsın),
   `docs/kurulum.sql` çalıştırılır, `.env` içindeki altı değer kullanıcının projesiyle değiştirilir,
   `npm run build`. SQL dosyasını gerçek veritabanına dokunmadan denemek için
   `npm i --no-save @electric-sql/pglite && node docs/dene-sql.mjs`.

Kurallar:

- **Şifreleme koduna dokunma.** `src/lib/mandal.ts`, `src/lib/sifre.ts`, `src/lib/muhur.ts`,
  `src/lib/kilit.ts`, `src/lib/sirket.ts`, `src/lib/yakin.ts` kurulum sırasında değiştirilmez.
  Bir test kırılıyorsa testi ya da şifrelemeyi "çalışsın diye" değiştirme; durup kullanıcıya bildir.
- İçerik güvenlik politikasını (`connect-src 'none'`) gevşetme; sunucusuz sayfalara ağ çağrısı ekleme.
  Tek istisna zaten ayrılmış olan aktarıcılı Mühür sayfasıdır (`sunucusuz/aktarici/`); ağ kodu
  yalnızca `src/lib/muhur-aktarici.ts` dosyasında durur.
- Aktarıcı istenirse (`docs/KURULUM.md` → C): `node aktarici/dene.mjs`, sonra kullanıcının verdiği
  `ERISIM` anahtarıyla `node aktarici/sunucu.mjs`. https, alan adı ve tünel hesabı kullanıcıya aittir.
- `service_role` anahtarını, parolaları ya da başka gizli değerleri depoya yazma.
- Hesap açma, ödeme, parola belirleme ve izin isteyen adımlar kullanıcıya aittir.
- `docs/kurulum.sql` elle düzenlenmez; `docs/oda.sql`, `docs/muhur.sql`, `docs/sirket.sql`
  değişince `npm run kurulum:sql` ile yeniden üretilir.
- Belgelerdeki güvenlik iddialarını (README, `docs/TEHDIT-MODELI.md`) kodun yaptığından ileri
  taşıma; "denetlenmedi" notunu kaldırma.
- Belgeler iki dillidir ve birlikte güncellenir: `README.md` (İngilizce, ana) ↔ `README.tr.md`,
  `docs/SETUP.md` ↔ `docs/KURULUM.md`, `docs/THREAT-MODEL.md` ↔ `docs/TEHDIT-MODELI.md`.
  README'deki video ve İngilizce ekran görüntüleri `media/` klasöründedir.
