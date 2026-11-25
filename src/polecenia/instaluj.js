// live instaluj — przy zamkniętym OBS zapisuje jego pliki startowe (sterowanie z hasłem, pominięty kreator, profil
// i kolekcja scen „Szkolenie”). Z --odczytaj-koder pokazuje koder zapisany przez OBS w profilu (niczego nie zmienia).

import path from 'node:path';

import { odczytajKoder, zainstaluj, PROFIL } from '../instalacja.js';
import { wynikZBledu } from '../wynik.js';

export const opis = {
  nazwa: 'instaluj',
  opis: 'przy zamkniętym OBS zapisuje jego ustawienia startowe: sterowanie z hasłem, pominięty kreator, profil i kolekcja scen',
  argumenty: {
    'nowe-haslo': { typ: 'flaga', opis: 'wylosuj nowe hasło do sterowania (zapisane po obu stronach)' },
    'odczytaj-koder': { typ: 'flaga', opis: 'pokaż koder i jego ustawienia zapisane przez OBS w profilu (nic nie zmienia)' },
  },
};

const wiersze = (obiekt, wciecie = '    ') => Object.entries(obiekt).map(([k, v]) => `${wciecie}${k} = ${typeof v === 'object' ? JSON.stringify(v) : v}`);

export async function wykonaj(arg, k) {
  try {
    if (arg['odczytaj-koder']) {
      const r = odczytajKoder(k.s);
      const linie = [`Tryb wyjścia: ${r.tryb ?? '(OBS jeszcze nie zapisał — domyślnie prosty)'}.`];
      if (Object.keys(r.proste).length) linie.push('  [SimpleOutput]', ...wiersze(r.proste));
      if (Object.keys(r.zaawansowane).length) linie.push('  [AdvOut]', ...wiersze(r.zaawansowane));
      linie.push(r.koderTransmisji ? '  streamEncoder.json (koder transmisji):' : '  streamEncoder.json: brak (OBS zapisuje go po zmianie kodera w trybie zaawansowanym).');
      if (r.koderTransmisji) linie.push(...wiersze(r.koderTransmisji));
      if (r.koderNagrania) linie.push('  recordEncoder.json (koder nagrania):', ...wiersze(r.koderNagrania));
      return {
        ok: true,
        komunikat: `Koder zapisany przez OBS w profilu „${PROFIL}” (${r.profil}):`,
        linie,
        dane: r,
      };
    }

    const r = await zainstaluj(k.s, { czyProcesDziala: k.czyProcesDziala, noweHaslo: arg['nowe-haslo'] === true });
    return {
      ok: true,
      komunikat: `Ustawienia startowe OBS zapisane w ${k.s.konfiguracja}.`,
      linie: [
        ...r.pliki.map((p) => `• ${path.relative(k.s.obs, p.plik).startsWith('..') ? p.plik : path.relative(k.s.obs, p.plik)} — ${p.stan}: ${p.opis}`),
        'Kodera (NVENC, bitrate) ten krok nie ustawia: ustaw go raz w OBS (Ustawienia → Wyjście), zamknij OBS i uruchom „live instaluj --odczytaj-koder”.',
      ],
      ostrzezenia: r.ostrzezenia,
      wskazowka: `Uruchom OBS plikiem „${k.s.plikStartowy}”. Gdy zapora Windows zapyta o dostęp z sieci — odmów. Potem „live stan” i „live przygotuj”.`,
      dane: { pliki: r.pliki.map((p) => ({ plik: p.plik, stan: p.stan })), hasloNowe: r.hasloNowe },
    };
  } catch (e) {
    return wynikZBledu(e);
  }
}
