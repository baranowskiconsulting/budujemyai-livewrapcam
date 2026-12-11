// live probka — krótkie nagranie lokalne tym samym koderem co transmisja, do oceny ostrości bez YouTube.
// Tak jak każde nagranie zapisuje też plik samej kamery (src/nagranie.js).

import { potwierdzStartZapisu, zacznijZapisKamery, zakonczNagranie } from '../nagranie.js';
import { czekajAz, zObs } from '../polaczenie.js';
import { kontrolaObrazu, WSKAZOWKA_OBRAZU } from '../scena.js';
import { czytajUstawienia } from '../ustawienia.js';
import { BladLive } from '../wynik.js';

export const opis = {
  nazwa: 'probka',
  opis: 'nagrywa lokalnie krótką próbkę (domyślnie 30 s) koderem transmisji, bez YouTube',
  argumenty: {
    sekundy: { typ: 'liczba', min: 2, maks: 600, opis: 'długość próbki w sekundach (domyślnie 30)' },
  },
};

/**
 * Czy nagranie używa kodera transmisji (odczyt parametrów profilu). Zwraca tekst ostrzeżenia albo null.
 * Tryb prosty: SimpleOutput/RecQuality = Stream; tryb zaawansowany: AdvOut/RecEncoder = none.
 */
export async function ostrzezenieOKoderze(klient) {
  const param = async (parameterCategory, parameterName) => (await klient.zadanie('GetProfileParameter', { parameterCategory, parameterName })).parameterValue;
  const tryb = await param('Output', 'Mode');
  if (tryb === 'Advanced') {
    const koder = await param('AdvOut', 'RecEncoder');
    if (koder && koder !== 'none') return `Nagranie w OBS ma własny koder (${koder}), inny niż transmisja — próbka nie pokaże jakości transmisji. W OBS: Ustawienia → Wyjście → Nagrywanie → Koder wideo: „Użyj kodera transmisji”.`;
    return null;
  }
  const jakosc = await param('SimpleOutput', 'RecQuality');
  if (jakosc && jakosc !== 'Stream') return `Nagranie w OBS ma własną jakość (${jakosc}), inną niż transmisja — próbka nie pokaże jakości transmisji. W OBS: Ustawienia → Wyjście → Jakość nagrywania: „Taka sama jak transmisji”.`;
  return null;
}

export async function wykonaj(arg, k) {
  const sekundy = arg.sekundy ?? 30;
  const ustawienia = czytajUstawienia(k.s.ustawienia);
  return zObs(k, async (klient) => {
    if ((await klient.zadanie('GetRecordStatus')).outputActive) {
      throw new BladLive('NAGRANIE_TRWA', 'Nagranie już trwa — próbka by je przerwała.', { wskazowka: 'Zakończ nagranie („live nagraj-stop”) i powtórz.' });
    }
    const obraz = await kontrolaObrazu(klient, ustawienia);
    if (obraz) throw new BladLive('ZLY_OBRAZ', `Nie nagrywam próbki: ${obraz}`, { wskazowka: WSKAZOWKA_OBRAZU });
    const ostrzezenia = [];
    const oKoderze = await ostrzezenieOKoderze(klient);
    if (oKoderze) ostrzezenia.push(oKoderze);

    const zapis = await zacznijZapisKamery(k, klient, ustawienia);
    ostrzezenia.push(...zapis.ostrzezenia);
    await klient.zadanie('StartRecord');
    if (!await czekajAz(k, async () => (await klient.zadanie('GetRecordStatus')).outputActive, 10000)) {
      throw new BladLive('NAGRANIE_NIE_RUSZYLO', 'OBS nie zaczął nagrywać w 10 s.', { wskazowka: 'Sprawdź okno OBS — może pokazywać błąd kodera albo folderu nagrań.' });
    }
    const start = k.teraz();
    let koniec = null;
    try {
      const kamera = await potwierdzStartZapisu(k, klient, zapis);
      ostrzezenia.push(...kamera.ostrzezenia);
      await k.czekaj(Math.max(0, sekundy * 1000 - (k.teraz() - start)));
    } finally {
      // nagranie kończymy zawsze, także gdy czekanie zostało przerwane
      koniec = await zakonczNagranie(k, klient);
    }
    ostrzezenia.push(...koniec.ostrzezenia);
    return {
      ok: true,
      komunikat: `Próbka ${sekundy} s nagrana: ${koniec.plik ?? '(OBS nie podał ścieżki)'}.`,
      linie: koniec.linie,
      ostrzezenia,
      wskazowka: 'Obejrzyj plik w odtwarzaczu Windows na pełnym ekranie; ustawienia kodera, które naprawdę zadziałały, są w dzienniku OBS (Pomoc → Pliki dziennika).',
      dane: { plik: koniec.plik, plikKamery: koniec.plikKamery, sekundy },
    };
  });
}
