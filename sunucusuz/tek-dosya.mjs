// Tek dosyalık sürümü üretir: her araç, betiği ve stili içine gömülü tek bir .html dosyası olur.
// Dosya diskten (çift tıklayarak) açılır; ağ, sunucu ya da kurulum gerektirmez.
// `npm run sunucusuz:tek` tarafından, araç başına tek parça derlemeden sonra çalıştırılır.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tek = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist-sunucusuz/tek");

// POUNFY_TEK=aktarici: aktarıcılı Mühür dosyası. Yalnızca o dosya ağa bağlanabilir.
const relay = process.env.POUNFY_TEK === "aktarici";
let html = readFileSync(path.join(tek, relay ? "tek/aktarici.html" : "tek/index.html"), "utf8");
const asset = (ext) => {
  const files = readdirSync(path.join(tek, "assets")).filter((f) => f.endsWith(ext));
  if (files.length !== 1) throw new Error(`tek bir ${ext} dosyası bekleniyordu`);
  return readFileSync(path.join(tek, "assets", files[0]), "utf8");
};
const css = asset(".css");
// Satır içi betikte kapanış etiketi ve yorum başlangıcı HTML'i bozmasın.
const js = asset(".js")
  .replace(/<\/script/gi, "<\\/script")
  .replace(/<!--/g, "<\\!--");
if (/url\((?!["']?data:)/.test(css)) throw new Error("stilde gömülmemiş dosya var");

const hash = createHash("sha256").update(js).digest("base64");
const csp = [
  "default-src 'none'",
  `script-src 'sha256-${hash}'`,
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src blob:",
  "font-src data:",
  relay ? "connect-src https: http:" : "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

html = html
  .replace(
    /<meta http-equiv="Content-Security-Policy"[^>]*>/,
    () => `<meta http-equiv="Content-Security-Policy" content="${csp}" />`,
  )
  .replace(/\s*<link rel="(manifest|icon|apple-touch-icon)"[^>]*>/g, "")
  .replace(/\s*<link rel="stylesheet"[^>]*>/, "")
  .replace(/\s*<script type="module"[^>]*><\/script>/, "")
  .replace("</head>", () => `    <style>${css}</style>\n  </head>`)
  .replace("</body>", () => `  <script type="module">${js}</script>\n  </body>`);
if (/(src|href)="\.\.?\//.test(html)) throw new Error("dışarıya bağlı dosya kaldı");

// Ağa kapalı dosyada aktarıcıyla konuşan kod bulunmamalı.
if (/room_poll/.test(js)) throw new Error("tek dosyada Supabase odası var");
if (!relay && /pounfy-aktarici|\/kutu\/|pervay\/oda\/aktarici/.test(js))
  throw new Error("ağa kapalı dosyada ağ kodu var");
const out = path.join(tek, relay ? "pounfy-aktarici.html" : "pounfy.html");
writeFileSync(out, html);
rmSync(path.join(tek, "tek"), { recursive: true });
rmSync(path.join(tek, "assets"), { recursive: true });
console.log(`${path.relative(process.cwd(), out)}  ${(html.length / 1024).toFixed(0)} kB`);
