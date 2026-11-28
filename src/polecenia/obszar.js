// live obszar — wybiera obszar ekranu (przycięcie źródła „Ekran”, obszar piksel w piksel), układ kadru i kamerę.
// Układy: „pas” (domyślny: kadr 2560×1440, obszar u góry, kamera w pasie pod nim) i „obszar” (obraz transmisji = sam
// obszar, kamera S/M/L w jego prawym dolnym rogu). Zmiana układu albo rozmiaru obszaru w układzie „obszar” zmienia
// rozmiar obrazu OBS — w trakcie transmisji i nagrania polecenie wtedy odmawia.
// --z-localcam bierze ostatni obszar z LocalCam: plik ustawień LocalCam jest TYLKO czytany (klucz obszar.ostatni).

import { nazwaUkladu, opisKadru, policzKadr, POZYCJE, ROZMIARY, ROZMIARY_KAMERY, UKLADY } from '../kadr.js';
import { zObs } from '../polaczenie.js';
import { opisWideo, zastosujKadr } from '../scena.js';
import { czytajJson, czytajUstawienia, kameraZUstawien, ukladZUstawien, zapiszUstawienia } from '../ustawienia.js';
import { BladLive, wynikZBledu } from '../wynik.js';

export const opis = {
  nazwa: 'obszar',
  opis: 'obszar ekranu (piksel w piksel), układ kadru i kamera; bez argumentów pokazuje obecny kadr',
  argumenty: {
    x: { typ: 'liczba', calkowita: true, min: 0, opis: 'lewa krawędź obszaru (piksele ekranu)' },
    y: { typ: 'liczba', calkowita: true, min: 0, opis: 'górna krawędź obszaru' },
    szer: { typ: 'liczba', calkowita: true, min: 2, opis: 'szerokość obszaru' },
    wys: { typ: 'liczba', calkowita: true, min: 2, opis: 'wysokość obszaru' },
    'z-localcam': { typ: 'flaga', opis: 'weź ostatni obszar zaznaczony w LocalCam' },
    'caly-ekran': { typ: 'flaga', opis: 'cały monitor' },
    uklad: { typ: 'tekst', wartosci: UKLADY, opis: 'układ: „pas” = kadr 2560×1440 z kamerą w pasie na dole (domyślny); „obszar” = obraz transmisji to sam obszar, kamera w jego prawym dolnym rogu' },
    kamera: { typ: 'tekst', wartosci: ROZMIARY, opis: 'rozmiar kamery: układ „pas” — „pas” = cały pas (domyślnie), S, M, L = 1/5, 1/4, 1/3 wysokości obszaru; układ „obszar” — S, M (domyślnie), L' },
    pozycja: { typ: 'tekst', wartosci: POZYCJE, opis: 'położenie kamery w pasie (domyślnie prawo; tylko układ „pas”)' },
    'bez-kamery': { typ: 'flaga', opis: 'ukryj kamerę' },
    'z-kamera': { typ: 'flaga', opis: 'pokaż kamerę' },
    'na-sucho': { typ: 'flaga', opis: 'tylko policz i pokaż kadr, niczego nie zapisuj i nie zmieniaj w OBS' },
  },
  przyklady: [
    'live obszar --x 0 --y 32 --szer 2552 --wys 1000',
    'live obszar --z-localcam',
    'live obszar --caly-ekran',
    'live obszar --pozycja srodek --kamera M',
    'live obszar --uklad obszar --x 0 --y 0 --szer 1920 --wys 1080 --kamera M',
    'live obszar --uklad pas',
  ],
};

