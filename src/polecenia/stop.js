// live stop — kończy transmisję (i nagranie zaczęte razem z nią przez „live start --nagrywaj”).
// Bezpieczne do wielokrotnego wołania: gdy nic nie trwa, kończy się powodzeniem.

import { czekajAz, zObs } from '../polaczenie.js';
import { czytajJson, zapiszPlik } from '../ustawienia.js';

export const opis = {
  nazwa: 'stop',
  opis: 'kończy transmisję i nagranie zaczęte razem z nią',
  argumenty: {
    'zostaw-nagranie': { typ: 'flaga', opis: 'zakończ tylko transmisję, nagranie lokalne niech trwa' },
  },
};

export async function wykonaj(arg, k) {
  return zObs(k, async (klient) => {
    const sesja = czytajJson(k.s.sesja) ?? {};
    const transmisja = await klient.zadanie('GetStreamStatus');
    const nagranie = await klient.zadanie('GetRecordStatus');
    const linie = [];
    const ostrzezenia = [];
    const dane = { transmisjaZatrzymana: false, nagranieZatrzymane: false, plik: null };

    if (transmisja.outputActive) {
      await klient.zadanie('StopStream');
      const skonczona = await czekajAz(k, async () => !(await klient.zadanie('GetStreamStatus')).outputActive, 20000);
      dane.transmisjaZatrzymana = Boolean(skonczona);
      if (!skonczona) ostrzezenia.push('OBS nie potwierdził końca transmisji w 20 s. Sprawdź „live stan” i okno OBS.');
    }

    if (nagranie.outputActive) {
      if (sesja.nagranieZeStartu && !arg['zostaw-nagranie']) {
        dane.plik = (await klient.zadanie('StopRecord')).outputPath ?? null;
        dane.nagranieZatrzymane = Boolean(await czekajAz(k, async () => !(await klient.zadanie('GetRecordStatus')).outputActive, 15000));
        linie.push(`Nagranie zakończone: ${dane.plik ?? '(OBS nie podał ścieżki)'}.`);
      } else {
        linie.push('Nagranie lokalne trwa dalej. Koniec nagrania: „live nagraj-stop”.');
      }
    }
    if (sesja.nagranieZeStartu !== undefined || sesja.transmisjaOd) {
      zapiszPlik(k.s.sesja, `${JSON.stringify({ ...sesja, transmisjaOd: null, nagranieZeStartu: sesja.nagranieZeStartu && !dane.nagranieZatrzymane && nagranie.outputActive }, null, 2)}\n`);
    }

    const komunikat = transmisja.outputActive
      ? (dane.transmisjaZatrzymana ? 'Transmisja zakończona.' : 'Wysłałem polecenie końca transmisji.')
      : 'Transmisja nie trwa.';
    return { ok: true, komunikat, linie, ostrzezenia, dane };
  });
}
