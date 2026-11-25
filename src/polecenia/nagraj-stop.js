// live nagraj-stop — kończy nagranie lokalne. Gdy nagranie nie trwa, kończy się powodzeniem.

import { czekajAz, zObs } from '../polaczenie.js';
import { czytajJson, zapiszPlik } from '../ustawienia.js';

export const opis = {
  nazwa: 'nagraj-stop',
  opis: 'kończy nagranie lokalne i podaje ścieżkę pliku',
  argumenty: {},
};

export async function wykonaj(_arg, k) {
  return zObs(k, async (klient) => {
    if (!(await klient.zadanie('GetRecordStatus')).outputActive) {
      return { ok: true, komunikat: 'Nagranie nie trwa.', dane: { zatrzymane: false, plik: null } };
    }
    const plik = (await klient.zadanie('StopRecord')).outputPath ?? null;
    const skonczone = await czekajAz(k, async () => !(await klient.zadanie('GetRecordStatus')).outputActive, 15000);
    const sesja = czytajJson(k.s.sesja);
    if (sesja?.nagranieZeStartu) zapiszPlik(k.s.sesja, `${JSON.stringify({ ...sesja, nagranieZeStartu: false }, null, 2)}\n`);
    const transmisja = await klient.zadanie('GetStreamStatus');
    return {
      ok: true,
      komunikat: `Nagranie zakończone: ${plik ?? '(OBS nie podał ścieżki)'}.`,
      linie: transmisja.outputActive ? ['Transmisja trwa dalej. Koniec transmisji: „live stop”.'] : [],
      ostrzezenia: skonczone ? [] : ['OBS nie potwierdził końca nagrania w 15 s. Sprawdź „live stan”.'],
      dane: { zatrzymane: Boolean(skonczone), plik },
    };
  });
}