/** Ostatni obszar z LocalCam ({x, y, w, h}); plik jest tylko czytany. */
export function obszarZLocalCam(plik) {
  const ust = czytajJson(plik);
  if (!ust) throw new BladLive('BRAK_LOCALCAM', `Nie mogę odczytać ustawień LocalCam: ${plik}.`, { wskazowka: 'Podaj obszar ręcznie: --x --y --szer --wys.' });
  const o = ust?.obszar?.ostatni;
  if (!o || ![o.x, o.y, o.w, o.h].every(Number.isInteger)) {
    throw new BladLive('BRAK_LOCALCAM', 'W ustawieniach LocalCam nie ma ostatniego obszaru (klucz obszar.ostatni).', { wskazowka: 'Zaznacz obszar w LocalCam albo podaj go ręcznie: --x --y --szer --wys.' });
  }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

const zleUzycie = (tekst) => new BladLive('ZLE_ARGUMENTY', tekst, { uzycie: true });

export async function wykonaj(arg, k) {
  try {
    const ustawienia = czytajUstawienia(k.s.ustawienia);
    const reczny = ['x', 'y', 'szer', 'wys'].filter((n) => arg[n] !== undefined);
    const zrodla = [reczny.length > 0, arg['z-localcam'] === true, arg['caly-ekran'] === true].filter(Boolean).length;
    if (zrodla > 1) throw zleUzycie('Podaj obszar tylko jednym sposobem: liczbami, --z-localcam albo --caly-ekran.');
    if (reczny.length > 0 && reczny.length < 4) throw zleUzycie('Obszar wymaga czterech liczb: --x --y --szer --wys.');
    if (arg['bez-kamery'] && arg['z-kamera']) throw zleUzycie('Podaj tylko jedno: --bez-kamery albo --z-kamera.');

    const ust = structuredClone(ustawienia);
    let skad = null;
    if (reczny.length === 4) { ust.obszar = { x: arg.x, y: arg.y, w: arg.szer, h: arg.wys }; skad = 'podany liczbami'; }
    else if (arg['z-localcam']) { ust.obszar = obszarZLocalCam(k.s.localcam); skad = 'z LocalCam'; }
    else if (arg['caly-ekran']) { ust.obszar = null; skad = 'cały ekran'; }
    if (arg.uklad) ust.uklad = arg.uklad;
    const uklad = ukladZUstawien(ust);
    // Rozmiar i pozycja kamery dotyczą układu, który będzie obowiązywał po tym poleceniu; każdy układ pamięta swoje.
    if (arg.kamera) {
      if (uklad === 'obszar') {
        if (!Object.hasOwn(ROZMIARY_KAMERY, arg.kamera)) throw zleUzycie('W układzie „obszar” kamera ma rozmiar S, M albo L („pas” = cały pas jest tylko w układzie z pasem na dole).');
        ust.kameraObszar = { ...ust.kameraObszar, rozmiar: arg.kamera };
      } else {
        ust.kamera = { ...ust.kamera, rozmiar: arg.kamera };
      }
    }
    if (arg.pozycja) {
      if (uklad === 'obszar') throw zleUzycie('W układzie „obszar” kamera jest zawsze w prawym dolnym rogu — --pozycja dotyczy tylko układu „pas”.');
      ust.kamera = { ...ust.kamera, pozycja: arg.pozycja };
    }
    if (arg['bez-kamery']) ust.kameraWlaczona = false;
    if (arg['z-kamera']) ust.kameraWlaczona = true;
    const zmiana = skad !== null || ['uklad', 'kamera', 'pozycja', 'bez-kamery', 'z-kamera'].some((n) => arg[n] !== undefined);

    // Walidacja na zapamiętanym rozmiarze monitora — zanim cokolwiek zapiszemy albo zmienimy w OBS
    const monitor = ustawienia.monitor;
    const obszar = ust.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
    const kadr = policzKadr({ obszar, monitor, kamera: kameraZUstawien(ust), uklad });
    const opisObszaru = `${obszar.w}×${obszar.h} od punktu (${obszar.x}, ${obszar.y})${skad ? ` — ${skad}` : ''}, układ „${nazwaUkladu(uklad)}”`;

    if (!zmiana || arg['na-sucho']) {
      return {
        ok: true,
        komunikat: `${zmiana ? 'Kadr na sucho (nic nie zapisano)' : 'Obecny kadr'}: obszar ${opisObszaru}.`,
        linie: opisKadru(kadr),
        ostrzezenia: kadr.ostrzezenia,
        dane: { obszar, kadr, uklad, zapisano: false, zastosowano: false },
      };
    }

    zapiszUstawienia(k.s.ustawienia, ust);
    const w = await zObs(k, async (klient) => {
      const r = await zastosujKadr(klient, ust, { czekaj: k.czekaj, poprzednie: ustawienia });
      if (r.monitor.w !== monitor.w || r.monitor.h !== monitor.h) zapiszUstawienia(k.s.ustawienia, { ...ust, monitor: r.monitor });
      const linie = opisKadru(r.kadr);
      if (r.wideo) linie.push(`Obraz OBS zmieniony: ${opisWideo(r.wideo.przed)} → ${opisWideo(r.wideo.po)}.`);
      return {
        ok: true,
        komunikat: `Kadr ustawiony w OBS: obszar ${opisObszaru}.`,
        linie,
        ostrzezenia: r.ostrzezenia,
        dane: { obszar: r.obszar, kadr: r.kadr, uklad, zapisano: true, zastosowano: true },
      };
    });
    if (w.ok) return w;
    if (['OBS_NIE_DZIALA', 'OBS_NIEZAINSTALOWANY', 'OBS_MILCZY'].includes(w.kod)) {
      return {
        ok: true,
        komunikat: `Kadr zapisany: obszar ${opisObszaru}. OBS nie odpowiada, więc ustawię go (razem z obrazem OBS) przy „live przygotuj”.`,
        linie: opisKadru(kadr),
        ostrzezenia: [w.komunikat, ...kadr.ostrzezenia],
        dane: { obszar, kadr, uklad, zapisano: true, zastosowano: false },
      };
    }
    // OBS odpowiada, ale odmówił (np. obszar nie pasuje do prawdziwego rozmiaru ekranu albo trwa transmisja, a kadr
    // wymaga innego rozmiaru obrazu): przywróć poprzedni zapis
    zapiszUstawienia(k.s.ustawienia, ustawienia);
    return w;
  } catch (e) {
    return wynikZBledu(e);
  }
}
