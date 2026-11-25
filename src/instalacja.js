// src/instalacja.js — pliki startowe przenośnego OBS w <folder OBS>\config\obs-studio\ (zapisywane przy ZAMKNIĘTYM OBS):
// sterowanie zdalne (obs-websocket) włączone z hasłem, pominięty kreator, bez aktualizacji w tle, ukrywanie okien OBS
// przed przechwytywaniem, profil „Szkolenie” (kadr 2560×1440, 30 kl./s, Rec. 709) i kolekcja scen „Szkolenie”.
//
// Zasady:
// - istniejące pliki są UZUPEŁNIANE (zmieniamy tylko swoje klucze), nie nadpisywane; kolekcji scen, która już istnieje,
//   nie ruszamy wcale — scenę buduje „live przygotuj”;
// - pliku service.json (klucz transmisji) ten moduł nie czyta, nie tworzy i nie zmienia;
// - ustawień kodera (NVENC, bitrate) ten moduł NIE zapisuje: nazw pól nie zgadujemy. Koder ustawia się raz w oknie OBS,
//   a odczytajKoder() pokazuje, co OBS zapisał w profilu — z tego powstanie zapis kodera w następnym kroku.
//
// Nazwy plików i kluczy pochodzą ze źródeł OBS 33.0.3 (frontend/, libobs/) i obs-websocket 5.7.6 (src/Config.cpp);
// na żywym OBS jeszcze niesprawdzone — lista w docs/instrukcja.md.

import fs from 'node:fs';
import path from 'node:path';

import { KADR } from './kadr.js';
import { czytajHaslo, czytajJson, noweHaslo, zapiszPlik, PLIK_STARTOWY_OBS } from './ustawienia.js';
import { BladLive } from './wynik.js';

export const PROFIL = 'Szkolenie';
export const KOLEKCJA = 'Szkolenie';
export const PORT = 4455;

/** Pliki profilu, których narzędzie nie dotyka: service.json zawiera klucz transmisji. */
export const PLIKI_ZAKAZANE = Object.freeze(['service.json']);

/** Znacznik kolejności bajtów UTF-8 — OBS na Windows zaczyna nim swoje pliki ini. */
const BOM = '﻿';

/** Klucze plików ini: [plik, sekcja, klucz, wartość, opis]. */
export const KLUCZE_INI = Object.freeze({
  // global.ini — ustawienia programu
  'global.ini': Object.freeze([
    ['General', 'EnableAutoUpdates', 'false', 'bez sprawdzania aktualizacji w tle'],
  ]),
  // user.ini — ustawienia użytkownika
  'user.ini': Object.freeze([
    ['General', 'FirstRun', 'true', 'kreator pierwszego uruchomienia pominięty'],
    ['General', 'ConfirmOnExit', 'true', 'pytanie przy zamykaniu OBS w trakcie transmisji'],
    ['BasicWindow', 'HideOBSWindowsFromCapture', 'true', 'okna OBS niewidoczne w przechwytywaniu ekranu'],
    ['BasicWindow', 'SysTrayEnabled', 'true', 'ikona OBS w zasobniku'],
    ['Basic', 'Profile', PROFIL, 'bieżący profil'],
    ['Basic', 'ProfileDir', PROFIL, 'folder bieżącego profilu'],
    ['Basic', 'SceneCollection', KOLEKCJA, 'bieżąca kolekcja scen'],
    ['Basic', 'SceneCollectionFile', `${KOLEKCJA}.json`, 'plik bieżącej kolekcji scen (OBS 33 zapisuje nazwę z rozszerzeniem)'],
  ]),
});

/** Klucze profilu (basic.ini): obraz. Kodera tu NIE ma — patrz nagłówek pliku. */
export const KLUCZE_PROFILU = Object.freeze([
  ['General', 'Name', PROFIL],
  ['Video', 'BaseCX', String(KADR.W)],
  ['Video', 'BaseCY', String(KADR.H)],
  ['Video', 'OutputCX', String(KADR.W)],
  ['Video', 'OutputCY', String(KADR.H)],
  ['Video', 'FPSType', '0'],
  ['Video', 'FPSCommon', '30'],
  ['Video', 'ColorFormat', 'NV12'],
  ['Video', 'ColorSpace', '709'],
  ['Video', 'ColorRange', 'Partial'],
]);

// ---------- pliki ini ----------

/**
 * Ustawia klucz w tekście pliku ini, zachowując resztę pliku (kolejność, inne klucze, znacznik BOM, końce wierszy).
 * @param {string} tekst zawartość pliku ('' = nowy plik)
 * @param {string} sekcja @param {string} klucz @param {string} wartosc
 * @returns {string}
 */
