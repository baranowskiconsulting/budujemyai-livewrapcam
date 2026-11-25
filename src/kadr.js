// src/kadr.js — rachunek kadru transmisji 2560×1440: obszar ekranu → przycięcie źródła „Ekran”, pozycja w kadrze,
// miejsce kamery w pasie pod obszarem, skala tekstu u widza.
//
// Jeden układ (decyzja Daniela, STOP 0, 2026-11-25: „Tak jest, a obszar piksel w piksel 100%”):
// - obszar u góry kadru, wyśrodkowany w poziomie, ZAWSZE w skali 1:1 na całkowitych współrzędnych;
// - obszar NIGDY nie jest ucinany ani powiększany: gdy się nie mieści albo wychodzi poza monitor, funkcja zgłasza
//   błąd zamiast po cichu przyciąć;
// - kamera w pasie pod obszarem; domyślnie po prawej, na całą wysokość pasa minus marginesy;
// - puste miejsce wypełnia tło (osobne źródło w scenie).
//
// Moduł bez zależności i bez node:* — użyje go też aplikacja z etapu 2.

/** Kadr transmisji (rozdzielczość bazowa = wyjściowa OBS). */
export const KADR = Object.freeze({ W: 2560, H: 1440 });

/** Wysokości kamery: S/M/L jako ułamek wysokości obszaru (jak w LocalCam), 'pas' = cały pas minus marginesy. */
export const ROZMIARY_KAMERY = Object.freeze({ S: 1 / 5, M: 1 / 4, L: 1 / 3 });
export const ROZMIAR_CALY_PAS = 'pas';
export const ROZMIARY = Object.freeze([ROZMIAR_CALY_PAS, ...Object.keys(ROZMIARY_KAMERY)]);

/** Położenie kamery w pasie. */
export const POZYCJE = Object.freeze(['prawo', 'srodek', 'lewo']);

/** Margines kamery od krawędzi pasa i kadru jako ułamek wysokości obszaru (1000 px → 30 px). */
export const MARGINES = 0.03;

/** Proporcje obrazu kamery (pełny kadr). */
export const PROPORCJA_KAMERY = 16 / 9;

/** Promień rogu kamery jako ułamek krótszego boku (jak w LocalCam). */
export const ZAOKRAGLENIE_ROGU = 0.06;

/** Najmniejsza wysokość kamery, przy której pas ma sens. */
export const MIN_WYSOKOSC_KAMERY = 90;

/** Ekrany widzów, dla których liczymy wielkość tekstu (pełny ekran, jakość 1440p). */
export const WIDZOWIE = Object.freeze({
  laptop: Object.freeze({ W: 1920, H: 1080, nazwa: 'laptop 1920×1080' }),
  monitor: Object.freeze({ W: 2560, H: 1440, nazwa: 'monitor 2560×1440' }),
});

/** Domyślna kamera: po prawej, na całą wysokość pasa. */
export const KAMERA_DOMYSLNA = Object.freeze({ rozmiar: ROZMIAR_CALY_PAS, pozycja: 'prawo' });

/** Błąd rachunku kadru: `kod` dla programu, `message` po polsku dla człowieka. */
export class BladKadru extends Error {
  /** @param {string} kod @param {string} komunikat @param {object} [szczegoly] */
  constructor(kod, komunikat, szczegoly) {
    super(komunikat);
    this.name = 'BladKadru';
    this.kod = kod;
    if (szczegoly !== undefined) this.szczegoly = szczegoly;
  }
}

/** Zaokrąglenie do najbliższej liczby parzystej (jak w LocalCam). @param {number} v */
export function parzysta(v) {
  const r = 2 * Math.round(v / 2);
  return r === 0 ? 0 : r; // bez -0
}

/** Liczba parzysta nie większa niż v. @param {number} v */
function parzystaWDol(v) {
  const c = Math.floor(v);
  return c - (c % 2);
}

function wymagajCalkowitej(nazwa, v, min) {
  if (!Number.isInteger(v) || v < min) {
    throw new BladKadru('ZLE_DANE', `${nazwa} musi być liczbą całkowitą nie mniejszą niż ${min} (jest: ${v}).`, { pole: nazwa, wartosc: v });
  }
}

