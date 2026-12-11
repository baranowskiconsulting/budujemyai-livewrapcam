// src/nagranie.js — wspólne kroki poleceń wokół nagrania (nagraj, start, probka, nagraj-stop, stop): filtr zapisu kamery
// zakładany przed startem i zdejmowany, gdy nic już nie trwa, oraz koniec nagrania z dopasowaniem pary plików.
//
// Zasady:
//  - nic stąd nie blokuje ani nie przerywa transmisji i nagrania; każdy kłopot z plikiem kamery (także nieprzewidziany
//    błąd programu) wraca jako ostrzeżenie,
//  - filtr zakładamy tylko wtedy, gdy nie trwa ani transmisja, ani nagranie; w trakcie niczego przy wtyczce nie ruszamy,
//  - filtr zdejmujemy tylko po świeżym odczycie „nic nie trwa” (robi to zdejmijFiltrZapisu) i po pauzie od końca nagrania.

import path from 'node:path';

import { sparuj, sparujZalegle } from './para.js';
import { czekajAz } from './polaczenie.js';
import { NAZWY } from './scena.js';
import { liczba } from './wynik.js';
import {
  BRAK_WTYCZKI, PAUZA_PO_ZDJECIU_MS, ZAPIS, cosTrwa, czekajNaKoniecZapisu, filtrZapisu, plikKameryWTrakcie,
  potwierdzZapisKamery, stanZapisuKamery, zalozFiltrZapisu, zdejmijFiltrZapisu,
} from './zapis-kamery.js';

/** Tyle czekamy po końcu nagrania albo transmisji, zanim zdejmiemy filtr (wtyczka kończy wtedy własne porządki). */
export const PAUZA_PRZED_ZDJECIEM_MS = 1000;

/** Limit każdego z dwóch odczytów przed końcem nagrania — koniec nagrania nie może na nie czekać. */
export const LIMIT_ODCZYTU_PRZED_STOPEM_MS = 1000;

const PUSTE = () => ({ linie: [], ostrzezenia: [] });
const opisBledu = (e) => String(e?.message ?? e);

/**
 * Przed startem nagrania albo transmisji: zakłada filtr zapisu kamery, gdy się da — tylko wtedy, gdy nic jeszcze nie
 * trwa. Każdy błąd zamienia na ostrzeżenie. Gdy zapis jest wyłączony w ustawieniach, tylko zdejmuje filtr, jeśli
 * został, i nic nie mówi (mówi o tym `live stan`).
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {import('./obs.js').KlientObs} klient
 * @param {object} ustawienia
 * @returns {Promise<{gotowe: boolean, linie: string[], ostrzezenia: string[]}>} `gotowe` = filtr czeka na nagranie
 */
export async function zacznijZapisKamery(k, klient, ustawienia) {
  const w = { gotowe: false, ...PUSTE() };
  try {
    if (ustawienia.zapisKamery === false) {
      // Wyłącznik ma działać także wtedy, gdy w OBS został filtr z wcześniejszego nagrania: bez tego wtyczka nagrałaby plik.
      if (await zdejmijFiltrZapisu(klient) === 'zdjety') await k.czekaj(PAUZA_PO_ZDJECIU_MS);
      return w;
    }
    const st = await stanZapisuKamery(klient, NAZWY.okienko);
    if (!st.wtyczka) { w.ostrzezenia.push(`Plik kamery nie powstanie: ${BRAK_WTYCZKI}`); return w; }
    if (!st.zrodlo) { w.ostrzezenia.push(`Plik kamery nie powstanie: scena nie jest przygotowana (brak źródła „${ZAPIS.zrodlo}” w scenie „${NAZWY.okienko}”). Uruchom „live przygotuj” (gdy nic nie trwa).`); return w; }
    if (st.nagrywa) { w.gotowe = true; return w; }
    if (await cosTrwa(klient)) {
      // Filtr założony przed transmisją zostaje taki, jaki jest. Bez niego pliku kamery nie będzie: w trakcie
      // transmisji albo nagrania nie zakładamy filtra wtyczki.
      if (st.filtr) w.gotowe = true;
      else w.ostrzezenia.push('Plik kamery nie powstanie — filtr zakłada się tylko, gdy nic nie trwa (transmisja albo nagranie zaczęły się bez niego).');
      return w;
    }
    const { recordDirectory } = await klient.zadanie('GetRecordDirectory');
    const stan = await zalozFiltrZapisu(klient, recordDirectory, { czekaj: k.czekaj });
    if (stan === 'zajety') {
      w.ostrzezenia.push('Plik kamery nie powstanie: poprzedni plik kamery jeszcze się zamyka. Odczekaj chwilę przed następnym nagraniem.');
      return w;
    }
    if (stan === 'trwa') {
      w.ostrzezenia.push('Plik kamery nie powstanie — filtr zakłada się tylko, gdy nic nie trwa.');
      return w;
    }
    w.gotowe = true;
    if (!(st.obraz?.w > 0)) w.ostrzezenia.push(`Źródło „${ZAPIS.zrodlo}” nie daje obrazu — plik kamery ruszy dopiero, gdy kamera się odezwie. Sprawdź, czy NVIDIA Broadcast działa.`);
  } catch (e) {
    w.gotowe = false;
    w.ostrzezenia.push(`Plik kamery nie powstanie: przygotowanie filtra „${ZAPIS.filtr}” nie powiodło się (${opisBledu(e)}).`);
  }
  return w;
}

