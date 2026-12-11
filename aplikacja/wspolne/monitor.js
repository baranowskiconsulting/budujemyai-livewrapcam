// aplikacja/wspolne/monitor.js — stan OBS dla okna głównego i plakietki: czy OBS odpowiada, czy trwa transmisja
// i nagranie, czas, bitrate (przyrost wysłanych bajtów między odczytami), zgubione klatki, ponowne łączenie.
// Jedno stałe połączenie z OBS (bez zdarzeń), odczyt co 1–2 s. Gdy OBS nie odpowiada, opis i wskazówka pochodzą
// z tego samego kodu co `live stan` (rozpoznajObs + wynikBezObs). Hasło czyta z pliku i nigdzie go nie oddaje.
// Bez Electrona — testowalne na atrapie OBS.

import fs from 'node:fs';

import { BladObs, rozpoznajObs } from '../../src/obs.js';
import { wynikBezObs } from '../../src/polaczenie.js';
import { czytajHaslo, czytajUstawienia } from '../../src/ustawienia.js';
import { wyjscieZapisu } from '../../src/zapis-kamery.js';

/**
 * @typedef {object} Migawka
 * @property {number} czas
 * @property {{stan: string, kod?: string, komunikat: string, wskazowka?: string, moznaUruchomic: boolean}} obs
 * @property {'jest'|'utracone'|'brak'} polaczenie 'utracone' = coś trwało, a kontakt z OBS urwał się (ostatnie wartości)
 * @property {{trwa: boolean, czasMs: number, kbps: number|null, zgubione: number, wszystkie: number, laczyPonownie: boolean, przeciazenie: number}} transmisja
 * @property {{trwa: boolean, czasMs: number, bajty: number, wstrzymane: boolean, plikKamery: boolean}} nagranie
 *   `plikKamery` = obok nagrania zapisuje się osobny plik kamery (wyjście wtyczki Source Record działa)
 * @property {boolean} cosTrwa
 */

const NIC_NIE_TRWA = Object.freeze({
  transmisja: Object.freeze({ trwa: false, czasMs: 0, kbps: null, zgubione: 0, wszystkie: 0, laczyPonownie: false, przeciazenie: 0 }),
  nagranie: Object.freeze({ trwa: false, czasMs: 0, bajty: 0, wstrzymane: false, plikKamery: false }),
});

export class MonitorObs {
  /**
   * @param {object} o
   * @param {ReturnType<typeof import('../../src/ustawienia.js').sciezki>} o.s
   * @param {() => Promise<boolean|null>} o.czyProcesDziala
   * @param {() => number} [o.teraz]
   * @param {object} [o.opcjeKlienta] dodatkowe opcje KlientObs (testy)
   */
  constructor({ s, czyProcesDziala, teraz = () => Date.now(), opcjeKlienta = {} }) {
    this.o = { s, czyProcesDziala, teraz, opcjeKlienta };
    /** @type {import('../../src/obs.js').KlientObs|null} */
    this.klient = null;
    this.wersje = null;
    /** @type {Migawka|null} */
    this.ostatnia = null;
    /** Poprzedni odczyt bajtów transmisji (do bitrate). */
    this.poprzedni = null;
    /** Start potwierdzony przez polecenie, jeszcze niewidziany przez monitor (zaznaczStart). */
    this.start = null;
  }

  /**
   * Aplikacja właśnie zaczęła transmisję i/lub nagranie (polecenie potwierdziło start). Do pierwszego udanego odczytu
   * monitor uznaje je za trwające: gdy OBS zamilknie wcześniej, migawka jest „utracone”, a plakietka zostaje.
   * @param {{transmisja?: boolean, nagranie?: boolean}} co
   */
  zaznaczStart({ transmisja = false, nagranie = false } = {}) {
    if (transmisja || nagranie) this.start = { transmisja, nagranie };
  }