/**
 * Skala tekstu u widza: ile razy tekst jest większy lub mniejszy niż na ekranie prowadzącego, gdy widz ogląda
 * transmisję na pełnym ekranie w jakości 1440p. Obszar jest w kadrze 1:1, a kadr 2560×1440 mieści się na ekranie
 * widza w skali min(W/2560, H/1440). Przykłady: laptop 1920×1080 → 0,75; monitor 2560×1440 → 1.
 * @param {{W: number, H: number}} widz rozdzielczość ekranu widza
 * @returns {number}
 */
export function skalaTekstuUWidza(widz) {
  if (!Number.isFinite(widz?.W) || !Number.isFinite(widz?.H) || widz.W <= 0 || widz.H <= 0) {
    throw new BladKadru('ZLE_DANE', 'Ekran widza musi mieć dodatnią szerokość W i wysokość H.');
  }
  return Math.min(widz.W / KADR.W, widz.H / KADR.H);
}

/** Skala tekstu dla obu ekranów z WIDZOWIE. */
export function skaleTekstu() {
  return { laptop: skalaTekstuUWidza(WIDZOWIE.laptop), monitor: skalaTekstuUWidza(WIDZOWIE.monitor) };
}

/**
 * Kamera w pasie pod obszarem.
 * - margines = parzysta(0,03 · wysokość obszaru);
 * - wysokość: 'pas' = wysokość pasa − 2 · margines (w dół do parzystej); S/M/L = parzysta(ułamek · wysokość obszaru),
 *   najwyżej tyle, ile mieści pas;
 * - szerokość = parzysta(wysokość · 16/9), najwyżej szerokość kadru − 2 · margines;
 * - w pionie wyśrodkowana w pasie (przy 'pas' = pas.y + margines); 'lewo' i 'prawo' trzymają margines od krawędzi
 *   kadru, 'srodek' = środek kadru;
 * - promień rogu = round(0,06 · krótszy bok).
 * @param {{y: number, h: number}} pas
 * @param {number} wysObszaru
 * @param {{rozmiar?: string, pozycja?: string}} kamera
 */
function kameraWPasie(pas, wysObszaru, kamera) {
  const rozmiar = kamera.rozmiar ?? KAMERA_DOMYSLNA.rozmiar;
  const pozycja = kamera.pozycja ?? KAMERA_DOMYSLNA.pozycja;
  if (!ROZMIARY.includes(rozmiar)) {
    throw new BladKadru('ZLA_KAMERA', `Nieznana wysokość kamery: ${rozmiar}. Dozwolone: ${ROZMIARY.join(', ')}.`);
  }
  if (!POZYCJE.includes(pozycja)) {
    throw new BladKadru('ZLA_KAMERA', `Nieznane położenie kamery w pasie: ${pozycja}. Dozwolone: ${POZYCJE.join(', ')}.`);
  }
  const m = parzysta(wysObszaru * MARGINES);
  const miejsce = parzystaWDol(pas.h - 2 * m);
  if (miejsce < MIN_WYSOKOSC_KAMERY) {
    throw new BladKadru(
      'PAS_ZA_NISKI',
      `Pas pod obszarem ma ${pas.h} px, a kamera potrzebuje co najmniej ${MIN_WYSOKOSC_KAMERY + 2 * m} px. ` +
        'Zmniejsz wysokość obszaru albo wyłącz kamerę.',
      { pas: pas.h, potrzeba: MIN_WYSOKOSC_KAMERY + 2 * m },
    );
  }
  const h = rozmiar === ROZMIAR_CALY_PAS ? miejsce : Math.min(parzysta(wysObszaru * ROZMIARY_KAMERY[rozmiar]), miejsce);
  const w = Math.min(parzysta(h * PROPORCJA_KAMERY), parzystaWDol(KADR.W - 2 * m));
  const x = pozycja === 'lewo' ? m : pozycja === 'prawo' ? KADR.W - m - w : Math.floor((KADR.W - w) / 2);
  const y = pas.y + Math.floor((pas.h - h) / 2);
  return { x, y, w, h, promien: Math.round(ZAOKRAGLENIE_ROGU * Math.min(w, h)), rozmiar, pozycja };
}

