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
- Sealed messages (`/m`, `src/lib/muhur.ts`, `docs/muhur.sql`): written offline, sealed with the room's AES key (AAD `pervay/muhur/v1` + 8-byte mailbox id from the room's HMAC tag key), padded to fixed sizes, and carried as a link `/m#<packet>` by SMS, QR or hand (longest fits 3 SMS). The SMS gateway number (B) is chosen by the user and kept only in localStorage. A relay (B) can forward a packet with `muhur_birak(kutu, paket)` without the password; room members fetch with `room_drops_get` (the first member to call it binds `rooms.kutu`) and see drops inline with a dashed border. Packets wait in a localStorage outbox until online. `room_drops` and these functions were created with direct SQL on 5 Dec 2026. `/m` is cached by `public/sw.js` to open offline.
- Nearby chat (`/yakin`) works without internet: two devices on the same Wi-Fi/hotspot connect directly over WebRTC (no STUN/TURN, `iceServers: []`). Signaling is two short `pv1~…` codes exchanged by QR as links `/yakin#<code>` (the code stays in the URL fragment, never sent to the server); an answer link opened in another tab is handed to the inviting tab via BroadcastChannel (see `src/lib/yakin.ts`); nothing touches the server. Groups are a star: the inviter (host) holds one connection per guest and relays messages/files (`uyeler`, `msj`, `dosya`/`parca`/`son` wire messages, base64 chunks, max 25 MB). Voice notes are MediaRecorder blobs sent as files. Safety words come from both DTLS fingerprints. `public/sw.js` caches `/yakin` and its assets so the page opens offline; offline navigations redirect there. Keep `/yakin` free of network calls and lazy imports.
