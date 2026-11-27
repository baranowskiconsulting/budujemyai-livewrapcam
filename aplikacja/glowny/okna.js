// aplikacja/glowny/okna.js — okna aplikacji: opcje, bezpieczeństwo i wykluczenie z przechwytywania.
// Wzorzec: LocalCam aplikacja/glowny/okna.js — setContentProtection(true) PRZED pierwszym pokazaniem okna
// (WDA_EXCLUDEFROMCAPTURE: okno nie trafia do przechwytywania ekranu, więc OBS go nie widzi i nie ma go w transmisji).
// Wykluczone są WSZYSTKIE okna aplikacji: plakietka i wybór obszaru (wymaganie), a także okno główne i podgląd kadru
// (podgląd na przechwytywanym ekranie dałby w transmisji „obraz w obrazie”).
// Czyste funkcje: Electron (klasa BrowserWindow) przychodzi z zewnątrz, więc testy podstawiają atrapę.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ZRODLO } from './protokol.js';

/** Folder repo. */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PRELOAD = path.join(REPO, 'aplikacja', 'preload', 'most.cjs');
export const IKONA = path.join(REPO, 'aplikacja', 'zasoby', 'transmisja.ico');

const TLO = '#0b0f17';

/**
 * Okna. `naWierzchu`: poziom setAlwaysOnTop ('screen-saver' = nad paskiem zadań i oknami pełnoekranowymi).
 * `chronione`: zawsze true — patrz nagłówek.
 */
export const OKNA = Object.freeze({
  glowne: Object.freeze({
    plik: 'aplikacja/okna/glowne/index.html',
    chronione: true,
    naWierzchu: null,
    opcje: Object.freeze({
      width: 400, height: 760, minWidth: 360, minHeight: 560, resizable: true, maximizable: false, fullscreenable: false,
      title: 'Transmisja na żywo', backgroundColor: TLO, autoHideMenuBar: true,
    }),
  }),
  plakietka: Object.freeze({
    plik: 'aplikacja/okna/plakietka/index.html',
    chronione: true,
    naWierzchu: 'screen-saver',
    opcje: Object.freeze({
      width: 300, height: 112, frame: false, resizable: false, movable: true, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: true, title: 'Plakietka stanu', backgroundColor: '#12080a',
    }),
  }),
  obszar: Object.freeze({
    plik: 'aplikacja/okna/obszar/index.html',
    chronione: true,
    naWierzchu: 'screen-saver',
    opcje: Object.freeze({
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, roundedCorners: false, thickFrame: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, focusable: true, title: 'Wybór obszaru',
    }),
  }),
  podglad: Object.freeze({
    plik: 'aplikacja/okna/podglad/index.html',
    chronione: true,
    naWierzchu: null,
    opcje: Object.freeze({
      width: 1320, height: 840, minWidth: 640, minHeight: 420, title: 'Podgląd kadru', backgroundColor: TLO, autoHideMenuBar: true,
    }),
  }),
});

/** Adres strony okna. @param {keyof typeof OKNA} nazwa */
export function adresOkna(nazwa) {
  return `${ZRODLO}/${OKNA[nazwa].plik}`;
}

/**
 * Opcje BrowserWindow (czysta funkcja). Bezpieczeństwo zawsze wymuszone: izolacja kontekstu, piaskownica, bez Node
 * w oknie, preload most.cjs; okno startuje ukryte.
 * @param {keyof typeof OKNA} nazwa
 * @param {{granice?: {x: number, y: number, width: number, height: number}, ikona?: string|null}} [o]
 */
export function opcjeOkna(nazwa, { granice = undefined, ikona = null } = {}) {
  const def = OKNA[nazwa];
  if (!def) throw new TypeError(`Nieznane okno: ${nazwa}`);
  return {
    ...def.opcje,
    ...(granice ?? {}),
    ...(ikona ? { icon: ikona } : {}),
    show: false,
    webPreferences: {
      preload: PRELOAD,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      devTools: false,
      // plakietka odświeża znak życia co 2 s także wtedy, gdy nie jest aktywnym oknem
      backgroundThrottling: nazwa !== 'plakietka',
      additionalArguments: [`--live-okno=${nazwa}`],
    },
  };
}

/**
 * Tworzy okno: najpierw wykluczenie z przechwytywania i poziom „na wierzchu”, potem treść; NIE pokazuje okna.
 * @param {new (o: object) => any} BrowserWindow
 * @param {keyof typeof OKNA} nazwa
 * @param {{granice?: object, ikona?: string|null}} [o]
 */
export function utworzOkno(BrowserWindow, nazwa, o = {}) {
  const def = OKNA[nazwa];
  const okno = new BrowserWindow(opcjeOkna(nazwa, o));
  if (def.chronione) okno.setContentProtection(true);
  if (def.naWierzchu) okno.setAlwaysOnTop(true, def.naWierzchu);
  okno.removeMenu?.();
  okno.loadURL(adresOkna(nazwa));
  return okno;
}

/**
 * Położenie plakietki: prawy górny róg obszaru roboczego, 16 px od krawędzi (px DIP, jak granice okien Electrona).
 * @param {{x: number, y: number, width: number, height: number}} obszarRoboczy
 */
export function polozeniePlakietki(obszarRoboczy) {
  const { width, height } = OKNA.plakietka.opcje;
  return { x: obszarRoboczy.x + obszarRoboczy.width - width - 16, y: obszarRoboczy.y + 16, width, height };
}