/**
 * Rachunek kadru.
 *
 * @param {object} p
 * @param {{x: number, y: number, w: number, h: number}} p.obszar obszar na monitorze, w pikselach fizycznych
 * @param {{w: number, h: number}} p.monitor rozmiar monitora (źródło „Ekran” przechwytuje cały monitor)
 * @param {{rozmiar?: string, pozycja?: string}|null} [p.kamera] null = bez kamery; brak = kamera domyślna
 * @returns {{
 *   kadr: {W: number, H: number},
 *   ekran: {przyciecie: {lewo: number, gora: number, prawo: number, dol: number}, x: number, y: number, w: number, h: number},
 *   pas: {x: number, y: number, w: number, h: number},
 *   kamera: {x: number, y: number, w: number, h: number, promien: number, rozmiar: string, pozycja: string}|null,
 *   tekst: {laptop: number, monitor: number}
 * }}
 *   `ekran`: przycięcie źródła (px monitora) i prostokąt obrazu obszaru w kadrze (zawsze w × h obszaru);
 *   `pas`: pas pod obszarem; `kamera`: prostokąt kamery w kadrze; `tekst`: skala tekstu u widza.
 */
export function policzKadr({ obszar, monitor, kamera }) {
  wymagajCalkowitej('monitor.w', monitor?.w, 1);
  wymagajCalkowitej('monitor.h', monitor?.h, 1);
  wymagajCalkowitej('obszar.x', obszar?.x, 0);
  wymagajCalkowitej('obszar.y', obszar?.y, 0);
  wymagajCalkowitej('obszar.w', obszar?.w, 2);
  wymagajCalkowitej('obszar.h', obszar?.h, 2);

  const { x, y, w, h } = obszar;
  if (x + w > monitor.w || y + h > monitor.h) {
    throw new BladKadru(
      'POZA_MONITOREM',
      `Obszar ${w}×${h} od punktu (${x}, ${y}) wychodzi poza monitor ${monitor.w}×${monitor.h}. Nie przycinam obszaru — podaj obszar w całości na monitorze.`,
      { obszar: { x, y, w, h }, monitor: { w: monitor.w, h: monitor.h } },
    );
  }
  if (w > KADR.W || h > KADR.H) {
    throw new BladKadru(
      'OBSZAR_ZA_DUZY',
      `Obszar ${w}×${h} nie mieści się w kadrze ${KADR.W}×${KADR.H} piksel w piksel. Zaznacz mniejszy obszar — narzędzie nie przycina i nie zmniejsza obrazu.`,
      { obszar: { w, h }, kadr: { ...KADR } },
    );
  }

  const ekran = {
    przyciecie: { lewo: x, gora: y, prawo: monitor.w - x - w, dol: monitor.h - y - h },
    x: Math.floor((KADR.W - w) / 2),
    y: 0,
    w,
    h,
  };
  const pas = { x: 0, y: h, w: KADR.W, h: KADR.H - h };
  const kam = kamera === null ? null : kameraWPasie(pas, h, kamera ?? {});
  return { kadr: { ...KADR }, ekran, pas, kamera: kam, tekst: skaleTekstu() };
}

/** Procent do pokazania człowiekowi: 0,75 → „75%”. @param {number} v */
export function procent(v) {
  return `${Math.round(v * 100)}%`;
}

const NAZWY_POZYCJI = Object.freeze({ prawo: 'po prawej', srodek: 'pośrodku', lewo: 'po lewej' });

/**
 * Opis kadru w kilku wierszach, po polsku (dla poleceń `live obszar` i `live przygotuj`).
 * @param {ReturnType<typeof policzKadr>} k
 * @returns {string[]}
 */
export function opisKadru(k) {
  const e = k.ekran;
  const c = k.kamera;
  return [
    `Obszar w kadrze piksel w piksel: ${e.w}×${e.h} od punktu (${e.x}, ${e.y}); przycięcie ekranu: lewo ${e.przyciecie.lewo}, góra ${e.przyciecie.gora}, prawo ${e.przyciecie.prawo}, dół ${e.przyciecie.dol}.`,
    `Pas pod obszarem: ${k.pas.h} px.`,
    c ? `Kamera ${NAZWY_POZYCJI[c.pozycja]}: ${c.w}×${c.h} od punktu (${c.x}, ${c.y}), promień rogu ${c.promien} px.` : 'Kamera: wyłączona.',
    `Tekst u kursanta: ${procent(k.tekst.laptop)} na laptopie 1920×1080, ${procent(k.tekst.monitor)} na monitorze 2560×1440.`,
  ];
}
