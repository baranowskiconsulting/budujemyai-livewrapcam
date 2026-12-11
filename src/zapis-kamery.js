// src/zapis-kamery.js — osobny plik kamery obok nagrania OBS (wtyczka „Source Record”, strona OBS).
//
// Kamera w OBS jest jedna: źródło „Kamera” bez żadnego filtra skali (NVIDIA Broadcast daje obraz tylko jednemu
// odbiorcy w programie — drugie źródło tej samej kamery dostaje planszę). Okienko kamery w kadrze robi scena pośrednia
// „Kamera – okienko” (src/scena.js): to na niej siedzi filtr zmniejszający. Dzięki temu wtyczka, która nagrywa źródło
// po wszystkich jego filtrach, dostaje z „Kamery” pełny obraz. Na czas nagrania `live` zakłada na „Kamerze” filtr
// „Zapis kamery” w trybie „razem z nagraniem OBS”: wtyczka sama zaczyna i kończy swój plik razem z głównym nagraniem
// (także gdy nagranie zatrzyma strażnik). Gdy nic już nie trwa, filtr jest zdejmowany.
//
// Zasady bezpieczeństwa (z przeglądu kodu wtyczki 0.5.0; co jeszcze niesprawdzone na żywym OBS: docs/instrukcja.md):
//  - filtr nie może istnieć przy zmianie rozmiaru obrazu OBS (wtyczka trzymałaby nieważny widok),
//  - filtra nie ruszamy, gdy jego wyjście działa albo się zamyka, ani tuż po starcie albo stopie,
//  - nie używamy poleceń startu samej wtyczki (zapisują w OBS tryb „nagrywaj zawsze”),
//  - kłopot z plikiem kamery to zawsze tylko ostrzeżenie — nigdy nie blokuje transmisji ani nagrania.
//
// Ten moduł nie importuje scena.js (to scena.js importuje ten) — nazwę sceny okienka dostaje w argumentach.

import path from 'node:path';

import { BladObs, STATUS } from './obs.js';
import { czekajAz } from './polaczenie.js';

/** Nazwy w OBS. Filtr siedzi na źródle kamery; wyjście wtyczki nazywa się tak jak filtr. */
export const ZAPIS = Object.freeze({
  zrodlo: 'Kamera',
  filtr: 'Zapis kamery',
  rodzajFiltra: 'source_record_filter',
});

/** Ukryte drugie źródło kamery z wcześniejszej wersji narzędzia (Broadcast dawał mu planszę) — `przygotuj` je usuwa. */
export const STARE_ZRODLO_ZAPISU = 'Kamera do pliku';

/** Tryby pracy filtra (`record_mode`): 3 = razem z nagraniem OBS. */
export const TRYB_ZAPISU = Object.freeze({ nigdy: 0, zawsze: 1, zTransmisja: 2, zNagraniem: 3 });

/** Wzór nazwy pliku kamery (znacznik czasu jak w nagraniach OBS + „.kamera”); rozszerzenie dopisuje wtyczka. */
export const WZOR_NAZWY_PLIKU = '%CCYY-%MM-%DD %hh-%mm-%ss.kamera';

/** Tyle czekamy po zdjęciu filtra, zanim cokolwiek ruszy albo zmieni się obraz (wtyczka kończy własne porządki). */
export const PAUZA_PO_ZDJECIU_MS = 1000;

/** Tyle czekamy po założeniu filtra, zanim cokolwiek ruszy (wtyczka tworzy widok źródła w kolejnych klatkach). */
export const ROZBIEG_FILTRA_MS = 1000;

/** Co powiedzieć, gdy OBS nie ma wtyczki. */
export const BRAK_WTYCZKI = 'OBS nie ma wtyczki Source Record (instalacja: docs\\instrukcja.md, rozdział „Plik kamery”).';

/**
 * Ustawienia filtra „Zapis kamery”. Folder zawsze jawnie: domyślna wartość wtyczki wskazuje inny folder niż nagrania.
 * Pola kodera (rate_control, cqp, keyint_sec…) wtyczka przekazuje prosto do kodera NVENC.
 * @param {string} folder folder nagrań OBS
 */
export function ustawieniaFiltra(folder) {
  return {
    record_mode: TRYB_ZAPISU.zNagraniem, stream_mode: TRYB_ZAPISU.nigdy, replay_buffer: false, remove_after_record: false, record_max_seconds: 0,
    path: folder, filename_formatting: WZOR_NAZWY_PLIKU, rec_format: 'hybrid_mp4',
    split_file: false, max_time_sec: 0, max_size_mb: 0, custom_ffmpeg_output: false,
    // ta sama ścieżka dźwięku co w głównym pliku (ścieżka 1) — po niej mierzymy przesunięcie między plikami
    different_audio: true, audio_track: 1, audio_encoder: 'ffmpeg_aac', audio_bitrate: 160, scale: false,
    encoder: 'obs_nvenc_h264_tex', rate_control: 'CQP', cqp: 27, keyint_sec: 1, preset: 'p5',
    tuning: 'hq', multipass: 'disabled', profile: 'high', bf: 2, lookahead: false, adaptive_quantization: true,
  };
}

