// live przygotuj — tworzy albo poprawia scenę „Szkolenie” (tło, ekran, kamera, mikrofon, kadr, dźwięk).

import { opisKadru } from '../kadr.js';
import { zObs } from '../polaczenie.js';
import { NAZWY, przygotujScene } from '../scena.js';
import { czytajUstawienia, zapiszUstawienia } from '../ustawienia.js';

export const opis = {
  nazwa: 'przygotuj',
  opis: 'tworzy albo poprawia scenę „Szkolenie” (ekran, kamera, tło, dźwięk); można uruchamiać wielokrotnie',
  argumenty: {},
};

export async function wykonaj(_arg, k) {
  const ustawienia = czytajUstawienia(k.s.ustawienia);
  return zObs(k, async (klient) => {
    const r = await przygotujScene(klient, ustawienia, k.s, { czekaj: k.czekaj });
    // zapamiętaj rozmiar monitora odczytany z OBS (zapas na czas, gdy OBS go nie poda)
    if (r.monitor.w !== ustawienia.monitor.w || r.monitor.h !== ustawienia.monitor.h) {
      zapiszUstawienia(k.s.ustawienia, { ...ustawienia, monitor: r.monitor });
    }
    const linie = r.zmiany.length ? r.zmiany.map((z) => `• ${z}`) : ['Nic nie wymagało zmiany.'];
    linie.push(...opisKadru(r.kadr));
    return {
      ok: true,
      komunikat: `Scena „${NAZWY.scena}” jest gotowa${r.zmiany.length ? ` (zmian: ${r.zmiany.length})` : ''}.`,
      linie,
      ostrzezenia: r.ostrzezenia,
      wskazowka: 'Sprawdź kadr na obrazie: „live zrzut <plik.png>”.',
      dane: { zmiany: r.zmiany, kadr: r.kadr, monitor: r.monitor, obszar: r.obszar },
    };
  });
}
