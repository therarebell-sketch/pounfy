# Setup

**English** · [Türkçe](KURULUM.md)

pounfy is software, not a service. Nobody runs this repository for you: whoever installs it is
the operator of what they install and is responsible for it (see [Responsibility](#responsibility)).

There are three separate parts. Most people only need the first.

| Part                       | What is in it                                | Server                  | Database                    |
| -------------------------- | -------------------------------------------- | ----------------------- | --------------------------- |
| **A. Serverless tools**    | Nearby, Seal, room · this device (asks STUN) | No                      | No                          |
| **B. Server-backed tools** | Secret room (Supabase), workspace            | Yes                     | Yes (Supabase / PostgreSQL) |
| **C. Relay** (optional)    | Seal · with a relay, room · my own relay     | A small Node.js program | No                          |

You need [Node.js](https://nodejs.org) 20 or newer and a copy of this repository.

```sh
npm install
npm test          # cryptography tests; all must pass
```

A note on names: folders and scripts have Turkish names. `sunucusuz` = serverless, `tek` = single
(file), `yakin` = nearby, `muhur` = seal, `aktarici` = relay, `dene` = test, `kurulum` = setup.

## A. Serverless tools (Nearby + Seal)

There is no server to install. Two options:

### A1. Single file (simplest)

```sh
npm run sunucusuz && npm run sunucusuz:tek
```

This produces `dist-sunucusuz/tek/pounfy.html`. Double-click that one file on a computer; carry
it on a USB stick or send it by email. It needs no network, server or installation.

- A page opened from a file gives a **code** instead of a link; the other person pastes the code
  into the box on their own page.
- Phones mostly refuse to run scripts from a local file; for phones use A2.
- To make sure the file has not changed, compare its hash: `sha256sum pounfy.html`.

### A2. Static folder (for phones)

```sh
npm run sunucusuz
```

The `dist-sunucusuz/` folder is plain files. Put it on any static hosting that serves **https**
(GitHub Pages, Cloudflare Pages, your own web server). Browsers only enable their cryptography
features over https (or on `localhost`).

- After the first visit the page also opens offline and can be added to the home screen.
- The pages ship with a `connect-src 'none'` policy: the browser stops the page from sending data
  to the network. (The relay page in part C is the one exception.)
- Publishing static files is not operating a communication service; you are still responsible
  for the address you publish.

**With GitHub Pages (ready to use):** the repository contains `.github/workflows/sunucusuz.yml`.
While the repository is public, set _Settings → Pages → Build and deployment → Source_ to
**GitHub Actions**; on every push to `main` the tests run and, if they pass, the folder is
published at `https://<user>.github.io/<repo>/`. The single-file version can then be downloaded
from `…/tek/pounfy.html`.

To try it on your own computer:

```sh
python3 -m http.server 4173 -d dist-sunucusuz     # http://localhost:4173
python3 sunucusuz/dene.py                         # optional: end-to-end test in a browser
```

## B. Server-backed tools (secret room, workspace)

This part needs a database. Whoever installs it becomes the operator of a service that carries
other people's (encrypted) messages.

**Short path for the secret room only:** do B1 (database), then on the `oda/` page of the
serverless package choose "Supabase" and enter the project URL and publishable key. The page
checks the project and opens the room; B2 and B3 are not needed. The workspace needs B2 and B3.

### B1. Database

1. Create a project on [supabase.com](https://supabase.com) (the free plan is enough) or run
   Supabase on your own server. You create the account yourself; an AI assistant cannot do
   this for you.
2. Open the **SQL Editor** in the project, paste the whole of `docs/kurulum.sql` and run it.
3. From **Project Settings → API**, take the project URL and the "publishable / anon" key.

To test the install file without touching a real database:

```sh
npm i --no-save @electric-sql/pglite
node docs/dene-sql.mjs
```

### B2. Settings

The `.env` file in the repository points at the project this repository was developed against.
For your own installation replace all six lines with your own project's values:

```
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<publishable key>
SUPABASE_PROJECT_ID=<project>
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
VITE_SUPABASE_PROJECT_ID=<project>
```

This key is not secret (it goes to the browser). Never write the **service_role** key anywhere;
it is not needed.

### B3. Build and run

```sh
npm run build
cd .output && npx wrangler dev -c server/wrangler.json     # http://localhost:8787
```

- This opens the site on your own computer. For other devices to connect, the site has to be
  published over **https**: `npx wrangler deploy -c server/wrangler.json` (needs a Cloudflare
  account) or put the `.output/` folder somewhere else that is compatible with Cloudflare Workers.
- The topics page (`/konular`) needs separate tables and is not part of this setup.

## C. Relay (optional, to use Seal at a distance)

With Seal you carry the link yourself. If you set up a relay, sealed packets travel through it:
when the other person opens their page the message lands in their inbox. The relay is a single
file with no dependencies and no database, and writes nothing to disk. It can't open messages,
but it does see the IP addresses of whoever connects (see `docs/THREAT-MODEL.md`).
**Whoever runs the relay is its operator.**

### C1. Running it

```sh
ERISIM=a-long-and-unguessable-key PORT=8790 node aktarici/sunucu.mjs
node aktarici/dene.mjs      # optional: the relay's own test
```

The program prints its address: `http://localhost:8790/a/<key>`. `ERISIM` ("access") is the
access key. If you don't set it, a new key is generated on every start (older pairings will not
find that relay); for lasting use, set `ERISIM`. Do not commit the key to the repository.

### C2. Access from outside (https)

Phones, and pages opened over https, can only connect to a relay with an **https** address. Put
something that provides https in front of the relay; for example:

- On a server (VPS), [Caddy](https://caddyserver.com):
  `caddy reverse-proxy --from relay.example.com --to localhost:8790`
  (needs a domain name; it obtains the certificate itself).
- On a computer at home, a tunnel (e.g. Cloudflare Tunnel, Tailscale Funnel): no domain name
  needed, the tunnel gives you an https address.

That service in the middle also sees IP addresses. Creating accounts and buying a domain name
are up to you.

### C3. Using it

The same relay also serves rooms: on the `oda/` page choose "my own relay", enter the address,
open the room and send the "invite" link.

For Seal:

1. Open the `dist-sunucusuz/aktarici/` page (or the file `dist-sunucusuz/tek/pounfy-aktarici.html`).
   A page opened from a file can also connect to a relay with an `http://` address; that is
   enough for trying it on a local network.
2. Enter the address in the "relay" box and save. The page checks the address; if no relay is
   found there, it does not save it.
3. Create an invite with "add contact" and send the link to the other person. When they open the
   link and pair, the reply arrives from the relay on its own. **Compare the safety code.**

End-to-end test in a browser: `python3 sunucusuz/dene-aktarici.py` (follow the steps at the top
of the file).

## Setup with an AI assistant

You can open the repository in a coding assistant (e.g. Claude) and say "follow SETUP.md, install
and test". The rules for the assistant are in the "Kurulum" section of `AGENTS.md`. What the
assistant cannot do and you must do yourself: create accounts, make payments, choose passwords,
approve steps that ask for permission.

## Responsibility

- The software is provided "as is"; there is no warranty (see `LICENSE`).
- It has not been independently security-audited (see `docs/THREAT-MODEL.md`).
- Anyone who operates a server or a relay for other people is responsible under the rules of
  their own country (record keeping, personal data, licensing, etc.). If you are not sure, ask
  a lawyer.
- Do not use this software to harm anyone or for anything illegal.
