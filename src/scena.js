// src/scena.js — scena „Szkolenie” w OBS: budowa (`live przygotuj`), ustawienie kadru (`live obszar`)
// i kontrola przed startem transmisji. Wszystko przez obs-websocket; żadnych plików OBS.
//
// Nazwy rodzajów źródeł i pól ich ustawień (RODZAJE, POLA) pochodzą ze źródeł OBS, ale nie były jeszcze sprawdzone
// na żywym OBS 33 — lista w docs/instrukcja.md („Do sprawdzenia na prawdziwym OBS”). Są zebrane tutaj w jednym miejscu.

import fs from 'node:fs';

import { KADR, nazwaUkladu, policzKadr } from './kadr.js';
import { BladObs, STATUS } from './obs.js';
import { folderNagran, kameraZUstawien, ukladZUstawien } from './ustawienia.js';
import { BladLive } from './wynik.js';

/** Nazwy w OBS. */
export const NAZWY = Object.freeze({
  scena: 'Szkolenie', tlo: 'Tło', ekran: 'Ekran', kamera: 'Kamera', mikrofon: 'Mikrofon', filtrSkali: 'Skalowanie kamery',
});

/** Rodzaje źródeł i filtra (Windows). */
export const RODZAJE = Object.freeze({
  tlo: 'color_source', // wersjonowany: bierzemy najnowszy color_source_vN z listy OBS
  ekran: 'monitor_capture',
  kamera: 'dshow_input',
  mikrofon: 'wasapi_input_capture',
  filtrSkali: 'scale_filter',
});

/** Nazwy pól ustawień źródeł. */
export const POLA = Object.freeze({
  ekran: Object.freeze({ monitor: 'monitor_id', metoda: 'method', kursor: 'capture_cursor' }),
  kamera: Object.freeze({ urzadzenie: 'video_device_id' }),
  mikrofon: Object.freeze({ urzadzenie: 'device_id' }),
  tlo: Object.freeze({ kolor: 'color', szer: 'width', wys: 'height' }),
  filtrSkali: Object.freeze({ rozdzielczosc: 'resolution', probkowanie: 'sampling' }),
});

/** Metoda przechwytywania ekranu: 2 = Windows Graphics Capture (WGC). */
export const METODA_WGC = 2;

/** Filtr zmniejszania kamery (wysoka jakość zamiast domyślnego skalowania elementu sceny). */
export const PROBKOWANIE_KAMERY = 'lanczos';

/** Obraz OBS układu „pas na dole”: kadr 2560×1440 bez przeskalowania na wyjściu, 30 kl./s. */
export const WIDEO = Object.freeze({
  baseWidth: KADR.W, baseHeight: KADR.H, outputWidth: KADR.W, outputHeight: KADR.H, fpsNumerator: 30, fpsDenominator: 1,
});

/**
 * Obraz OBS dla policzonego kadru: baza = wyjście = rozmiar kadru (pas: 2560×1440; obszar: w × h obszaru), 30 kl./s.
 * @param {{kadr: {W: number, H: number}}} k wynik policzKadr
 */
export function wideoDlaKadru(k) {
  return { baseWidth: k.kadr.W, baseHeight: k.kadr.H, outputWidth: k.kadr.W, outputHeight: k.kadr.H, fpsNumerator: 30, fpsDenominator: 1 };
}

/** Wyrównanie do lewego górnego rogu (OBS_ALIGN_LEFT | OBS_ALIGN_TOP). */
const LEWY_GORNY = 5;

/** Poniżej tego szczytu (mnożnik liniowy, ok. −80 dB) mikrofon uznajemy za martwy. */
export const PROG_CISZY = 0.0001;