/**
 * Po starcie nagrania: sprawdza, czy plik kamery naprawdę ruszył. Nie rzuca.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {import('./obs.js').KlientObs} klient
 * @param {{gotowe: boolean}} przygotowanie wynik zacznijZapisKamery
 * @returns {Promise<{rusza: boolean, linie: string[], ostrzezenia: string[]}>}
 */
export async function potwierdzStartZapisu(k, klient, przygotowanie) {
  const w = { rusza: false, ...PUSTE() };
  if (!przygotowanie?.gotowe) return w;
  try {
    const p = await potwierdzZapisKamery(k, klient);
    w.rusza = p.rusza;
    if (p.rusza) w.linie.push(`Plik kamery: nagrywa${p.plik ? ` (${path.basename(p.plik)})` : ''}.`);
    else w.ostrzezenia.push('Plik kamery nie ruszył w 4 s — główne nagranie trwa normalnie. Sprawdź „live stan”; przyczyna będzie w dzienniku OBS.');
  } catch (e) {
    w.ostrzezenia.push(`Nie sprawdziłem, czy plik kamery ruszył (${opisBledu(e)}).`);
  }
  return w;
}

/** Opis pary dla człowieka: linia z plikiem kamery i przesunięciem. */
function liniaPary(para) {
  const skad = para.metoda === 'dzwiek'
    ? ` (zaczyna się ${liczba(Math.abs(para.przesuniecieMs), 0)} ms ${para.przesuniecieMs >= 0 ? 'po głównym nagraniu' : 'przed głównym nagraniem'}; opis: ${path.basename(para.opis)})`
    : para.metoda === 'odlozone' ? ' (przesunięcie zmierzę po końcu transmisji)'
      : '';
  return `Plik kamery: ${para.plikKamery}${skad}.`;
}

/** Odczyt sprzed końca nagrania: żaden błąd (ani milczenie OBS) nie może zatrzymać StopRecord. */
async function odczytPrzedStopem(fn, zapas) {
  try { return await fn(); } catch { return zapas; }
}

/**
 * Kończy nagranie OBS i domyka plik kamery: ścieżka pliku kamery odczytana PRZED końcem nagrania (krótki limit),
 * stop, `poStopie` (np. zapis pliku sesji), czekanie na zamknięcie pliku kamery, zdjęcie filtra (gdy nic już nie trwa),
 * para (nazwa i opis `.kamera.json`). Rzuca tylko to, co rzuciłoby samo StopRecord albo `poStopie`; wszystko wokół
 * pliku kamery wraca jako ostrzeżenia.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {import('./obs.js').KlientObs} klient
 * @param {{poStopie?: (stop: {plik: string|null, zatrzymane: boolean}) => void|Promise<void>}} [o]
 * @returns {Promise<{plik: string|null, zatrzymane: boolean, plikKamery: string|null, linie: string[], ostrzezenia: string[]}>}
 */
