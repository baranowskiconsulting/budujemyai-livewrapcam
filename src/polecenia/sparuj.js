// live sparuj [plik] — dopasowuje pliki kamery do nagrań: nazwa jak główny plik, pomiar przesunięcia po dźwięku, opis
// `.kamera.json`. Zwykle robi to samo `live nagraj-stop` / `live stop`; to polecenie jest na zaległe pary (nagranie
// zatrzymane przez strażnika albo w samym OBS, pomiar odłożony na czas transmisji, brak ffmpeg).
//
// Działa bez OBS. Gdy OBS akurat odpowiada, polecenie krótko go pyta, co trwa (same odczyty): w trakcie nagrania
// niczego nie rusza (plik kamery jest jeszcze zapisywany), a w trakcie transmisji tylko nazywa pliki — pomiar, czyli
// ffmpeg, czeka na jej koniec.

import fs from 'node:fs';
import path from 'node:path';

import { BladObs, rozpoznajObs } from '../obs.js';
import { plikiKameryBezPary, sparujPonownie, sparujZalegle } from '../para.js';
import { czytajHaslo, czytajUstawienia, folderNagran } from '../ustawienia.js';
import { BladLive, liczba, wynikZBledu } from '../wynik.js';

export const opis = {
  nazwa: 'sparuj',
  opis: 'dopasowuje pliki kamery do nagrań (nazwa, przesunięcie, opis .kamera.json); działa bez OBS',
  pozycyjne: ['plik'],
  argumenty: {},
  przyklady: ['live sparuj', 'live sparuj "C:\\OBS-BudujemyAI\\nagrania\\2026-12-11 10-00-00.mp4"'],
};

function liniaPary(p) {
  const glowny = path.basename(p.plikGlowny);
  if (p.blad) return `${glowny}: nie udało się dopasować pary.`;
  if (!p.plikKamery) return `${glowny}: bez pliku kamery.`;
  const pomiar = p.metoda === 'dzwiek' ? `przesunięcie ${liczba(p.przesuniecieMs, 0)} ms (pewność: ${p.pewnosc === 'wysoka' ? 'wysoka' : 'średnia'})`
    : p.metoda === 'dlugosc' ? `przesunięcie ok. ${liczba(p.przesuniecieMs, 0)} ms (tylko z długości plików)`
      : p.metoda === 'odlozone' ? 'przesunięcie zmierzę po końcu transmisji'
        : 'przesunięcie niezmierzone';
  return `${glowny} + ${path.basename(p.plikKamery)}: ${pomiar}.`;
}

/**
 * Co teraz trwa w OBS — krótki odczyt, o ile OBS odpowiada. Gdy OBS nie działa albo milczy: nic nie trwa.
 * @returns {Promise<{transmisja: boolean, nagranie: boolean}>}
 */
async function coTrwaWObs(k) {
  const nic = { transmisja: false, nagranie: false };
  let r;
  try {
    r = await rozpoznajObs({
      adres: k.s.adres, haslo: czytajHaslo(k.s.haslo) ?? undefined, czyProcesDziala: k.czyProcesDziala,
      opcjeKlienta: { limitPolaczeniaMs: 1500, limitZadaniaMs: 2000, subskrypcje: 0, ...(k.opcjeKlienta ?? {}) },
    });
  } catch {
    return nic;
  }
  if (r.stan !== 'odpowiada') return nic;
  try {
    return {
      transmisja: Boolean((await r.klient.zadanie('GetStreamStatus')).outputActive),
      nagranie: Boolean((await r.klient.zadanie('GetRecordStatus')).outputActive),
    };
  } catch (e) {
    if (!(e instanceof BladObs)) throw e;
    return nic;
  } finally {
    await r.klient.zamknij();
  }
}

export async function wykonaj(arg, k) {
  try {
    let plik = null;
    if (arg.plik) {
      plik = path.resolve(arg.plik);
      if (!fs.existsSync(plik)) throw new BladLive('BRAK_PLIKU', `Nie ma pliku ${plik}.`, { wskazowka: 'Podaj ścieżkę głównego nagrania (pliku bez „.kamera” w nazwie).' });
      if (/\.kamera(-\d+)?\.[^.]+$/i.test(plik)) throw new BladLive('ZLE_ARGUMENTY', 'Podaj główne nagranie, nie plik kamery.', { uzycie: true });
    }
    const trwa = await coTrwaWObs(k);
    if (trwa.nagranie) {
      return {
        ok: true,
        komunikat: 'Trwa nagranie — niczego teraz nie dopasowuję (plik kamery jest jeszcze zapisywany).',
        wskazowka: 'Parę plików dopasuje koniec nagrania („live nagraj-stop” albo „live stop”); zaległe pary: „live sparuj” po nagraniu.',
        dane: { pary: [], bezPary: [], nagranieTrwa: true },
      };
    }
    const odlozPomiar = trwa.transmisja;
    const folder = plik ? path.dirname(plik) : folderNagran(czytajUstawienia(k.s.ustawienia), k.s);
    const pary = plik
      ? [await sparujPonownie(k, plik, { odlozPomiar })]
      : await sparujZalegle(k, folder, { ponowBrak: true, odlozPomiar });
    const dopasowane = pary.filter((p) => p.plikKamery);
    // pliki kamery, które zostały bez pary: bez pasującego głównego nagrania albo dopiero co zapisane
    const bezPary = plik ? [] : plikiKameryBezPary(folder);
    const ostrzezenia = pary.flatMap((p) => p.ostrzezenia);
    if (bezPary.length) {
      ostrzezenia.push(`Pliki kamery bez pary (${bezPary.length}): ${bezPary.join(', ')}. Nie znalazłem do nich głównego nagrania o znaczniku czasu do 5 s wcześniej (albo plik jest świeżo zapisany — wtedy powtórz za chwilę). Żeby wskazać parę ręcznie, nadaj plikowi kamery nazwę „<nazwa nagrania>.kamera.mp4” i uruchom „live sparuj <plik nagrania>”.`);
    }
    if (odlozPomiar) ostrzezenia.push('Trwa transmisja — przesunięć nie mierzę. Powtórz „live sparuj” po jej końcu (zrobi to też „live stop”).');
    const komunikat = pary.length === 0
      ? (bezPary.length ? 'Nie dopasowałem żadnej pary — zostały pliki kamery bez pary.' : 'Nie ma zaległych par: każdy plik kamery ma już swój opis.')
      : `Dopasowane pary: ${dopasowane.length}${pary.length > dopasowane.length ? ` (bez pliku kamery albo nieudane: ${pary.length - dopasowane.length})` : ''}.`;
    return {
      ok: true,
      komunikat,
      linie: pary.map(liniaPary),
      ostrzezenia,
      dane: { pary: pary.map(({ ostrzezenia: _o, ...p }) => p), bezPary },
    };
  } catch (e) {
    return wynikZBledu(e);
  }
}
