// live nagraj-stop — kończy nagranie lokalne. Gdy nagranie nie trwa, kończy się powodzeniem.
// Razem z nagraniem domyka plik kamery: nazwa jak główny plik i opis pary `.kamera.json` (src/nagranie.js).

import { posprzatajZapisKamery, zakonczNagranie } from '../nagranie.js';
import { zObs } from '../polaczenie.js';
import { czytajJson, zapiszPlik } from '../ustawienia.js';

export const opis = {
  nazwa: 'nagraj-stop',
  opis: 'kończy nagranie lokalne i podaje ścieżkę pliku',
  argumenty: {},
};

export async function wykonaj(_arg, k) {
  return zObs(k, async (klient) => {
    if (!(await klient.zadanie('GetRecordStatus')).outputActive) {
      // nic nie trwa: zdejmij filtr zapisu kamery, jeśli został, i dopasuj zaległe pary plików
      const porzadki = await posprzatajZapisKamery(k, klient);
      return { ok: true, komunikat: 'Nagranie nie trwa.', linie: porzadki.linie, ostrzezenia: porzadki.ostrzezenia, dane: { zatrzymane: false, plik: null, plikKamery: null } };
    }
    const koniec = await zakonczNagranie(k, klient, {
      // plik sesji od razu po końcu nagrania, zanim zacznie się dopasowanie pliku kamery (pomiar trwa kilka sekund)
      poStopie: () => {
        const sesja = czytajJson(k.s.sesja);
        if (sesja?.nagranieZeStartu) zapiszPlik(k.s.sesja, `${JSON.stringify({ ...sesja, nagranieZeStartu: false }, null, 2)}\n`);
      },
    });
    const transmisja = await klient.zadanie('GetStreamStatus');
    return {
      ok: true,
      komunikat: `Nagranie zakończone: ${koniec.plik ?? '(OBS nie podał ścieżki)'}.`,
      linie: [...koniec.linie, ...(transmisja.outputActive ? ['Transmisja trwa dalej. Koniec transmisji: „live stop”.'] : [])],
      ostrzezenia: [...(koniec.zatrzymane ? [] : ['OBS nie potwierdził końca nagrania w 15 s. Sprawdź „live stan”.']), ...koniec.ostrzezenia],
      dane: { zatrzymane: koniec.zatrzymane, plik: koniec.plik, plikKamery: koniec.plikKamery },
    };
  });
}
