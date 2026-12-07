# pounfy

**English** · [Türkçe](README.tr.md)

Open-source encrypted communication tools that also work without internet and without a server.
No accounts, no install, no profit motive.

[![pounfy promo film (57 s, silent)](media/pounfy-promo-en.gif)](media/pounfy-promo-en.mp4)

Full video: [media/pounfy-promo-en.mp4](media/pounfy-promo-en.mp4)

> **Status: experimental.** It has not been independently security-audited. What it protects
> against and what it does not is written out in [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md).
> For anything critical, use audited, established tools.

pounfy is **software, not a service.** This repository carries or stores nobody's messages;
whoever wants the tools runs them on their own device or their own server.

## Tools

| Tool                    | What it does                                                                                                                                                                                                                                   | Server         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| **Nearby** (Yakın)      | Devices side by side scan a QR code and talk directly, with no internet: messages, files, voice notes, groups.                                                                                                                                 | None           |
| **Seal** (Mühür)        | Encrypt text or voice on the device. Text becomes a short link (SMS, QR, any app), voice becomes a file; you tell the device-generated 7-word password separately. Pairing once with someone gives a stronger mode with a new key per message. | None           |
| **Seal · with a relay** | Same encryption, at a distance: instead of a link, the sealed packet is left at a small relay that you run, and the other side picks it up there. The relay can't open it; it does see IP addresses.                                           | Your own relay |
| **Secret room**         | Encrypted chat with several people. It needs a server, and you choose it: this device (phone or computer), your own relay, or your own Supabase project. The server can't see the content.                                                     | Required       |
| **Workspace**           | Persistent encrypted channels and task tracking.                                                                                                                                                                                               | Required       |

The effort goes into **Nearby**, **Seal** and rooms. The workspace works but is kept "as is" for
people who want to install it on their own server.

### Nearby

Works even when the mobile network is down: one phone opens a hotspot, the other joins, a QR code
is scanned. Messages never touch a server.

![Nearby: tools, safety words, chat](media/nearby.png)

### Seal

The sentence "the red car is outside the house" is encrypted on your phone and becomes a short
link; a voice message becomes a file. If the phone only has cellular signal the link goes by
SMS; with no signal at all, by QR code or on paper. The device generates a 7-word password, which
you tell the other person separately (on the phone, in person). The carrier sees who you sent it
to, not what it says. For someone you write to often, pairing once gives a stronger mode: a new
key for every message, and each link opens only once.

![Seal: writing, the password and the sealed link, the opened message](media/seal.png)

### Seal · with a relay

When you are far apart and don't want to carry links by hand, run the relay
(`node aktarici/sunucu.mjs`, one dependency-free file) on a machine you control. Sealed packets
wait there until the other side picks them up. Both sides only talk to the relay, never to each
other. pounfy does not operate a relay.

![Seal with a relay: accepting an invite, handing a message to the relay, the inbox](media/relay.png)

## Try it (serverless tools)

```sh
npm install
npm run sunucusuz && npm run sunucusuz:tek
```

- `dist-sunucusuz/tek/pounfy.html`: both tools in a single file, closed to the network.
  Double-click it on a computer.
- `dist-sunucusuz/tek/pounfy-aktarici.html`: Seal with a relay, in a single file.
- `node aktarici/sunucu.mjs`: your own relay (optional; see SETUP.md → C).
- `dist-sunucusuz/`: the same tools as a static folder. Put it anywhere that serves https;
  this is how phones use it, and after the first visit it works offline.

**Browsers:** Seal needs X25519 in WebCrypto: Chrome 133+, Safari / iOS 17+, Firefox 130+,
Samsung Internet 29+. In an older browser the page says so instead of running.

Details, installing the server-backed tools, and installing with an AI assistant:
[docs/SETUP.md](docs/SETUP.md).

## How it works (briefly)

- **Seal:** pairing with X25519; messages use Signal's public
  [Double Ratchet](https://signal.org/docs/specifications/doubleratchet/) recipe
  (HKDF-SHA256, HMAC-SHA256, AES-256-GCM). No new protocol was invented. The code is small and
  in one file: [`src/lib/mandal.ts`](src/lib/mandal.ts). One of the tests opens a packet without
  using that code at all, only by following the recipe.
- **Nearby:** a WebRTC data channel (DTLS) with no STUN/TURN server; connection details travel by QR.
- **Network lock:** the serverless pages ship with a `connect-src 'none'` policy, so the browser
  stops the page from sending data to the network. The one exception is the relay page, which
  may connect to the relay you choose and loads nothing from anywhere else.
- **Relay:** a store-and-forward mailbox for sealed packets, in memory only, no logs, at most
  72 hours. Mailbox ids are derived from the pairing secret.
- **Rooms:** "this device" is Nearby's group chat over the internet (WebRTC, a STUN server is
  asked for the public address; members and the opener see each other's IP). "My own relay"
  keeps encrypted room packets at your relay for 1–24 hours. Details:
  [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md#rooms-the-user-chooses-the-server).
- **Secret room (Supabase):** the device generates the password; PBKDF2 (600,000 rounds) + HKDF +
  AES-256-GCM. The server only sees ciphertext and hashes.

Only the browser's own cryptography library (WebCrypto) is used.

## Tests

```sh
npm test                                  # unit tests (including the cryptography)
node docs/dene-sql.mjs                    # database install (see SETUP.md)
python3 sunucusuz/dene.py                 # end to end in a browser (Seal, paired)
python3 sunucusuz/dene-parola.py          # end to end in a browser (Seal, password; text and voice)
python3 sunucusuz/dene-yakin.py           # end to end in a browser (Nearby)
node aktarici/dene.mjs                    # the relay
python3 sunucusuz/dene-aktarici.py        # end to end in a browser (Seal + relay)
python3 sunucusuz/dene-oda-cihaz.py       # room · this device (3 people)
python3 sunucusuz/dene-oda-aktarici.py    # room · my own relay (3 people)
python3 sunucusuz/dene-oda-supabase.py    # room · Supabase (Supabase simulated)
```

## Contributing and review

What is needed most is review of the cryptography code. `src/lib/mandal.ts` is about 550 lines.
To report a vulnerability: [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md#reporting-vulnerabilities).

**A note on language.** The project started in Turkish. File names, code comments and tool
names (`yakin` = nearby, `muhur` = seal, `aktarici` = relay, `sunucusuz` = serverless,
`oda` = room, `tanitim` = promo) are Turkish; the interface is available in Turkish and English,
and the main documents exist in both languages.

## License and responsibility

[AGPL-3.0-or-later](LICENSE). The software is provided "as is", with no warranty. Anyone who
serves other people from their own server or relay is the operator of that service and is
responsible under the rules of their own country. Do not use this software to harm anyone.
