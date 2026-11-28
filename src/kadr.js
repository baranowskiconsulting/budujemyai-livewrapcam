// src/kadr.js — rachunek kadru transmisji: obszar ekranu → przycięcie źródła „Ekran”, pozycja w kadrze, miejsce
// kamery, rozmiar obrazu OBS, skala tekstu u widza.
//
// Dwa układy. W obu obszar jest ZAWSZE w skali 1:1 na całkowitych współrzędnych i NIGDY nie jest ucinany ani
// powiększany: gdy się nie mieści albo wychodzi poza monitor, funkcja zgłasza błąd zamiast po cichu przyciąć.
// - 'pas' (domyślny; decyzja Daniela, STOP 0, 2026-11-25: „Tak jest, a obszar piksel w piksel 100%”): kadr 2560×1440,
//   obszar u góry, wyśrodkowany w poziomie, kamera w pasie pod obszarem (domyślnie po prawej, na całą wysokość pasa
//   minus marginesy), puste miejsce wypełnia tło;
// - 'obszar' („kamera w obszarze”, decyzja Daniela 2026-11-28): obraz transmisji = sam obszar (obraz OBS bazowy
//   i wyjściowy = w × h obszaru, bez skalowania), ekran od (0, 0), kamera nakładana w prawym dolnym rogu obszaru:
//   S/M/L = 1/5, 1/4, 1/3 wysokości obszaru (domyślnie M), margines = parzysta(0,03 · wysokość) od dołu i prawej.
//   Obszar musi mieć parzyste boki (koder) i leżeć na monitorze; mniejszy niż 1280×720 albo nie 16:9 daje
//   ostrzeżenie (nie blokadę).
//
// Moduł bez zależności i bez node:* — używa go też aplikacja na pulpicie.

/** Kadr transmisji (rozdzielczość bazowa = wyjściowa OBS). */
export const KADR = Object.freeze({ W: 2560, H: 1440 });

/** Wysokości kamery: S/M/L jako ułamek wysokości obszaru (jak w LocalCam), 'pas' = cały pas minus marginesy. */
export const ROZMIARY_KAMERY = Object.freeze({ S: 1 / 5, M: 1 / 4, L: 1 / 3 });
export const ROZMIAR_CALY_PAS = 'pas';
export const ROZMIARY = Object.freeze([ROZMIAR_CALY_PAS, ...Object.keys(ROZMIARY_KAMERY)]);

/** Układy kadru: 'pas' — pas na dole (kadr 2560×1440); 'obszar' — obraz transmisji = obszar, kamera w jego rogu. */
export const UKLADY = Object.freeze(['pas', 'obszar']);
export const UKLAD_DOMYSLNY = 'pas';
/** Rozmiar kamery w układzie 'obszar', gdy nie podano innego. */
export const ROZMIAR_W_OBSZARZE_DOMYSLNY = 'M';
/** Najmniejszy obszar w układzie 'obszar' (jak minimum okna wyboru obszaru w aplikacji). */
export const MIN_OBSZAR = Object.freeze({ w: 320, h: 180 });
/** Poniżej tego rozmiaru (albo przy proporcjach innych niż 16:9) układ 'obszar' ostrzega. */
export const ZALECANY_MIN = Object.freeze({ w: 1280, h: 720 });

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
 * transmisję na pełnym ekranie. Obszar jest w kadrze 1:1, a kadr mieści się na ekranie widza w skali
 * min(W/kadr.W, H/kadr.H). Kadr 2560×1440: laptop 1920×1080 → 0,75; monitor 2560×1440 → 1. Kadr 1920×1080
 * (układ 'obszar'): laptop → 1; monitor → 1,33 (odtwarzacz powiększa obraz).
 * @param {{W: number, H: number}} widz rozdzielczość ekranu widza
 * @param {{W: number, H: number}} [kadr] rozdzielczość transmisji
 * @returns {number}
 */
export function skalaTekstuUWidza(widz, kadr = KADR) {
  if (!Number.isFinite(widz?.W) || !Number.isFinite(widz?.H) || widz.W <= 0 || widz.H <= 0) {
    throw new BladKadru('ZLE_DANE', 'Ekran widza musi mieć dodatnią szerokość W i wysokość H.');
  }
  return Math.min(widz.W / kadr.W, widz.H / kadr.H);
}

