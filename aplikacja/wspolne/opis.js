// aplikacja/wspolne/opis.js — teksty dla okna głównego i plakietki z migawki MonitorObs. Okna dostają gotowe
// napisy po polsku (bez liczenia u siebie). Czysta funkcja, bez Electrona.

import { czasTekst, liczba, rozmiarTekst } from '../../src/wynik.js';

const procent = (czesc, calosc) => (calosc > 0 ? `${liczba((100 * czesc) / calosc, 1)}%` : '0%');

/** Stan OBS na górze okna głównego. */
function stanObs(m) {
  const o = m.obs;
  switch (o.stan) {
    case 'odpowiada': return { poziom: 'dobrze', tytul: 'OBS odpowiada', opis: o.komunikat };
    case 'nie-dziala': return { poziom: 'blad', tytul: 'OBS nie działa', opis: o.komunikat, wskazowka: o.wskazowka };
    case 'milczy': return { poziom: 'uwaga', tytul: 'OBS milczy', opis: o.komunikat, wskazowka: o.wskazowka };
    default: return { poziom: 'blad', tytul: 'OBS nie wpuszcza', opis: o.komunikat, wskazowka: o.wskazowka };
  }
}

/** Połączenie: z serwerem transmisji (YouTube) i z samym OBS. */
function polaczenie(m) {
  if (m.polaczenie === 'utracone') return { poziom: 'blad', tekst: 'Brak kontaktu z OBS — łączę ponownie…' };
  if (m.transmisja.trwa && m.transmisja.laczyPonownie) return { poziom: 'blad', tekst: 'YouTube: łączy ponownie…' };
  if (m.transmisja.trwa && m.transmisja.przeciazenie >= 0.5) return { poziom: 'uwaga', tekst: `Łącze przeciążone (${liczba(100 * m.transmisja.przeciazenie)}%)` };
  if (m.transmisja.trwa) return { poziom: 'dobrze', tekst: 'Połączenie z YouTube: dobre' };
  return { poziom: 'dobrze', tekst: 'Nagranie lokalne (bez YouTube)' };
}

/**
 * @param {import('./monitor.js').Migawka} m
 */
export function opisMigawki(m) {
  const tr = m.transmisja;
  const ng = m.nagranie;
  const naZywo = tr.trwa;
  const plakietka = {
    rodzaj: naZywo ? 'na-zywo' : ng.trwa ? 'nagrywanie' : 'nic',
    etykieta: naZywo ? 'NA ŻYWO' : ng.trwa ? 'NAGRYWANIE' : '—',
    czas: czasTekst(naZywo ? tr.czasMs : ng.czasMs),
    dodatek: naZywo && ng.trwa ? 'i nagrywanie lokalne' : ng.wstrzymane ? 'wstrzymane' : '',
    bitrate: naZywo ? (tr.kbps === null ? '— kb/s' : `${liczba(tr.kbps)} kb/s`) : rozmiarTekst(ng.bajty),
    zgubione: naZywo ? `${liczba(tr.zgubione)} klatek (${procent(tr.zgubione, tr.wszystkie)})` : '',
    polaczenie: polaczenie(m),
  };
  const linie = [];
  if (naZywo) linie.push(`Transmisja: TRWA ${czasTekst(tr.czasMs)}, ${plakietka.bitrate}, zgubione ${plakietka.zgubione}.`);
  if (ng.trwa) linie.push(`Nagranie: TRWA ${czasTekst(ng.czasMs)}, ${rozmiarTekst(ng.bajty)}${ng.wstrzymane ? ' (wstrzymane)' : ''}.`);
  if (ng.trwa && ng.plikKamery) linie.push('Plik kamery: nagrywa się obok.');
  if (m.polaczenie === 'utracone') linie.push('Brak kontaktu z OBS — pokazuję ostatnie wartości.');
  return {
    obs: { ...stanObs(m), moznaUruchomic: m.obs.moznaUruchomic, odpowiada: m.obs.stan === 'odpowiada' },
    trwa: { transmisja: naZywo, nagranie: ng.trwa, cokolwiek: m.cosTrwa },
    plakietka,
    linie,
  };
}
