// live start --potwierdzam [--nagrywaj] — zaczyna transmisję. Bez flagi potwierdzenia ODMAWIA, zanim cokolwiek zrobi:
// transmisja z YouTube rusza sama, gdy koder zacznie nadawać, i może być publiczna.

import { potwierdzStartZapisu, zacznijZapisKamery } from '../nagranie.js';
import { SUBSKRYPCJE } from '../obs.js';
import { czekajAz, zObs } from '../polaczenie.js';
import { decybele, kontrolaPrzedStartem } from '../scena.js';
import { odmowaStraznika } from '../straznik.js';
import { czytajUstawienia, zapiszPlik } from '../ustawienia.js';
import { BladLive } from '../wynik.js';

export const opis = {
  nazwa: 'start',
  opis: 'zaczyna transmisję na YouTube; wymaga --potwierdzam',
  argumenty: {
    potwierdzam: { typ: 'flaga', opis: 'potwierdzam, że zaplanowana transmisja w YouTube Studio jest ustawiona (klucz, widoczność)' },
    nagrywaj: { typ: 'flaga', opis: 'nagrywaj lokalnie jednocześnie z transmisją' },
    'limit-godzin': { typ: 'liczba', min: 0.05, maks: 12, opis: 'po ilu godzinach strażnik kończy transmisję i nagranie (domyślnie z ustawień: 4)' },
  },
  przyklady: ['live start --potwierdzam', 'live start --potwierdzam --nagrywaj'],
};

export const ODMOWA_BEZ_POTWIERDZENIA = Object.freeze({
  ok: false,
  kod: 'BRAK_POTWIERDZENIA',
  komunikat: 'Nie zaczynam transmisji bez flagi --potwierdzam.',
  wskazowka: 'Transmisja na YouTube ruszy od razu, gdy OBS zacznie nadawać. Najpierw sprawdź w YouTube Studio, że zaplanowana transmisja z dedykowanym kluczem ma właściwą widoczność (próby: Prywatna). Potem uruchom: live start --potwierdzam',
});

export async function wykonaj(arg, k) {
  // Pierwsza rzecz w poleceniu: bez potwierdzenia nie łączymy się nawet z OBS.
  if (arg.potwierdzam !== true) return { ...ODMOWA_BEZ_POTWIERDZENIA };

  const ustawienia = czytajUstawienia(k.s.ustawienia);
  const limitGodzin = arg['limit-godzin'] ?? ustawienia.limitGodzin;
  return zObs(k, async (klient) => {
    if ((await klient.zadanie('GetStreamStatus')).outputActive) {
      throw new BladLive('TRANSMISJA_TRWA', 'Transmisja już trwa.', { wskazowka: 'Stan: „live stan”. Koniec: „live stop”.' });
    }
    const kontrola = await kontrolaPrzedStartem(klient, ustawienia, { czekaj: k.czekaj });
    if (kontrola.bledy.length) {
      return {
        ok: false,
        kod: 'KONTROLA_NIE_PRZESZLA',
        komunikat: 'Nie zaczynam transmisji — kontrola przed startem wykryła problemy:',
        linie: kontrola.bledy.map((b) => `• ${b}`),
        ostrzezenia: kontrola.ostrzezenia,
        dane: { bledy: kontrola.bledy },
      };
    }

    // Strażnik rusza PRZED transmisją: gdyby to polecenie padło w połowie, koniec transmisji i tak jest pilnowany.
    // Bez potwierdzonego „czuwa” (właściwy PID, plakietka, gdy trzeba) nic nie rusza.
    const straznik = await k.uruchomStraznika({ limitMin: limitGodzin * 60 });
    if (straznik.czuwa === false) return { ...odmowaStraznika(straznik), ostrzezenia: kontrola.ostrzezenia };

    // Filtr zapisu kamery zakładamy PRZED transmisją (także bez --nagrywaj: nagranie może dojść w trakcie), bo
    // w trakcie transmisji narzędzie filtra już nie zakłada ani nie zdejmuje (nagranie zaczęte w trakcie transmisji,
    // która ruszyła bez filtra, nie dostanie pliku kamery). Zdejmuje go „live stop”, gdy nic już nie trwa.
    const zapis = await zacznijZapisKamery(k, klient, ustawienia);

    await klient.zadanie('StartStream');
    const ruszyla = await czekajAz(k, async () => (await klient.zadanie('GetStreamStatus')).outputActive, 20000);
    if (!ruszyla) {
      return {
        ok: false,
        kod: 'TRANSMISJA_NIE_RUSZYLA',
        komunikat: 'OBS nie zaczął nadawać w 20 s.',
        wskazowka: 'Sprawdź okno OBS: zwykle pokazuje błąd połączenia albo klucza transmisji. Jeśli OBS połączy się później, transmisja ruszy — dla pewności uruchom „live stop”, a potem „live stan”.',
        ostrzezenia: kontrola.ostrzezenia,
      };
    }

    const linie = [`Mikrofon: ${kontrola.mikrofon.urzadzenie}, szczyt ${decybele(kontrola.mikrofon.szczyt)}.`, straznik.opis];
    const ostrzezenia = [...kontrola.ostrzezenia];
    let nagranieZeStartu = false;
    if (arg.nagrywaj) {
      if ((await klient.zadanie('GetRecordStatus')).outputActive) {
        linie.push('Nagranie lokalne już trwało — zostawiam je.');
      } else {
        ostrzezenia.push(...zapis.ostrzezenia);
        await klient.zadanie('StartRecord');
        if (await czekajAz(k, async () => (await klient.zadanie('GetRecordStatus')).outputActive, 10000)) {
          nagranieZeStartu = true;
          linie.push('Nagranie lokalne: trwa.');
          const kamera = await potwierdzStartZapisu(k, klient, zapis);
          linie.push(...kamera.linie);
          ostrzezenia.push(...kamera.ostrzezenia);
        } else {
          ostrzezenia.push('Transmisja ruszyła, ale OBS nie zaczął nagrywać w 10 s. Sprawdź okno OBS.');
        }
      }
    }
    zapiszPlik(k.s.sesja, `${JSON.stringify({ transmisjaOd: new Date(k.teraz()).toISOString(), nagranieZeStartu }, null, 2)}\n`);

    return {
      ok: true,
      komunikat: 'TRANSMISJA TRWA.',
      linie,
      ostrzezenia,
      wskazowka: 'Koniec: „live stop”. Podgląd liczb: „live stan”. Sprawdź w YouTube Studio, że to właściwa transmisja.',
      dane: { transmisja: true, nagranie: nagranieZeStartu, straznik },
    };
  }, { subskrypcje: SUBSKRYPCJE.General | SUBSKRYPCJE.Outputs | SUBSKRYPCJE.InputVolumeMeters });
}