export function ustawWIni(tekst, sekcja, klucz, wartosc) {
  const bom = tekst.startsWith(BOM);
  const koniec = tekst.includes('\r\n') ? '\r\n' : '\n';
  const wiersze = (bom ? tekst.slice(1) : tekst).split(/\r?\n/);
  if (wiersze.length && wiersze[wiersze.length - 1] === '') wiersze.pop();
  const nowy = `${klucz}=${wartosc}`;

  const poczatek = wiersze.findIndex((w) => w.trim() === `[${sekcja}]`);
  if (poczatek === -1) {
    if (wiersze.length && wiersze[wiersze.length - 1].trim() !== '') wiersze.push('');
    wiersze.push(`[${sekcja}]`, nowy);
  } else {
    let kres = wiersze.findIndex((w, i) => i > poczatek && /^\s*\[.*\]\s*$/.test(w));
    if (kres === -1) kres = wiersze.length;
    const jest = wiersze.findIndex((w, i) => i > poczatek && i < kres && w.slice(0, w.indexOf('=')).trim() === klucz && w.includes('='));
    if (jest !== -1) wiersze[jest] = nowy;
    else {
      let wstaw = kres;
      while (wstaw > poczatek + 1 && wiersze[wstaw - 1].trim() === '') wstaw -= 1; // przed pustymi wierszami na końcu sekcji
      wiersze.splice(wstaw, 0, nowy);
    }
  }
  return `${bom ? BOM : ''}${wiersze.join(koniec)}${koniec}`;
}

/** Odczyt wartości klucza z tekstu ini (null, gdy brak). */
export function czytajZIni(tekst, sekcja, klucz) {
  let wSekcji = false;
  for (const w of tekst.replace(/^﻿/, '').split(/\r?\n/)) {
    const naglowek = /^\s*\[(.*)\]\s*$/.exec(w);
    if (naglowek) { wSekcji = naglowek[1] === sekcja; continue; }
    if (!wSekcji) continue;
    const p = w.indexOf('=');
    if (p !== -1 && w.slice(0, p).trim() === klucz) return w.slice(p + 1);
  }
  return null;
}

/** Wszystkie klucze sekcji jako obiekt (pusty, gdy sekcji nie ma). */
export function sekcjaIni(tekst, sekcja) {
  const wynik = {};
  let wSekcji = false;
  for (const w of tekst.replace(/^﻿/, '').split(/\r?\n/)) {
    const naglowek = /^\s*\[(.*)\]\s*$/.exec(w);
    if (naglowek) { wSekcji = naglowek[1] === sekcja; continue; }
    const p = w.indexOf('=');
    if (wSekcji && p !== -1) wynik[w.slice(0, p).trim()] = w.slice(p + 1);
  }
  return wynik;
}

const czytajTekst = (plik) => { try { return fs.readFileSync(plik, 'utf8'); } catch { return null; } };

/**
 * Ustawia klucze w pliku ini. Nowy plik dostaje BOM (jak pliki zapisywane przez OBS na Windows).
 * @returns {'utworzony'|'zmieniony'|'bez zmian'}
 */
function uzupelnijIni(plik, klucze) {
  const przed = czytajTekst(plik);
  let tekst = przed ?? BOM;
  for (const [sekcja, klucz, wartosc] of klucze) tekst = ustawWIni(tekst, sekcja, klucz, wartosc);
  if (tekst === przed) return 'bez zmian';
  zapiszPlik(plik, tekst);
  return przed === null ? 'utworzony' : 'zmieniony';
}

// ---------- kolekcja scen ----------

/** Najmniejsza kolekcja scen: jedna pusta scena „Szkolenie”, bez globalnych urządzeń dźwięku (dźwięk pulpitu wyłączony). */
export function kolekcjaStartowa() {
  return {
    name: KOLEKCJA,
    version: 2,
    current_scene: KOLEKCJA,
    current_program_scene: KOLEKCJA,
    scene_order: [{ name: KOLEKCJA }],
    sources: [{
      id: 'scene',
      versioned_id: 'scene',
      name: KOLEKCJA,
      settings: { id_counter: 0, custom_size: false, items: [] },
    }],
    groups: [],
    transitions: [],
    quick_transitions: [],
    modules: {},
  };
}

// ---------- plik startowy ----------

/** Treść pliku .cmd uruchamiającego OBS (ASCII, CRLF). */
export function trescPlikuStartowego() {
  return [
    '@echo off',
    'REM Uruchamia przenosny OBS BudujemyAI z profilem i kolekcja scen "Szkolenie".',
    'REM Zapisane przez: live instaluj. OBS zamykaj zawsze z menu Plik - Zakoncz, nigdy przez Menedzera zadan.',
    'cd /d "%~dp0bin\\64bit"',
    `start "" obs64.exe --portable --profile "${PROFIL}" --collection "${KOLEKCJA}" --disable-updater`,
    '',
  ].join('\r\n');
}

