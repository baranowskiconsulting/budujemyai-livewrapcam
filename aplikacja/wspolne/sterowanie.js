// aplikacja/wspolne/sterowanie.js — czynności aplikacji na pulpicie. Każda woła TO SAMO polecenie co narzędzie `live`
// (uruchom() z src/live.js z tym samym kontekstem), więc przycisk i wiersz poleceń zachowują się identycznie:
// te same kontrole, te same odmowy, te same komunikaty po polsku. Bez Electrona — testowalne na atrapie OBS.

import { spawn as spawnSystemowy } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { POZYCJE, ROZMIARY, UKLADY } from '../../src/kadr.js';
import { uruchom } from '../../src/live.js';
import { obszarZLocalCam } from '../../src/polecenia/obszar.js';
import { LIMIT_PLAKIETKI_MS } from '../../src/straznik.js';
import { czytajUstawienia, kameraZUstawien, ukladZUstawien } from '../../src/ustawienia.js';

/** Po ilu sekundach bez znaku życia plakietki strażnik uruchomiony przez aplikację kończy transmisję i nagranie. */
export const LIMIT_PLAKIETKI_S = LIMIT_PLAKIETKI_MS / 1000;

/** Co ile aplikacja odświeża znak życia plakietki. */
export const OKRES_PLAKIETKI_MS = 2000;

/**
 * Kontekst aplikacji: jak kontekst `live`, ale strażnik dostaje plik znaku życia plakietki — po jego utracie kończy
 * transmisję i nagranie. Wiersz poleceń dalej używa kontekstu bez plakietki.
 * @param {import('../../src/polaczenie.js').Kontekst} k
 * @param {{plik?: string, limitS?: number}} [o]
 */
export function zPlakietka(k, { plik = k.s.plakietka, limitS = LIMIT_PLAKIETKI_S } = {}) {
  return { ...k, uruchomStraznika: (o) => k.uruchomStraznika({ ...o, plakietkaPlik: plik, plakietkaLimitS: limitS }) };
}

/** Odświeża znak życia plakietki (zmienia czas modyfikacji pliku, który czyta strażnik). */
export function odswiezPlakietke(s, teraz = new Date()) {
  fs.mkdirSync(path.dirname(s.plakietka), { recursive: true });
  fs.writeFileSync(s.plakietka, `${teraz.toISOString()}\n`);
}

/** Wynik polecenia `live …` (argumenty jak w wierszu poleceń). */
async function live(k, ...argv) {
  return (await uruchom(argv.map(String), k)).wynik;
}

const zleArgumenty = (komunikat) => ({ ok: false, kod: 'ZLE_ARGUMENTY', komunikat });

/**
 * Szeregowanie czynności: następna zaczyna się po końcu poprzedniej (np. Stop kliknięty w trakcie startu czeka na
 * jego koniec, zamiast łączyć się z OBS równolegle).
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>}
 */
export function kolejka() {
  let ogon = Promise.resolve();
  return (fn) => {
    const w = ogon.then(fn, fn);
    ogon = w.catch(() => {});
    return w;
  };
}

// ---------- obszar i kamera ----------

/** Sprawdza prostokąt z okna wyboru, zanim trafi do polecenia. @returns {string|null} opis błędu */
export function bladObszaru(o) {
  if (!o || typeof o !== 'object') return 'Brak obszaru.';
  for (const k of ['x', 'y', 'w', 'h']) {
    if (!Number.isInteger(o[k])) return `Obszar: ${k} musi być liczbą całkowitą pikseli.`;
  }
  if (o.x < 0 || o.y < 0) return 'Obszar zaczyna się poza ekranem.';
  if (o.w < 2 || o.h < 2) return 'Obszar jest pusty.';
  return null;
}

