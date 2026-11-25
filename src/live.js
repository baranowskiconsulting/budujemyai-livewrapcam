#!/usr/bin/env node
// src/live.js — wejście narzędzia `live`: steruje OBS Studio przez obs-websocket.
//   live <polecenie> [argumenty] [--json]
// Wynik: tekst po polsku (stdout), a z --json jeden obiekt JSON. Kody wyjścia: 0 dobrze, 1 błąd wykonania,
// 2 złe użycie (w tym „live start” bez --potwierdzam). Bez pytań interaktywnych.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { opisPolecenia, rozbierz } from './argumenty.js';
import { kontekstDomyslny } from './polaczenie.js';
import { POLECENIA } from './polecenia/index.js';
import { jsonAscii, kodWyjscia, tekstWyniku, wynikZBledu } from './wynik.js';

/** Tekst pomocy ogólnej. */
export function pomoc() {
  const wiersze = ['live — sterowanie OBS: kadr 2560×1440, transmisja na YouTube, nagranie lokalne.', '', 'Polecenia:'];
  const szer = Math.max(...Object.keys(POLECENIA).map((n) => n.length));
  for (const [nazwa, p] of Object.entries(POLECENIA)) wiersze.push(`  ${nazwa.padEnd(szer)}  ${p.opis.opis}`);
  wiersze.push('', 'Szczegóły polecenia: live <polecenie> --pomoc. Wynik jako JSON: --json. Pełny opis: docs\\instrukcja.md.');
  return wiersze.join('\n');
}

/**
 * Wykonuje polecenie i zwraca wynik (bez wypisywania) — tak samo użyje tego aplikacja z etapu 2.
 * @param {string[]} argv argumenty bez `node` i nazwy skryptu
 * @param {import('./polaczenie.js').Kontekst} [kontekst]
 * @returns {Promise<{wynik: object, json: boolean}>}
 */
export async function uruchom(argv, kontekst = kontekstDomyslny()) {
  const json = argv.includes('--json');
  const [nazwa, ...reszta] = argv;
  if (!nazwa || nazwa === 'pomoc' || nazwa === '--pomoc' || nazwa === '--help' || nazwa === '-h') {
    return { wynik: { ok: true, komunikat: pomoc() }, json };
  }
  const polecenie = POLECENIA[nazwa];
  if (!polecenie) {
    return {
      wynik: { ok: false, kod: 'NIEZNANE_POLECENIE', komunikat: `Nieznane polecenie „${nazwa}”.`, wskazowka: `Dostępne: ${Object.keys(POLECENIA).join(', ')}.` },
      json,
    };
  }
  let argumenty;
  try {
    argumenty = rozbierz(reszta, polecenie.opis);
  } catch (e) {
    return { wynik: { ...wynikZBledu(e), wskazowka: `Opis polecenia: live ${nazwa} --pomoc.` }, json };
  }
  if (argumenty.pomoc) return { wynik: { ok: true, komunikat: opisPolecenia(polecenie.opis).join('\n') }, json };
  return { wynik: await polecenie.wykonaj(argumenty, kontekst), json };
}

async function glowna() {
  const { wynik, json } = await uruchom(process.argv.slice(2));
  process.stdout.write(`${json ? jsonAscii(wynik) : tekstWyniku(wynik)}\n`);
  process.exitCode = kodWyjscia(wynik);
}

const uruchomionyBezposrednio = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (uruchomionyBezposrednio) {
  glowna().catch((e) => {
    process.stderr.write(`live: nieoczekiwany błąd: ${e?.stack ?? e}\n`);
    process.exitCode = 1;
  });
}