// ---------- instalacja ----------

/** Ścieżki plików konfiguracji OBS, które zapisuje instalacja. */
export function plikiObs(s) {
  const k = s.konfiguracja;
  return {
    tryb: path.join(s.obs, 'portable_mode.txt'),
    bezAktualizacji: path.join(s.obs, 'disable_updater.txt'),
    znaczniki: path.join(k, '.sentinel'),
    globalny: path.join(k, 'global.ini'),
    uzytkownika: path.join(k, 'user.ini'),
    websocket: path.join(k, 'plugin_config', 'obs-websocket', 'config.json'),
    profil: path.join(k, 'basic', 'profiles', PROFIL),
    profilIni: path.join(k, 'basic', 'profiles', PROFIL, 'basic.ini'),
    kolekcja: path.join(k, 'basic', 'scenes', `${KOLEKCJA}.json`),
    startowy: path.join(s.obs, PLIK_STARTOWY_OBS),
  };
}

/**
 * Zapisuje pliki startowe OBS. Odmawia, gdy OBS nie jest rozpakowany albo gdy działa.
 * @param {ReturnType<import('./ustawienia.js').sciezki>} s
 * @param {{czyProcesDziala: () => Promise<boolean|null>, noweHaslo?: boolean}} o
 * @returns {Promise<{pliki: Array<{plik: string, stan: string, opis: string}>, ostrzezenia: string[], hasloNowe: boolean}>}
 */
export async function zainstaluj(s, { czyProcesDziala, noweHaslo: wymusNowe = false }) {
  if (!fs.existsSync(s.obsExe)) {
    throw new BladLive('OBS_NIEZAINSTALOWANY', `Nie ma OBS w ${s.obs} (brak pliku bin\\64bit\\obs64.exe).`, {
      wskazowka: `Rozpakuj OBS Studio 33 (plik zip dla Windows x64 ze strony obsproject.com) do folderu ${s.obs} i uruchom „live instaluj” ponownie.`,
    });
  }
  const ostrzezenia = [];
  const proces = await czyProcesDziala().catch(() => null);
  if (proces === true) {
    throw new BladLive('OBS_DZIALA', 'OBS jest uruchomiony — ustawienia startowe zapisuję tylko przy zamkniętym OBS (inaczej OBS nadpisze je przy wyjściu).', {
      wskazowka: 'Zamknij OBS z menu Plik → Zakończ (nie przez Menedżera zadań) i uruchom „live instaluj” ponownie.',
    });
  }
  if (proces === null) ostrzezenia.push('Nie udało się sprawdzić, czy OBS działa. Jeśli jest uruchomiony, zamknij go i powtórz „live instaluj”.');

  const p = plikiObs(s);
  const pliki = [];
  const zapisz = (plik, stan, opis) => pliki.push({ plik, stan, opis });

  // Hasło do sterowania: jedno, w pliku poza gitem i w konfiguracji obs-websocket
  let haslo = wymusNowe ? null : czytajHaslo(s.haslo);
  const hasloNowe = haslo === null;
  if (hasloNowe) {
    haslo = noweHaslo();
    zapiszPlik(s.haslo, `${haslo}\n`);
  }
  zapisz(s.haslo, hasloNowe ? 'utworzony' : 'bez zmian', 'hasło do sterowania OBS (poza gitem)');

  // Tryb przenośny
  for (const [plik, opisZnacznika] of [[p.tryb, 'znacznik trybu przenośnego'], [p.bezAktualizacji, 'znacznik: bez aktualizatora OBS']]) {
    if (!fs.existsSync(plik)) { zapiszPlik(plik, ''); zapisz(plik, 'utworzony', opisZnacznika); }
    else zapisz(plik, 'bez zmian', opisZnacznika);
  }
  if (znacznikiNieprawidlowegoZamkniecia(s).length) {
    ostrzezenia.push('OBS był ostatnio zamknięty nieprawidłowo. Przy starcie zapyta o tryb awaryjny — wybierz „Uruchom normalnie” (Launch Normal); tryb awaryjny wyłącza sterowanie.');
  }

  // obs-websocket: włączony, z hasłem, bez okienek powiadomień
  const wsPrzed = czytajJson(p.websocket);
  const wsPo = { ...(wsPrzed ?? {}), first_load: false, server_enabled: true, server_port: PORT, auth_required: true, server_password: haslo, alerts_enabled: false };
  if (JSON.stringify(wsPrzed) !== JSON.stringify(wsPo)) {
    zapiszPlik(p.websocket, `${JSON.stringify(wsPo, null, 4)}\n`);
    zapisz(p.websocket, wsPrzed ? 'zmieniony' : 'utworzony', `sterowanie zdalne włączone, port ${PORT}, z hasłem`);
  } else zapisz(p.websocket, 'bez zmian', `sterowanie zdalne włączone, port ${PORT}, z hasłem`);

  // global.ini i user.ini
  zapisz(p.globalny, uzupelnijIni(p.globalny, KLUCZE_INI['global.ini']), KLUCZE_INI['global.ini'].map((x) => x[3]).join('; '));
  zapisz(p.uzytkownika, uzupelnijIni(p.uzytkownika, KLUCZE_INI['user.ini']), 'pominięty kreator, okna OBS ukryte przed przechwytywaniem, profil i kolekcja „Szkolenie”');

  // Profil: tylko obraz. Kodera i pliku service.json nie dotykamy.
  zapisz(p.profilIni, uzupelnijIni(p.profilIni, KLUCZE_PROFILU), `profil „${PROFIL}”: kadr ${KADR.W}×${KADR.H}, 30 kl./s, Rec. 709`);

  // Kolekcja scen: tylko gdy jej nie ma
  if (!fs.existsSync(p.kolekcja)) {
    zapiszPlik(p.kolekcja, `${JSON.stringify(kolekcjaStartowa(), null, 4)}\n`);
    zapisz(p.kolekcja, 'utworzony', `kolekcja scen „${KOLEKCJA}” z pustą sceną`);
  } else zapisz(p.kolekcja, 'bez zmian', `kolekcja scen „${KOLEKCJA}” już istnieje — nie ruszam`);

  // Plik startowy OBS
  const startPrzed = czytajTekst(p.startowy);
  const startPo = trescPlikuStartowego();
  if (startPrzed !== startPo) { zapiszPlik(p.startowy, startPo); zapisz(p.startowy, startPrzed === null ? 'utworzony' : 'zmieniony', 'plik startowy OBS'); }
  else zapisz(p.startowy, 'bez zmian', 'plik startowy OBS');

  return { pliki, ostrzezenia, hasloNowe };
}

