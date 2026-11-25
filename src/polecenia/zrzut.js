// live zrzut <plik.png> — obraz kadru z OBS (scena „Szkolenie”), bez transmisji. Służy tylko do kontroli układu.

import fs from 'node:fs';
import path from 'node:path';

import { zObs } from '../polaczenie.js';
import { NAZWY } from '../scena.js';
import { BladLive, rozmiarTekst, wynikZBledu } from '../wynik.js';

export const opis = {
  nazwa: 'zrzut',
  opis: 'zapisuje obraz kadru z OBS do pliku PNG (kontrola układu, bez transmisji)',
  pozycyjne: ['plik'],
  argumenty: {
    nadpisz: { typ: 'flaga', opis: 'zastąp plik, jeśli już istnieje' },
  },
  przyklady: ['live zrzut C:\\dev\\budujemyai-live\\runtime\\kadr.png'],
};

export async function wykonaj(arg, k) {
  try {
    if (!arg.plik) throw new BladLive('ZLE_ARGUMENTY', 'Podaj plik wynikowy: live zrzut <plik.png>.', { uzycie: true });
    const plik = path.resolve(arg.plik);
    if (path.extname(plik).toLowerCase() !== '.png') throw new BladLive('ZLE_ARGUMENTY', 'Plik zrzutu musi mieć rozszerzenie .png.', { uzycie: true });
    if (!fs.existsSync(path.dirname(plik))) throw new BladLive('BRAK_FOLDERU', `Folder nie istnieje: ${path.dirname(plik)}.`);
    if (fs.existsSync(plik) && !arg.nadpisz) throw new BladLive('PLIK_ISTNIEJE', `Plik już istnieje: ${plik}.`, { wskazowka: 'Podaj inną nazwę albo dodaj --nadpisz.' });

    return await zObs(k, async (klient) => {
      const sceny = await klient.zadanie('GetSceneList');
      if (!sceny.scenes.some((x) => x.sceneName === NAZWY.scena)) {
        throw new BladLive('BRAK_SCENY', `W OBS nie ma sceny „${NAZWY.scena}”.`, { wskazowka: 'Uruchom „live przygotuj”.' });
      }
      const { imageData } = await klient.zadanie('GetSourceScreenshot', { sourceName: NAZWY.scena, imageFormat: 'png' }, { limitMs: 15000 });
      const przecinek = typeof imageData === 'string' ? imageData.indexOf(',') : -1;
      if (przecinek === -1 || !imageData.startsWith('data:image/png;base64')) {
        throw new BladLive('ZLA_ODPOWIEDZ', 'OBS zwrócił zrzut w nieznanym formacie.');
      }
      const bajty = Buffer.from(imageData.slice(przecinek + 1), 'base64');
      fs.writeFileSync(plik, bajty);
      return {
        ok: true,
        komunikat: `Zrzut kadru zapisany: ${plik} (${rozmiarTekst(bajty.length)}).`,
        dane: { plik, bajty: bajty.length },
      };
    });
  } catch (e) {
    return wynikZBledu(e);
  }
}
