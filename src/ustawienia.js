// src/ustawienia.js — ścieżki, plik ustawień kadru i hasło do sterowania OBS.
// Wszystko, co zmienne, leży w folderze `runtime\` repo (poza gitem). Hasło nigdy nie trafia do argumentów
// poleceń, dziennika ani odpowiedzi narzędzia.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

import { KAMERA_DOMYSLNA, ROZMIAR_W_OBSZARZE_DOMYSLNY, UKLAD_DOMYSLNY, UKLADY } from './kadr.js';

/** Folder repo. */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Nazwa pliku startowego OBS, który zapisuje `live instaluj`. */
export const PLIK_STARTOWY_OBS = 'Uruchom OBS BudujemyAI.cmd';

/**
 * Ścieżki narzędzia. Zmienne środowiskowe służą testom i nietypowym instalacjom:
 * LIVE_OBS (folder przenośnego OBS), LIVE_RUNTIME (folder roboczy), LIVE_ADRES (adres sterowania),
 * LIVE_LOCALCAM_USTAWIENIA (plik ustawień LocalCam, tylko do odczytu), LIVE_FFMPEG i LIVE_FFPROBE (ścieżki programów).
 * @param {NodeJS.ProcessEnv} [env]
 */
export function sciezki(env = process.env) {
  const obs = env.LIVE_OBS || 'C:\\OBS-BudujemyAI';
  const runtime = env.LIVE_RUNTIME || path.join(REPO, 'runtime');
  return {
    repo: REPO,
    obs,
    obsExe: path.join(obs, 'bin', '64bit', 'obs64.exe'),
    plikStartowy: path.join(obs, PLIK_STARTOWY_OBS),
    konfiguracja: path.join(obs, 'config', 'obs-studio'),
    nagrania: path.join(obs, 'nagrania'),
    runtime,
    haslo: path.join(runtime, 'obs-haslo.txt'),
    ustawienia: path.join(runtime, 'ustawienia.json'),
    sesja: path.join(runtime, 'sesja.json'),
    straznik: path.join(runtime, 'straznik.json'),
    dziennikStraznika: path.join(runtime, 'straznik.log'),
    /** Znak życia plakietki aplikacji na pulpicie (odświeżany co 2 s; czyta go strażnik uruchomiony przez aplikację). */
    plakietka: path.join(runtime, 'plakietka.puls'),
    /** Ostatni podgląd kadru z aplikacji (zrzut z OBS). */
    podglad: path.join(runtime, 'podglad-kadru.png'),
    /** Dziennik aplikacji na pulpicie (bez hasła i bez treści odpowiedzi OBS). */
    dziennikAplikacji: path.join(runtime, 'aplikacja.log'),
    localcam: env.LIVE_LOCALCAM_USTAWIENIA || 'C:\\dev\\budujemyai-localcam\\runtime\\ustawienia.json',
    adres: env.LIVE_ADRES || 'ws://127.0.0.1:4455',
    /** Programy do pomiaru przesunięcia między nagraniem a plikiem kamery (domyślnie z PATH). */
    ffmpeg: env.LIVE_FFMPEG || 'ffmpeg',
    ffprobe: env.LIVE_FFPROBE || 'ffprobe',
  };
}

/** Ustawienia domyślne (plan zatwierdzony 2026-11-25; układ „pas na dole, obszar 1:1” potwierdzony przy STOP 0). */
export const USTAWIENIA_DOMYSLNE = Object.freeze({
  /** Obszar ekranu {x, y, w, h}; null = cały monitor. */
  obszar: null,
  /** Kamera w pasie: rozmiar 'pas' | 'S' | 'M' | 'L', pozycja 'prawo' | 'srodek' | 'lewo'. */
  kamera: { ...KAMERA_DOMYSLNA },
  kameraWlaczona: true,
  /** Układ kadru: 'pas' (pas na dole, kadr 2560×1440) albo 'obszar' (obraz = obszar, kamera w jego prawym dolnym rogu). */
  uklad: UKLAD_DOMYSLNY,
  /** Kamera w układzie 'obszar': rozmiar 'S' | 'M' | 'L'. */
  kameraObszar: { rozmiar: ROZMIAR_W_OBSZARZE_DOMYSLNY },
  /** Ostatni rozmiar monitora odczytany z OBS (zapas, gdy OBS nie poda rozmiaru źródła). */
  monitor: { w: 2560, h: 1080 },
  /** Fragmenty nazw urządzeń. Mikrofon: BRIO, ale nie „Mikrofon NVIDIA Broadcast” (jego źródłem jest Stereomix). */
  urzadzenia: { kamera: 'NVIDIA Broadcast', mikrofon: 'BRIO', mikrofonNie: 'NVIDIA Broadcast' },
  /** Kolor tła kadru (#rrggbb). */
  kolorTla: '#111111',
  /** Folder nagrań OBS; null = <folder OBS>\nagrania. */
  folderNagran: null,
  /** Po ilu godzinach strażnik kończy transmisję i nagranie. */
  limitGodzin: 4,
  /** Osobny plik samej kamery obok nagrania (wtyczka Source Record). false = wyłączone, `live przygotuj` usuwa ukryte źródło. */
  zapisKamery: true,
});

const czyObiekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Scala ustawienia z pliku z domyślnymi (głęboko, tylko dla zwykłych obiektów). */
function scal(domyslne, zPliku) {
  if (!czyObiekt(zPliku)) return structuredClone(domyslne);
  const wynik = {};
  for (const k of Object.keys(domyslne)) {
    const d = domyslne[k], p = zPliku[k];
    if (p === undefined) wynik[k] = structuredClone(d);
    else if (czyObiekt(d) && czyObiekt(p)) wynik[k] = scal(d, p);
    else wynik[k] = p;
  }
  return wynik;
}

/**
 * Czyta ustawienia; brak pliku albo zepsuty plik = domyślne (zepsuty zgłasza pole `uszkodzony`).
 * @param {string} plik
 * @returns {typeof USTAWIENIA_DOMYSLNE & {uszkodzony?: string}}
 */
export function czytajUstawienia(plik) {
  let tekst;
  try { tekst = fs.readFileSync(plik, 'utf8'); } catch { return structuredClone(USTAWIENIA_DOMYSLNE); }
  try {
    return scal(USTAWIENIA_DOMYSLNE, JSON.parse(tekst.replace(/^\uFEFF/, '')));
  } catch (e) {
    return { ...structuredClone(USTAWIENIA_DOMYSLNE), uszkodzony: String(e?.message ?? e) };
  }
}

/** Zapisuje plik w całości albo wcale (plik tymczasowy + zmiana nazwy). @param {string} plik @param {string} tresc */
export function zapiszPlik(plik, tresc) {
  fs.mkdirSync(path.dirname(plik), { recursive: true });
  const tmp = `${plik}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, tresc);
  fs.renameSync(tmp, plik);
}

/** Zapisuje ustawienia (bez pola `uszkodzony`). */
export function zapiszUstawienia(plik, ustawienia) {
  const { uszkodzony, ...reszta } = ustawienia;
  zapiszPlik(plik, `${JSON.stringify(reszta, null, 2)}\n`);
}

/** Czyta JSON albo zwraca null (brak pliku, zły JSON). */
export function czytajJson(plik) {
  try { return JSON.parse(fs.readFileSync(plik, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

/** Układ kadru z ustawień ('pas' albo 'obszar'). */
export function ukladZUstawien(ustawienia) {
  return UKLADY.includes(ustawienia.uklad) ? ustawienia.uklad : UKLAD_DOMYSLNY;
}

/**
 * Kamera z ustawień dla bieżącego układu; null, gdy wyłączona. Układ 'pas': `kamera` (rozmiar i pozycja w pasie);
 * układ 'obszar': `kameraObszar` (tylko rozmiar S/M/L, zawsze prawy dolny róg) — oba zapamiętane osobno, więc zmiana
 * w jednym układzie nie rusza drugiego.
 */
export function kameraZUstawien(ustawienia) {
  if (!ustawienia.kameraWlaczona) return null;
  if (ukladZUstawien(ustawienia) === 'obszar') {
    return { rozmiar: ustawienia.kameraObszar?.rozmiar ?? ROZMIAR_W_OBSZARZE_DOMYSLNY, pozycja: 'prawo' };
  }
  return { ...KAMERA_DOMYSLNA, ...(ustawienia.kamera ?? {}) };
}

/** Folder nagrań z ustawień albo domyślny. */
export function folderNagran(ustawienia, s) {
  return ustawienia.folderNagran || s.nagrania;
}

// ---------- hasło do sterowania OBS ----------

/** Hasło z pliku albo null. Wynik NIE może trafić do komunikatów. @param {string} plik */
export function czytajHaslo(plik) {
  try {
    const h = fs.readFileSync(plik, 'utf8').replace(/^\uFEFF/, '').trim();
    return h || null;
  } catch {
    return null;
  }
}

/** Nowe losowe hasło (32 znaki z alfabetu base64url). */
export function noweHaslo() {
  return randomBytes(24).toString('base64url');
}
