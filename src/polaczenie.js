// src/polaczenie.js — wspólne dla poleceń: kontekst wykonania, połączenie z OBS i polskie opisy sytuacji,
// w których OBS nie odpowiada („OBS nie działa” kontra „proces działa, ale sterowanie milczy”).

import { execFile } from 'node:child_process';
import fs from 'node:fs';

import { znacznikiNieprawidlowegoZamkniecia } from './instalacja.js';
import { rozpoznajObs } from './obs.js';
import { czyObsDziala } from './proces.js';
import { sciezki, czytajHaslo, PLIK_STARTOWY_OBS } from './ustawienia.js';
import { wynikZBledu } from './wynik.js';

/**
 * @typedef {object} Kontekst
 * @property {ReturnType<typeof sciezki>} s ścieżki
 * @property {() => Promise<boolean|null>} czyProcesDziala czy proces OBS istnieje
 * @property {(ms: number) => Promise<void>} czekaj
 * @property {() => number} teraz czas w ms
 * @property {(o: {limitMin: number}) => Promise<{uruchomiony: boolean, pid?: number, opis: string}>} uruchomStraznika
 * @property {typeof uruchomProgram} [uruchomProgram] uruchamia ffprobe i ffmpeg (pomiar pliku kamery; testy podmieniają)
 * @property {object} [opcjeKlienta] dodatkowe opcje KlientObs (limity; testy)
 */

/** Kontekst dla prawdziwego uruchomienia. @returns {Kontekst} */
export function kontekstDomyslny(env = process.env) {
  return {
    s: sciezki(env),
    czyProcesDziala: () => czyObsDziala(),
    czekaj: (ms) => new Promise((r) => setTimeout(r, ms)),
    teraz: () => Date.now(),
    uruchomStraznika: async (o) => (await import('./straznik.js')).uruchomStraznikaWTle(sciezki(env), o),
    uruchomProgram,
  };
}

/**
 * Uruchamia program (ffprobe, ffmpeg) i zbiera jego wyjście. Argumenty idą jako tablica, bez powłoki, więc ścieżki ze
 * spacjami są bezpieczne. Nie rzuca: `kod: null` znaczy, że program nie ruszył albo został przerwany (pole `blad`).
 * @param {string} plik nazwa albo ścieżka programu
 * @param {string[]} argumenty
 * @param {{limitMs?: number, maxBajtow?: number}} [o]
 * @returns {Promise<{kod: number|null, stdout: Buffer, stderr: string, blad?: string}>}
 */
export function uruchomProgram(plik, argumenty, { limitMs = 60000, maxBajtow = 64 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    execFile(plik, argumenty, { encoding: 'buffer', timeout: limitMs, maxBuffer: maxBajtow, windowsHide: true }, (e, stdout, stderr) => {
      const wynik = { kod: 0, stdout: stdout ?? Buffer.alloc(0), stderr: (stderr ?? Buffer.alloc(0)).toString('utf8') };
      if (e) {
        wynik.kod = typeof e.code === 'number' ? e.code : null;
        if (e.code === 'ENOENT') wynik.blad = `nie znaleziono programu ${plik}`;
        else if (e.killed) wynik.blad = `program ${plik} nie skończył w ${limitMs} ms`;
        else if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') wynik.blad = `program ${plik} zwrócił za dużo danych`;
        else wynik.blad = String(e.message ?? e).split('\n')[0];
      }
      resolve(wynik);
    });
  });
}

const INSTRUKCJA_MILCZENIA =
  'Przejdź do okna OBS (ikona w zasobniku przy zegarze). ' +
  '1) Jeśli OBS o coś pyta — np. po nieprawidłowym zamknięciu proponuje tryb awaryjny — wybierz „Uruchom normalnie” (Launch Normal); tryb awaryjny wyłącza sterowanie. ' +
  '2) Jeśli okno jest zwykłe: Narzędzia → Ustawienia serwera WebSocket (Tools → WebSocket Server Settings), zaznacz „Włącz serwer WebSocket”, port 4455, OK. ' +
  '3) Jeśli OBS dopiero się uruchamia, odczekaj kilka sekund i powtórz polecenie. ' +
  'Nie zamykaj OBS przez Menedżera zadań.';

/**
 * Wynik polecenia dla sytuacji, w której OBS nie odpowiada.
 * @param {{stan: string, blad?: Error & {wskazowka?: string}, proces: boolean|null}} r wynik rozpoznajObs
 * @param {ReturnType<typeof sciezki>} s
 */
