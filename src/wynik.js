// src/wynik.js — wspólny kształt wyniku polecenia i jego wydruk.
// Wynik: { ok, kod?, komunikat, wskazowka?, linie?, ostrzezenia?, dane? }. Tekst po polsku dla człowieka,
// `--json` dla programu (znaki spoza ASCII jako \uXXXX, żeby przetrwały każdą konsolę Windows).

import { BladKadru } from './kadr.js';
import { BladObs } from './obs.js';

/** Błąd polecenia z kodem i wskazówką, co zrobić. */
export class BladLive extends Error {
  /** @param {string} kod @param {string} komunikat @param {{wskazowka?: string, uzycie?: boolean}} [d] */
  constructor(kod, komunikat, d = {}) {
    super(komunikat);
    this.name = 'BladLive';
    this.kod = kod;
    if (d.wskazowka) this.wskazowka = d.wskazowka;
    /** true = błąd użycia (kod wyjścia 2). */
    this.uzycie = d.uzycie === true;
  }
}

/** Kody, które oznaczają złe wywołanie polecenia (kod wyjścia 2). */
const KODY_UZYCIA = new Set(['ZLE_ARGUMENTY', 'NIEZNANE_POLECENIE', 'BRAK_POTWIERDZENIA']);

/** Zamienia znany błąd na wynik polecenia; nieznany błąd przepuszcza dalej. */
export function wynikZBledu(e) {
  if (e instanceof BladLive || e instanceof BladObs || e instanceof BladKadru) {
    const w = { ok: false, kod: e.kod, komunikat: e.message };
    if (e.wskazowka) w.wskazowka = e.wskazowka;
    return w;
  }
  throw e;
}

/** Kod wyjścia procesu: 0 dobrze, 1 błąd wykonania, 2 złe użycie. */
export function kodWyjscia(w) {
  if (w?.ok) return 0;
  return KODY_UZYCIA.has(w?.kod) ? 2 : 1;
}

/** Wynik jako tekst dla człowieka. */
export function tekstWyniku(w) {
  const wiersze = [w.ok ? w.komunikat : `BŁĄD: ${w.komunikat}`];
  for (const l of w.linie ?? []) wiersze.push(l);
  for (const o of w.ostrzezenia ?? []) wiersze.push(`UWAGA: ${o}`);
  if (w.wskazowka) wiersze.push(`Co zrobić: ${w.wskazowka}`);
  return wiersze.join('\n');
}

/** JSON tylko z ASCII: każdy znak ≥ 0x7f jako \uXXXX. */
export function jsonAscii(o) {
  return JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Czas w ms jako GG:MM:SS. */
export function czasTekst(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (v) => String(v).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

/** Liczba z polskim przecinkiem i spacją co trzy cyfry. */
export function liczba(v, miejsca = 0) {
  return v.toLocaleString('pl-PL', { minimumFractionDigits: miejsca, maximumFractionDigits: miejsca });
}

/** Rozmiar w bajtach jako MB albo GB. */
export function rozmiarTekst(bajty) {
  const mb = bajty / (1024 * 1024);
  return mb >= 1024 ? `${liczba(mb / 1024, 2)} GB` : `${liczba(mb, 1)} MB`;
}
