// live obszar — wybiera obszar ekranu (przycięcie źródła „Ekran”, obszar u góry kadru 1:1) i kamerę w pasie pod nim.
// --z-localcam bierze ostatni obszar z LocalCam: plik ustawień LocalCam jest TYLKO czytany (klucz obszar.ostatni).

import { opisKadru, policzKadr, POZYCJE, ROZMIARY } from '../kadr.js';
import { zObs } from '../polaczenie.js';
import { zastosujKadr } from '../scena.js';
import { czytajJson, czytajUstawienia, kameraZUstawien, zapiszUstawienia } from '../ustawienia.js';
import { BladLive, wynikZBledu } from '../wynik.js';

export const opis = {
  nazwa: 'obszar',
  opis: 'obszar ekranu (u góry kadru, piksel w piksel) i kamera w pasie pod nim; bez argumentów pokazuje obecny kadr',
  argumenty: {
    x: { typ: 'liczba', calkowita: true, min: 0, opis: 'lewa krawędź obszaru (piksele ekranu)' },
    y: { typ: 'liczba', calkowita: true, min: 0, opis: 'górna krawędź obszaru' },
    szer: { typ: 'liczba', calkowita: true, min: 2, opis: 'szerokość obszaru' },
    wys: { typ: 'liczba', calkowita: true, min: 2, opis: 'wysokość obszaru' },
    'z-localcam': { typ: 'flaga', opis: 'weź ostatni obszar zaznaczony w LocalCam' },
    'caly-ekran': { typ: 'flaga', opis: 'cały monitor' },
    kamera: { typ: 'tekst', wartosci: ROZMIARY, opis: 'wysokość kamery: „pas” = cały pas (domyślnie); S, M, L = 1/5, 1/4, 1/3 wysokości obszaru' },
    pozycja: { typ: 'tekst', wartosci: POZYCJE, opis: 'położenie kamery w pasie (domyślnie prawo)' },
    'bez-kamery': { typ: 'flaga', opis: 'ukryj kamerę' },
    'z-kamera': { typ: 'flaga', opis: 'pokaż kamerę' },
    'na-sucho': { typ: 'flaga', opis: 'tylko policz i pokaż kadr, niczego nie zapisuj i nie zmieniaj w OBS' },
  },
  przyklady: [
    'live obszar --x 0 --y 32 --szer 2552 --wys 1000',
    'live obszar --z-localcam',
    'live obszar --caly-ekran',
    'live obszar --pozycja srodek --kamera M',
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

export async function wykonaj(arg, k) {
  try {
    const ustawienia = czytajUstawienia(k.s.ustawienia);
    const reczny = ['x', 'y', 'szer', 'wys'].filter((n) => arg[n] !== undefined);
    const zrodla = [reczny.length > 0, arg['z-localcam'] === true, arg['caly-ekran'] === true].filter(Boolean).length;
    if (zrodla > 1) throw new BladLive('ZLE_ARGUMENTY', 'Podaj obszar tylko jednym sposobem: liczbami, --z-localcam albo --caly-ekran.', { uzycie: true });
    if (reczny.length > 0 && reczny.length < 4) throw new BladLive('ZLE_ARGUMENTY', 'Obszar wymaga czterech liczb: --x --y --szer --wys.', { uzycie: true });
    if (arg['bez-kamery'] && arg['z-kamera']) throw new BladLive('ZLE_ARGUMENTY', 'Podaj tylko jedno: --bez-kamery albo --z-kamera.', { uzycie: true });

    const ust = structuredClone(ustawienia);
    let skad = null;
    if (reczny.length === 4) { ust.obszar = { x: arg.x, y: arg.y, w: arg.szer, h: arg.wys }; skad = 'podany liczbami'; }
    else if (arg['z-localcam']) { ust.obszar = obszarZLocalCam(k.s.localcam); skad = 'z LocalCam'; }
    else if (arg['caly-ekran']) { ust.obszar = null; skad = 'cały ekran'; }
    if (arg.kamera) ust.kamera = { ...ust.kamera, rozmiar: arg.kamera };
    if (arg.pozycja) ust.kamera = { ...ust.kamera, pozycja: arg.pozycja };
    if (arg['bez-kamery']) ust.kameraWlaczona = false;
    if (arg['z-kamera']) ust.kameraWlaczona = true;
    const zmiana = skad !== null || ['kamera', 'pozycja', 'bez-kamery', 'z-kamera'].some((n) => arg[n] !== undefined);

    // Walidacja na zapamiętanym rozmiarze monitora — zanim cokolwiek zapiszemy albo zmienimy w OBS
    const monitor = ustawienia.monitor;
    const obszar = ust.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
    const kadr = policzKadr({ obszar, monitor, kamera: kameraZUstawien(ust) });
    const opisObszaru = `${obszar.w}×${obszar.h} od punktu (${obszar.x}, ${obszar.y})${skad ? ` — ${skad}` : ''}`;

    if (!zmiana || arg['na-sucho']) {
      return {
        ok: true,
        komunikat: `${zmiana ? 'Kadr na sucho (nic nie zapisano)' : 'Obecny kadr'}: obszar ${opisObszaru}.`,
        linie: opisKadru(kadr),
        dane: { obszar, kadr, zapisano: false, zastosowano: false },
      };
    }

    zapiszUstawienia(k.s.ustawienia, ust);
    const w = await zObs(k, async (klient) => {
      const r = await zastosujKadr(klient, ust, { czekaj: k.czekaj });
      if (r.monitor.w !== monitor.w || r.monitor.h !== monitor.h) zapiszUstawienia(k.s.ustawienia, { ...ust, monitor: r.monitor });
      return {
        ok: true,
        komunikat: `Kadr ustawiony w OBS: obszar ${opisObszaru}.`,
        linie: opisKadru(r.kadr),
        ostrzezenia: r.ostrzezenia,
        dane: { obszar: r.obszar, kadr: r.kadr, zapisano: true, zastosowano: true },
      };
    });
    if (w.ok) return w;
    if (['OBS_NIE_DZIALA', 'OBS_NIEZAINSTALOWANY', 'OBS_MILCZY'].includes(w.kod)) {
      return {
        ok: true,
        komunikat: `Kadr zapisany: obszar ${opisObszaru}. OBS nie odpowiada, więc ustawię go przy „live przygotuj”.`,
        linie: opisKadru(kadr),
        ostrzezenia: [w.komunikat],
        dane: { obszar, kadr, zapisano: true, zastosowano: false },
      };
    }
    // OBS odpowiada, ale odmówił (np. obszar nie pasuje do prawdziwego rozmiaru ekranu): przywróć poprzedni zapis
    zapiszUstawienia(k.s.ustawienia, ustawienia);
    return w;
  } catch (e) {
    return wynikZBledu(e);
  }
}
