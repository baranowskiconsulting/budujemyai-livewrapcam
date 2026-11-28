// aplikacja/wspolne/geometria-obszaru.js — geometria okna wyboru obszaru (wzorzec: LocalCam aplikacja/okna/obszar/
// geometria.js i wspolne/obszar.js, skopiowane i dostosowane) oraz ocena obszaru TYM SAMYM rachunkiem co `live obszar`
// (policzKadr z src/kadr.js: układ „pas” — obszar piksel w piksel w kadrze 2560×1440 z pasem na kamerę; układ „obszar” —
// obraz transmisji = obszar, kamera w jego rogu).
//
// Różnice względem LocalCam:
// - domyślnie DOWOLNE proporcje (obszar trafia do kadru 1:1, więc 16:9 nie jest potrzebne), Shift = dokładnie 16:9;
// - boki parzyste (krok 2 px) zamiast 8 px — kadr nie wymaga więcej, a parzysta szerokość leży w kadrze dokładnie
//   pośrodku;
// - układ „pas”: obszar musi zmieścić się w kadrze razem z pasem na kamerę — inaczej okno pokazuje powód z rachunku
//   kadru; układ „obszar”: rozdzielczość wynikowa = obszar, ostrzeżenia (mały, nie 16:9) nie blokują.
//
// Moduł izomorficzny (bez node:* i electron): używa go strona okna (app://live/aplikacja/wspolne/…) i testy.
// Wszystkie prostokąty w pikselach FIZYCZNYCH ekranu.

import { BladKadru, KADR, opisKadru, policzKadr, skaleTekstu, procent } from '../../src/kadr.js';

/** Najmniejszy obszar (jak w LocalCam). */
export const MIN_W = 320;
export const MIN_H = 180;
/** Krok boków przy dowolnych proporcjach. */
export const KROK = 2;
/** Krok przy 16:9 i parzystych bokach: 16:9 = 32:18. */
export const KROK_16_9 = Object.freeze({ w: 32, h: 18 });
/** Wysokość paska zadań przyjmowana, gdy ekran nie podał obszaru roboczego. */
export const WYSOKOSC_PASKA_ZADAN = 48;

/**
 * @typedef {{x: number, y: number, w: number, h: number}} Prostokat
 * @typedef {{w: number, h: number, workArea?: Prostokat}} Monitor  w px fizycznych
 */

const ogranicz = (v, min, max) => Math.min(Math.max(v, min), max);
const wDolDoKroku = (v, krok = KROK) => Math.floor(v / krok) * krok;

/** Obszar roboczy (bez paska zadań); bez workArea — pasek zadań na dole, 48 px. @param {Monitor} monitor */
export function obszarRoboczy(monitor) {
  return monitor.workArea ?? { x: 0, y: 0, w: monitor.w, h: monitor.h - WYSOKOSC_PASKA_ZADAN };
}

/** Czy prostokąt ma dokładnie proporcje 16:9. */
export function czy16na9(r) {
  return !!r && r.w > 0 && r.h > 0 && r.w * 9 === r.h * 16;
}

/** Czy prostokąt spełnia minimum. */
export function czyMinimalny(r) {
  return !!r && r.w >= MIN_W && r.h >= MIN_H;
}

/**
 * Prostokąt z przeciągnięcia od punktu `a` (kotwica) do `b` (wskaźnik). Domyślnie dowolne proporcje, boki parzyste;
 * z `proporcje169` (Shift) — dokładnie 16:9 w krokach 32×18. Wynik zawsze w monitorze.
 * Wskaźnik nie dochodzi dalej niż do ostatniego piksela (np. 2559 przy ekranie 2560), więc punkt bliżej prawej
 * lub dolnej krawędzi niż `krawedz` (w oknie: devicePixelRatio) jest do niej dosuwany — przeciągnięcie do rogu
 * (także uchwytem) daje obszar aż do krawędzi ekranu.
 * @param {{x: number, y: number}} a
 * @param {{x: number, y: number}} b
 * @param {{proporcje169?: boolean, monitor: Monitor, krawedz?: number}} o
 * @returns {Prostokat}
 */