const odmowa = (e) => e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE';

/** Czy OBS zna filtr wtyczki (czyli czy wtyczka jest wczytana). */
export async function czyWtyczkaJest(klient) {
  try {
    const r = await klient.zadanie('GetSourceFilterKindList');
    return (r?.sourceFilterKinds ?? []).includes(ZAPIS.rodzajFiltra);
  } catch (e) {
    if (odmowa(e)) return false;
    throw e;
  }
}

/** Filtr wtyczki na źródle „Kamera” albo null (także gdy źródła nie ma). */
export async function filtrZapisu(klient, o = {}) {
  const r = await klient.zadanieLubNull('GetSourceFilterList', { sourceName: ZAPIS.zrodlo }, [STATUS.ResourceNotFound], o);
  return (r?.filters ?? []).find((f) => f.filterKind === ZAPIS.rodzajFiltra || f.filterName === ZAPIS.filtr) ?? null;
}

/** Kody odmów OBS, przy których brak wyjścia wtyczki to zwykły stan, nie błąd. */
export const KODY_BRAKU_WYJSCIA = Object.freeze([STATUS.ResourceNotFound, STATUS.InvalidResourceState, STATUS.UnknownRequestType]);

/**
 * Stan wyjścia wtyczki (pliku kamery) albo null, gdy takiego wyjścia nie ma. Wyjście nazywa się jak filtr i istnieje
 * od startu pliku do chwili, gdy wtyczka go zamknie; `outputActive` mówi, czy jeszcze zapisuje.
 * @returns {Promise<{outputActive: boolean}|null>}
 */
export async function wyjscieZapisu(klient) {
  return klient.zadanieLubNull('GetOutputStatus', { outputName: ZAPIS.filtr }, [...KODY_BRAKU_WYJSCIA]);
}

/** Czy trwa transmisja albo nagranie (dwa świeże odczyty). */
export async function cosTrwa(klient) {
  return Boolean((await klient.zadanie('GetStreamStatus')).outputActive || (await klient.zadanie('GetRecordStatus')).outputActive);
}

/**
 * Zdejmuje filtr zapisu kamery — tylko gdy nie trwa transmisja ani nagranie (stan czytany tuż przed zdjęciem, nie
 * wcześniej) i wyjście filtra nie działa ani się nie zamyka.
 * @returns {Promise<'brak'|'zdjety'|'zajety'|'trwa'>} 'zajety' = plik kamery jeszcze trwa albo się zamyka;
 *   'trwa' = trwa transmisja albo nagranie; w obu przypadkach filtr został
 */
export async function zdejmijFiltrZapisu(klient) {
  const f = await filtrZapisu(klient);
  if (!f) return 'brak';
  if (await wyjscieZapisu(klient)) return 'zajety';
  if (await cosTrwa(klient)) return 'trwa';
  await klient.zadanie('RemoveSourceFilter', { sourceName: ZAPIS.zrodlo, filterName: f.filterName });
  return 'zdjety';
}

/**
 * Zakłada świeży filtr zapisu kamery (zaległy najpierw zdejmuje — świeży filtr ma zawsze ważny widok źródła).
 * Wołać, zanim ruszy nagranie i tylko gdy nic nie trwa; po założeniu czeka, aż wtyczka się rozbiegnie.
 * @param {import('./obs.js').KlientObs} klient
 * @param {string} folder folder nagrań OBS
 * @param {{czekaj: (ms: number) => Promise<void>}} o
 * @returns {Promise<'zalozony'|'zajety'|'trwa'>} 'zajety' = poprzedni plik kamery jeszcze się zamyka; 'trwa' = trwa
 *   transmisja albo nagranie; w obu przypadkach nic nie zmieniono
 */
export async function zalozFiltrZapisu(klient, folder, { czekaj }) {
  const stary = await zdejmijFiltrZapisu(klient);
  if (stary === 'zajety' || stary === 'trwa') return stary;
  if (stary === 'zdjety') await czekaj(PAUZA_PO_ZDJECIU_MS);
  if (await cosTrwa(klient)) return 'trwa'; // coś ruszyło w czasie pauzy — w trakcie filtra nie zakładamy
  await klient.zadanie('CreateSourceFilter', {
    sourceName: ZAPIS.zrodlo, filterName: ZAPIS.filtr, filterKind: ZAPIS.rodzajFiltra, filterSettings: ustawieniaFiltra(folder),
  });
  await czekaj(ROZBIEG_FILTRA_MS);
  return 'zalozony';
}