export function wynikBezObs(r, s) {
  const dane = { stanObs: r.stan, proces: r.proces };
  switch (r.stan) {
    case 'nie-dziala': {
      if (!fs.existsSync(s.obsExe)) {
        return {
          ok: false, kod: 'OBS_NIEZAINSTALOWANY', dane,
          komunikat: `OBS nie działa i nie jest zainstalowany w ${s.obs}.`,
          wskazowka: `Rozpakuj OBS Studio 33 (plik zip dla Windows x64 ze strony obsproject.com) do folderu ${s.obs}, potem uruchom „live instaluj” i wystartuj OBS plikiem „${PLIK_STARTOWY_OBS}”.`,
        };
      }
      if (!fs.existsSync(s.plikStartowy)) {
        return {
          ok: false, kod: 'OBS_NIE_DZIALA', dane,
          komunikat: 'OBS nie działa i nie ma jeszcze ustawień startowych.',
          wskazowka: `Uruchom „live instaluj” (przy zamkniętym OBS), a potem wystartuj OBS plikiem „${s.plikStartowy}”.`,
        };
      }
      const poAwarii = znacznikiNieprawidlowegoZamkniecia(s).length > 0;
      return {
        ok: false, kod: 'OBS_NIE_DZIALA', dane,
        komunikat: 'OBS nie działa.',
        wskazowka: `Uruchom OBS plikiem „${s.plikStartowy}” (dwuklik w Eksploratorze) i powtórz polecenie.` + (poAwarii
          ? ' OBS był ostatnio zamknięty nieprawidłowo, więc przy starcie zapyta o tryb awaryjny — wybierz „Uruchom normalnie” (Launch Normal); tryb awaryjny wyłącza sterowanie.'
          : ''),
      };
    }
    case 'milczy':
      return {
        ok: false, kod: 'OBS_MILCZY', dane,
        komunikat: 'Proces OBS działa, ale sterowanie nie odpowiada.',
        wskazowka: INSTRUKCJA_MILCZENIA,
      };
    case 'obcy-serwer':
      return {
        ok: false, kod: 'OBCY_SERWER', dane,
        komunikat: `Pod adresem ${s.adres} odpowiada inny program, nie OBS (procesu OBS nie ma).`,
        wskazowka: 'Zamknij program, który zajmuje port 4455, i uruchom OBS.',
      };
    default:
      // zle-haslo, brak-hasla, zla-wersja: komunikat i wskazówka są w błędzie klienta
      return { ...wynikZBledu(r.blad), dane };
  }
}

/**
 * Łączy się z OBS, wykonuje `fn(klient)` i zawsze zamyka połączenie. Gdy OBS nie odpowiada, zwraca gotowy wynik
 * z opisem i wskazówką; znane błędy (OBS, kadr, polecenie) zamienia na wynik.
 * @param {Kontekst} k
 * @param {(klient: import('./obs.js').KlientObs, wersje: object) => Promise<object>} fn
 * @param {{subskrypcje?: number}} [o]
 */
export async function zObs(k, fn, o = {}) {
  const opcjeKlienta = { ...(k.opcjeKlienta ?? {}) };
  if (o.subskrypcje !== undefined) opcjeKlienta.subskrypcje = o.subskrypcje;
  const r = await rozpoznajObs({ adres: k.s.adres, haslo: czytajHaslo(k.s.haslo), czyProcesDziala: k.czyProcesDziala, opcjeKlienta });
  if (r.stan !== 'odpowiada') return wynikBezObs(r, k.s);
  try {
    return await fn(r.klient, r.wersje);
  } catch (e) {
    return wynikZBledu(e);
  } finally {
    await r.klient.zamknij();
  }
}

/**
 * Powtarza `sprawdz()` aż zwróci prawdę albo minie limit. Zwraca ostatni wynik (prawdę albo fałsz).
 * @param {Kontekst} k @param {() => Promise<any>} sprawdz @param {number} limitMs @param {number} [krokMs]
 */
export async function czekajAz(k, sprawdz, limitMs, krokMs = 250) {
  const koniec = k.teraz() + limitMs;
  for (;;) {
    const w = await sprawdz();
    if (w) return w;
    if (k.teraz() >= koniec) return false;
    await k.czekaj(krokMs);
  }
}