export function prostokatZPrzeciagniecia(a, b, { proporcje169 = false, monitor, krawedz = 1 }) {
  const mw = Math.floor(monitor.w), mh = Math.floor(monitor.h);
  const dosun = (v, maks) => { const r = ogranicz(Math.round(v), 0, maks); return r >= maks - krawedz ? maks : r; };
  const ax = dosun(a.x, mw), ay = dosun(a.y, mh);
  const bx = dosun(b.x, mw), by = dosun(b.y, mh);
  const sx = bx < ax ? -1 : 1, sy = by < ay ? -1 : 1;
  const maxW = sx > 0 ? mw - ax : ax;
  const maxH = sy > 0 ? mh - ay : ay;
  let w = Math.abs(bx - ax), h = Math.abs(by - ay);
  if (proporcje169) {
    let n = Math.round(Math.max(w / KROK_16_9.w, h / KROK_16_9.h));
    n = Math.max(0, Math.min(n, Math.floor(maxW / KROK_16_9.w), Math.floor(maxH / KROK_16_9.h)));
    w = KROK_16_9.w * n;
    h = KROK_16_9.h * n;
  } else {
    w = wDolDoKroku(Math.min(w, maxW));
    h = wDolDoKroku(Math.min(h, maxH));
  }
  return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h };
}

/**
 * Po puszczeniu przycisku: zbyt mały prostokąt dostaje minimum, boki parzyste, całość w monitorze. Kotwica zostaje
 * na miejscu, gdy się da.
 * @param {Prostokat} r
 * @param {{monitor: Monitor, kotwica?: {x: number, y: number}|null}} o
 * @returns {Prostokat}
 */
export function wymusMinimum(r, { monitor, kotwica = null }) {
  const mw = Math.floor(monitor.w), mh = Math.floor(monitor.h);
  const w = wDolDoKroku(Math.min(Math.max(r.w, MIN_W), mw));
  const h = wDolDoKroku(Math.min(Math.max(r.h, MIN_H), mh));
  let { x, y } = r;
  if (kotwica) {
    x = r.x < kotwica.x ? kotwica.x - w : kotwica.x;
    y = r.y < kotwica.y ? kotwica.y - h : kotwica.y;
  }
  return { x: ogranicz(Math.round(x), 0, mw - w), y: ogranicz(Math.round(y), 0, mh - h), w, h };
}

/** Przesunięcie z zatrzymaniem na krawędziach monitora. */
export function przesun(r, dx, dy, monitor) {
  return {
    x: ogranicz(Math.round(r.x + dx), 0, Math.floor(monitor.w) - r.w),
    y: ogranicz(Math.round(r.y + dy), 0, Math.floor(monitor.h) - r.h),
    w: r.w, h: r.h,
  };
}

/** Narożnik przeciwny do uchwytu ('lg'|'pg'|'ld'|'pd') — kotwica przy zmianie rozmiaru. */
export function kotwicaUchwytu(r, uchwyt) {
  return { x: uchwyt[0] === 'l' ? r.x + r.w : r.x, y: uchwyt[1] === 'g' ? r.y + r.h : r.y };
}

/** Część wspólna dwóch prostokątów albo null. */
export function czescWspolna(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
}

/**
 * Położenie panelu: w największym wolnym pasie obok zaznaczenia; gdy brak miejsca — na środku ekranu (jak LocalCam).
 * @param {{zaznaczenie: Prostokat, ekran: Prostokat, rozmiar: {w: number, h: number}, margines?: number}} o px CSS
 */
export function polozeniePanelu({ zaznaczenie: z, ekran: e, rozmiar: { w, h }, margines: m = 24 }) {
  const kandydaci = [
    { pas: e.x + e.w - (z.x + z.w), x: z.x + z.w + m, y: z.y + m, czyPion: true },
    { pas: z.x - e.x, x: z.x - m - w, y: z.y + m, czyPion: true },
    { pas: e.y + e.h - (z.y + z.h), x: z.x + (z.w - w) / 2, y: z.y + z.h + m, czyPion: false },
    { pas: z.y - e.y, x: z.x + (z.w - w) / 2, y: z.y - m - h, czyPion: false },
  ];
  const k = kandydaci.filter((c) => c.pas >= (c.czyPion ? w : h) + 2 * m).sort((a, b) => b.pas - a.pas)[0];
  const x = k ? k.x : e.x + (e.w - w) / 2;
  const y = k ? k.y : e.y + (e.h - h) / 2;
  return {
    x: Math.round(ogranicz(x, e.x + m, Math.max(e.x + m, e.x + e.w - w - m))),
    y: Math.round(ogranicz(y, e.y + m, Math.max(e.y + m, e.y + e.h - h - m))),
  };
}

/** „2552 × 1000”. */
export function opisRozmiaru(r) {
  return `${r.w} × ${r.h}`;
}

/** „16:9” albo proporcje jako „2,55 : 1”. */
export function opisProporcji(r) {
  if (czy16na9(r)) return '16:9';
  if (!r || r.h <= 0) return '—';
  return `${(r.w / r.h).toFixed(2).replace('.', ',')} : 1`;
}