/**
 * Porządki w `live przygotuj` (wołać tylko, gdy nic nie trwa): zdejmuje zaległy filtr zapisu (po awarii albo
 * zatrzymaniu przez strażnika) i usuwa ukryte drugie źródło kamery z wcześniejszej wersji narzędzia.
 * @param {import('./obs.js').KlientObs} klient
 * @returns {Promise<{zmiany: string[], ostrzezenia: string[]}>}
 */
export async function posprzatajStaryZapis(klient) {
  const zmiany = [];
  const ostrzezenia = [];
  const stan = await zdejmijFiltrZapisu(klient);
  if (stan === 'zdjety') zmiany.push(`zdjęty zaległy filtr „${ZAPIS.filtr}”`);
  if (stan === 'zajety' || stan === 'trwa') ostrzezenia.push(`Plik kamery jeszcze się zamyka — filtr „${ZAPIS.filtr}” zostaje. Powtórz „live przygotuj” za chwilę.`);

  const { inputs } = await klient.zadanie('GetInputList');
  if (inputs.some((i) => i.inputName === STARE_ZRODLO_ZAPISU)) {
    if (stan === 'zajety' || stan === 'trwa') {
      ostrzezenia.push(`Źródło „${STARE_ZRODLO_ZAPISU}” z wcześniejszej wersji zostaje do następnego „live przygotuj”.`);
    } else {
      await klient.zadanie('RemoveInput', { inputName: STARE_ZRODLO_ZAPISU });
      zmiany.push(`usunięte źródło „${STARE_ZRODLO_ZAPISU}” (drugie źródło tej samej kamery nie dostaje obrazu z NVIDIA Broadcast)`);
    }
  }
  return { zmiany, ostrzezenia };
}

/**
 * Stan zapisu pliku kamery w OBS (same odczyty).
 * @param {import('./obs.js').KlientObs} klient
 * @param {string} scenaOkienka nazwa sceny pośredniej z kamerą („Kamera – okienko”)
 * @returns {Promise<{wtyczka: boolean, zrodlo: boolean, obraz: {w: number, h: number}|null, filtr: boolean, nagrywa: boolean, zamyka: boolean}>}
 *   `zrodlo` = źródło „Kamera” leży w scenie okienka (scena przygotowana); `obraz` = rozmiar obrazu kamery
 */
export async function stanZapisuKamery(klient, scenaOkienka) {
  const wtyczka = await czyWtyczkaJest(klient);
  const lista = await klient.zadanieLubNull('GetSceneItemList', { sceneName: scenaOkienka });
  const element = (lista?.sceneItems ?? []).find((x) => x.sourceName === ZAPIS.zrodlo) ?? null;
  const t = element?.sceneItemTransform;
  const wyjscie = await wyjscieZapisu(klient);
  return {
    wtyczka,
    zrodlo: Boolean(element),
    obraz: element ? { w: Math.round(t?.sourceWidth ?? 0), h: Math.round(t?.sourceHeight ?? 0) } : null,
    filtr: element ? Boolean(await filtrZapisu(klient)) : false,
    nagrywa: Boolean(wyjscie?.outputActive),
    zamyka: Boolean(wyjscie) && !wyjscie.outputActive,
  };
}

/**
 * Ścieżka pliku, który wtyczka właśnie zapisuje (ustawienia jej wyjścia), albo null. Czytać PRZED końcem nagrania —
 * potem wyjście znika. Jedyne wyjście, o którego ustawienia narzędzie pyta OBS.
 * @returns {Promise<string|null>}
 */
export async function plikKameryWTrakcie(klient, o = {}) {
  const r = await klient.zadanieLubNull('GetOutputSettings', { outputName: ZAPIS.filtr }, [...KODY_BRAKU_WYJSCIA], o);
  const p = r?.outputSettings?.path;
  return typeof p === 'string' && p ? path.normalize(p) : null;
}

/**
 * Po starcie nagrania: czeka, aż wyjście wtyczki zacznie zapisywać.
 * @param {import('./polaczenie.js').Kontekst} k
 * @returns {Promise<{rusza: boolean, plik: string|null}>}
 */
export async function potwierdzZapisKamery(k, klient, limitMs = 4000) {
  const rusza = await czekajAz(k, async () => Boolean((await wyjscieZapisu(klient))?.outputActive), limitMs);
  return { rusza: Boolean(rusza), plik: rusza ? await plikKameryWTrakcie(klient) : null };
}

/**
 * Po końcu nagrania: czeka, aż wtyczka zamknie plik kamery (jej wyjście zniknie z OBS).
 * @param {import('./polaczenie.js').Kontekst} k
 * @returns {Promise<boolean>} true = plik zamknięty
 */
export async function czekajNaKoniecZapisu(k, klient, limitMs = 15000) {
  return Boolean(await czekajAz(k, async () => !(await wyjscieZapisu(klient)), limitMs));
}
