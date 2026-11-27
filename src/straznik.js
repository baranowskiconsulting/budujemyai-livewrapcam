#!/usr/bin/env node
// src/straznik.js — strażnik końca transmisji. Osobny proces: pilnuje, żeby transmisja i nagranie nie trwały
// bez nadzoru. Zatrzymuje je WYŁĄCZNIE poleceniami StopStream / StopRecord — nigdy nie zamyka OBS.
//
// Kiedy zatrzymuje:
//   1. po limicie czasu (domyślnie 4 h od startu strażnika): transmisję i nagranie;
//   2. po utracie sygnału życia: gdy podano plik pulsu (--puls-plik), a nikt go nie odświeżył przez --puls-limit-s
//      (domyślnie 30 s) — transmisję; nagranie lokalne trwa dalej. Plik pulsu odświeża plakietka „NA ŻYWO” (etap 2);
//   3. po 120 s bez połączenia transmisji z serwerem (OBS cały czas „łączy ponownie”): transmisję; nagranie trwa dalej;
//   4. po utracie kontaktu z plakietką stanu aplikacji na pulpicie: gdy podano plik znaku życia plakietki
//      (--plakietka-plik), a nikt go nie odświeżył przez --plakietka-limit-s (domyślnie 20 s) — transmisję I nagranie.
//      Plakietka jest jedynym widocznym znakiem, że coś idzie z ekranu; bez niej nic nie może trwać. Aplikacja odświeża
//      plik co 2 s, dopóki okno plakietki żyje i jest widoczne. Strażnik uruchomiony z wiersza poleceń (bez aplikacji)
//      nie dostaje tego pliku i działa jak dotąd.
//
// Czego nie umie: gdy sam strażnik przez 120 s nie może połączyć się ze sterowaniem OBS, a proces OBS żyje, zapisuje
// alarm w dzienniku i próbuje dalej — bez sterowania nie da się nic zatrzymać, a OBS nie wolno zabijać.
//
// Kończy pracę, gdy nic już nie trwa, gdy OBS został zamknięty albo po wykonaniu zatrzymania.
//
// Uruchomienie: node src/straznik.js [--limit-min 240] [--puls-plik <plik>] [--puls-limit-s 30]
//               [--plakietka-plik <plik>] [--plakietka-limit-s 20] [--okres-ms 2000]
// Hasło czyta z pliku w folderze roboczym — nigdy z argumentów.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { KlientObs, BladObs, STATUS } from './obs.js';
import { czyObsDziala, czyProcesZyje } from './proces.js';
import { sciezki, czytajHaslo, czytajJson, zapiszPlik } from './ustawienia.js';

export const LIMIT_DOMYSLNY_MIN = 240;
export const LIMIT_BEZ_POLACZENIA_MS = 120_000;
export const LIMIT_PULSU_MS = 30_000;
/** Po jakim czasie bez znaku życia plakietki (aplikacja na pulpicie) strażnik kończy transmisję i nagranie. */
export const LIMIT_PLAKIETKI_MS = 20_000;
/** Ile strażnik czeka na start transmisji albo nagrania, zanim uzna, że nie ma czego pilnować. */
export const CZAS_NA_START_MS = 60_000;
/** Po poleceniu zatrzymania OBS kończy wyjście przez kilka sekund — w tym czasie nie powtarzamy polecenia. */
const PRZERWA_MIEDZY_ZATRZYMANIAMI_MS = 15_000;
/** Co ile strażnik odświeża swój znak życia w pliku stanu i po jakim czasie bez niego uznajemy, że nie czuwa. */
const OKRES_TETNA_MS = 10_000;
const WAZNOSC_TETNA_MS = 45_000;

/**
 * Logika strażnika, bez zegarów i procesów — do testów wołamy krok() z własnym czasem.
 */