/** Skala tekstu dla obu ekranów z WIDZOWIE. @param {{W: number, H: number}} [kadr] */
export function skaleTekstu(kadr = KADR) {
  return { laptop: skalaTekstuUWidza(WIDZOWIE.laptop, kadr), monitor: skalaTekstuUWidza(WIDZOWIE.monitor, kadr) };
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
 * @param {'pas'|'obszar'} [p.uklad] układ kadru (domyślnie 'pas')
 * @returns {{
 *   uklad: 'pas'|'obszar',
 *   ostrzezenia: string[],
 *   kadr: {W: number, H: number},
 *   ekran: {przyciecie: {lewo: number, gora: number, prawo: number, dol: number}, x: number, y: number, w: number, h: number},
 *   pas: {x: number, y: number, w: number, h: number},
 *   kamera: {x: number, y: number, w: number, h: number, promien: number, rozmiar: string, pozycja: string}|null,
 *   tekst: {laptop: number, monitor: number}
 * }}
 *   `ekran`: przycięcie źródła (px monitora) i prostokąt obrazu obszaru w kadrze (zawsze w × h obszaru);
 *   `pas`: pas pod obszarem; `kamera`: prostokąt kamery w kadrze; `tekst`: skala tekstu u widza.
 */
export function policzKadr({ obszar, monitor, kamera, uklad = UKLAD_DOMYSLNY }) {
  if (!UKLADY.includes(uklad)) throw new BladKadru('ZLY_UKLAD', `Nieznany układ kadru: ${uklad}. Dozwolone: ${UKLADY.join(', ')}.`);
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
  const przyciecie = { lewo: x, gora: y, prawo: monitor.w - x - w, dol: monitor.h - y - h };
  if (uklad === 'obszar') return kadrObszaru({ przyciecie, w, h }, kamera);

  if (w > KADR.W || h > KADR.H) {
    throw new BladKadru(
      'OBSZAR_ZA_DUZY',
      `Obszar ${w}×${h} nie mieści się w kadrze ${KADR.W}×${KADR.H} piksel w piksel. Zaznacz mniejszy obszar — narzędzie nie przycina i nie zmniejsza obrazu.`,
      { obszar: { w, h }, kadr: { ...KADR } },
    );
  }

  const ekran = { przyciecie, x: Math.floor((KADR.W - w) / 2), y: 0, w, h };
  const pas = { x: 0, y: h, w: KADR.W, h: KADR.H - h };
  const kam = kamera === null ? null : kameraWPasie(pas, h, kamera ?? {});
  return { uklad: 'pas', ostrzezenia: [], kadr: { ...KADR }, ekran, pas, kamera: kam, tekst: skaleTekstu() };
}

/**
 * Układ 'obszar': obraz transmisji = obszar w × h, ekran od (0, 0), kamera nakładana w prawym dolnym rogu.
 * - wysokość kamery = parzysta(ułamek S/M/L · wysokość obszaru), domyślnie M; szerokość = parzysta(wysokość · 16/9);
 * - margines = parzysta(0,03 · wysokość obszaru) od prawej i od dołu; promień rogu = round(0,06 · krótszy bok).
 * Przykład 1920×1080, M: wysokość 270, szerokość 480, margines 32 → kamera od (1408, 778).
 */
function kadrObszaru({ przyciecie, w, h }, kamera) {
  if (w < MIN_OBSZAR.w || h < MIN_OBSZAR.h) {
    throw new BladKadru('OBSZAR_ZA_MALY', `W układzie „kamera w obszarze” obszar jest całym obrazem transmisji, więc musi mieć co najmniej ${MIN_OBSZAR.w}×${MIN_OBSZAR.h} (jest: ${w}×${h}).`, { obszar: { w, h } });
  }
  if (w % 2 !== 0 || h % 2 !== 0) {
    throw new BladKadru('NIEPARZYSTY', `W układzie „kamera w obszarze” obszar jest całym obrazem transmisji, więc musi mieć parzyste boki (jest: ${w}×${h}). Podaj na przykład ${w - (w % 2)}×${h - (h % 2)}.`, { obszar: { w, h } });
  }
  let kam = null;
  if (kamera !== null) {
    const rozmiar = kamera?.rozmiar ?? ROZMIAR_W_OBSZARZE_DOMYSLNY;
    if (!Object.hasOwn(ROZMIARY_KAMERY, rozmiar)) {
      throw new BladKadru('ZLA_KAMERA', `W układzie „kamera w obszarze” kamera ma rozmiar S, M albo L (jest: ${rozmiar}; „cały pas” jest tylko w układzie z pasem na dole).`);
    }
    const m = parzysta(h * MARGINES);
    const kh = parzysta(h * ROZMIARY_KAMERY[rozmiar]);
    const kw = parzysta(kh * PROPORCJA_KAMERY);
    if (kh < MIN_WYSOKOSC_KAMERY) {
      throw new BladKadru('KAMERA_ZA_MALA', `Kamera ${rozmiar} w obszarze ${w}×${h} miałaby ${kh} px wysokości — najmniej ${MIN_WYSOKOSC_KAMERY}. Wybierz większą kamerę, wyższy obszar albo wyłącz kamerę.`, { kamera: { w: kw, h: kh }, obszar: { w, h } });
    }
    if (kw + 2 * m > w || kh + 2 * m > h) {
      throw new BladKadru('KAMERA_NIE_MIESCI', `Kamera ${rozmiar} (${kw}×${kh}) nie mieści się w obszarze ${w}×${h}. Wybierz mniejszą kamerę, szerszy obszar albo wyłącz kamerę.`, { kamera: { w: kw, h: kh }, obszar: { w, h } });
    }
    kam = { x: w - m - kw, y: h - m - kh, w: kw, h: kh, promien: Math.round(ZAOKRAGLENIE_ROGU * Math.min(kw, kh)), rozmiar, pozycja: 'prawo' };
  }
  const ostrzezenia = [];
  if (w < ZALECANY_MIN.w || h < ZALECANY_MIN.h) {
    ostrzezenia.push(`Obszar ${w}×${h} jest mniejszy niż ${ZALECANY_MIN.w}×${ZALECANY_MIN.h} — YouTube pokaże transmisję w niskiej jakości.`);
  }
  if (w * 9 !== h * 16) ostrzezenia.push(`Obszar ${w}×${h} nie ma proporcji 16:9 — YouTube doda czarne pasy po bokach albo u góry i dołu.`);
  const kadr = { W: w, H: h };
  return {
    uklad: 'obszar', ostrzezenia, kadr, ekran: { przyciecie, x: 0, y: 0, w, h }, pas: null, kamera: kam, tekst: skaleTekstu(kadr),
  };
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
  const tekst = `Tekst u kursanta: ${procent(k.tekst.laptop)} na laptopie 1920×1080, ${procent(k.tekst.monitor)} na monitorze 2560×1440`;
  if (k.uklad === 'obszar') {
    return [
      `Układ „kamera w obszarze”: obszar ${e.w}×${e.h} piksel w piksel od punktu (0, 0); przycięcie ekranu: lewo ${e.przyciecie.lewo}, góra ${e.przyciecie.gora}, prawo ${e.przyciecie.prawo}, dół ${e.przyciecie.dol}.`,
      `Obraz transmisji i nagrania: ${k.kadr.W}×${k.kadr.H}, 30 kl./s, bez skalowania.`,
      c ? `Kamera ${c.rozmiar} w prawym dolnym rogu obszaru: ${c.w}×${c.h} od punktu (${c.x}, ${c.y}), promień rogu ${c.promien} px.` : 'Kamera: wyłączona.',
      `${tekst} (odtwarzacz dopasowuje obraz ${k.kadr.W}×${k.kadr.H} do ekranu).`,
    ];
  }
  return [
    `Obszar w kadrze piksel w piksel: ${e.w}×${e.h} od punktu (${e.x}, ${e.y}); przycięcie ekranu: lewo ${e.przyciecie.lewo}, góra ${e.przyciecie.gora}, prawo ${e.przyciecie.prawo}, dół ${e.przyciecie.dol}.`,
    `Pas pod obszarem: ${k.pas.h} px.`,
    c ? `Kamera ${NAZWY_POZYCJI[c.pozycja]}: ${c.w}×${c.h} od punktu (${c.x}, ${c.y}), promień rogu ${c.promien} px.` : 'Kamera: wyłączona.',
    `${tekst}.`,
  ];
}

/** Opis układu po polsku. @param {'pas'|'obszar'} uklad */
export function nazwaUkladu(uklad) {
  return uklad === 'obszar' ? 'kamera w obszarze' : 'pas na dole';
}
