// Nakładka wyboru obszaru (wzorzec: LocalCam aplikacja/okna/obszar/obszar.js, skopiowany i dostosowany).
// Gotowe obszary (zapisany, ostatni z LocalCam, cały ekran, bez paska zadań, lewa/prawa 1920×1080), przeciąganie
// w dowolnych proporcjach (Shift = 16:9), boki parzyste, przesuwanie i narożniki, strzałki, Esc = anuluj,
// Enter / dwuklik = przyjmij. Na żywo: wymiary, skala tekstu u kursanta i ocena rachunkiem kadru z src/kadr.js
// (ten sam co `live obszar`): obszar, który nie zmieści się piksel w piksel z pasem na kamerę, nie da się przyjąć.
// Przyjęcie: kanał obszar:ustaw → proces główny woła `live obszar --x --y --szer --wys` i przy powodzeniu zamyka okno;
// odmowę polecenia okno pokazuje i zostaje otwarte. Klawisze tylko jako zdarzenia DOM tego okna. Współrzędne w px
// FIZYCZNYCH ekranu.
import * as G from '/aplikacja/wspolne/geometria-obszaru.js';
import { wywolaj } from '../wspolne.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const dpr = window.devicePixelRatio || 1;
const doCss = (v) => v / dpr;

// ---------- dane startowe ----------
const dane = await wywolaj('obszar:dane');
const monitor = dane.ok ? dane.monitor : { w: Math.round(window.innerWidth * dpr), h: Math.round(window.innerHeight * dpr) };
const kamera = dane.ok ? dane.kamera : {};
/** Układ: 'pas' (kadr 2560×1440, kamera w pasie) albo 'obszar' (obraz transmisji = obszar, kamera w rogu). */
const uklad = dane.ok && dane.uklad === 'obszar' ? 'obszar' : 'pas';
const wa = G.obszarRoboczy(monitor);
if (uklad === 'obszar') {
  $('podtytul').textContent = 'Układ „kamera w obszarze”: obszar jest całym obrazem transmisji, kamera w jego prawym dolnym rogu.';
  $('kadr-etykieta').textContent = 'Obraz transmisji';
}
const presety = G.presety(monitor, { obecny: dane.obecny ?? null, localcam: dane.localcam ?? null });
const takieSame = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const wykryjPreset = (r) => presety.find((p) => takieSame(p, r))?.id ?? null;

let zazn = presety[0] ? { x: presety[0].x, y: presety[0].y, w: presety[0].w, h: presety[0].h } : { x: 0, y: 0, w: monitor.w, h: monitor.h };
let preset = wykryjPreset(zazn);
/** @type {null | {rodzaj: 'rysuj'|'przesun'|'rozmiar', kotwica?: any, start?: any, poczatek?: any, poprzednie?: any, ruszono?: boolean}} */
let tryb = null;
let ostatniPunkt = null;
let shift = false;
let ocena = G.ocenObszar(zazn, monitor, kamera, uklad);

if (!dane.localcam && dane.localcamBlad) {
  $('localcam-uwaga').hidden = false;
  $('localcam-uwaga').textContent = `Ostatni z LocalCam: niedostępny (${dane.localcamBlad})`;
}

// ---------- gotowe obszary ----------
const kontenerPresetow = $('presety');
for (const p of presety) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ob-preset';
  b.dataset.preset = p.id;
  b.title = `${p.nazwa}: ${p.w} × ${p.h} od (${p.x}, ${p.y})`;
  const ekran = document.createElement('span');
  ekran.className = 'ob-preset__ekran';
  ekran.style.aspectRatio = `${monitor.w} / ${monitor.h}`;
  const pole = document.createElement('span');
  pole.className = 'ob-preset__obszar';
  Object.assign(pole.style, { left: `${(p.x / monitor.w) * 100}%`, top: `${(p.y / monitor.h) * 100}%`, width: `${(p.w / monitor.w) * 100}%`, height: `${(p.h / monitor.h) * 100}%` });
  ekran.append(pole);
  const tekst = document.createElement('span');
  tekst.className = 'ob-preset__tekst';
  const nazwa = Object.assign(document.createElement('span'), { className: 'ob-preset__nazwa', textContent: p.nazwa });
  const wym = Object.assign(document.createElement('span'), { className: 'ob-preset__wymiary', textContent: `${p.w} × ${p.h}` });
  tekst.append(nazwa, wym);
  if (p.dopisek) tekst.append(Object.assign(document.createElement('span'), { className: 'ob-preset__opis', textContent: p.dopisek }));
  b.append(ekran, tekst);
  b.addEventListener('click', () => { zazn = { x: p.x, y: p.y, w: p.w, h: p.h }; preset = p.id; schowajBlad(); rysuj(); ulozPanel(); });
  kontenerPresetow.append(b);
}

