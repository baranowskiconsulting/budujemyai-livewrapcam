// SEO strony https://localcam.pl: nagłówek, dane dla Google zgodne z treścią, pliki dla wyszukiwarek.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLIK_STRONY, ADRES, osadzone, blokDanych, wyciagnijPytania, wyciagnijKroki, tekst } from '../narzedzia/strona-seo.mjs';

const STRONA = path.dirname(PLIK_STRONY);
const html = fs.readFileSync(PLIK_STRONY, 'utf8');
const meta = (wzor) => {
  const m = wzor.exec(html);
  assert.ok(m, `brak w nagłówku: ${wzor}`);
  return m[1];
};

test('tytuł do 60 znaków, opis 140–160 znaków, różne od siebie', () => {
  const tytul = tekst(meta(/<title>([^<]*)<\/title>/));
  const opis = meta(/<meta name="description" content="([^"]*)">/);
  assert.ok(tytul.length <= 60, `tytuł ma ${tytul.length} znaków`);
  assert.ok(opis.length >= 140 && opis.length <= 160, `opis ma ${opis.length} znaków`);
  assert.notEqual(tytul, opis);
  assert.match(tytul, /BudujemyAI Live/);
});

test('canonical, og:url i og:image wskazują domenę localcam.pl', () => {
  assert.equal(meta(/<link rel="canonical" href="([^"]*)">/), ADRES);
  assert.equal(meta(/<meta property="og:url" content="([^"]*)">/), ADRES);
  assert.equal(meta(/<meta property="og:image" content="([^"]*)">/), `${ADRES}og.png`);
  assert.equal(meta(/<meta property="og:title" content="([^"]*)">/), tekst(meta(/<title>([^<]*)<\/title>/)));
  assert.equal(meta(/<meta property="og:description" content="([^"]*)">/), meta(/<meta name="description" content="([^"]*)">/));
  assert.doesNotMatch(html, /vercel\.app/);
});

test('jedna <h1>, lang="pl"', () => {
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<html lang="pl">/);
});

test('JSON-LD osadzony w stronie jest aktualny (node narzedzia/strona-seo.mjs po zmianie pytań lub kroków)', () => {
  const blok = osadzone(html);
  assert.ok(blok, 'brak <script id="dane-seo">');
  assert.equal(blok, blokDanych(html));
  assert.doesNotMatch(blok, /<\/script/i);
});

test('FAQPage i HowTo zgadzają się z widoczną treścią', () => {
  const g = JSON.parse(osadzone(html))['@graph'];
  const faq = g.find((x) => x['@type'] === 'FAQPage');
  const howto = g.find((x) => x['@type'] === 'HowTo');
  const pytania = wyciagnijPytania(html);
  const kroki = wyciagnijKroki(html);
  assert.equal(pytania.length, 8);
  assert.equal(kroki.length, 8);
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), pytania.map((p) => [p.pytanie, p.odpowiedz]));
  assert.deepEqual(howto.step.map((s) => s.name), kroki.map((k) => k.nazwa));
  for (const s of howto.step) {
    const id = s.url.split('#')[1];
    assert.match(html, new RegExp(`id="${id}"`), `kotwica ${id} istnieje na stronie`);
    assert.ok(s.text.length > 20, `opis kroku ${s.position}`);
  }
});

test('JSON-LD: aplikacja, autor i wydawca z tymi samymi @id co na innych stronach BudujemyAI', () => {
  const g = JSON.parse(osadzone(html))['@graph'];
  const typ = (t) => g.find((x) => x['@type'] === t);
  const app = typ('SoftwareApplication');
  assert.equal(app.name, 'BudujemyAI Live');
  assert.deepEqual(app.alternateName.slice(0, 2), ['LocalCam', 'Transmisja na żywo']);
  assert.equal(app.author['@id'], 'https://danielbaranowski.pl/#daniel');
  assert.equal(app.publisher['@id'], 'https://budujemyai.pl/#organizacja');
  assert.equal(typ('Person')['@id'], app.author['@id']);
  assert.equal(typ('Organization')['@id'], app.publisher['@id']);
  for (const x of g) if (x['@id']) assert.ok(x['@id'].startsWith('https://'), x['@id']);
});

test('robots.txt i sitemap.xml wskazują domenę localcam.pl', () => {
  const robots = fs.readFileSync(path.join(STRONA, 'robots.txt'), 'utf8');
  const mapa = fs.readFileSync(path.join(STRONA, 'sitemap.xml'), 'utf8');
  assert.match(robots, /^Sitemap: https:\/\/localcam\.pl\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /Disallow: \/\s*$/m);
  const adresy = [...mapa.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(adresy, [ADRES]);
  assert.match(mapa, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test('pliki z nagłówka istnieją: og.png 1200×630, ikony, llms.txt', () => {
  const og = fs.readFileSync(path.join(STRONA, 'og.png'));
  assert.equal(og.readUInt32BE(16), 1200);
  assert.equal(og.readUInt32BE(20), 630);
  for (const href of [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="\/([^"]+)"/g)].map((m) => m[1])) {
    assert.ok(fs.existsSync(path.join(STRONA, href)), href);
  }
  assert.match(fs.readFileSync(path.join(STRONA, 'llms.txt'), 'utf8'), /^# BudujemyAI Live/);
});

test('vercel.json: www i adres Vercela przekierowują na localcam.pl na stałe', () => {
  const v = JSON.parse(fs.readFileSync(path.join(STRONA, 'vercel.json'), 'utf8'));
  // „/(.*)”, nie „/:path*” — ta druga postać na Vercelu nie łapie samej strony głównej „/” (sprawdzone 2026-12-19)
  const hosty = v.redirects
    .filter((r) => r.permanent && r.source === '/(.*)' && r.destination === 'https://localcam.pl/$1')
    .map((r) => r.has[0].value);
  assert.deepEqual(hosty.sort(), ['localcam-pl.vercel.app', 'www.localcam.pl']);
});
