// live stop — kończy transmisję (i nagranie zaczęte razem z nią przez „live start --nagrywaj”).
// Bezpieczne do wielokrotnego wołania: gdy nic nie trwa, kończy się powodzeniem.
// Z nagraniem domyka plik kamery (src/nagranie.js); gdy nic już nie trwa, zdejmuje filtr zapisu kamery.

import { posprzatajZapisKamery, zakonczNagranie } from '../nagranie.js';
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
    const dane = { transmisjaZatrzymana: false, nagranieZatrzymane: false, plik: null, plikKamery: null };

    if (transmisja.outputActive) {
      await klient.zadanie('StopStream');
      const skonczona = await czekajAz(k, async () => !(await klient.zadanie('GetStreamStatus')).outputActive, 20000);
      dane.transmisjaZatrzymana = Boolean(skonczona);
      if (!skonczona) ostrzezenia.push('OBS nie potwierdził końca transmisji w 20 s. Sprawdź „live stan” i okno OBS.');
    }

    // Plik sesji zapisujemy od razu po końcu transmisji i nagrania — przed dopasowaniem pliku kamery (pomiar trwa
    // kilka sekund; przerwane w tym czasie polecenie nie może zostawić starego stanu sesji).
    let sesjaZapisana = false;
    const zapiszSesje = (nagranieZatrzymane) => {
      sesjaZapisana = true;
      if (sesja.nagranieZeStartu !== undefined || sesja.transmisjaOd) {
        zapiszPlik(k.s.sesja, `${JSON.stringify({ ...sesja, transmisjaOd: null, nagranieZeStartu: sesja.nagranieZeStartu && !nagranieZatrzymane && nagranie.outputActive }, null, 2)}\n`);
      }
    };

    let nagranieTrwaDalej = false;
    let domkniete = false;
    if (nagranie.outputActive) {
      if (sesja.nagranieZeStartu && !arg['zostaw-nagranie']) {
        const koniec = await zakonczNagranie(k, klient, { poStopie: (stop) => zapiszSesje(stop.zatrzymane) });
        domkniete = true;
        dane.plik = koniec.plik;
        dane.plikKamery = koniec.plikKamery;
        dane.nagranieZatrzymane = koniec.zatrzymane;
        linie.push(`Nagranie zakończone: ${dane.plik ?? '(OBS nie podał ścieżki)'}.`, ...koniec.linie);
        ostrzezenia.push(...koniec.ostrzezenia);
      } else {
        nagranieTrwaDalej = true;
        linie.push('Nagranie lokalne trwa dalej. Koniec nagrania: „live nagraj-stop”.');
      }
    }
    if (!sesjaZapisana) zapiszSesje(dane.nagranieZatrzymane);
    if (!nagranieTrwaDalej && !domkniete) {
      // nagrania nie było albo skończyło się wcześniej: gdy nic już nie trwa, zdejmij filtr zapisu kamery, który
      // został (transmisja bez nagrania, zatrzymanie przez strażnika), i dopasuj zaległe pary plików
      const porzadki = await posprzatajZapisKamery(k, klient);
      linie.push(...porzadki.linie);
      ostrzezenia.push(...porzadki.ostrzezenia);
    }

    const komunikat = transmisja.outputActive
      ? (dane.transmisjaZatrzymana ? 'Transmisja zakończona.' : 'Wysłałem polecenie końca transmisji.')
      : 'Transmisja nie trwa.';
    return { ok: true, komunikat, linie, ostrzezenia, dane };
  });
}
