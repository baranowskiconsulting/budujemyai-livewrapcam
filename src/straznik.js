#!/usr/bin/env node
// src/straznik.js — strażnik końca transmisji. Osobny proces: pilnuje, żeby transmisja i nagranie nie trwały
// bez nadzoru. Zatrzymuje je WYŁĄCZNIE poleceniami StopStream / StopRecord — nigdy nie zamyka OBS.
//
// Kiedy zatrzymuje:
//   1. po limicie czasu (domyślnie 4 h od startu strażnika): transmisję i nagranie;
//   2. po utracie sygnału życia: gdy podano plik pulsu (--puls-plik), a nikt go nie odświeżył przez --puls-limit-s
//      (domyślnie 30 s) — transmisję; nagranie lokalne trwa dalej. Plik pulsu odświeża plakietka „NA ŻYWO” (etap 2);
//   3. po 120 s bez połączenia transmisji z serwerem (OBS cały czas „łączy ponownie”): transmisję; nagranie trwa dalej.
//
// Czego nie umie: gdy sam strażnik przez 120 s nie może połączyć się ze sterowaniem OBS, a proces OBS żyje, zapisuje
// alarm w dzienniku i próbuje dalej — bez sterowania nie da się nic zatrzymać, a OBS nie wolno zabijać.
//
// Kończy pracę, gdy nic już nie trwa, gdy OBS został zamknięty albo po wykonaniu zatrzymania.
//
// Uruchomienie: node src/straznik.js [--limit-min 240] [--puls-plik <plik>] [--puls-limit-s 30] [--okres-ms 2000]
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
   * @param {number} [o.limitBezPolaczeniaMs]
   * @param {number} [o.czasNaStartMs]
   * @param {(tekst: string) => void} [o.dziennik]
   */
  constructor({ polacz, teraz, czyProcesDziala, limitMs, czasPulsu, limitPulsuMs = LIMIT_PULSU_MS,
    limitBezPolaczeniaMs = LIMIT_BEZ_POLACZENIA_MS, czasNaStartMs = CZAS_NA_START_MS, dziennik = () => {} }) {
    this.o = { polacz, teraz, czyProcesDziala, limitMs, czasPulsu, limitPulsuMs, limitBezPolaczeniaMs, czasNaStartMs, dziennik };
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
    const { teraz, limitMs, limitBezPolaczeniaMs, czasNaStartMs, limitPulsuMs, czasPulsu, dziennik } = this.o;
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

/**
 * Uruchamia strażnika jako osobny proces w tle, jeśli jeszcze nie czuwa.
 * @param {ReturnType<typeof sciezki>} s
 * @param {{limitMin?: number, pulsPlik?: string, pulsLimitS?: number}} [o]
 * @returns {Promise<{uruchomiony: boolean, pid?: number, opis: string}>}
 */
export async function uruchomStraznikaWTle(s, { limitMin = LIMIT_DOMYSLNY_MIN, pulsPlik, pulsLimitS } = {}) {
  const stan = stanStraznika(s);
  if (stan.czuwa) {
    return { uruchomiony: false, pid: stan.pid, opis: `Strażnik już czuwa (od ${stan.start}, zakończy transmisję i nagranie najpóźniej o ${stan.limitDo}).` };
  }
  const argumenty = [fileURLToPath(import.meta.url), '--limit-min', String(limitMin)];
  if (pulsPlik) argumenty.push('--puls-plik', pulsPlik);
  if (pulsLimitS) argumenty.push('--puls-limit-s', String(pulsLimitS));
  const proces = spawn(process.execPath, argumenty, {
    detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, LIVE_RUNTIME: s.runtime, LIVE_OBS: s.obs, LIVE_ADRES: s.adres },
  });
  proces.unref();
  const limitDo = new Date(Date.now() + limitMin * 60000);
  return { uruchomiony: true, pid: proces.pid, opis: `Strażnik uruchomiony: zakończy transmisję i nagranie najpóźniej o ${godzina(limitDo)}.` };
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

function argumentyProcesu(argv) {
  const o = { limitMin: LIMIT_DOMYSLNY_MIN, pulsPlik: null, pulsLimitS: LIMIT_PULSU_MS / 1000, okresMs: 2000 };
  const klucze = { '--limit-min': 'limitMin', '--puls-limit-s': 'pulsLimitS', '--okres-ms': 'okresMs' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--puls-plik') o.pulsPlik = argv[++i];
    else if (klucze[argv[i]]) {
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
        puls: Boolean(o.pulsPlik), tetnoIso: new Date().toISOString(), ...reszta,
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
    czasPulsu: o.pulsPlik ? () => { try { return fs.statSync(o.pulsPlik).mtimeMs; } catch { return null; } } : undefined,
    dziennik,
  });

  zapiszStan({ stan: 'czuwa' });
  dziennik(`Start: limit ${o.limitMin} min (do ${godzina(limitDo)}), puls ${o.pulsPlik ? `z pliku ${o.pulsPlik}, limit ${o.pulsLimitS} s` : 'wyłączony'}.`);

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
