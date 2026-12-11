// src/para.js — para plików po nagraniu: główny `<nazwa>.mp4`, kamera `<nazwa>.kamera.mp4` i opis `<nazwa>.kamera.json`.
//
// Wtyczka nazywa plik kamery własnym znacznikiem czasu, który bywa o sekundę późniejszy niż w nazwie głównego pliku.
// Tu plik kamery dostaje nazwę głównego (nigdy niczego nie nadpisujemy), a obok powstaje opis pary z przesunięciem
// zmierzonym po dźwięku — z niego korzysta Klipero. Sam system plików, bez OBS; nic stąd nie rzuca, kłopoty wracają
// jako ostrzeżenia.

import fs from 'node:fs';
import path from 'node:path';

import { sonda, zmierzPrzesuniecie } from './synchronizacja.js';
import { zapiszPlik } from './ustawienia.js';

/** Identyfikator formatu opisu pary. */
export const FORMAT_OPISU = 'budujemyai-live.para/1';

/** Jak czytać `przesuniecieMs` (zapisywane w każdym opisie). */
export const ZNAK_PRZESUNIECIA = 'czas w głównym pliku = czas w pliku kamery + przesuniecieMs';

/** Plik kamery może mieć znacznik czasu najwyżej o tyle późniejszy niż główny. */
export const LUZ_NAZWY_MS = 5000;

