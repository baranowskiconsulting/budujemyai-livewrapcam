// src/argumenty.js — rozbiór argumentów polecenia: --klucz wartosc, --klucz=wartosc, --flaga, słowa pozycyjne.
// Opis argumentów polecenia: { <klucz>: { typ: 'tekst'|'liczba'|'flaga', opis, wartosci?, calkowita?, min?, maks? } }.

import { BladLive } from './wynik.js';

/** Opcje wspólne dla wszystkich poleceń. */
export const OPCJE_WSPOLNE = Object.freeze({
  json: { typ: 'flaga', opis: 'wynik jako jeden obiekt JSON' },
  pomoc: { typ: 'flaga', opis: 'opis polecenia' },
});

const blad = (tekst) => new BladLive('ZLE_ARGUMENTY', tekst, { uzycie: true });

/**
 * @param {string[]} argv argumenty po nazwie polecenia
 * @param {{argumenty?: Record<string, any>, pozycyjne?: string[]}} opis
 * @returns {Record<string, string|number|boolean>} wartości (pozycyjne pod nazwami z `opis.pozycyjne`)
 */
export function rozbierz(argv, opis = {}) {
  const dozwolone = { ...OPCJE_WSPOLNE, ...(opis.argumenty ?? {}) };
  const nazwyPozycyjne = opis.pozycyjne ?? [];
  const wynik = {};
  const pozycyjne = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pozycyjne.push(a); continue; }
    const rowna = a.indexOf('=');
    const klucz = a.slice(2, rowna === -1 ? undefined : rowna);
    const def = dozwolone[klucz];
    if (!def) {
      const lista = Object.keys(opis.argumenty ?? {}).map((k) => `--${k}`).join(', ') || 'brak';
      throw blad(`Nieznany argument --${klucz}. Dozwolone: ${lista}.`);
    }
    if (klucz in wynik) throw blad(`Argument --${klucz} podany dwa razy.`);
    if (def.typ === 'flaga') {
      if (rowna !== -1) throw blad(`Argument --${klucz} nie przyjmuje wartości.`);
      wynik[klucz] = true;
      continue;
    }
    let wartosc;
    if (rowna !== -1) wartosc = a.slice(rowna + 1);
    else {
      wartosc = argv[++i];
      if (wartosc === undefined || (wartosc.startsWith('--') && def.typ !== 'liczba')) throw blad(`Argument --${klucz} wymaga wartości.`);
    }
    if (def.typ === 'liczba') {
      const n = Number(wartosc);
      if (wartosc === '' || wartosc === undefined || !Number.isFinite(n)) throw blad(`Argument --${klucz} musi być liczbą (jest: ${wartosc}).`);
      if (def.calkowita && !Number.isInteger(n)) throw blad(`Argument --${klucz} musi być liczbą całkowitą (jest: ${wartosc}).`);
      if (def.min !== undefined && n < def.min) throw blad(`Argument --${klucz} nie może być mniejszy niż ${def.min} (jest: ${wartosc}).`);
      if (def.maks !== undefined && n > def.maks) throw blad(`Argument --${klucz} nie może być większy niż ${def.maks} (jest: ${wartosc}).`);
      wynik[klucz] = n;
    } else {
      if (def.wartosci && !def.wartosci.includes(wartosc)) throw blad(`Argument --${klucz} ma wartość „${wartosc}”. Dozwolone: ${def.wartosci.join(', ')}.`);
      wynik[klucz] = wartosc;
    }
  }
  if (pozycyjne.length > nazwyPozycyjne.length) {
    throw blad(`Za dużo słów: „${pozycyjne.slice(nazwyPozycyjne.length).join(' ')}”.`);
  }
  pozycyjne.forEach((v, i) => { wynik[nazwyPozycyjne[i]] = v; });
  return wynik;
}

/** Opis polecenia w kilku wierszach (dla `live <polecenie> --pomoc`). */
export function opisPolecenia(opis) {
  const wiersze = [`live ${opis.nazwa}${(opis.pozycyjne ?? []).map((p) => ` <${p}>`).join('')} — ${opis.opis}`];
  for (const [k, d] of Object.entries(opis.argumenty ?? {})) {
    const wart = d.typ === 'flaga' ? '' : d.wartosci ? ` <${d.wartosci.join('|')}>` : d.typ === 'liczba' ? ' <liczba>' : ' <tekst>';
    wiersze.push(`  --${k}${wart}  ${d.opis}`);
  }
  for (const p of opis.przyklady ?? []) wiersze.push(`  np. ${p}`);
  return wiersze;
}