export class Straznik {
  /**
   * @param {object} o
   * @param {() => Promise<import('./obs.js').KlientObs>} o.polacz zwraca połączonego klienta albo rzuca BladObs
   * @param {() => number} o.teraz czas w ms
   * @param {() => Promise<boolean|null>} o.czyProcesDziala czy proces OBS istnieje
   * @param {number} o.limitMs limit czasu od startu strażnika
   * @param {() => number|null} [o.czasPulsu] czas ostatniego sygnału życia w ms (null = brak); brak funkcji = puls wyłączony
   * @param {number} [o.limitPulsuMs]
   * @param {() => number|null} [o.czasPlakietki] czas ostatniego znaku życia plakietki w ms (null = brak pliku);
   *   brak funkcji = strażnik bez plakietki (uruchomiony z wiersza poleceń)
   * @param {number} [o.limitPlakietkiMs]
   * @param {number} [o.limitBezPolaczeniaMs]
   * @param {number} [o.czasNaStartMs]
   * @param {(tekst: string) => void} [o.dziennik]
   */
  constructor({ polacz, teraz, czyProcesDziala, limitMs, czasPulsu, limitPulsuMs = LIMIT_PULSU_MS,
    czasPlakietki, limitPlakietkiMs = LIMIT_PLAKIETKI_MS,
    limitBezPolaczeniaMs = LIMIT_BEZ_POLACZENIA_MS, czasNaStartMs = CZAS_NA_START_MS, dziennik = () => {} }) {
    this.o = { polacz, teraz, czyProcesDziala, limitMs, czasPulsu, limitPulsuMs, czasPlakietki, limitPlakietkiMs, limitBezPolaczeniaMs, czasNaStartMs, dziennik };
    this.start = teraz();
    /** @type {import('./obs.js').KlientObs|null} */
    this.klient = null;
    this.byloAktywne = false;
    this.bezKontaktuOd = null;
    this.alarmKontaktu = false;
    this.laczyOd = null;
    this.pulsZadzialal = false;
    this.polaczenieZadzialalo = false;
    /** Co strażnik zatrzymał: wpisy {co: 'transmisja'|'nagranie', powod, czas}. */
    this.zatrzymane = [];
  }

