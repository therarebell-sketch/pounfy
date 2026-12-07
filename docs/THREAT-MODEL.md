# Threat model: what it protects against, and what it does not

**English** · [Türkçe](TEHDIT-MODELI.md)

This document states the security claims and the limits of the pounfy tools. A protection that
is not written here is not being promised.

**Status: not independently security-audited.** Most of the cryptography code was written with
an AI assistant and has not yet been reviewed by any expert. If your life, your freedom or your
job depends on it, use audited, established tools. For review and bug reports see
[Reporting vulnerabilities](#reporting-vulnerabilities).

## Limits common to all tools

- **A compromised device.** If there is spyware on the device, or someone else holds the
  unlocked device, they see everything on the screen too. No tool solves this.
- **Screenshots and photos.** They cannot be prevented. "Extra secret mode" only makes it
  harder; it is not a security boundary.
- **The other side.** The person who receives a message can copy it or photograph it.
- **Code delivery.** A web page fetches its code from wherever it is published, every time it
  is opened. Whoever publishes the page (or takes over the place it is published) can change the
  code. Against this: download the single-file version (`pounfy.html`), compare its hash, and
  always use that file.
- **Browser storage.** Keys live in the browser's local storage. Clearing browser data also
  deletes pairings; anyone else using the same browser profile can reach them.

## Seal · with a password (default, no pairing)

Code: `src/lib/parola-muhur.ts`, `src/components/muhur-sayfa.tsx` (`SealBox`, `WordOpen`).

- The device generates the password: 7 words from a 512-word list (63 bits). Key:
  PBKDF2-SHA256(normalised password, random 16-byte salt, 600,000 rounds) → HKDF-SHA256
  ("pervay/parola-muhur/v1") → AES-256-GCM (AAD "pm1"). Every message has its own salt and key.
- Text is padded to 64/128/176/240 bytes and becomes a `pm1~` link (at most 3 SMS). Voice is a
  file (`PNFY1` + the same format); its size is not hidden.
- The page ships with `connect-src 'none'`. `src/test/parola-muhur.test.ts` contains an
  independent opener that implements the recipe with `node:crypto` only.

**Protects:** whoever carries the link or file (operator, app, a person in between) cannot read
or change it without the password. The carrier does see who it was sent to.

**Does not protect / known weaknesses**

- **If the password and the link are both captured, the message opens.** There is no forward
  secrecy. Sending the password over the same channel as the message removes the protection.
- **Brute force:** whoever captures the link can try passwords offline. 63 bits and 600,000
  PBKDF2 rounds per guess make this very expensive, but against a state-level attacker the paired
  mode is safer.
- **Re-opening:** until it expires, anyone with the password can open it as often as they like;
  "opens once" applies only to the paired mode. Expiry relies on the sender's device clock.
- **Identity:** it means "someone who knows the password sealed it"; it doesn't prove who sent it.
- The size of a voice file reveals roughly how long the recording is.

## Seal (paired, serverless sealed messages)

Code: `src/lib/mandal.ts`, `src/lib/muhur-kisiler.ts`, `src/components/muhur-sayfa.tsx`.

**How it works**

- Pairing: each device generates an X25519 key; the public keys are exchanged by QR code or
  link. The shared secret is derived with HKDF-SHA256.
- Messages: Signal's public Double Ratchet recipe (without header encryption). Every message is
  encrypted with its own key using AES-256-GCM; DH keys are renewed as the two sides reply to
  each other.
- Content is padded to 64/128/192/256 bytes; a link is at most 3 SMS long.
- The page is published with a `connect-src 'none'` content security policy: the browser stops
  the page from sending data to the network.

**Protects**

- Whoever carries or intercepts the link (operator, messaging app, a person in between) cannot
  read the content, change it or forge it.
- Forward secrecy: once a message has been opened its key is deleted. Even if the device is
  seized later, the links of messages opened before cannot be decrypted.
- Replay: the same link cannot be opened a second time.
- The length of the message does not leak (beyond the four size steps).

**Does not protect / known weaknesses**

- **A man in the middle during pairing.** If the invite and the reply are sent over an untrusted
  channel, someone in between can pair with each side separately. Only comparing the
  **30-digit safety code** reveals this. Scanning the QR code face to face is the safest way.
- **Metadata.** The channel that carries the link sees who sent something to whom and when.
  At the start of each packet a public key (which changes with every exchange of replies) and
  counters are in the clear; consecutive messages in the same direction can be linked.
- **Lost messages.** If more than 64 messages in the same direction are lost, later ones cannot
  be opened; you have to pair again.
- **State on the device is not encrypted.** Session keys sit in browser storage in the clear.
  Whoever takes over the device can read messages from that moment on and seal messages in
  your name.
- **Identity.** "Verified" only means "it came from the device you paired with"; it does not
  prove who is using that device.
- **One device.** A pairing is bound to one browser; it cannot be moved to another device or
  backed up.
- It is not resistant to quantum computers (X25519).

## Seal · with a relay (optional relay)

Code: `aktarici/sunucu.mjs` (the relay), `src/lib/muhur-aktarici.ts` (the only file of the page
that talks to the relay), `sunucusuz/aktarici/` (the page). The encryption is the same as Seal;
only the way the packet travels changes.

**How it works**

- The relay is a small program run by the user or by someone they trust. pounfy does not operate
  a relay. Its address contains an access key (`…/a/<key>`).
- The invite carries the relay's address. The pairing's two mailboxes (one per direction) are
  derived from the shared secret: `HKDF(sk, "pervay/mandal/kutu")` → the first 16 bytes of
  `HMAC(…, 1 | 2)`. The pairing reply is left in a mailbox derived from a hash of the public key
  in the invite.
- Instead of becoming a link, the sealed packet is left in the mailbox at the relay; when the
  other side opens their page it is fetched, written to their device and deleted from the relay.
  Packets stay at the relay in memory only, for at most 72 hours.
- Only this page's content security policy allows network access (`connect-src https: http:`);
  scripts, styles and other resources still load only from the page itself. The Nearby page and
  the Seal page without a relay stay at `connect-src 'none'`.

**Protects**

- For the relay and for everyone on the path, the content is as closed as in Seal: it cannot be
  opened, changed or forged. No message text, names or keys go to the relay.
- The two sides do not connect to each other and do not see each other's IP address.
- Even if the relay is seized, old messages cannot be read (the keys are not there).

**Does not protect / known weaknesses**

- **The relay sees metadata.** It sees the IP addresses of whoever connects, which mailbox is
  used when, and packet sizes; from timing it can link the two mailboxes of one pairing. The
  program in the repository keeps no logs, but its operator can modify the program. If you want
  to hide your IP address from the relay too, you have to reach the relay over Tor or a VPN;
  pounfy does not do this for you.
- **The relay can delete, delay or reorder packets.** If more than 64 packets are lost you have
  to pair again. If the relay shuts down, waiting packets are lost.
- **Whoever knows a mailbox id can read and delete that mailbox.** The id is derived from the
  secret and is stored only on the two devices; but the relay and (if https is not used)
  everyone on the path see it. Those people can delete packets or leave junk in the mailbox;
  they still cannot open a message.
- **The access key is not a password.** It sits in the clear inside the invite link; whoever
  sees the invite can use the relay. The key only makes it harder for the relay to turn into a
  service open to everyone.
- **The pairing reply arrives through the relay.** Someone who intercepts the invite can leave a
  reply before the real person does; as in Seal, only comparing the safety code reveals this.
- **The inviter chooses the relay.** The address in the invite is shown on screen; if you pair,
  your page connects to that address. If you see an address you don't recognise, don't pair.
- **An http relay.** With a relay at an `http://` address, mailbox ids and encrypted packets
  are visible on the path (the content is still closed). Use over the internet needs https.
- This page is open to the network: a bug in the page could cause a leak that is impossible on
  the `connect-src 'none'` pages. If you need the strictest protection, use Seal without a relay.

## Nearby (direct chat without internet)

Code: `src/lib/yakin.ts`, `src/components/yakin-sayfa.tsx`.

- Devices on the same Wi-Fi or hotspot connect directly over a WebRTC data channel (DTLS).
  No STUN/TURN server is used; connection details pass from hand to hand by QR code.
- **Protects:** messages touch no server and are written nowhere; other devices on the same
  network cannot read the content.
- **Does not protect:** everyone on the same network can see that the two devices are talking
  to each other. The safety words are only 4 words (24 bits): that is not enough against a
  strong attacker in the middle if you do not scan the QR codes face to face; scan the codes
  while side by side. In a group, messages are distributed through the inviting device; that
  device sees every message in the group.

## Rooms: the user chooses the server

A room (chat with several people) always needs a server. The `oda/` page offers three options;
pounfy operates none of them. Whoever opens the room operates the server they chose.

### Room · this device

Code: `src/components/yakin-sayfa.tsx` (`remote` mode), `src/lib/yakin.ts`, page `oda/cihaz/`.

- Nearby's group chat working over the internet. The device that opens the room is the server:
  each member connects to it over a WebRTC data channel (DTLS), and messages are passed on
  through it.
- Connection details (`pu1~` codes) travel through a messaging app. The public address is learnt
  from a STUN server (Cloudflare, Google); there is no relay (TURN) server.
- **Protects:** messages touch no server and are written nowhere; nobody on the path can read them.
- **Does not protect:**
  - **The STUN server** sees the IP addresses of connecting devices and that a WebRTC connection
    is being set up.
  - **The opener and each member see each other's IP address.** Members don't see each other's.
  - **The opening device sees every message** (it is the one passing them on).
  - The safety words are 4 words (24 bits). Because the links travel through an app, a man in the
    middle is more likely than with face-to-face QR scanning; call each other and compare the words.
  - If the screen turns off or the page goes to the background, the room can drop. On some mobile
    and corporate networks no connection can be made at all.
  - The page ships with `connect-src 'none'`, but that rule does not cover WebRTC.
  - The opener can turn on extra secret mode for everyone (also in Nearby groups). It is enforced
    only in the app: a member using a modified app can turn it off.

### Room · my own relay

Code: `src/lib/oda-aktarici.ts`, `src/components/oda-aktarici-sayfa.tsx`, `aktarici/sunucu.mjs`
(`/oda/` endpoints), page `oda/aktarici/`.

- The room code and password are generated on the device. Keys are derived as in the Supabase
  room (PBKDF2-SHA256, 600,000 rounds, + HKDF). The room mailbox id at the relay is the first
  16 bytes of `HMAC(tag key, "pervay/oda/aktarici/kutu")`; it cannot be guessed from the code.
- Message and pen name are encrypted together with AES-256-GCM (AAD:
  `pervay/oda/aktarici/v1|<mailbox>`) and padded to 256/512/1024/2048/4096 bytes. The relay keeps
  packets in memory for the chosen time (1, 6, 24 hours); reading doesn't delete, everyone in the
  room reads. The newest 500 packets per room are kept.
- **Protects:** the relay and anyone on the path cannot see or change the message or pen name.
  Members don't see each other's IP address.
- **Does not protect:**
  - **The key never changes; there is no forward secrecy.** Whoever learns the password reads
    every message waiting at the relay and can write to the room. **The join link carries the
    password.**
  - Everyone in the room knows the same key: a member can write under another pen name.
  - The relay sees IP addresses, the mailbox id, and the number, size and timing of packets; it
    can delete or delay packets. If it re-serves an old packet, the same message id keeps it from
    being shown twice, but if the relay restarts, numbering starts over.
  - The room page is open to the network (`connect-src https: http:`).
  - The opener can choose extra secret mode for everyone; the setting lives in the join link and
    cannot change later. It is enforced only in the app.

### Secret room · Supabase (needs a server)

Code: `src/lib/sifre.ts`, `src/routes/oda.$kod.tsx`, `docs/oda.sql`. In the serverless package the
`oda/supabase/` page opens the same room: the user enters their own Supabase project URL and
publishable key (kept on the device); the router and client are replaced via `sunucusuz/shim/`.
The room-bound sealed message (`/m`) is not available on that page.

- The device generates the room password (about 99 bits). From the password, PBKDF2-SHA256
  (600,000 rounds) and HKDF derive a login key, an AES-256-GCM key and a pen-name tag key. The
  server only sees a hash of the room code, a bcrypt hash of the login key, and ciphertext.
- **Protects:** whoever operates the server or seizes the database cannot read messages or
  pen names.
- **Does not protect / weaknesses:**
  - **The key does not change; there is no forward secrecy.** Whoever learns the password reads
    every message in the room and can enter it. If the password is shared in a link, so can
    whoever sees the link.
  - **The server operator** can change the code and steal the password (see code delivery);
    they also see who connects when and from which IP address, the number of people in the
    room, and message times.
  - The "lock required" and "extra secret mode" settings are enforced only in the browser.
  - Everyone in the room knows the same key: a member can send messages under another pen name.
  - The sealed message bound to a room (`/m`) uses the same room key; it has no forward secrecy.

## Workspace (needs a server)

Code: `src/lib/sirket.ts`, `docs/sirket.sql`; details (in Turkish): `docs/SIRKET.md`.

- Each device has a non-exportable X25519 key; channel keys are wrapped separately for each
  member and renewed when a member is removed.
- **Does not protect:** the server sees the workspace name, members' names and roles, channel
  names, who is in which channel, and message times. There is no per-message key change. Admin
  approval rests on 4 safety words.

## Reporting vulnerabilities

If you find a vulnerability, please contact the repository owner privately before opening a
public issue ("Security" tab on GitHub → "Report a vulnerability"). We owe thanks to everyone
who reviews the code; every vulnerability found is written into this document and the release
notes.
