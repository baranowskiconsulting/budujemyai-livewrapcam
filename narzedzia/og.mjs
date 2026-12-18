// Obrazek do udostępnień (strona/og.png, 1200×630) i ikony PNG strony localcam.pl.
// Renderuje szablon HTML w Chrome przez playwright-core.
// Użycie: node narzedzia/og.mjs
//   PLAYWRIGHT_CORE — ścieżka do pakietu playwright-core (domyślnie z projektu danielbaranowski.pl)
//   CHROME          — ścieżka do Chrome albo Edge
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const STRONA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'strona');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'C:/dev/danielbaranowski.pl/node_modules/playwright-core');
const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const FONTY = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap">';

const OG = `<!doctype html><html lang="pl"><head><meta charset="utf-8">${FONTY}<style>
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; background: #f3f5f8; color: #141a24; font-family: Inter, sans-serif; display: grid; grid-template-columns: 1.08fr 1fr; gap: 44px; align-items: center; padding: 0 64px; position: relative; }
.onair { display: inline-flex; align-items: center; gap: 12px; font-family: "JetBrains Mono", monospace; font-size: 19px; letter-spacing: 0.14em; text-transform: uppercase; color: #d4322c; font-weight: 600; }
.lamp { width: 14px; height: 14px; border-radius: 50%; background: #d4322c; box-shadow: 0 0 0 6px #fbe5e3; }
h1 { font-family: "Bricolage Grotesque", sans-serif; font-weight: 800; font-size: 58px; line-height: 1.06; letter-spacing: -0.02em; margin: 22px 0 22px; }
p { font-size: 23px; line-height: 1.4; color: #5a6475; }
.chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 26px; }
.chip { font-family: "JetBrains Mono", monospace; font-size: 17px; padding: 6px 14px; border-radius: 999px; background: #fff; border: 1px solid #d4dae4; }
.monitor { background: #1a2230; border-radius: 16px; padding: 14px; display: grid; gap: 10px; }
.bar { display: flex; justify-content: space-between; font-family: "JetBrains Mono", monospace; font-size: 14px; color: #dfe6f0; opacity: .85; }
.frame { position: relative; aspect-ratio: 16/9; border-radius: 8px; overflow: hidden; background: #24272e; display: grid; grid-template-columns: 18% 1fr; }
.side { background: #1b1d22; border-right: 1px solid #30343c; padding: 12% 8%; display: grid; align-content: start; gap: 12px; }
.side i { display: block; height: 5px; border-radius: 3px; background: #3a3f49; }
.main { padding: 8% 7%; display: grid; align-content: start; gap: 12px; }
.main i { display: block; height: 7px; border-radius: 3px; background: #4a505c; }
.main i.hl { background: #5b86b5; width: 45%; } .main i.s { width: 70%; } .main i.m { width: 85%; } .main i.l { width: 92%; }
.cam { position: absolute; right: 2%; bottom: 3.5%; width: 27%; aspect-ratio: 16/9; border-radius: 7px; overflow: hidden; background: linear-gradient(180deg, #4a5466, #2a303b); }
.cam::before { content: ""; position: absolute; left: 50%; top: 22%; width: 26%; aspect-ratio: 1; transform: translateX(-50%); border-radius: 50%; background: #9aa6b8; }
.cam::after { content: ""; position: absolute; left: 50%; bottom: -30%; width: 70%; aspect-ratio: 1; transform: translateX(-50%); border-radius: 50%; background: #7d899c; }
.rec { position: absolute; left: 7%; top: 9%; width: 8%; aspect-ratio: 1; border-radius: 50%; background: #d4322c; z-index: 1; }
.domena { position: absolute; left: 64px; bottom: 34px; font-family: "JetBrains Mono", monospace; font-size: 20px; font-weight: 600; color: #2f5d8a; }
.autor { position: absolute; right: 64px; bottom: 34px; font-size: 18px; color: #5a6475; }
</style></head><body>
<div>
  <span class="onair"><span class="lamp"></span>BudujemyAI Live</span>
  <h1>Szkolenie na żywo<br>z ostrym ekranem<br>i Tobą w kadrze</h1>
  <p>Nakładka na OBS: transmisja na YouTube i&nbsp;nagranie jednym przyciskiem.</p>
  <div class="chips"><span class="chip">1080p / 1440p</span><span class="chip">piksel w piksel</span><span class="chip">za darmo</span></div>
</div>
<div class="monitor">
  <div class="bar"><span>PROGRAM · 1920×1080</span><span style="color:#ff6a62">● NA ŻYWO</span></div>
  <div class="frame">
    <div class="side"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="main"><i class="hl"></i><i class="l"></i><i class="m"></i><i class="l"></i><i class="s"></i><i class="m"></i><i class="l"></i></div>
    <div class="cam"><span class="rec"></span></div>
  </div>
  <div class="bar"><span>obszar ekranu piksel w piksel</span><span>kamera M · prawy dół</span></div>
</div>
<span class="domena">localcam.pl</span>
<span class="autor">Daniel Baranowski · BudujemyAI</span>
</body></html>`;

const IKONA = (px) => `<!doctype html><html><head><style>html,body{margin:0;width:${px}px;height:${px}px;overflow:hidden;background:transparent}img{display:block;width:${px}px;height:${px}px}</style></head>
<body><img src="data:image/svg+xml;base64,${fs.readFileSync(path.join(STRONA, 'favicon.svg')).toString('base64')}"></body></html>`;

async function zrob(przegladarka, html, w, h, plik) {
  const ctx = await przegladarka.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  // favicon z przezroczystymi rogami; ikona iPhone'a pełnym kwadratem (iOS sam zaokrągla rogi)
  if (plik === 'apple-touch-icon.png') await page.addStyleTag({ content: 'html,body{background:#161d28}' });
  await page.screenshot({ path: path.join(STRONA, plik), omitBackground: plik === 'favicon-48.png' });
  await ctx.close();
  console.log(`${plik} ${w}×${h}`);
}

const przegladarka = await chromium.launch({ executablePath: CHROME });
try {
  await zrob(przegladarka, OG, 1200, 630, 'og.png');
  await zrob(przegladarka, IKONA(48), 48, 48, 'favicon-48.png');
  await zrob(przegladarka, IKONA(180), 180, 180, 'apple-touch-icon.png');
} finally {
  await przegladarka.close();
}