/**
 * Pliki run_* w configobs-studio.sentinel zostające po nieprawidłowym zamknięciu OBS. Gdy są, OBS przy starcie
 * pokazuje okno z pytaniem o tryb awaryjny, które blokuje sterowanie. Tylko odczyt — narzędzie ich nie usuwa.
 */
export function znacznikiNieprawidlowegoZamkniecia(s) {
  try { return fs.readdirSync(plikiObs(s).znaczniki).filter((n) => n.startsWith('run_')); } catch { return []; }
}

// ---------- odczyt kodera zapisanego przez OBS ----------

/**
 * Odczytuje, jaki koder i jakie jego ustawienia OBS zapisał w profilu „Szkolenie” (po ustawieniu ich w oknie OBS).
 * Czyta wyłącznie basic.ini oraz streamEncoder.json / recordEncoder.json — nigdy service.json.
 * @returns {{profil: string, tryb: string|null, wyjscie: object, proste: object, zaawansowane: object,
 *            koderTransmisji: object|null, koderNagrania: object|null, brak: string[]}}
 */
export function odczytajKoder(s) {
  const p = plikiObs(s);
  const plikProfilu = (nazwa) => {
    if (PLIKI_ZAKAZANE.includes(nazwa.toLowerCase())) throw new BladLive('PLIK_ZAKAZANY', `Narzędzie nie czyta pliku ${nazwa} (klucz transmisji).`);
    return path.join(p.profil, nazwa);
  };
  const ini = czytajTekst(plikProfilu('basic.ini'));
  if (ini === null) {
    throw new BladLive('BRAK_PROFILU', `Nie ma profilu „${PROFIL}” (${p.profilIni}).`, { wskazowka: 'Uruchom „live instaluj”, wystartuj OBS i ustaw koder w Ustawienia → Wyjście.' });
  }
  const brak = [];
  const json = (nazwa) => {
    const v = czytajJson(plikProfilu(nazwa));
    if (v === null) brak.push(nazwa);
    return v;
  };
  return {
    profil: p.profil,
    tryb: czytajZIni(ini, 'Output', 'Mode'),
    wyjscie: sekcjaIni(ini, 'Output'),
    proste: sekcjaIni(ini, 'SimpleOutput'),
    zaawansowane: sekcjaIni(ini, 'AdvOut'),
    koderTransmisji: json('streamEncoder.json'),
    koderNagrania: json('recordEncoder.json'),
    brak,
  };
}