  async #klient() {
    if (this.klient?.polaczony) return this.klient;
    this.klient = null;
    this.klient = await this.o.polacz();
    return this.klient;
  }

  /** Czas ostatniego polecenia zatrzymania dla każdego wyjścia — OBS kończy je kilka sekund, nie powtarzamy co obrót. */
  #ostatnieZatrzymanie = { transmisja: -Infinity, nagranie: -Infinity };

  /** Zatrzymuje wyjście; „już nie działa” to też sukces. */
  async #zatrzymaj(klient, co, powod) {
    const t = this.o.teraz();
    if (t - this.#ostatnieZatrzymanie[co] < PRZERWA_MIEDZY_ZATRZYMANIAMI_MS) return;
    this.#ostatnieZatrzymanie[co] = t;
    try {
      await klient.zadanie(co === 'transmisja' ? 'StopStream' : 'StopRecord');
    } catch (e) {
      if (!(e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE' && e.status === STATUS.OutputNotRunning)) throw e;
    }
    this.zatrzymane.push({ co, powod, czas: this.o.teraz() });
    this.o.dziennik(`ZATRZYMANO ${co}: ${powod}`);
  }

  /**
   * Jeden obrót strażnika. Zwraca {koniec: true, powod} gdy proces ma się zakończyć.
   * @returns {Promise<{koniec: boolean, powod?: string}>}
   */
  async krok() {
    const { teraz, limitMs, limitBezPolaczeniaMs, czasNaStartMs, limitPulsuMs, czasPulsu, czasPlakietki, limitPlakietkiMs, dziennik } = this.o;
    const t = teraz();

    let klient;
    try {
      klient = await this.#klient();
    } catch (e) {
      if (!(e instanceof BladObs)) throw e;
      const proces = await this.o.czyProcesDziala().catch(() => null);
      if (proces === false) return { koniec: true, powod: 'OBS_ZAMKNIETY' };
      this.bezKontaktuOd ??= t;
      if (!this.alarmKontaktu && t - this.bezKontaktuOd >= limitBezPolaczeniaMs) {
        this.alarmKontaktu = true;
        dziennik(`ALARM: od ${Math.round((t - this.bezKontaktuOd) / 1000)} s nie mogę połączyć się ze sterowaniem OBS (${e.kod}). Nie mogę niczego zatrzymać — sprawdź okno OBS. Próbuję dalej.`);
      }
      return { koniec: false };
    }
    if (this.bezKontaktuOd !== null) {
      if (this.alarmKontaktu) dziennik('Połączenie ze sterowaniem OBS wróciło.');
      this.bezKontaktuOd = null;
      this.alarmKontaktu = false;
    }

    let transmisja, nagranie;
    try {
      transmisja = await klient.zadanie('GetStreamStatus');
      nagranie = await klient.zadanie('GetRecordStatus');
    } catch (e) {
      if (!(e instanceof BladObs)) throw e;
      this.klient = null; // następny obrót połączy się od nowa
      this.bezKontaktuOd ??= t;
      return { koniec: false };
    }

    const cosTrwa = transmisja.outputActive || nagranie.outputActive;
    if (!cosTrwa) {
      if (this.byloAktywne) return { koniec: true, powod: this.zatrzymane.length ? 'ZATRZYMANO' : 'NIC_NIE_TRWA' };
      if (t - this.start >= czasNaStartMs) return { koniec: true, powod: 'NIC_NIE_RUSZYLO' };
      return { koniec: false };
    }
    this.byloAktywne = true;

    // 1. Limit czasu: wszystko
    if (t - this.start >= limitMs) {
      const powod = `limit czasu ${Math.round(limitMs / 60000)} min`;
      if (transmisja.outputActive) await this.#zatrzymaj(klient, 'transmisja', powod);
      if (nagranie.outputActive) await this.#zatrzymaj(klient, 'nagranie', powod);
      return { koniec: false }; // następny obrót potwierdzi, że nic nie trwa
    }

    // 2a. Utrata kontaktu z plakietką aplikacji: wszystko (ponowienie najwyżej co 15 s, jak przy każdym zatrzymaniu)
    if (czasPlakietki) {
      const od = Math.max(czasPlakietki() ?? this.start, this.start);
      if (t - od >= limitPlakietkiMs) {
        const powod = `brak znaku życia plakietki od ${Math.round((t - od) / 1000)} s`;
        if (transmisja.outputActive) await this.#zatrzymaj(klient, 'transmisja', powod);
        if (nagranie.outputActive) await this.#zatrzymaj(klient, 'nagranie', powod);
        return { koniec: false };
      }
    }

    if (transmisja.outputActive) {
      // 2. Sygnał życia
      if (czasPulsu && !this.pulsZadzialal) {
        const ostatni = czasPulsu() ?? this.start;
        if (t - Math.max(ostatni, this.start) >= limitPulsuMs) {
          this.pulsZadzialal = true;
          await this.#zatrzymaj(klient, 'transmisja', `brak sygnału życia od ${Math.round((t - Math.max(ostatni, this.start)) / 1000)} s`);
          return { koniec: false };
        }
      }
      // 3. Transmisja bez połączenia z serwerem
      if (transmisja.outputReconnecting) {
        this.laczyOd ??= t;
        if (t - this.laczyOd >= limitBezPolaczeniaMs) {
          await this.#zatrzymaj(klient, 'transmisja', `brak połączenia z serwerem transmisji od ${Math.round((t - this.laczyOd) / 1000)} s`);
          this.laczyOd = null;
        }
      } else {
        this.laczyOd = null;
      }
    } else {
      this.laczyOd = null;
      this.pulsZadzialal = false; // następna transmisja znów wymaga sygnału życia
    }
    return { koniec: false };
  }

  /** Zamyka połączenie z OBS. */
  async zamknij() {
    await this.klient?.zamknij();
    this.klient = null;
  }
}

// ---------- uruchamianie strażnika w tle (dla `live start` i `live nagraj`) ----------

/** Ile `live start` / `live nagraj` czeka, aż nowy strażnik zgłosi „czuwa” w pliku stanu. */
export const CZAS_NA_STRAZNIKA_MS = 5000;

/**
 * Uruchamia strażnika jako osobny proces w tle, jeśli jeszcze nie czuwa, i CZEKA, aż zapisze stan „czuwa” ze swoim
 * PID (i z plakietką, gdy o nią proszono). Wynik `czuwa: false` znaczy: nie wolno nic zaczynać (patrz odmowaStraznika).
 * - `STRAZNIK_NIE_RUSZYL` — proces nie wstał (błąd uruchomienia, zakończył się, nie zgłosił się w czasie);
 * - `STRAZNIK_BEZ_PLAKIETKI` — proszono o plakietkę (aplikacja), a czuwa strażnik z wiersza poleceń bez niej.
 * @param {ReturnType<typeof sciezki>} s
 * @param {{limitMin?: number, pulsPlik?: string, pulsLimitS?: number, plakietkaPlik?: string, plakietkaLimitS?: number}} [o]
 * @param {{spawn?: typeof spawn, srodowisko?: object, limitMs?: number, krokMs?: number}} [z] podmiany (testy, sprawdzenie na electron.exe)
 * @returns {Promise<{czuwa: boolean, uruchomiony: boolean, pid?: number, opis: string, kod?: string, wskazowka?: string}>}
 */
export async function uruchomStraznikaWTle(s, o = {}, { spawn: uruchomProces = spawn, srodowisko, limitMs = CZAS_NA_STRAZNIKA_MS, krokMs = 100 } = {}) {
  const stan = stanStraznika(s);
  if (stan.czuwa) {
    if (o.plakietkaPlik && !stan.plakietka) {
      return {
        czuwa: false, uruchomiony: false, pid: stan.pid, kod: 'STRAZNIK_BEZ_PLAKIETKI',
        opis: `Czuwa strażnik uruchomiony z wiersza poleceń (od ${stan.start}), który nie pilnuje plakietki aplikacji — nie zaczynam z aplikacji.`,
        wskazowka: 'Zakończ to, co trwa („live stop” / „live nagraj-stop” albo Stop w aplikacji), odczekaj kilkanaście sekund, aż strażnik sam się zakończy, i zacznij ponownie z aplikacji. Albo zacznij z wiersza poleceń.',
      };
    }
    return {
      czuwa: true, uruchomiony: false, pid: stan.pid,
      opis: `Strażnik już czuwa (od ${stan.start}, zakończy transmisję i nagranie najpóźniej o ${stan.limitDo}).`,
    };
  }
  const p = procesStraznika(s, o, srodowisko);
  let bladProcesu = null;
  let koniecProcesu = null;
  let proces;
  try {
    proces = uruchomProces(p.plik, p.argumenty, { detached: true, stdio: 'ignore', windowsHide: true, env: p.env });
    proces.on('error', (e) => { bladProcesu = e; });
    proces.on('exit', (kod) => { koniecProcesu = kod; });
    proces.unref();
  } catch (e) {
    bladProcesu = e;
  }
  const nieRuszyl = (powod) => ({
    czuwa: false, uruchomiony: false, pid: proces?.pid, kod: 'STRAZNIK_NIE_RUSZYL',
    opis: `Strażnik nie ruszył (${powod}) — nie zaczynam, bo nikt nie pilnowałby końca.`,
    wskazowka: `Sprawdź dziennik ${s.dziennikStraznika} i spróbuj ponownie. Gdy błąd się powtarza, zgłoś go z treścią dziennika.`,
  });
  const koniec = Date.now() + limitMs;
  for (;;) {
    if (bladProcesu) return nieRuszyl(`błąd uruchomienia: ${bladProcesu.message ?? bladProcesu}`);
    const st = stanStraznika(s);
    if (proces?.pid && st.czuwa && st.pid === proces.pid && (!o.plakietkaPlik || st.plakietka === true)) break;
    if (koniecProcesu !== null) return nieRuszyl(`proces zakończył się z kodem ${koniecProcesu}`);
    if (Date.now() >= koniec) return nieRuszyl(`nie zgłosił się w ${Math.round(limitMs / 1000)} s`);
    await new Promise((r) => setTimeout(r, krokMs));
  }
  const limitDo = new Date(Date.now() + (o.limitMin ?? LIMIT_DOMYSLNY_MIN) * 60000);
  return {
    czuwa: true, uruchomiony: true, pid: proces.pid,
    opis: `Strażnik uruchomiony: zakończy transmisję i nagranie najpóźniej o ${godzina(limitDo)}` +
      (o.plakietkaPlik ? `, a także po ${o.plakietkaLimitS ?? LIMIT_PLAKIETKI_MS / 1000} s bez znaku życia plakietki.` : '.'),
  };
}

/**
 * Wynik polecenia, gdy strażnik nie czuwa tak, jak trzeba (`czuwa: false` z uruchomStraznikaWTle). Polecenia
 * `start` i `nagraj` zwracają go ZAMIAST startu wyjścia.
 * @param {{kod?: string, opis: string, wskazowka?: string}} w
 */
export function odmowaStraznika(w) {
  return {
    ok: false,
    kod: w.kod ?? 'STRAZNIK_NIE_RUSZYL',
    komunikat: w.opis,
    ...(w.wskazowka ? { wskazowka: w.wskazowka } : {}),
  };
}

/**
 * Program, argumenty i środowisko procesu strażnika (bez uruchamiania — do testów). W aplikacji Electron
 * `process.execPath` to electron.exe: ELECTRON_RUN_AS_NODE=1 każe mu działać jak zwykły Node.
 * @param {ReturnType<typeof sciezki>} s
 * @param {{limitMin?: number, pulsPlik?: string, pulsLimitS?: number, plakietkaPlik?: string, plakietkaLimitS?: number}} o
 * @param {{execPath?: string, electron?: string|undefined, env?: NodeJS.ProcessEnv}} [srodowisko]
 */
export function procesStraznika(s, { limitMin = LIMIT_DOMYSLNY_MIN, pulsPlik, pulsLimitS, plakietkaPlik, plakietkaLimitS } = {},
  { execPath = process.execPath, electron = process.versions.electron, env = process.env } = {}) {
  const argumenty = [fileURLToPath(import.meta.url), '--limit-min', String(limitMin)];
  if (pulsPlik) argumenty.push('--puls-plik', pulsPlik);
  if (pulsLimitS) argumenty.push('--puls-limit-s', String(pulsLimitS));
  if (plakietkaPlik) argumenty.push('--plakietka-plik', plakietkaPlik);
  if (plakietkaPlik && plakietkaLimitS) argumenty.push('--plakietka-limit-s', String(plakietkaLimitS));
  const e = { ...env, LIVE_RUNTIME: s.runtime, LIVE_OBS: s.obs, LIVE_ADRES: s.adres };
  if (electron) e.ELECTRON_RUN_AS_NODE = '1';
  return { plik: execPath, argumenty, env: e };
}

const godzina = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * Stan strażnika z pliku. „Czuwa” = stan 'czuwa', proces żyje i znak życia w pliku jest świeży (sam PID nie
 * wystarcza: po restarcie komputera ten sam numer może dostać inny program).
 * @param {ReturnType<typeof sciezki>} s
 * @param {number} [teraz]
 */
export function stanStraznika(s, teraz = Date.now()) {
  const stan = czytajJson(s.straznik);
  if (!stan) return { czuwa: false };
  const tetno = Date.parse(stan.tetnoIso ?? '');
  const swieze = Number.isFinite(tetno) && teraz - tetno < WAZNOSC_TETNA_MS;
  return { ...stan, czuwa: stan.stan === 'czuwa' && swieze && czyProcesZyje(stan.pid) };
}

// ---------- proces ----------

/** Czas ostatniej zmiany pliku w ms albo null, gdy pliku nie ma. @param {string} plik */
function czasZmianyPliku(plik) {
  try { return fs.statSync(plik).mtimeMs; } catch { return null; }
}

/** Argumenty procesu strażnika (eksport dla testów). @param {string[]} argv */
export function argumentyProcesu(argv) {
  const o = {
    limitMin: LIMIT_DOMYSLNY_MIN, pulsPlik: null, pulsLimitS: LIMIT_PULSU_MS / 1000,
    plakietkaPlik: null, plakietkaLimitS: LIMIT_PLAKIETKI_MS / 1000, okresMs: 2000,
  };
  const klucze = { '--limit-min': 'limitMin', '--puls-limit-s': 'pulsLimitS', '--plakietka-limit-s': 'plakietkaLimitS', '--okres-ms': 'okresMs' };
  const pliki = { '--puls-plik': 'pulsPlik', '--plakietka-plik': 'plakietkaPlik' };
  for (let i = 0; i < argv.length; i++) {
    if (pliki[argv[i]]) {
      const plik = argv[++i];
      if (!plik || plik.startsWith('--')) throw new Error(`straznik: ${argv[i - 1]} wymaga ścieżki pliku`);
      o[pliki[argv[i - 1]]] = plik;
    } else if (klucze[argv[i]]) {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`straznik: ${argv[i - 1]} musi być liczbą dodatnią`);
      o[klucze[argv[i - 1]]] = n;
    } else throw new Error(`straznik: nieznany argument ${argv[i]}`);
  }
  return o;
}