export async function zakonczNagranie(k, klient, { poStopie = null } = {}) {
  const w = { plik: null, zatrzymane: false, plikKamery: null, ...PUSTE() };
  // dwa osobne odczyty: gdy OBS nie poda ścieżki pliku kamery, filtr i tak mówi, że plik kamery był w grze
  const limit = { limitMs: LIMIT_ODCZYTU_PRZED_STOPEM_MS };
  const przed = {
    plik: await odczytPrzedStopem(() => plikKameryWTrakcie(klient, limit), null),
    filtr: await odczytPrzedStopem(async () => Boolean(await filtrZapisu(klient, limit)), false),
  };

  w.plik = (await klient.zadanie('StopRecord')).outputPath ?? null;
  w.zatrzymane = Boolean(await czekajAz(k, async () => !(await klient.zadanie('GetRecordStatus')).outputActive, 15000));
  if (poStopie) await poStopie({ plik: w.plik, zatrzymane: w.zatrzymane });
  if (!przed.plik && !przed.filtr) return w; // nagranie bez pliku kamery

  try {
    const zamkniety = await czekajNaKoniecZapisu(k, klient);
    if (!zamkniety) w.ostrzezenia.push('OBS nie zamknął pliku kamery w 15 s. Parę plików dopasuje później „live sparuj”.');
    // Filtr zdejmujemy PRZED dopasowaniem pary (pomiar trwa sekundy, a w tym czasie coś może ruszyć);
    // zdejmijFiltrZapisu samo sprawdza tuż przed zdjęciem, że nie trwa transmisja ani nagranie.
    if (zamkniety && w.zatrzymane && !(await cosTrwa(klient))) {
      await k.czekaj(PAUZA_PRZED_ZDJECIEM_MS);
      await zdejmijFiltrZapisu(klient);
    }
    const transmisja = Boolean((await klient.zadanie('GetStreamStatus')).outputActive);
    if (zamkniety && w.plik) {
      const para = await sparuj(k, w.plik, { plikZObs: przed.plik, odlozPomiar: transmisja });
      w.plikKamery = para.plikKamery;
      if (para.plikKamery) w.linie.push(liniaPary(para));
      w.ostrzezenia.push(...para.ostrzezenia);
      if (!transmisja) dopiszZalegle(w, await sparujZalegle(k, path.dirname(w.plik), { minWiekMs: 0 }));
    } else if (zamkniety) {
      w.ostrzezenia.push('OBS nie podał ścieżki nagrania, więc nie dopasowałem pliku kamery. Zrobi to „live sparuj”.');
    }
  } catch (e) {
    w.ostrzezenia.push(`Nie domknąłem pliku kamery (${opisBledu(e)}). Parę plików dopasuje „live sparuj”.`);
  }
  return w;
}

function dopiszZalegle(w, zalegle) {
  for (const para of zalegle) {
    if (para.plikKamery) w.linie.push(`Zaległa para: ${liniaPary(para)}`);
    w.ostrzezenia.push(...para.ostrzezenia);
  }
}

/**
 * Porządki, gdy nie trwa ani transmisja, ani nagranie: zdejmuje filtr zapisu kamery, który został (transmisja bez
 * nagrania, zatrzymanie przez strażnika, awaria), i dopasowuje zaległe pary plików. Gdy coś trwa, nic nie robi. Nie rzuca.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {import('./obs.js').KlientObs} klient
 * @returns {Promise<{linie: string[], ostrzezenia: string[]}>}
 */
export async function posprzatajZapisKamery(k, klient) {
  const w = PUSTE();
  try {
    if (await cosTrwa(klient)) return w;
    if (await filtrZapisu(klient)) {
      if (!(await czekajNaKoniecZapisu(k, klient, 5000))) {
        w.ostrzezenia.push(`Plik kamery jeszcze się zamyka — filtr „${ZAPIS.filtr}” zostaje do następnego polecenia.`);
        return w;
      }
      await k.czekaj(PAUZA_PRZED_ZDJECIEM_MS);
      // świeży odczyt „nic nie trwa” jest w zdejmijFiltrZapisu; gdy coś ruszyło w czasie czekania, filtr zostaje
      if (await zdejmijFiltrZapisu(klient) === 'trwa') return w;
    }
    if (await cosTrwa(klient)) return w;
    const { recordDirectory } = await klient.zadanie('GetRecordDirectory');
    if (recordDirectory) dopiszZalegle(w, await sparujZalegle(k, recordDirectory, { minWiekMs: 0 }));
  } catch (e) {
    w.ostrzezenia.push(`Porządki po pliku kamery nie powiodły się (${opisBledu(e)}).`);
  }
  return w;
}