// ---------- rysowanie ----------
const elZazn = $('zaznaczenie');
const panel = $('panel');

function siegaPaskaZadan(r) {
  return r.x < wa.x || r.y < wa.y || r.x + r.w > wa.x + wa.w || r.y + r.h > wa.y + wa.h;
}

function rysuj() {
  ocena = G.ocenObszar(zazn, monitor, kamera, uklad);
  Object.assign(elZazn.style, { left: `${doCss(zazn.x)}px`, top: `${doCss(zazn.y)}px`, width: `${doCss(zazn.w)}px`, height: `${doCss(zazn.h)}px` });
  elZazn.classList.toggle('ob-zaznaczenie--zly', !ocena.ok);
  const etykieta = $('rozmiar');
  etykieta.classList.toggle('ob-rozmiar--wewnatrz', doCss(zazn.y) < 40);
  etykieta.classList.toggle('ob-rozmiar--zly', !ocena.ok);
  $('wymiary').textContent = G.opisRozmiaru(zazn);
  $('proporcje').textContent = ocena.ok ? G.opisProporcji(zazn) : 'nie mieści się';
  etykieta.classList.toggle('ob-rozmiar--uwaga', ocena.ok && ocena.ostrzezenia.length > 0);
  $('tekst-kursanta').textContent = uklad === 'obszar'
    ? `transmisja ${ocena.rozdzielczosc.W} × ${ocena.rozdzielczosc.H} · tekst u kursanta: ${ocena.tekst.laptop} laptop · ${ocena.tekst.monitor} monitor 1440p`
    : `tekst u kursanta: ${ocena.tekst.laptop} laptop · ${ocena.tekst.monitor} monitor 1440p`;

  const linie = ocena.ok ? ocena.linie : [ocena.komunikat];
  const elementy = linie.map((l) => Object.assign(document.createElement('li'), { textContent: l }));
  for (const o of ocena.ostrzezenia) elementy.push(Object.assign(document.createElement('li'), { className: 'ob-kadr__uwaga', textContent: `Uwaga: ${o}` }));
  $('kadr-linie').replaceChildren(...elementy);

  const siega = siegaPaskaZadan(zazn);
  $('znacznik-paska').hidden = !siega;
  if (siega) body.style.setProperty('--ob-pasek-zadan', `${doCss(Math.max(0, zazn.y + zazn.h - (wa.y + wa.h)))}px`);

  for (const b of kontenerPresetow.children) b.setAttribute('aria-pressed', String(b.dataset.preset === preset));
  elZazn.dataset.krawedz = [zazn.x <= 0 ? 'l' : '', zazn.y <= 0 ? 'g' : '', zazn.x + zazn.w >= monitor.w ? 'p' : '', zazn.y + zazn.h >= monitor.h ? 'd' : ''].join('');
  $('zatwierdz').disabled = !ocena.ok || zatwierdzanie;

  if (tryb) panel.classList.toggle('ob--zaslania', !!G.czescWspolna(prostokatPanelu(), zazn));
  else panel.classList.remove('ob--zaslania');
}

function prostokatPanelu() {
  const r = panel.getBoundingClientRect();
  return { x: Math.round(r.left * dpr), y: Math.round(r.top * dpr), w: Math.round(r.width * dpr), h: Math.round(r.height * dpr) };
}

function ulozPanel() {
  const r = panel.getBoundingClientRect();
  const css = (q) => ({ x: doCss(q.x), y: doCss(q.y), w: doCss(q.w), h: doCss(q.h) });
  const p = G.polozeniePanelu({ zaznaczenie: css(zazn), ekran: css(wa), rozmiar: { w: r.width, h: r.height } });
  panel.style.left = `${p.x}px`;
  panel.style.top = `${p.y}px`;
}

// ---------- błędy ----------
function pokazBlad(tekst) { const b = $('blad'); b.textContent = tekst; b.hidden = false; }
function schowajBlad() { $('blad').hidden = true; }

// ---------- mysz ----------
const punkt = (e) => ({ x: Math.round(e.clientX * dpr), y: Math.round(e.clientY * dpr) });