async function glowna() {
  const o = argumentyProcesu(process.argv.slice(2));
  const s = sciezki();
  fs.mkdirSync(s.runtime, { recursive: true });
  const dziennik = (tekst) => {
    try { fs.appendFileSync(s.dziennikStraznika, `${new Date().toISOString()} [${process.pid}] ${tekst}\n`); } catch { /* dziennik nie może zatrzymać strażnika */ }
  };

  const poprzedni = stanStraznika(s);
  if (poprzedni.czuwa && poprzedni.pid !== process.pid) {
    dziennik(`Inny strażnik już czuwa (PID ${poprzedni.pid}) — kończę.`);
    return 0;
  }

  const start = new Date();
  const limitDo = new Date(start.getTime() + o.limitMin * 60000);
  let ostatniZapis = 0;
  const zapiszStan = (reszta) => {
    ostatniZapis = Date.now();
    try {
      zapiszPlik(s.straznik, `${JSON.stringify({
        pid: process.pid, start: godzina(start), startIso: start.toISOString(), limitMin: o.limitMin, limitDo: godzina(limitDo),
        puls: Boolean(o.pulsPlik), plakietka: Boolean(o.plakietkaPlik), tetnoIso: new Date().toISOString(), ...reszta,
      }, null, 2)}\n`);
    } catch (e) {
      dziennik(`Nie udało się zapisać stanu: ${e?.message ?? e}`);
    }
  };

  const straznik = new Straznik({
    polacz: async () => {
      const klient = new KlientObs({ adres: s.adres, haslo: czytajHaslo(s.haslo) ?? undefined, limitPolaczeniaMs: 2000, limitZadaniaMs: 4000, subskrypcje: 0 });
      try { await klient.polacz(); } catch (e) { await klient.zamknij(); throw e; }
      return klient;
    },
    teraz: () => Date.now(),
    czyProcesDziala: () => czyObsDziala(),
    limitMs: o.limitMin * 60000,
    limitPulsuMs: o.pulsLimitS * 1000,
    czasPulsu: o.pulsPlik ? () => czasZmianyPliku(o.pulsPlik) : undefined,
    limitPlakietkiMs: o.plakietkaLimitS * 1000,
    czasPlakietki: o.plakietkaPlik ? () => czasZmianyPliku(o.plakietkaPlik) : undefined,
    dziennik,
  });

  zapiszStan({ stan: 'czuwa' });
  dziennik(`Start: limit ${o.limitMin} min (do ${godzina(limitDo)}), puls ${o.pulsPlik ? `z pliku ${o.pulsPlik}, limit ${o.pulsLimitS} s` : 'wyłączony'}, ` +
    `plakietka ${o.plakietkaPlik ? `z pliku ${o.plakietkaPlik}, limit ${o.plakietkaLimitS} s` : 'wyłączona (bez aplikacji)'}.`);

  let przerwij = false;
  process.on('SIGINT', () => { przerwij = true; });
  process.on('SIGTERM', () => { przerwij = true; });

  let powod = 'PRZERWANY';
  while (!przerwij) {
    try {
      const w = await straznik.krok();
      if (w.koniec) { powod = w.powod; break; }
    } catch (e) {
      dziennik(`Błąd obrotu: ${e?.stack ?? e}`);
    }
    if (Date.now() - ostatniZapis >= OKRES_TETNA_MS) zapiszStan({ stan: 'czuwa' });
    await new Promise((r) => setTimeout(r, o.okresMs));
  }
  await straznik.zamknij();
  zapiszStan({ stan: 'zakonczony', powod, zatrzymane: straznik.zatrzymane.map((z) => ({ co: z.co, powod: z.powod, czas: new Date(z.czas).toISOString() })), koniecIso: new Date().toISOString() });
  dziennik(`Koniec: ${powod}.`);
  return 0;
}

const uruchomionyBezposrednio = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (uruchomionyBezposrednio) {
  glowna().then((kod) => { process.exitCode = kod; }, (e) => {
    process.stderr.write(`straznik: ${e?.message ?? e}\n`);
    process.exitCode = 1;
  });
}
