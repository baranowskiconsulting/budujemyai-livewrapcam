// live nagraj — zaczyna nagranie lokalne w OBS, bez YouTube. Strażnik pilnuje limitu czasu tak jak przy transmisji.

import { czekajAz, zObs } from '../polaczenie.js';
import { kontrolaObrazu, WSKAZOWKA_OBRAZU } from '../scena.js';
import { odmowaStraznika } from '../straznik.js';
import { czytajUstawienia } from '../ustawienia.js';
import { BladLive } from '../wynik.js';

export const opis = {
  nazwa: 'nagraj',
  opis: 'zaczyna nagranie lokalne w OBS (bez YouTube)',
  argumenty: {
    'limit-godzin': { typ: 'liczba', min: 0.05, maks: 12, opis: 'po ilu godzinach strażnik kończy nagranie (domyślnie z ustawień: 4)' },
  },
};

export async function wykonaj(arg, k) {
  const ustawienia = czytajUstawienia(k.s.ustawienia);
  const limitGodzin = arg['limit-godzin'] ?? ustawienia.limitGodzin;
  return zObs(k, async (klient) => {
    if ((await klient.zadanie('GetRecordStatus')).outputActive) {
      return { ok: true, komunikat: 'Nagranie już trwa.', wskazowka: 'Koniec nagrania: „live nagraj-stop”.', dane: { nagranie: true, rozpoczete: false } };
    }
    // Obraz OBS musi pasować do zapisanego układu (np. układ zmieniony przy wyłączonym OBS) — inaczej nagranie miałoby zły rozmiar.
    const obraz = await kontrolaObrazu(klient, ustawienia);
    if (obraz) throw new BladLive('ZLY_OBRAZ', `Nie zaczynam nagrania: ${obraz}`, { wskazowka: WSKAZOWKA_OBRAZU });
    const straznik = await k.uruchomStraznika({ limitMin: limitGodzin * 60 });
    if (straznik.czuwa === false) return odmowaStraznika(straznik);
    await klient.zadanie('StartRecord');
    if (!await czekajAz(k, async () => (await klient.zadanie('GetRecordStatus')).outputActive, 10000)) {
      throw new BladLive('NAGRANIE_NIE_RUSZYLO', 'OBS nie zaczął nagrywać w 10 s.', { wskazowka: 'Sprawdź okno OBS — może pokazywać błąd kodera albo folderu nagrań.' });
    }
    const { recordDirectory } = await klient.zadanie('GetRecordDirectory');
    return {
      ok: true,
      komunikat: 'NAGRANIE TRWA (lokalnie, bez YouTube).',
      linie: [`Folder nagrań: ${recordDirectory}.`, straznik.opis],
      wskazowka: 'Koniec nagrania: „live nagraj-stop”.',
      dane: { nagranie: true, rozpoczete: true, folder: recordDirectory, straznik },
    };
  });
}
