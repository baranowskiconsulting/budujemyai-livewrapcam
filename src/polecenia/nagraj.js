// live nagraj — zaczyna nagranie lokalne w OBS, bez YouTube. Strażnik pilnuje limitu czasu tak jak przy transmisji.
// Obok głównego pliku powstaje plik samej kamery (src/zapis-kamery.js); kłopot z nim to tylko ostrzeżenie.

import { potwierdzStartZapisu, zacznijZapisKamery } from '../nagranie.js';
import { SUBSKRYPCJE } from '../obs.js';
import { czekajAz, zObs } from '../polaczenie.js';
import { kontrolaMikrofonu, kontrolaObrazu, WSKAZOWKA_OBRAZU } from '../scena.js';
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
    // Mikrofon: nagranie bez dźwięku jest bezużyteczne, a OBS nagrywa ciszę bez słowa (np. gdy urządzenie zniknęło).
    const mikrofon = await kontrolaMikrofonu(klient, ustawienia, { czekaj: k.czekaj });
    if (mikrofon.bledy.length) {
      return {
        ok: false,
        kod: 'KONTROLA_NIE_PRZESZLA',
        komunikat: 'Nie zaczynam nagrania — mikrofon nie przeszedł kontroli:',
        linie: mikrofon.bledy.map((x) => `• ${x}`),
        wskazowka: 'Mów w chwili startu (kontrola słucha przez 1,5 s). Gdy mikrofon jest martwy: zamknij OBS (Plik → Zakończ), sprawdź, czy kamera BRIO jest podłączona, i uruchom OBS ponownie.',
        dane: { bledy: mikrofon.bledy },
      };
    }
    const straznik = await k.uruchomStraznika({ limitMin: limitGodzin * 60 });
    if (straznik.czuwa === false) return odmowaStraznika(straznik);
    // Filtr zapisu kamery zakładamy PRZED nagraniem: wtyczka sama ruszy razem z nim.
    const zapis = await zacznijZapisKamery(k, klient, ustawienia);
    await klient.zadanie('StartRecord');
    if (!await czekajAz(k, async () => (await klient.zadanie('GetRecordStatus')).outputActive, 10000)) {
      // Filtra zapisu kamery tu nie ruszamy: OBS przyjął StartRecord i nagranie może jeszcze ruszyć z opóźnieniem.
      // Zaległy filtr zdejmie następne polecenie, gdy nic nie będzie trwało.
      throw new BladLive('NAGRANIE_NIE_RUSZYLO', 'OBS nie zaczął nagrywać w 10 s.', { wskazowka: 'Sprawdź okno OBS — może pokazywać błąd kodera albo folderu nagrań.' });
    }
    const kamera = await potwierdzStartZapisu(k, klient, zapis);
    const { recordDirectory } = await klient.zadanie('GetRecordDirectory');
    return {
      ok: true,
      komunikat: 'NAGRANIE TRWA (lokalnie, bez YouTube).',
      linie: [`Folder nagrań: ${recordDirectory}.`, ...kamera.linie, straznik.opis],
      ostrzezenia: [...zapis.ostrzezenia, ...kamera.ostrzezenia],
      wskazowka: 'Koniec nagrania: „live nagraj-stop”.',
      dane: { nagranie: true, rozpoczete: true, folder: recordDirectory, kameraNagrywa: kamera.rusza, straznik },
    };
  }, { subskrypcje: SUBSKRYPCJE.General | SUBSKRYPCJE.Outputs | SUBSKRYPCJE.InputVolumeMeters });
}