/**
 * Ocena obszaru rachunkiem kadru (ten sam co `live obszar`). Układ „pas”: czy obszar zmieści się w kadrze 2560×1440
 * piksel w piksel razem z pasem na kamerę. Układ „obszar”: obraz transmisji = obszar (rozdzielczość wynikowa),
 * kamera w rogu; ostrzeżenia (mniej niż 1280×720, nie 16:9) nie blokują. Do tego skala tekstu u kursanta.
 * @param {Prostokat} obszar
 * @param {Monitor} monitor
 * @param {{rozmiar?: string, pozycja?: string}|null} kamera null = kamera wyłączona
 * @param {'pas'|'obszar'} [uklad]
 * @returns {{ok: true, kadr: ReturnType<typeof policzKadr>, linie: string[], ostrzezenia: string[],
 *   rozdzielczosc: {W: number, H: number}, tekst: {laptop: string, monitor: string}}
 *   | {ok: false, kod: string, komunikat: string, ostrzezenia: string[], rozdzielczosc: {W: number, H: number}, tekst: {laptop: string, monitor: string}}}
 */
export function ocenObszar(obszar, monitor, kamera, uklad = 'pas') {
  const rozdzielczosc = uklad === 'obszar' ? { W: obszar.w, H: obszar.h } : { ...KADR };
  const s = skaleTekstu(rozdzielczosc);
  const tekst = { laptop: procent(s.laptop), monitor: procent(s.monitor) };
  const baza = { ostrzezenia: [], rozdzielczosc, tekst };
  if (!czyMinimalny(obszar)) {
    return { ok: false, kod: 'ZA_MALY', komunikat: `Obszar musi mieć co najmniej ${MIN_W} × ${MIN_H} px.`, ...baza };
  }
  try {
    const kadr = policzKadr({ obszar, monitor: { w: monitor.w, h: monitor.h }, kamera, uklad });
    return { ok: true, kadr, linie: opisKadru(kadr), ...baza, ostrzezenia: kadr.ostrzezenia };
  } catch (e) {
    if (!(e instanceof BladKadru)) throw e;
    return { ok: false, kod: e.kod, komunikat: e.message, ...baza };
  }
}

/** Opisy gotowych obszarów (nazwa w przycisku i dopisek). */
export const OPISY_PRESETOW = Object.freeze({
  obecny: { nazwa: 'Zapisany', dopisek: 'obecny kadr' },
  localcam: { nazwa: 'Ostatni z LocalCam', dopisek: 'ten sam co w nagraniach' },
  'caly-ekran': { nazwa: 'Cały ekran', dopisek: '' },
  'bez-paska': { nazwa: 'Bez paska zadań', dopisek: 'obszar roboczy' },
  lewa: { nazwa: 'Lewa 16:9', dopisek: '1920 × 1080' },
  prawa: { nazwa: 'Prawa 16:9', dopisek: '1920 × 1080' },
});

/**
 * Gotowe obszary dla monitora: zapisany, ostatni z LocalCam (gdy jest), cały ekran, bez paska zadań, lewa i prawa
 * 1920×1080 (gdy monitor jest szerszy). Tylko obszary w całości na monitorze.
 * @param {Monitor} monitor
 * @param {{obecny?: Prostokat|null, localcam?: Prostokat|null}} [o]
 * @returns {Array<Prostokat & {id: string, nazwa: string, dopisek: string}>}
 */
export function presety(monitor, { obecny = null, localcam = null } = {}) {
  const wa = obszarRoboczy(monitor);
  const lista = [];
  const dodaj = (id, r) => {
    if (!r || ![r.x, r.y, r.w, r.h].every(Number.isInteger)) return;
    if (r.x < 0 || r.y < 0 || r.x + r.w > monitor.w || r.y + r.h > monitor.h) return;
    lista.push({ id, ...OPISY_PRESETOW[id], x: r.x, y: r.y, w: r.w, h: r.h });
  };
  dodaj('obecny', obecny);
  dodaj('localcam', localcam);
  dodaj('caly-ekran', { x: 0, y: 0, w: monitor.w, h: monitor.h });
  dodaj('bez-paska', { x: wa.x, y: wa.y, w: wDolDoKroku(wa.w), h: wDolDoKroku(wa.h) });
  if (monitor.w > 1920 && monitor.h >= 1080) {
    dodaj('lewa', { x: 0, y: 0, w: 1920, h: 1080 });
    dodaj('prawa', { x: monitor.w - 1920, y: 0, w: 1920, h: 1080 });
  }
  return lista;
}