  /** Jeden odczyt. @returns {Promise<Migawka>} */
  async krok() {
    const { s, czyProcesDziala, teraz, opcjeKlienta } = this.o;
    const t = teraz();
    let tr, ng, kamera = null;
    // Dwie próby: gdy stare połączenie urwało się między odczytami, druga łączy od nowa i rozpoznaje stan OBS.
    for (let proba = 0; ; proba++) {
      if (!this.klient?.polaczony) {
        this.klient = null;
        const r = await rozpoznajObs({
          adres: s.adres, haslo: czytajHaslo(s.haslo) ?? undefined, czyProcesDziala,
          opcjeKlienta: { limitPolaczeniaMs: 1500, limitZadaniaMs: 3000, subskrypcje: 0, ...opcjeKlienta },
        });
        if (r.stan !== 'odpowiada') return this.#bezObs(t, r.stan, wynikBezObs(r, s));
        this.klient = r.klient;
        this.wersje = r.wersje;
      }
      try {
        tr = await this.klient.zadanie('GetStreamStatus');
        ng = await this.klient.zadanie('GetRecordStatus');
        // Plik kamery: wyjście wtyczki istnieje tylko w trakcie nagrania; jego brak to zwykły stan, nie błąd.
        // Osobny odczyt z własną obsługą błędu: kłopot z nim nie może wyglądać jak utrata kontaktu z OBS.
        // Przy wyłączonym zapisie pliku kamery w ogóle o nie nie pytamy.
        kamera = null;
        if (ng.outputActive && czytajUstawienia(s.ustawienia).zapisKamery !== false) {
          try { kamera = await wyjscieZapisu(this.klient); } catch { kamera = null; }
        }
        break;
      } catch (e) {
        if (!(e instanceof BladObs)) throw e;
        await this.klient?.zamknij();
        this.klient = null;
        if (proba >= 1) return this.#bezObs(t, 'milczy', { kod: e.kod, komunikat: 'Połączenie z OBS urwało się. Łączę ponownie…' });
      }
    }

    this.start = null; // od teraz liczy się to, co OBS mówi
    let kbps = null;
    if (tr.outputActive && this.poprzedni && t > this.poprzedni.t && tr.outputBytes >= this.poprzedni.bajty) {
      kbps = Math.round(((tr.outputBytes - this.poprzedni.bajty) * 8) / (t - this.poprzedni.t));
    }
    this.poprzedni = tr.outputActive ? { t, bajty: tr.outputBytes } : null;

    /** @type {Migawka} */
    const m = {
      czas: t,
      obs: {
        stan: 'odpowiada',
        komunikat: `OBS działa i odpowiada (OBS ${this.wersje?.obsStudioVersion ?? '?'}, obs-websocket ${this.wersje?.obsWebSocketVersion ?? '?'}).`,
        moznaUruchomic: false,
      },
      polaczenie: 'jest',
      transmisja: {
        trwa: Boolean(tr.outputActive),
        czasMs: tr.outputDuration ?? 0,
        kbps,
        zgubione: tr.outputSkippedFrames ?? 0,
        wszystkie: tr.outputTotalFrames ?? 0,
        laczyPonownie: Boolean(tr.outputReconnecting),
        przeciazenie: tr.outputCongestion ?? 0,
      },
      nagranie: {
        trwa: Boolean(ng.outputActive),
        czasMs: ng.outputDuration ?? 0,
        bajty: ng.outputBytes ?? 0,
        wstrzymane: Boolean(ng.outputPaused),
        plikKamery: Boolean(kamera?.outputActive),
      },
      cosTrwa: Boolean(tr.outputActive || ng.outputActive),
    };
    this.ostatnia = m;
    return m;
  }

  /**
   * Migawka bez odpowiedzi OBS. Gdy przed chwilą coś trwało, a OBS nie zniknął (proces żyje), zostają ostatnie
   * wartości z `polaczenie: 'utracone'` — plakietka zostaje na ekranie i mówi, że łączy ponownie.
   */
  #bezObs(t, stan, w) {
    const { s } = this.o;
    let wczesniej = this.ostatnia;
    if (!wczesniej?.cosTrwa && this.start) {
      wczesniej = {
        transmisja: { ...NIC_NIE_TRWA.transmisja, trwa: this.start.transmisja },
        nagranie: { ...NIC_NIE_TRWA.nagranie, trwa: this.start.nagranie },
        cosTrwa: true,
      };
    }
    if (stan === 'nie-dziala') this.start = null;
    const utracone = Boolean(wczesniej?.cosTrwa) && stan !== 'nie-dziala';
    this.poprzedni = null;
    /** @type {Migawka} */
    const m = {
      czas: t,
      obs: {
        stan,
        kod: w.kod,
        komunikat: w.komunikat,
        ...(w.wskazowka ? { wskazowka: w.wskazowka } : {}),
        moznaUruchomic: stan === 'nie-dziala' && fs.existsSync(s.plikStartowy) && fs.existsSync(s.obsExe),
      },
      polaczenie: utracone ? 'utracone' : 'brak',
      transmisja: utracone ? { ...wczesniej.transmisja, kbps: null } : { ...NIC_NIE_TRWA.transmisja },
      nagranie: utracone ? { ...wczesniej.nagranie } : { ...NIC_NIE_TRWA.nagranie },
      cosTrwa: utracone,
    };
    this.ostatnia = utracone ? { ...m, cosTrwa: true } : m;
    return m;
  }

  /** Zamyka połączenie z OBS. */
  async zamknij() {
    await this.klient?.zamknij();
    this.klient = null;
  }
}