/** Kolor '#rrggbb' jako liczba OBS (0xAABBGGRR, pełna nieprzezroczystość). */
export function kolorObs(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  if (!m) throw new BladLive('ZLE_USTAWIENIA', `Kolor tła musi mieć postać #rrggbb (jest: ${hex}).`);
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => parseInt(v, 16));
  return ((0xff << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Transformacja elementu „Ekran”: przycięcie do obszaru i pozycja w kadrze. */
export function transformacjaEkranu(kadr) {
  const e = kadr.ekran;
  return {
    positionX: e.x, positionY: e.y, rotation: 0, scaleX: 1, scaleY: 1, alignment: LEWY_GORNY,
    boundsType: 'OBS_BOUNDS_NONE',
    cropLeft: e.przyciecie.lewo, cropTop: e.przyciecie.gora, cropRight: e.przyciecie.prawo, cropBottom: e.przyciecie.dol,
  };
}

/** Transformacja elementu „Kamera”: obraz wpisany w prostokąt kamery. */
export function transformacjaKamery(kamera) {
  return {
    positionX: kamera.x, positionY: kamera.y, rotation: 0, alignment: LEWY_GORNY,
    boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: kamera.w, boundsHeight: kamera.h,
    cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
  };
}

/** Transformacja tła: cały kadr od (0, 0). */
const TRANSFORMACJA_TLA = Object.freeze({
  positionX: 0, positionY: 0, rotation: 0, scaleX: 1, scaleY: 1, alignment: LEWY_GORNY, boundsType: 'OBS_BOUNDS_NONE',
  cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
});

const pauza = (ms) => new Promise((r) => setTimeout(r, ms));

/** Identyfikator elementu sceny albo null, gdy sceny lub elementu nie ma. */
async function idElementu(klient, nazwaZrodla) {
  const r = await klient.zadanieLubNull('GetSceneItemId', { sceneName: NAZWY.scena, sourceName: nazwaZrodla });
  return r ? r.sceneItemId : null;
}

/**
 * Rozmiar obrazu źródła elementu sceny (np. monitora). Świeżo utworzone źródło podaje 0×0, dlatego kilka prób.
 * @returns {Promise<{w: number, h: number}|null>}
 */
async function rozmiarZrodla(klient, sceneItemId, czekaj = pauza, proby = 10) {
  for (let i = 0; i < proby; i++) {
    const { sceneItemTransform: t } = await klient.zadanie('GetSceneItemTransform', { sceneName: NAZWY.scena, sceneItemId });
    if (t.sourceWidth > 0 && t.sourceHeight > 0) return { w: Math.round(t.sourceWidth), h: Math.round(t.sourceHeight) };
    if (i < proby - 1) await czekaj(200);
  }
  return null;
}

/** Tworzy albo poprawia filtr źródła. Zwraca true, gdy coś zmienił. */
async function ustawFiltr(klient, sourceName, filterName, filterKind, filterSettings) {
  const { filters } = await klient.zadanie('GetSourceFilterList', { sourceName });
  const jest = filters.find((f) => f.filterName === filterName);
  if (!jest) {
    await klient.zadanie('CreateSourceFilter', { sourceName, filterName, filterKind, filterSettings });
    return true;
  }
  if (Object.entries(filterSettings).every(([k, v]) => jest.filterSettings?.[k] === v)) return false;
  await klient.zadanie('SetSourceFilterSettings', { sourceName, filterName, filterSettings });
  return true;
}

/**
 * Ustawia kadr w OBS według ustawień: przycięcie i pozycja ekranu, tło, kamera.
 * @param {import('./obs.js').KlientObs} klient
 * @param {object} ustawienia z czytajUstawienia
 * @param {{czekaj?: (ms: number) => Promise<void>, poprzednie?: object|null}} [o] poprzednie = ustawienia sprzed polecenia
 *   (`live obszar`): pozwalają odróżnić „to polecenie zmienia wymagany obraz” od niezgodności sprzed polecenia
 * @returns {Promise<{kadr: ReturnType<typeof policzKadr>, monitor: {w: number, h: number}, obszar: object, ostrzezenia: string[], wideo: object|null}>}
 */
export async function zastosujKadr(klient, ustawienia, { czekaj = pauza, poprzednie = null } = {}) {
  const ostrzezenia = [];
  const idEkranu = await idElementu(klient, NAZWY.ekran);
  if (idEkranu === null) {
    throw new BladLive('BRAK_SCENY', `W OBS nie ma sceny „${NAZWY.scena}” ze źródłem „${NAZWY.ekran}”.`, { wskazowka: 'Uruchom „live przygotuj”.' });
  }
  let monitor = await rozmiarZrodla(klient, idEkranu, czekaj);
  if (!monitor) {
    monitor = { ...ustawienia.monitor };
    ostrzezenia.push(`OBS nie podał rozmiaru ekranu (źródło „${NAZWY.ekran}” nie daje obrazu). Przyjmuję ${monitor.w}×${monitor.h}; sprawdź kadr poleceniem „live zrzut”.`);
  }
  const obszar = ustawienia.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
  const idKamery = await idElementu(klient, NAZWY.kamera);
  const kamera = kameraZUstawien(ustawienia);
  if (kamera && idKamery === null) ostrzezenia.push(`W scenie nie ma źródła „${NAZWY.kamera}” — kadr ustawiony bez kamery. Uruchom „live przygotuj”.`);
  const uklad = ukladZUstawien(ustawienia);
  const kadr = policzKadr({ obszar, monitor, kamera: idKamery === null ? null : kamera, uklad });
  ostrzezenia.push(...kadr.ostrzezenia);

  // Wszystko, co może się nie udać bez zmian w OBS (kolor tła, kadr), liczymy PRZED zmianą obrazu.
  const kolorTla = kolorObs(ustawienia.kolorTla);
  const idTla = await idElementu(klient, NAZWY.tlo);
  const oczekiwane = wideoDlaKadru(kadr);
  const przed = await klient.zadanie('GetVideoSettings');
  let wideo = null;

  // Obraz OBS = rozmiar kadru. Zmienia się tylko przy zmianie układu albo (w układzie „obszar”) rozmiaru obszaru.
  // OBS nie pozwala na to, gdy działa jakiekolwiek wyjście. Odmawiamy tylko wtedy, gdy to TO polecenie wymaga innego
  // obrazu; niezgodność sprzed polecenia (np. układ zmieniony przy wyłączonym OBS) nie blokuje przesunięcia obszaru —
  // dostaje ostrzeżenie.
  if (!wideoZgodne(przed, oczekiwane)) {
    const aktywne = await aktywneWyjscia(klient);
    if (aktywne.length) {
      const wymogPrzed = oczekiwanyObraz(poprzednie, monitor);
      if (!(wymogPrzed && wideoZgodne(wymogPrzed, oczekiwane))) {
        throw new BladLive('WYJSCIE_TRWA', `Trwa ${aktywne.join(' i ')} — ten kadr wymaga obrazu OBS ${opisWideo(oczekiwane)} (jest ${opisWideo(przed)}), a rozmiaru obrazu nie da się zmienić w trakcie.`, {
          wskazowka: uklad === 'obszar'
            ? 'W trakcie można przesunąć obszar albo zmienić kamerę, ale nie zmienić rozmiaru obszaru ani układu. Zrób to po zakończeniu.'
            : 'Zmień układ po zakończeniu transmisji, nagrania, wirtualnej kamery i bufora powtórek.',
        });
      }
      ostrzezenia.push(`Obraz OBS to ${opisWideo(przed)}, a układ „${nazwaUkladu(uklad)}” wymaga ${opisWideo(oczekiwane)}. W trakcie (${aktywne.join(', ')}) nie da się tego zmienić — po zakończeniu uruchom „live przygotuj”.`);
    } else {
      try {
        await klient.zadanie('SetVideoSettings', { ...oczekiwane });
      } catch (e) {
        if (e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE') {
          throw new BladLive('WYJSCIE_TRWA', `OBS odmówił zmiany obrazu na ${opisWideo(oczekiwane)} — zwykle dlatego, że działa jakieś wyjście (transmisja, nagranie, wirtualna kamera albo bufor powtórek).`, {
            wskazowka: 'Zatrzymaj w OBS wszystkie wyjścia (także wirtualną kamerę i bufor powtórek) i powtórz polecenie.',
          });
        }
        throw e;
      }
      const po = await klient.zadanie('GetVideoSettings');
      if (!wideoZgodne(po, oczekiwane)) {
        await przywrocObraz(klient, przed);
        throw new BladLive('ZLE_WIDEO', `OBS nie przyjął obrazu ${opisWideo(oczekiwane)} (jest: ${opisWideo(po)}).`, { wskazowka: 'Ustaw to w OBS: Ustawienia → Obraz (rozdzielczość bazowa i wyjściowa, 30 kl./s).' });
      }
      wideo = { przed, po };
    }
  }

  try {
    await klient.zadanie('SetSceneItemTransform', { sceneName: NAZWY.scena, sceneItemId: idEkranu, sceneItemTransform: transformacjaEkranu(kadr) });

    if (idTla !== null) {
      await klient.zadanie('SetInputSettings', {
        inputName: NAZWY.tlo,
        inputSettings: { [POLA.tlo.kolor]: kolorTla, [POLA.tlo.szer]: kadr.kadr.W, [POLA.tlo.wys]: kadr.kadr.H },
      });
      await klient.zadanie('SetSceneItemTransform', { sceneName: NAZWY.scena, sceneItemId: idTla, sceneItemTransform: { ...TRANSFORMACJA_TLA } });
    }

    if (idKamery !== null) {
      if (kadr.kamera) {
        await ustawFiltr(klient, NAZWY.kamera, NAZWY.filtrSkali, RODZAJE.filtrSkali, {
          [POLA.filtrSkali.rozdzielczosc]: `${kadr.kamera.w}x${kadr.kamera.h}`, [POLA.filtrSkali.probkowanie]: PROBKOWANIE_KAMERY,
        });
        await klient.zadanie('SetSceneItemTransform', { sceneName: NAZWY.scena, sceneItemId: idKamery, sceneItemTransform: transformacjaKamery(kadr.kamera) });
      }
      await klient.zadanie('SetSceneItemEnabled', { sceneName: NAZWY.scena, sceneItemId: idKamery, sceneItemEnabled: kadr.kamera !== null });
    }
  } catch (e) {
    // Polecenie przywraca poprzednie ustawienia, więc obraz OBS też musi wrócić.
    if (wideo) await przywrocObraz(klient, przed);
    throw e;
  }
  return { kadr, monitor, obszar, ostrzezenia, wideo };
}

/** Przywraca poprzedni obraz OBS po nieudanym kroku (błąd przywracania nie zasłania pierwotnego). */
async function przywrocObraz(klient, przed) {
  const { baseWidth, baseHeight, outputWidth, outputHeight, fpsNumerator, fpsDenominator } = przed;
  try { await klient.zadanie('SetVideoSettings', { baseWidth, baseHeight, outputWidth, outputHeight, fpsNumerator, fpsDenominator }); } catch { /* zostaje pierwotny błąd */ }
}

/** Oczekiwany obraz OBS dla ustawień i rozmiaru ekranu albo null, gdy kadru nie da się policzyć. */
function oczekiwanyObraz(ustawienia, monitor) {
  if (!ustawienia) return null;
  try {
    const obszar = ustawienia.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
    return wideoDlaKadru(policzKadr({ obszar, monitor, kamera: null, uklad: ukladZUstawien(ustawienia) }));
  } catch {
    return null;
  }
}

/**
 * Wyjścia OBS, które blokują zmianę obrazu: transmisja, nagranie, wirtualna kamera, bufor powtórek. Wirtualna
 * kamera i bufor powtórek mogą być niedostępne (OBS odmawia żądania) — liczymy je wtedy jako wyłączone.
 * @returns {Promise<string[]>} nazwy działających wyjść po polsku
 */
export async function aktywneWyjscia(klient) {
  const aktywne = [];
  if ((await klient.zadanie('GetStreamStatus')).outputActive) aktywne.push('transmisja');
  if ((await klient.zadanie('GetRecordStatus')).outputActive) aktywne.push('nagranie');
  for (const [zadanie, nazwa] of [['GetVirtualCamStatus', 'wirtualna kamera'], ['GetReplayBufferStatus', 'bufor powtórek']]) {
    try {
      if ((await klient.zadanie(zadanie)).outputActive) aktywne.push(nazwa);
    } catch (e) {
      if (!(e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE')) throw e;
    }
  }
  return aktywne;
}

/**
 * Czy obraz OBS zgadza się z zapisanym układem i obszarem (rozmiar ekranu `monitor`). Zwraca opis niezgodności
 * albo null (także gdy kadru nie da się policzyć — niepasujący obszar zgłaszają inne kontrole).
 */
export function bladObrazu(wideo, ustawienia, monitor) {
  const oczekiwane = oczekiwanyObraz(ustawienia, monitor);
  if (!oczekiwane || wideoZgodne(wideo, oczekiwane)) return null;
  return `Obraz OBS to ${opisWideo(wideo)}, a układ „${nazwaUkladu(ukladZUstawien(ustawienia))}” z zapisanym obszarem wymaga ${opisWideo(oczekiwane)}.`;
}

/**
 * Kontrola samego obrazu (przed `live nagraj` i `live probka`): obraz i rozmiar ekranu odczytane z OBS (źródło
 * „Ekran”, a gdy go nie ma — rozmiar z ustawień).
 * @returns {Promise<string|null>} opis niezgodności albo null
 */
export async function kontrolaObrazu(klient, ustawienia) {
  const wideo = await klient.zadanie('GetVideoSettings');
  const lista = await klient.zadanieLubNull('GetSceneItemList', { sceneName: NAZWY.scena });
  const t = lista?.sceneItems?.find((x) => x.sourceName === NAZWY.ekran)?.sceneItemTransform;
  return bladObrazu(wideo, ustawienia, monitorZTransformacji(t, ustawienia));
}

/** Rozmiar ekranu z przekształcenia źródła „Ekran” albo z ustawień, gdy OBS go nie podał. */
function monitorZTransformacji(t, ustawienia) {
  return t?.sourceWidth > 0 && t?.sourceHeight > 0 ? { w: Math.round(t.sourceWidth), h: Math.round(t.sourceHeight) } : ustawienia.monitor;
}

/** Wskazówka przy niezgodnym obrazie (nagraj, probka). */
export const WSKAZOWKA_OBRAZU = 'Uruchom „live przygotuj” (ustawi obraz OBS według zapisanego układu i obszaru) albo przełącz układ z powrotem („live obszar --uklad pas|obszar”).';

/** Czy obraz OBS ma oczekiwany rozmiar bazowy i wyjściowy oraz 30 kl./s (domyślnie: WIDEO, układ „pas”). */
export function wideoZgodne(v, oczekiwane = WIDEO) {
  return v.baseWidth === oczekiwane.baseWidth && v.baseHeight === oczekiwane.baseHeight
    && v.outputWidth === oczekiwane.outputWidth && v.outputHeight === oczekiwane.outputHeight
    && v.fpsDenominator > 0 && v.fpsNumerator === 30 * v.fpsDenominator;
}

/** Opis obrazu OBS: „2560×1440, wyjście 2560×1440, 30 kl./s”. */
export function opisWideo(v) {
  const fps = v.fpsDenominator ? v.fpsNumerator / v.fpsDenominator : 0;
  const wyjscie = v.outputWidth === v.baseWidth && v.outputHeight === v.baseHeight ? '' : `, wyjście ${v.outputWidth}×${v.outputHeight}`;
  return `${v.baseWidth}×${v.baseHeight}${wyjscie}, ${Number.isInteger(fps) ? fps : fps.toFixed(2)} kl./s`;
}

/** Wybiera z listy właściwości źródła pozycję spełniającą warunek. */
async function listaWlasciwosci(klient, inputName, propertyName) {
  const r = await klient.zadanieLubNull('GetInputPropertiesListPropertyItems', { inputName, propertyName }, [STATUS.ResourceNotFound, 602]);
  return (r?.propertyItems ?? []).filter((p) => p.itemEnabled !== false);
}

const zawiera = (tekst, fragment) => String(tekst ?? '').toLowerCase().includes(String(fragment).toLowerCase());

/** Czy nazwa urządzenia pasuje do mikrofonu z ustawień (zawiera „BRIO”, nie zawiera „NVIDIA Broadcast”). */
export function pasujeMikrofon(nazwa, urzadzenia) {
  return zawiera(nazwa, urzadzenia.mikrofon) && !(urzadzenia.mikrofonNie && zawiera(nazwa, urzadzenia.mikrofonNie));
}

/** Ustawia pola źródła tylko wtedy, gdy różnią się od obecnych. Zwraca true, gdy coś zmienił. */
async function ustawPola(klient, inputName, pola) {
  const { inputSettings } = await klient.zadanie('GetInputSettings', { inputName });
  const rozne = Object.fromEntries(Object.entries(pola).filter(([k, v]) => inputSettings?.[k] !== v));
  if (Object.keys(rozne).length === 0) return false;
  await klient.zadanie('SetInputSettings', { inputName, inputSettings: rozne });
  return true;
}

/** Wycisza albo włącza dźwięk źródła; źródła bez dźwięku pomija. Zwraca true, gdy coś zmienił. */
async function ustawWyciszenie(klient, inputName, wyciszone) {
  try {
    const { inputMuted } = await klient.zadanie('GetInputMute', { inputName });
    if (inputMuted === wyciszone) return false;
    await klient.zadanie('SetInputMute', { inputName, inputMuted: wyciszone });
    return true;
  } catch (e) {
    if (e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE' && [STATUS.InvalidResourceState, STATUS.ResourceNotFound].includes(e.status)) return false;
    throw e;
  }
}

/**
 * Tworzy albo poprawia scenę „Szkolenie”: tło, ekran, kamera, mikrofon, kadr, dźwięk, folder nagrań.
 * Można uruchamiać wielokrotnie — zmienia tylko to, co odbiega. Odmawia, gdy trwa transmisja albo nagranie.
 * @param {import('./obs.js').KlientObs} klient
 * @param {object} ustawienia
 * @param {ReturnType<import('./ustawienia.js').sciezki>} s
 * @param {{czekaj?: (ms: number) => Promise<void>}} [o]
 * @returns {Promise<{zmiany: string[], ostrzezenia: string[], kadr: object, monitor: object, obszar: object}>}
 */
export async function przygotujScene(klient, ustawienia, s, { czekaj = pauza } = {}) {
  const zmiany = [];
  const ostrzezenia = [];

  // 0. Nic nie zmieniamy na żywo
  const [transmisja, nagranie] = [await klient.zadanie('GetStreamStatus'), await klient.zadanie('GetRecordStatus')];
  if (transmisja.outputActive || nagranie.outputActive) {
    throw new BladLive('WYJSCIE_TRWA', `Trwa ${transmisja.outputActive ? 'transmisja' : 'nagranie'} — „live przygotuj” nie przebudowuje sceny w trakcie.`, {
      wskazowka: 'Do zmiany obszaru albo kamery w trakcie użyj „live obszar”. Pełne przygotowanie uruchom po zakończeniu.',
    });
  }

  // 1. Obraz OBS (2560×1440 albo rozmiar obszaru, 30 kl./s) ustawia krok 7 razem z kadrem.

  // 2. Scena
  const sceny = await klient.zadanie('GetSceneList');
  if (!sceny.scenes.some((x) => x.sceneName === NAZWY.scena)) {
    await klient.zadanie('CreateScene', { sceneName: NAZWY.scena });
    zmiany.push(`utworzona scena „${NAZWY.scena}”`);
  }
  if (sceny.currentProgramSceneName !== NAZWY.scena) {
    await klient.zadanie('SetCurrentProgramScene', { sceneName: NAZWY.scena });
    zmiany.push(`scena „${NAZWY.scena}” ustawiona jako bieżąca`);
  }

  // 3. Rodzaje źródeł dostępne w tym OBS
  const { inputKinds } = await klient.zadanie('GetInputKindList');
  const rodzajTla = inputKinds.filter((r) => /^color_source(_v\d+)?$/.test(r))
    .sort((a, b) => Number(b.match(/_v(\d+)$/)?.[1] ?? 1) - Number(a.match(/_v(\d+)$/)?.[1] ?? 1))[0];
  const rodzaje = { tlo: rodzajTla, ekran: RODZAJE.ekran, kamera: RODZAJE.kamera, mikrofon: RODZAJE.mikrofon };
  const brak = Object.entries(rodzaje).filter(([, r]) => !r || !inputKinds.includes(r)).map(([k, r]) => r ?? RODZAJE[k]);
  if (brak.length) {
    throw new BladLive('BRAK_RODZAJU', `Ten OBS nie ma rodzajów źródeł: ${brak.join(', ')}.`, { wskazowka: `Dostępne rodzaje: ${inputKinds.join(', ')}.` });
  }

  // 4. Źródła i ich elementy w scenie
  const { inputs } = await klient.zadanie('GetInputList');
  const startowe = {
    tlo: { [POLA.tlo.kolor]: kolorObs(ustawienia.kolorTla), [POLA.tlo.szer]: KADR.W, [POLA.tlo.wys]: KADR.H },
    ekran: { [POLA.ekran.metoda]: METODA_WGC, [POLA.ekran.kursor]: true },
    kamera: {},
    mikrofon: {},
  };
  for (const klucz of ['tlo', 'ekran', 'kamera', 'mikrofon']) {
    const nazwa = NAZWY[klucz];
    const jest = inputs.find((i) => i.inputName === nazwa);
    if (jest && jest.inputKind !== rodzaje[klucz] && jest.unversionedInputKind !== RODZAJE[klucz]) {
      throw new BladLive('ZLY_RODZAJ', `Źródło „${nazwa}” już istnieje w OBS, ale ma rodzaj ${jest.inputKind} zamiast ${rodzaje[klucz]}.`, {
        wskazowka: `Zmień nazwę tamtego źródła w OBS (albo je usuń) i uruchom „live przygotuj” ponownie.`,
      });
    }
    if (!jest) {
      await klient.zadanie('CreateInput', { sceneName: NAZWY.scena, inputName: nazwa, inputKind: rodzaje[klucz], inputSettings: startowe[klucz], sceneItemEnabled: true });
      zmiany.push(`dodane źródło „${nazwa}” (${rodzaje[klucz]})`);
    } else if (await idElementu(klient, nazwa) === null) {
      await klient.zadanie('CreateSceneItem', { sceneName: NAZWY.scena, sourceName: nazwa });
      zmiany.push(`źródło „${nazwa}” dodane do sceny`);
    }
  }

  // 5. Urządzenia
  // Ekran: monitor z listy OBS (główny, gdy obecny wybór nie jest na liście), metoda WGC, kursor widoczny
  const monitory = await listaWlasciwosci(klient, NAZWY.ekran, POLA.ekran.monitor);
  const ustEkranu = (await klient.zadanie('GetInputSettings', { inputName: NAZWY.ekran })).inputSettings ?? {};
  const polaEkranu = { [POLA.ekran.metoda]: METODA_WGC, [POLA.ekran.kursor]: true };
  if (monitory.length === 0) {
    ostrzezenia.push(`OBS nie podał listy monitorów dla źródła „${NAZWY.ekran}”. Wybierz monitor ręcznie we właściwościach źródła.`);
  } else if (!monitory.some((m) => m.itemValue === ustEkranu[POLA.ekran.monitor])) {
    const glowny = monitory.find((m) => /primary|główny|glowny/i.test(m.itemName)) ?? monitory[0];
    polaEkranu[POLA.ekran.monitor] = glowny.itemValue;
  }
  if (await ustawPola(klient, NAZWY.ekran, polaEkranu)) zmiany.push(`źródło „${NAZWY.ekran}”: monitor i metoda przechwytywania (WGC)`);

  // Kamera: urządzenie o nazwie z ustawień (domyślnie „NVIDIA Broadcast”)
  const kamery = await listaWlasciwosci(klient, NAZWY.kamera, POLA.kamera.urzadzenie);
  const kameraUrz = kamery.find((x) => zawiera(x.itemName, ustawienia.urzadzenia.kamera));
  if (!kameraUrz) {
    ostrzezenia.push(`Nie znalazłem kamery o nazwie zawierającej „${ustawienia.urzadzenia.kamera}”. Dostępne: ${kamery.map((x) => x.itemName).join('; ') || 'brak'}.`);
  } else if (await ustawPola(klient, NAZWY.kamera, { [POLA.kamera.urzadzenie]: kameraUrz.itemValue })) {
    zmiany.push(`kamera: ${kameraUrz.itemName}`);
  }

  // Mikrofon: BRIO, nie „Mikrofon NVIDIA Broadcast”
  const mikrofony = await listaWlasciwosci(klient, NAZWY.mikrofon, POLA.mikrofon.urzadzenie);
  const mikrofonUrz = mikrofony.find((x) => pasujeMikrofon(x.itemName, ustawienia.urzadzenia));
  if (!mikrofonUrz) {
    ostrzezenia.push(`Nie znalazłem mikrofonu o nazwie zawierającej „${ustawienia.urzadzenia.mikrofon}”. Dostępne: ${mikrofony.map((x) => x.itemName).join('; ') || 'brak'}.`);
  } else if (await ustawPola(klient, NAZWY.mikrofon, { [POLA.mikrofon.urzadzenie]: mikrofonUrz.itemValue })) {
    zmiany.push(`mikrofon: ${mikrofonUrz.itemName}`);
  }

  // 6. Kolejność od spodu: tło, ekran, kamera
  for (const [cel, nazwa] of [NAZWY.tlo, NAZWY.ekran, NAZWY.kamera].entries()) {
    const { sceneItems } = await klient.zadanie('GetSceneItemList', { sceneName: NAZWY.scena });
    const el = sceneItems.find((x) => x.sourceName === nazwa);
    if (el && el.sceneItemIndex !== cel) {
      await klient.zadanie('SetSceneItemIndex', { sceneName: NAZWY.scena, sceneItemId: el.sceneItemId, sceneItemIndex: cel });
      zmiany.push(`kolejność: „${nazwa}” na pozycję ${cel + 1} od spodu`);
    }
  }

  // 7. Kadr
  const k = await zastosujKadr(klient, ustawienia, { czekaj });
  ostrzezenia.push(...k.ostrzezenia);
  if (k.wideo) zmiany.push(`obraz OBS: ${opisWideo(k.wideo.przed)} → ${opisWideo(k.wideo.po)}`);

  // 8. Blokada elementów, żeby nie przesunąć ich myszą w podglądzie OBS
  const { sceneItems } = await klient.zadanie('GetSceneItemList', { sceneName: NAZWY.scena });
  for (const el of sceneItems) {
    if ([NAZWY.tlo, NAZWY.ekran, NAZWY.kamera].includes(el.sourceName) && !el.sceneItemLocked) {
      await klient.zadanie('SetSceneItemLocked', { sceneName: NAZWY.scena, sceneItemId: el.sceneItemId, sceneItemLocked: true });
      zmiany.push(`element „${el.sourceName}” zablokowany przed przesunięciem`);
    }
  }

  // 9. Dźwięk: tylko mikrofon. Dźwięk pulpitu i inne wejścia globalne wyciszone, dźwięk z kamery wyciszony.
  const specjalne = await klient.zadanie('GetSpecialInputs');
  for (const nazwa of Object.values(specjalne)) {
    if (typeof nazwa === 'string' && nazwa && nazwa !== NAZWY.mikrofon && await ustawWyciszenie(klient, nazwa, true)) zmiany.push(`wyciszone wejście globalne „${nazwa}”`);
  }
  if (await ustawWyciszenie(klient, NAZWY.kamera, true)) zmiany.push('wyciszony dźwięk z kamery');
  if (await ustawWyciszenie(klient, NAZWY.mikrofon, false)) zmiany.push('mikrofon włączony');

  // 10. Folder nagrań
  const folder = folderNagran(ustawienia, s);
  const { recordDirectory } = await klient.zadanie('GetRecordDirectory');
  if (recordDirectory !== folder) {
    fs.mkdirSync(folder, { recursive: true });
    await klient.zadanie('SetRecordDirectory', { recordDirectory: folder });
    zmiany.push(`folder nagrań: ${folder}`);
  }

  // 11. Kolor obrazu (tylko kontrola; zapisuje go „live instaluj”)
  const przestrzen = (await klient.zadanie('GetProfileParameter', { parameterCategory: 'Video', parameterName: 'ColorSpace' })).parameterValue;
  if (przestrzen && przestrzen !== '709') ostrzezenia.push(`Kolor obrazu w profilu OBS to ${przestrzen}, a powinien być Rec. 709 (Ustawienia → Zaawansowane → Przestrzeń kolorów).`);

  return { zmiany, ostrzezenia, kadr: k.kadr, monitor: k.monitor, obszar: k.obszar };
}

/**
 * Zbiera przez chwilę poziomy głośności wejścia (zdarzenia InputVolumeMeters — klient musi je mieć w subskrypcji).
 * @returns {Promise<{probki: number, szczyt: number}>} szczyt = największy poziom wejściowy (mnożnik liniowy, przed suwakiem)
 */
export async function zmierzPoziom(klient, inputName, ms, czekaj = pauza) {
  let probki = 0, szczyt = 0;
  const wylacz = klient.na('InputVolumeMeters', (d) => {
    const w = (d.inputs ?? []).find((x) => x.inputName === inputName);
    if (!w) return;
    probki += 1;
    for (const kanal of w.inputLevelsMul ?? []) szczyt = Math.max(szczyt, Number(kanal?.[2]) || 0);
  });
  await czekaj(ms);
  wylacz();
  return { probki, szczyt };
}

/** Mnożnik liniowy jako dB (np. 0,25 → „−12 dB”). */
export function decybele(mul) {
  if (!(mul > 0)) return '−∞ dB';
  return `${(20 * Math.log10(mul)).toFixed(0).replace('-', '−')} dB`;
}

/**
 * Kontrola przed startem transmisji: obraz, scena, kadr, mikrofon (właściwe urządzenie, niewyciszony, sygnał powyżej
 * ciszy), brak dźwięku pulpitu. Zwraca listę błędów (start odmawia) i ostrzeżeń.
 * @param {import('./obs.js').KlientObs} klient klient z subskrypcją InputVolumeMeters
 * @param {object} ustawienia
 * @param {{czekaj?: (ms: number) => Promise<void>, czasPomiaruMs?: number}} [o]
 * @returns {Promise<{bledy: string[], ostrzezenia: string[], mikrofon: {urzadzenie: string|null, szczyt: number}}>}
 */
export async function kontrolaPrzedStartem(klient, ustawienia, { czekaj = pauza, czasPomiaruMs = 1500 } = {}) {
  const bledy = [];
  const ostrzezenia = [];

  const wideo = await klient.zadanie('GetVideoSettings');
  const uklad = ukladZUstawien(ustawienia);

  const sceny = await klient.zadanie('GetSceneList');
  if (sceny.currentProgramSceneName !== NAZWY.scena) bledy.push(`Na wizji jest scena „${sceny.currentProgramSceneName ?? '—'}”, a nie „${NAZWY.scena}”. Uruchom „live przygotuj”.`);

  // Kadr w OBS = kadr z ustawień
  const lista = await klient.zadanieLubNull('GetSceneItemList', { sceneName: NAZWY.scena });
  const elementy = lista?.sceneItems ?? [];
  const ekran = elementy.find((x) => x.sourceName === NAZWY.ekran);
  const obraz = bladObrazu(wideo, ustawienia, monitorZTransformacji(ekran?.sceneItemTransform, ustawienia));
  if (obraz) bledy.push(`${obraz} Uruchom „live przygotuj”.`);
  if (!ekran) {
    bledy.push(`W scenie „${NAZWY.scena}” nie ma źródła „${NAZWY.ekran}”. Uruchom „live przygotuj”.`);
  } else if (!ekran.sceneItemEnabled) {
    bledy.push(`Źródło „${NAZWY.ekran}” jest wyłączone w scenie.`);
  } else {
    const t = ekran.sceneItemTransform;
    if (!(t.sourceWidth > 0 && t.sourceHeight > 0)) {
      bledy.push(`Źródło „${NAZWY.ekran}” nie daje obrazu (rozmiar 0×0). Sprawdź w OBS, czy widać ekran.`);
    } else {
      try {
        const monitor = { w: Math.round(t.sourceWidth), h: Math.round(t.sourceHeight) };
        const obszar = ustawienia.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
        const oczekiwana = transformacjaEkranu(policzKadr({ obszar, monitor, kamera: null, uklad }));
        const rozne = ['positionX', 'positionY', 'cropLeft', 'cropTop', 'cropRight', 'cropBottom', 'scaleX', 'scaleY']
          .filter((p) => Math.abs(Number(t[p]) - oczekiwana[p]) > 1e-6);
        if (rozne.length) bledy.push('Kadr w OBS różni się od zapisanego obszaru (ktoś przesunął albo przyciął ekran). Uruchom „live przygotuj”, żeby przywrócić kadr.');
      } catch (e) {
        bledy.push(`Zapisany obszar nie pasuje do ekranu: ${e.message}`);
      }
    }
  }

  // Mikrofon
  const mikrofon = { urzadzenie: null, szczyt: 0 };
  const ust = await klient.zadanieLubNull('GetInputSettings', { inputName: NAZWY.mikrofon });
  if (!ust) {
    bledy.push(`W OBS nie ma źródła „${NAZWY.mikrofon}”. Uruchom „live przygotuj”.`);
  } else {
    const urzadzenia = await listaWlasciwosci(klient, NAZWY.mikrofon, POLA.mikrofon.urzadzenie);
    const wybrane = urzadzenia.find((x) => x.itemValue === ust.inputSettings?.[POLA.mikrofon.urzadzenie]);
    mikrofon.urzadzenie = wybrane?.itemName ?? null;
    if (!wybrane) bledy.push(`Mikrofon w OBS nie jest wybrany albo urządzenie zniknęło. Uruchom „live przygotuj”.`);
    else if (!pasujeMikrofon(wybrane.itemName, ustawienia.urzadzenia)) bledy.push(`Mikrofon w OBS to „${wybrane.itemName}”, a ma być urządzenie „${ustawienia.urzadzenia.mikrofon}”. Uruchom „live przygotuj”.`);
    const { inputMuted } = await klient.zadanie('GetInputMute', { inputName: NAZWY.mikrofon });
    if (inputMuted) bledy.push('Mikrofon jest wyciszony w OBS.');
    const poziom = await zmierzPoziom(klient, NAZWY.mikrofon, czasPomiaruMs, czekaj);
    mikrofon.szczyt = poziom.szczyt;
    if (poziom.probki === 0) bledy.push('OBS nie podaje poziomu mikrofonu (źródło nieaktywne). Sprawdź mikrofon w mikserze OBS.');
    else if (poziom.szczyt < PROG_CISZY) bledy.push(`Mikrofon nie daje sygnału (szczyt ${decybele(poziom.szczyt)}). Sprawdź, czy jest podłączony i niewyciszony przyciskiem.`);
  }

  // Dźwięk pulpitu i inne wejścia globalne muszą być wyciszone
  const specjalne = await klient.zadanie('GetSpecialInputs');
  for (const nazwa of Object.values(specjalne)) {
    if (typeof nazwa !== 'string' || !nazwa || nazwa === NAZWY.mikrofon) continue;
    const m = await klient.zadanieLubNull('GetInputMute', { inputName: nazwa }, [STATUS.ResourceNotFound, STATUS.InvalidResourceState]);
    if (m && m.inputMuted === false) bledy.push(`Wejście globalne „${nazwa}” nie jest wyciszone — do transmisji poszedłby dźwięk spoza mikrofonu. Uruchom „live przygotuj”.`);
  }

  const kamera = elementy.find((x) => x.sourceName === NAZWY.kamera);
  if (ustawienia.kameraWlaczona && (!kamera || !kamera.sceneItemEnabled)) ostrzezenia.push('Kamera jest wyłączona albo nie ma jej w scenie — transmisja pójdzie bez kamery.');
  else if (kamera && kamera.sceneItemEnabled && !(kamera.sceneItemTransform.sourceWidth > 0)) ostrzezenia.push('Kamera nie daje obrazu (rozmiar 0×0). Sprawdź, czy NVIDIA Broadcast działa.');

  return { bledy, ostrzezenia, mikrofon };
}