/** Ustawia obszar tym samym kodem co `live obszar --x --y --szer --wys`. */
export async function ustawObszar(k, o) {
  const blad = bladObszaru(o);
  if (blad) return zleArgumenty(blad);
  return live(k, 'obszar', '--x', o.x, '--y', o.y, '--szer', o.w, '--wys', o.h);
}

/**
 * Układ i kamera tym samym kodem co `live obszar --uklad/--kamera/--pozycja/--bez-kamery/--z-kamera`.
 * @param {{uklad?: string, pozycja?: string, rozmiar?: string, wlaczona?: boolean}} d
 */
export async function ustawKamere(k, d = {}) {
  const argv = ['obszar'];
  if (d.uklad !== undefined) {
    if (!UKLADY.includes(d.uklad)) return zleArgumenty(`Nieznany układ: ${d.uklad}.`);
    argv.push('--uklad', d.uklad);
  }
  if (d.pozycja !== undefined) {
    if (!POZYCJE.includes(d.pozycja)) return zleArgumenty(`Nieznane położenie kamery: ${d.pozycja}.`);
    argv.push('--pozycja', d.pozycja);
  }
  if (d.rozmiar !== undefined) {
    if (!ROZMIARY.includes(d.rozmiar)) return zleArgumenty(`Nieznany rozmiar kamery: ${d.rozmiar}.`);
    argv.push('--kamera', d.rozmiar);
  }
  if (d.wlaczona !== undefined) {
    if (typeof d.wlaczona !== 'boolean') return zleArgumenty('Kamera: włączona albo wyłączona.');
    argv.push(d.wlaczona ? '--z-kamera' : '--bez-kamery');
  }
  if (argv.length === 1) return zleArgumenty('Nic do zmiany w kamerze.');
  return live(k, ...argv);
}

/**
 * Obecny kadr (`live obszar` bez argumentów) i ustawienia kamery do przycisków okna głównego: układ, rozmiar kamery
 * w tym układzie, pozycja (tylko układ „pas”), czy kamera jest włączona.
 */
export async function obecnyKadr(k) {
  const w = await live(k, 'obszar');
  const u = czytajUstawienia(k.s.ustawienia);
  const uklad = ukladZUstawien(u);
  return {
    ...w,
    kamera: {
      uklad,
      rozmiar: uklad === 'obszar' ? u.kameraObszar?.rozmiar ?? 'M' : u.kamera?.rozmiar,
      pozycja: u.kamera?.pozycja,
      wlaczona: u.kameraWlaczona !== false,
    },
  };
}

/**
 * Dane dla okna wyboru obszaru: rozmiar ekranu, zapisany obszar, ostatni obszar z LocalCam (plik tylko czytany),
 * kamera z ustawień (do oceny pasa na żywo).
 * @param {{w: number, h: number, workArea?: {x: number, y: number, w: number, h: number}}} monitor ekran w px fizycznych
 */
export function daneWyboruObszaru(k, monitor) {
  const u = czytajUstawienia(k.s.ustawienia);
  let localcam = null;
  let localcamBlad = null;
  try { localcam = obszarZLocalCam(k.s.localcam); } catch (e) { localcamBlad = e.message; }
  return {
    ok: true,
    monitor,
    obecny: u.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h },
    localcam,
    localcamBlad,
    uklad: ukladZUstawien(u),
    kamera: kameraZUstawien(u),
  };
}

// ---------- podgląd ----------

/** Obraz kadru z OBS tym samym kodem co `live zrzut` (plik runtime\podglad-kadru.png) jako adres data: do okna. */
export async function zrzutKadru(k) {
  const w = await live(k, 'zrzut', k.s.podglad, '--nadpisz');
  if (!w.ok) return w;
  const obraz = `data:image/png;base64,${fs.readFileSync(k.s.podglad).toString('base64')}`;
  return { ok: true, komunikat: 'Podgląd kadru z OBS.', dane: { obraz, czas: new Date(k.teraz()).toISOString() } };
}

// ---------- transmisja, nagranie, stop ----------