const WZOR_ZNACZNIKA = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2})-(\d{2})/;
const WZOR_KAMERY = /\.kamera(-\d+)?\.mp4$/i;
const WZOR_OPISU = /\.kamera(-\d+)?\.json$/i;
const ROZSZERZENIA_NAGRAN = new Set(['.mp4', '.mkv', '.mov', '.flv', '.ts']);
const KODY_ZAJETEGO = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** Czas ze znacznika na początku nazwy pliku („2026-12-11 10-00-00…”) w ms albo null. */
export function znacznikCzasu(nazwa) {
  const m = WZOR_ZNACZNIKA.exec(path.basename(String(nazwa ?? '')));
  if (!m) return null;
  const [r, mi, d, g, min, s] = m.slice(1).map(Number);
  const t = new Date(r, mi - 1, d, g, min, s).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Czy to nazwa pliku kamery. */
export const czyPlikKamery = (nazwa) => WZOR_KAMERY.test(String(nazwa ?? ''));

/** Ścieżki pary dla głównego pliku. */
export function sciezkiPary(plikGlowny) {
  const folder = path.dirname(plikGlowny);
  const baza = path.basename(plikGlowny, path.extname(plikGlowny));
  return { folder, baza, kamera: path.join(folder, `${baza}.kamera.mp4`), opis: path.join(folder, `${baza}.kamera.json`) };
}

const tenSamPlik = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const istnieje = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const pliki = (folder) => { try { return fs.readdirSync(folder); } catch { return []; } };
const czytajOpis = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/**
 * Opisy par w folderze: które pliki kamery i które pliki główne są już sparowane.
 * @returns {{kamery: Set<string>, glowne: Set<string>, opisy: Array<{plik: string, dane: object}>}} nazwy małymi literami
 */
function opisyWFolderze(folder) {
  const kamery = new Set(), glowne = new Set(), opisy = [];
  for (const nazwa of pliki(folder)) {
    if (!WZOR_OPISU.test(nazwa)) continue;
    const dane = czytajOpis(path.join(folder, nazwa));
    if (dane?.format !== FORMAT_OPISU) continue;
    opisy.push({ plik: path.join(folder, nazwa), dane });
    if (dane.kamera?.plik) kamery.add(path.basename(String(dane.kamera.plik)).toLowerCase());
    if (dane.glowny?.plik) glowne.add(path.basename(String(dane.glowny.plik)).toLowerCase());
  }
  return { kamery, glowne, opisy };
}

/** Pliki głównych nagrań w folderze (ze znacznikiem czasu w nazwie, bez plików kamery). */
function nagraniaWFolderze(folder) {
  return pliki(folder)
    .filter((n) => ROZSZERZENIA_NAGRAN.has(path.extname(n).toLowerCase()) && !czyPlikKamery(n) && znacznikCzasu(n) !== null)
    .map((n) => ({ nazwa: n, t: znacznikCzasu(n) }));
}

/**
 * Plik kamery należący do głównego nagrania: ścieżka podana przez OBS, a gdy jej nie ma — plik o nazwie głównego albo
 * niesparowany `*.kamera.mp4` ze znacznikiem czasu 0–5 s po głównym (najbliższy, o ile nie jest bliżej późniejszego nagrania).
 * @param {string} plikGlowny
 * @param {{plikZObs?: string|null}} [o]
 * @returns {string|null}
 */
export function znajdzPlikKamery(plikGlowny, { plikZObs = null } = {}) {
  if (plikZObs && istnieje(plikZObs)) return plikZObs;
  const { folder, kamera } = sciezkiPary(plikGlowny);
  const sparowane = opisyWFolderze(folder).kamery;
  if (istnieje(kamera) && !sparowane.has(path.basename(kamera).toLowerCase())) return kamera;
  const tG = znacznikCzasu(plikGlowny);
  if (tG === null) return null;
  const inne = nagraniaWFolderze(folder).filter((n) => n.t > tG);
  const kandydaci = pliki(folder)
    .filter((n) => czyPlikKamery(n) && !sparowane.has(n.toLowerCase()))
    .map((n) => ({ nazwa: n, t: znacznikCzasu(n) }))
    .filter((c) => c.t !== null && c.t >= tG && c.t - tG <= LUZ_NAZWY_MS)
    // plik kamery ze znacznikiem nie wcześniejszym niż późniejsze nagranie należy do tamtego nagrania
    .filter((c) => !inne.some((n) => n.t <= c.t))
    .sort((a, b) => a.t - b.t);
  return kandydaci.length ? path.join(folder, kandydaci[0].nazwa) : null;
}

/**
 * Zmienia nazwę pliku kamery na docelową. Nie nadpisuje: gdy cel istnieje, dopisuje „-2”, „-3”… Gdy plik jest jeszcze
 * zajęty (wtyczka go zamyka), ponawia przez kilka sekund.
 * @returns {Promise<{ok: true, plik: string} | {ok: false, powod: string}>}
 */
async function zmienNazwe(k, zrodlo, cel) {
  let wolny = cel;
  for (let nr = 2; istnieje(wolny); nr++) {
    if (nr > 50) return { ok: false, powod: 'za dużo plików o tej nazwie' };
    wolny = cel.replace(/\.kamera\.mp4$/i, `.kamera-${nr}.mp4`);
  }
  for (let proba = 0; ; proba++) {
    try {
      fs.renameSync(zrodlo, wolny);
      return { ok: true, plik: wolny };
    } catch (e) {
      if (e?.code === 'EXDEV') return { ok: false, powod: 'leży na innym dysku niż nagranie' };
      if (!KODY_ZAJETEGO.has(e?.code)) return { ok: false, powod: String(e?.message ?? e) };
      if (proba >= 11) return { ok: false, powod: 'plik jest zajęty przez inny program' };
      await k.czekaj(500);
    }
  }
}

/** Pierwsza wolna nazwa opisu dla głównego nagrania: `<nazwa>.kamera.json`, potem `<nazwa>.kamera-2.json`… */
function wolnyOpis(folder, baza) {
  let opis = path.join(folder, `${baza}.kamera.json`);
  for (let nr = 2; istnieje(opis) && nr <= 50; nr++) opis = path.join(folder, `${baza}.kamera-${nr}.json`);
  return opis;
}

const strumien = (s) => ({
  czasS: s?.ok ? s.czasS : null,
  szer: s?.ok ? s.wideo?.szer ?? null : null,
  wys: s?.ok ? s.wideo?.wys ?? null : null,
  kls: s?.ok ? s.wideo?.kls ?? null : null,
});

/**
 * Dopasowuje plik kamery do głównego nagrania: nazwa, pomiar przesunięcia, opis `.kamera.json`. Nie rzuca.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} plikGlowny ścieżka głównego nagrania
 * @param {{plikZObs?: string|null, odlozPomiar?: boolean}} [o] `plikZObs` = ścieżka pliku kamery odczytana z OBS;
 *   `odlozPomiar` = trwa transmisja, więc przesunięcie zmierzy dopiero `sparujZalegle` po jej końcu
 * @returns {Promise<{plikGlowny: string, plikKamery: string|null, opis: string|null, przesuniecieMs: number|null,
 *   metoda: 'dzwiek'|'dlugosc'|'brak'|'odlozone', pewnosc: string, ostrzezenia: string[]}>}
 */
export async function sparuj(k, plikGlowny, { plikZObs = null, odlozPomiar = false } = {}) {
  const ostrzezenia = [];
  const wynik = { plikGlowny, plikKamery: null, opis: null, przesuniecieMs: null, metoda: 'brak', pewnosc: 'brak', ostrzezenia };
  try {
    const { folder, baza, kamera: cel } = sciezkiPary(plikGlowny);
    const znaleziony = znajdzPlikKamery(plikGlowny, { plikZObs });
    if (!znaleziony) {
      ostrzezenia.push(`Nie ma pliku kamery do nagrania ${path.basename(plikGlowny)} (wtyczka go nie zapisała albo leży w innym folderze).`);
      return wynik;
    }
    const nazwaZObs = path.basename(znaleziony);
    let plikKamery = znaleziony;
    // nazwa „…kamera-2.mp4” nadana wcześniej zostaje — to już nazwa pary
    const maNazwePary = tenSamPlik(path.dirname(znaleziony), folder) && path.basename(znaleziony).toLowerCase().startsWith(`${baza.toLowerCase()}.kamera`);
    if (!maNazwePary) {
      const r = await zmienNazwe(k, znaleziony, cel);
      if (r.ok) plikKamery = r.plik;
      else ostrzezenia.push(`Plik kamery został pod nazwą ${znaleziony} — ${r.powod}.`);
    }
    wynik.plikKamery = plikKamery;

    // przy odłożonym pomiarze (trwa transmisja) nie uruchamiamy żadnego programu — także ffprobe
    const odlozone = { ok: false, powod: 'pomiar odłożony' };
    const sG = odlozPomiar ? odlozone : await sonda(k, plikGlowny);
    const sK = odlozPomiar ? odlozone : await sonda(k, plikKamery);
    const pomiar = odlozPomiar
      ? { metoda: 'odlozone', przesuniecieMs: null, pewnosc: 'brak', wspolczynnik: null, dryfMs: null, powod: 'trwa transmisja — pomiar po jej końcu' }
      : await zmierzPrzesuniecie(k, plikGlowny, plikKamery, { sondaGlowny: sG, sondaKamery: sK });
    if (pomiar.metoda === 'dlugosc') ostrzezenia.push(`Przesunięcie między nagraniem a plikiem kamery znam tylko w przybliżeniu (z długości plików): ${pomiar.powod}.`);
    else if (pomiar.metoda === 'brak') ostrzezenia.push(`Nie zmierzyłem przesunięcia między nagraniem a plikiem kamery: ${pomiar.powod}. Powtórz później: „live sparuj”.`);
    if (sK.ok && sK.wideo && (sK.wideo.szer < 1920 || sK.wideo.wys < 1080)) {
      ostrzezenia.push(`Plik kamery ma ${sK.wideo.szer}×${sK.wideo.wys} — mniej niż 1920×1080. Sprawdź rozdzielczość kamery w NVIDIA Broadcast.`);
    }

    const wTymFolderze = tenSamPlik(path.dirname(plikKamery), folder);
    // opis nazywa się jak plik kamery pary; gdy plik kamery został pod własną nazwą — jak główne nagranie
    const opis = wTymFolderze && path.basename(plikKamery).toLowerCase().startsWith(`${baza.toLowerCase()}.kamera`)
      ? plikKamery.replace(/\.mp4$/i, '.json')
      : wolnyOpis(folder, baza);
    zapiszPlik(opis, `${JSON.stringify({
      format: FORMAT_OPISU,
      utworzono: new Date(k.teraz()).toISOString(),
      glowny: { plik: path.basename(plikGlowny), ...strumien(sG) },
      kamera: { plik: wTymFolderze ? path.basename(plikKamery) : plikKamery, nazwaZObs, ...strumien(sK), kodek: sK.ok ? sK.wideo?.kodek ?? null : null },
      przesuniecieMs: pomiar.przesuniecieMs,
      znak: ZNAK_PRZESUNIECIA,
      metoda: pomiar.metoda,
      pewnosc: pomiar.pewnosc,
      wspolczynnik: pomiar.wspolczynnik,
      dryfMs: pomiar.dryfMs,
      ostrzezenia: [...ostrzezenia],
    }, null, 2)}\n`);
    Object.assign(wynik, { opis, przesuniecieMs: pomiar.przesuniecieMs, metoda: pomiar.metoda, pewnosc: pomiar.pewnosc });
  } catch (e) {
    ostrzezenia.push(`Dopasowanie pliku kamery do nagrania ${path.basename(plikGlowny)} nie powiodło się: ${e?.message ?? e}.`);
  }
  return wynik;
}

/** Pliki pary zapisane w opisie albo null, gdy któregoś już nie ma. */
function plikiZOpisu(folder, dane) {
  if (!dane?.glowny?.plik || !dane?.kamera?.plik) return null;
  const glowny = path.join(folder, path.basename(String(dane.glowny.plik)));
  const kamera = path.isAbsolute(String(dane.kamera.plik)) ? String(dane.kamera.plik) : path.join(folder, String(dane.kamera.plik));
  return istnieje(glowny) && istnieje(kamera) ? { glowny, kamera } : null;
}

/**
 * Dopasowuje parę dla wskazanego głównego nagrania; gdy para już jest opisana, mierzy przesunięcie od nowa.
 * Przy `odlozPomiar` (trwa transmisja) opisanej już pary nie rusza, a nową tylko nazywa i opisuje bez pomiaru.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} plikGlowny
 * @param {{odlozPomiar?: boolean}} [o]
 */
export async function sparujPonownie(k, plikGlowny, { odlozPomiar = false } = {}) {
  const { folder } = sciezkiPary(plikGlowny);
  const stary = opisyWFolderze(folder).opisy.find((o) => path.basename(String(o.dane.glowny?.plik ?? '')).toLowerCase() === path.basename(plikGlowny).toLowerCase());
  const para = stary ? plikiZOpisu(folder, stary.dane) : null;
  if (!para) return sparuj(k, plikGlowny, { odlozPomiar });
  if (odlozPomiar) {
    return {
      plikGlowny, plikKamery: para.kamera, opis: stary.plik, przesuniecieMs: stary.dane.przesuniecieMs ?? null,
      metoda: stary.dane.metoda ?? 'brak', pewnosc: stary.dane.pewnosc ?? 'brak',
      ostrzezenia: ['Trwa transmisja — pomiaru nie powtarzam; opis pary zostaje bez zmian. Powtórz „live sparuj” po jej końcu.'],
    };
  }
  try {
    fs.rmSync(stary.plik, { force: true }); // opis powstanie na nowo
  } catch (e) {
    return {
      plikGlowny, plikKamery: para.kamera, opis: stary.plik, przesuniecieMs: stary.dane.przesuniecieMs ?? null,
      metoda: stary.dane.metoda ?? 'brak', pewnosc: stary.dane.pewnosc ?? 'brak',
      ostrzezenia: [`Nie mogę zastąpić opisu ${path.basename(stary.plik)} (${e?.message ?? e}) — zamknij program, który go trzyma, i powtórz.`],
    };
  }
  return sparuj(k, plikGlowny, { plikZObs: para.kamera });
}

/**
 * Pliki kamery w folderze, które nie mają opisu pary (nazwy plików). Po `sparujZalegle` to pliki bez pasującego
 * głównego nagrania (znacznik czasu dalej niż 5 s od każdego nagrania) albo jeszcze zapisywane.
 * @param {string} folder
 * @returns {string[]}
 */
export function plikiKameryBezPary(folder) {
  const sparowane = opisyWFolderze(folder).kamery;
  return pliki(folder).filter((n) => czyPlikKamery(n) && !sparowane.has(n.toLowerCase())).sort();
}

/**
 * Dopasowuje zaległe pary w folderze nagrań: pliki kamery bez opisu (po zatrzymaniu przez strażnika, po awarii, po
 * nagraniu zatrzymanym w samym OBS) i opisy z odłożonym pomiarem. Świeżych plików (zmienionych przed chwilą) nie rusza.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} folder
 * @param {{odlozPomiar?: boolean, minWiekMs?: number, ponowBrak?: boolean}} [o] `ponowBrak` = mierz od nowa także pary,
 *   przy których pomiar wcześniej się nie udał
 * @returns {Promise<Array<Awaited<ReturnType<typeof sparuj>>>>} tylko pary, przy których coś zrobiono
 */
export async function sparujZalegle(k, folder, { odlozPomiar = false, minWiekMs = 10000, ponowBrak = false } = {}) {
  const zrobione = [];
  /** Kłopot z jedną parą nie może porzucić pozostałych: wraca jako ostrzeżenie przy tej parze. */
  const nieudana = (plikGlowny, e) => ({
    plikGlowny, plikKamery: null, opis: null, przesuniecieMs: null, metoda: 'brak', pewnosc: 'brak', blad: true,
    ostrzezenia: [`Nie dopasowałem pary dla ${path.basename(plikGlowny)}: ${e?.message ?? e}.`],
  });
  try {
    const { kamery: sparowane, glowne: sparowaneGlowne, opisy } = opisyWFolderze(folder);

    // 1. odłożone pomiary (nagranie skończone w trakcie transmisji)
    if (!odlozPomiar) {
      for (const { plik, dane } of opisy) {
        if (!(dane.metoda === 'odlozone' || (ponowBrak && dane.metoda === 'brak'))) continue;
        const para = plikiZOpisu(folder, dane);
        if (!para) continue;
        try {
          fs.rmSync(plik, { force: true }); // opis powstanie na nowo, już z pomiarem
          zrobione.push(await sparuj(k, para.glowny, { plikZObs: para.kamera }));
        } catch (e) {
          zrobione.push(nieudana(para.glowny, e));
        }
      }
    }

    // 2. pliki kamery bez opisu
    const nagrania = nagraniaWFolderze(folder).filter((n) => !sparowaneGlowne.has(n.nazwa.toLowerCase()));
    const teraz = k.teraz();
    const wolne = pliki(folder)
      .filter((n) => czyPlikKamery(n) && !sparowane.has(n.toLowerCase()))
      .map((n) => ({ nazwa: n, t: znacznikCzasu(n) }))
      .filter((c) => c.t !== null)
      .sort((a, b) => a.t - b.t);
    const zajete = new Set(zrobione.map((z) => path.basename(z.plikGlowny).toLowerCase()));
    for (const c of wolne) {
      let wiek = Infinity;
      try { wiek = teraz - fs.statSync(path.join(folder, c.nazwa)).mtimeMs; } catch { continue; }
      if (wiek < minWiekMs) continue;
      // główne nagranie: najpóźniejsze ze znacznikiem nie późniejszym niż plik kamery (najwyżej 5 s wcześniej)
      const glowne = nagrania
        .filter((n) => n.t <= c.t && c.t - n.t <= LUZ_NAZWY_MS && !zajete.has(n.nazwa.toLowerCase()))
        .sort((a, b) => b.t - a.t)[0];
      if (!glowne) continue;
      zajete.add(glowne.nazwa.toLowerCase());
      try {
        zrobione.push(await sparuj(k, path.join(folder, glowne.nazwa), { plikZObs: path.join(folder, c.nazwa), odlozPomiar }));
      } catch (e) {
        zrobione.push(nieudana(path.join(folder, glowne.nazwa), e));
      }
    }
  } catch {
    // zaległe pary to porządki — błąd odczytu folderu nie może niczego zatrzymać
  }
  return zrobione;
}