function przelicz() {
  if (!tryb || !ostatniPunkt) return;
  const pt = ostatniPunkt;
  if (tryb.rodzaj === 'rysuj') {
    if (!tryb.ruszono && Math.hypot(pt.x - tryb.start.x, pt.y - tryb.start.y) < 4 * dpr) return;
    tryb.ruszono = true;
    zazn = G.prostokatZPrzeciagniecia(tryb.kotwica, pt, { proporcje169: shift, monitor, krawedz: dpr });
  } else if (tryb.rodzaj === 'rozmiar') {
    tryb.ruszono = true;
    // wskaźnik sięga najwyżej ostatniego piksela — punkt przy prawej/dolnej krawędzi dosuwa się do niej
    zazn = G.prostokatZPrzeciagniecia(tryb.kotwica, pt, { proporcje169: shift, monitor, krawedz: dpr });
  } else if (tryb.rodzaj === 'przesun') {
    if (pt.x !== tryb.start.x || pt.y !== tryb.start.y) tryb.ruszono = true;
    zazn = G.przesun(tryb.poczatek, pt.x - tryb.start.x, pt.y - tryb.start.y, monitor);
  }
  if (tryb.ruszono) preset = null;
  rysuj();
}

document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || panel.contains(/** @type {Node} */ (e.target))) return;
  const pt = punkt(e);
  const uchwyt = /** @type {HTMLElement} */ (e.target).closest?.('.ob-uchwyt')?.dataset.uchwyt;
  if (uchwyt) tryb = { rodzaj: 'rozmiar', kotwica: G.kotwicaUchwytu(zazn, uchwyt) };
  else if (elZazn.contains(/** @type {Node} */ (e.target))) tryb = { rodzaj: 'przesun', start: pt, poczatek: { ...zazn } };
  else tryb = { rodzaj: 'rysuj', kotwica: pt, start: pt, poprzednie: { ...zazn }, ruszono: false };
  shift = e.shiftKey;
  ostatniPunkt = pt;
  body.setPointerCapture?.(e.pointerId);
  body.classList.add('ob--ruch');
  schowajBlad();
});

document.addEventListener('pointermove', (e) => {
  if (!tryb) return;
  shift = e.shiftKey;
  ostatniPunkt = punkt(e);
  przelicz();
});

function koniecRuchu() {
  if (!tryb) return;
  const t = tryb;
  tryb = null;
  body.classList.remove('ob--ruch');
  if (t.rodzaj === 'rysuj' && !t.ruszono) zazn = t.poprzednie;
  else if (t.rodzaj !== 'przesun') zazn = G.wymusMinimum(zazn, { monitor, kotwica: t.kotwica });
  preset = wykryjPreset(zazn);
  rysuj();
  ulozPanel();
}
document.addEventListener('pointerup', koniecRuchu);
document.addEventListener('pointercancel', koniecRuchu);
elZazn.addEventListener('dblclick', () => zatwierdz());

// ---------- klawisze (zdarzenia DOM tego okna) ----------
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); anuluj(); return; }
  if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); zatwierdz(); return; }
  if (e.key === 'Shift' && !shift) { shift = true; przelicz(); return; }
  const strzalki = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (strzalki[e.key] && !tryb) {
    e.preventDefault();
    const krok = e.shiftKey ? 20 : 2;
    zazn = G.przesun(zazn, strzalki[e.key][0] * krok, strzalki[e.key][1] * krok, monitor);
    preset = wykryjPreset(zazn);
    rysuj();
  }
});
document.addEventListener('keyup', (e) => { if (e.key === 'Shift' && shift) { shift = false; przelicz(); } });

// ---------- przyciski ----------
$('anuluj').addEventListener('click', () => anuluj());
$('zatwierdz').addEventListener('click', () => zatwierdz());

async function anuluj() {
  await wywolaj('obszar:anuluj');
}

let zatwierdzanie = false;
async function zatwierdz() {
  if (zatwierdzanie) return;
  if (!ocena.ok) { pokazBlad(ocena.komunikat); return; }
  zatwierdzanie = true;
  $('zatwierdz').disabled = true;
  const w = await wywolaj('obszar:ustaw', { obszar: { ...zazn } });
  zatwierdzanie = false;
  if (!w.ok) {
    pokazBlad([w.komunikat, w.wskazowka].filter(Boolean).join(' '));
    $('zatwierdz').disabled = false;
  }
  // przy powodzeniu proces główny zamyka okno
}

// ---------- start ----------
if (!dane.ok) pokazBlad(dane.komunikat ?? 'Nie mogę odczytać ustawień obszaru.');
rysuj();
await document.fonts?.ready;
ulozPanel();