/**
 * Transmisja tym samym kodem co `live start --potwierdzam [--nagrywaj]`. Bez `potwierdzam: true` (okno potwierdzenia
 * w aplikacji) woła `live start` bez flagi, czyli dostaje tę samą odmowę co wiersz poleceń — bez łączenia z OBS.
 * @param {{potwierdzam?: boolean, nagrywaj?: boolean}} d
 */
export async function transmituj(k, d = {}) {
  if (d.potwierdzam !== true) return live(k, 'start');
  return live(k, 'start', '--potwierdzam', ...(d.nagrywaj ? ['--nagrywaj'] : []));
}

/** Nagranie lokalne bez YouTube tym samym kodem co `live nagraj`. */
export async function nagraj(k) {
  return live(k, 'nagraj');
}

/**
 * Stop kończy wszystko, co trwa: `live stop` (transmisja i nagranie zaczęte razem z nią), a potem `live nagraj-stop`
 * (nagranie zaczęte osobno). Oba polecenia są bezpieczne, gdy nic nie trwa.
 */
export async function zatrzymaj(k) {
  const a = await live(k, 'stop');
  if (!a.ok) return a;
  const b = await live(k, 'nagraj-stop');
  const linie = [];
  if (a.dane?.transmisjaZatrzymana) linie.push('Transmisja zakończona.');
  else if (/polecenie końca transmisji/.test(a.komunikat)) linie.push(a.komunikat);
  for (const d of [a.dane, b.ok ? b.dane : null]) {
    if (d?.plik) linie.push(`Nagranie zakończone: ${d.plik}.`);
    if (d?.plikKamery) linie.push(`Plik kamery: ${d.plikKamery}.`);
  }
  const ostrzezenia = [...(a.ostrzezenia ?? []), ...(b.ok ? b.ostrzezenia ?? [] : [b.komunikat])];
  const cosZatrzymano = linie.length > 0 || Boolean(b.ok && b.dane?.zatrzymane);
  return {
    ok: b.ok,
    ...(b.ok ? {} : { kod: b.kod, wskazowka: b.wskazowka }),
    komunikat: cosZatrzymano ? 'Zatrzymane.' : 'Nic nie trwało — transmisja i nagranie są wyłączone.',
    linie,
    ostrzezenia,
    dane: { stop: a.dane, nagranieStop: b.dane ?? null },
  };
}

// ---------- OBS ----------

/**
 * Uruchamia OBS plikiem startowym przez explorer.exe (tak jak dwuklik w Eksploratorze), nigdy bezpośrednio:
 * aplikacja Claude działa w kontenerze, a OBS ma ruszyć jako zwykły program Daniela.
 * @param {ReturnType<typeof import('../../src/ustawienia.js').sciezki>} s
 * @param {{spawn?: typeof spawnSystemowy, systemRoot?: string}} [o] podmiana w testach
 */
export function uruchomObs(s, { spawn = spawnSystemowy, systemRoot = process.env.SystemRoot || 'C:\\Windows' } = {}) {
  if (!fs.existsSync(s.plikStartowy)) {
    return {
      ok: false, kod: 'BRAK_PLIKU_STARTOWEGO',
      komunikat: `Nie ma pliku startowego OBS: ${s.plikStartowy}.`,
      wskazowka: 'Uruchom „live instaluj” przy zamkniętym OBS — zapisze ten plik.',
    };
  }
  const explorer = path.join(systemRoot, 'explorer.exe');
  const p = spawn(explorer, [s.plikStartowy], { detached: true, stdio: 'ignore', windowsHide: true });
  p.on?.('error', () => {});
  p.unref?.();
  return {
    ok: true,
    komunikat: 'Uruchamiam OBS…',
    wskazowka: 'Za kilka sekund stan na górze zmieni się na „OBS odpowiada”. Jeśli OBS zapyta o tryb awaryjny, wybierz „Uruchom normalnie”.',
  };
}
