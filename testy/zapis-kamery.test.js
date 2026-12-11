// Testy zapisu osobnego pliku kamery po stronie OBS (wtyczka Source Record) na atrapie: jedna kamera w scenie
// pośredniej „Kamera – okienko”, filtr zapisu tylko na czas nagrania, zdejmowanie filtra przed zmianą obrazu OBS. Atrapa notuje „naruszenia” — rzeczy, których prawdziwy
// OBS z wtyczką mógłby nie przeżyć; każdy test sprawdza, że ich nie ma.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { uruchom } from '../src/live.js';
import { NAZWY } from '../src/scena.js';
import { czytajUstawienia, zapiszUstawienia } from '../src/ustawienia.js';
import { STARE_ZRODLO_ZAPISU, TRYB_ZAPISU, ZAPIS, ustawieniaFiltra } from '../src/zapis-kamery.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const HASLO = 'haslo-testowe-zapisu-kamery';

async function zAtrapa(t, opcje = {}) {
  const atrapa = new AtrapaObs({ haslo: HASLO, ...opcje });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

function kontekst(t, atrapa) {
  const k = kontekstTestowy(t, { adres: atrapa.adres });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.haslo, `${HASLO}\n`);
  return k;
}

const live = async (k, ...argv) => (await uruchom(argv, k)).wynik;
const element = (atrapa, nazwa) => atrapa.stan.elementy.get(NAZWY.scena)?.find((e) => e.sourceName === nazwa);
const filtrZapisu = (atrapa) => atrapa.stan.wejscia.get(ZAPIS.zrodlo)?.filtry.get(ZAPIS.filtr);
/** Numery pierwszych żądań podanych typów; 'CreateSourceFilter' = założenie filtra ZAPISU (nie filtra skali). */
const kolejnosc = (atrapa, ...typy) => typy.map((typ) => atrapa.zadania.findIndex((z) => z.typ === typ && (typ !== 'CreateSourceFilter' || z.dane.filterKind === ZAPIS.rodzajFiltra)));
const zalozeniaFiltra = (atrapa) => atrapa.zadaniaTypu('CreateSourceFilter').filter((z) => z.dane.filterKind === ZAPIS.rodzajFiltra);
const bezWtyczki = (s) => { s.rodzajeFiltrow = s.rodzajeFiltrow.filter((r) => r !== ZAPIS.rodzajFiltra); };

/** Atrapa ze sceną po „live przygotuj” i mikrofonem z sygnałem. */
async function przygotowane(t, opcje) {
  const atrapa = await zAtrapa(t, opcje);
  const k = kontekst(t, atrapa);
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  return { atrapa, k, przygotuj: w };
}

/** Zaległy filtr zapisu (jak po awarii albo zatrzymaniu przez strażnika). */
function zalozZalegly(atrapa, k) {
  atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.set(ZAPIS.filtr, { filterKind: ZAPIS.rodzajFiltra, filterSettings: ustawieniaFiltra(k.s.nagrania) });
}

// ---------------------------------------------------------------------------------------------
// ustawienia filtra

test('ustawieniaFiltra: razem z nagraniem OBS, folder jawnie, znacznik czasu + „.kamera”, dźwięk ze ścieżki 1, bez dzielenia', () => {
  const u = ustawieniaFiltra('C:\\OBS-BudujemyAI\\nagrania');
  assert.equal(u.record_mode, TRYB_ZAPISU.zNagraniem);
  assert.equal(u.record_mode, 3);
  assert.equal(u.stream_mode, 0);
  assert.equal(u.path, 'C:\\OBS-BudujemyAI\\nagrania');
  assert.equal(u.filename_formatting, '%CCYY-%MM-%DD %hh-%mm-%ss.kamera');
  assert.equal(u.rec_format, 'hybrid_mp4');
  assert.deepEqual([u.different_audio, u.audio_track], [true, 1]);
  assert.deepEqual([u.split_file, u.max_time_sec, u.max_size_mb, u.replay_buffer, u.remove_after_record, u.scale], [false, 0, 0, false, false, false]);
  assert.deepEqual([u.encoder, u.rate_control, u.keyint_sec], ['obs_nvenc_h264_tex', 'CQP', 1]);
});

// ---------------------------------------------------------------------------------------------
// live przygotuj

test('przygotuj na świeżym OBS: jedna kamera bez filtrów w scenie pośredniej, okienko z filtrem skali w scenie „Szkolenie”; drugi raz nic nie zmienia', async (t) => {
  const { atrapa, k, przygotuj } = await przygotowane(t);
  const st = atrapa.stan;
  assert.deepEqual(przygotuj.ostrzezenia, []);
  assert.ok(przygotuj.dane.zmiany.some((z) => z.includes(`utworzona scena pośrednia „${NAZWY.okienko}”`)), przygotuj.dane.zmiany.join('\n'));

  // jedno źródło kamery (jeden odbiorca NVIDIA Broadcast), bez filtrów: pełny obraz dla wtyczki
  assert.equal(ZAPIS.zrodlo, NAZWY.kamera, 'filtr zapisu siada na zwykłej „Kamerze”');
  assert.deepEqual([...st.wejscia].filter(([, w]) => w.inputKind === 'dshow_input').map(([n]) => n), [NAZWY.kamera]);
  assert.equal(st.wejscia.has(STARE_ZRODLO_ZAPISU), false);
  const zrodlo = st.wejscia.get(NAZWY.kamera);
  assert.equal(zrodlo.inputSettings.video_device_id, 'Camera (NVIDIA Broadcast):atrapa-broadcast');
  assert.equal(zrodlo.inputMuted, true);
  assert.equal(zrodlo.filtry.size, 0, 'ani filtra skali, ani filtra zapisu (ten powstaje dopiero na czas nagrania)');

  // scena pośrednia: tylko „Kamera”, rozciągnięta na obraz OBS, zablokowana
  const wOkienku = st.elementy.get(NAZWY.okienko);
  assert.deepEqual(wOkienku.map((e) => e.sourceName), [NAZWY.kamera]);
  const tk = wOkienku[0].sceneItemTransform;
  assert.deepEqual([tk.positionX, tk.positionY, tk.boundsType, tk.boundsWidth, tk.boundsHeight, wOkienku[0].sceneItemLocked], [0, 0, 'OBS_BOUNDS_STRETCH', 2560, 1440, true]);
  assert.deepEqual(st.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali), { filterKind: 'scale_filter', filterSettings: { resolution: '526x296', sampling: 'lanczos' } });

  // scena „Szkolenie”: okienko tam, gdzie była kamera (nad ekranem), ten sam prostokąt co dotąd (cały monitor: 526×296)
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  const kam = element(atrapa, NAZWY.okienko);
  assert.deepEqual([kam.sceneItemEnabled, kam.sceneItemLocked, kam.sceneItemTransform.positionX, kam.sceneItemTransform.positionY, kam.sceneItemTransform.boundsWidth, kam.sceneItemTransform.boundsHeight], [true, true, 2002, 1112, 526, 296]);
  assert.equal(st.programowa, NAZWY.scena, 'na wizji „Szkolenie”, nigdy scena pośrednia');

  const drugi = await live(k, 'przygotuj');
  assert.deepEqual(drugi.dane.zmiany, [], 'drugi raz nic nie zmienia');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('przygotuj bez wtyczki: ostrzeżenie o pliku kamery; scena jak zawsze', async (t) => {
  const { atrapa, przygotuj } = await przygotowane(t, { przygotuj: bezWtyczki });
  assert.deepEqual(atrapa.stan.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  assert.deepEqual(atrapa.stan.elementy.get(NAZWY.okienko).map((e) => e.sourceName), [NAZWY.kamera]);
  assert.equal(przygotuj.ostrzezenia.length, 1);
  assert.match(przygotuj.ostrzezenia[0], /Plik kamery nie będzie zapisywany: OBS nie ma wtyczki Source Record/);
  assert.deepEqual(zalozeniaFiltra(atrapa), []);
});

/**
 * Cofa atrapę do starej budowy sceny: „Kamera” wprost w scenie „Szkolenie” (nad ekranem) z filtrem skali na sobie,
 * bez sceny pośredniej, z ukrytym drugim źródłem kamery na spodzie (wcześniejsza wersja narzędzia).
 */
function staraBudowa(atrapa, { kameraWlaczona = true } = {}) {
  const st = atrapa.stan;
  const lista = st.elementy.get(NAZWY.scena);
  lista.splice(lista.findIndex((e) => e.sourceName === NAZWY.okienko), 1);
  st.elementy.delete(NAZWY.okienko);
  st.filtryScen.delete(NAZWY.okienko);
  st.sceny = st.sceny.filter((s) => s.sceneName !== NAZWY.okienko);
  const nowy = (sourceName, enabled) => ({
    sceneItemId: ++st.licznikElementow, sourceName, sceneItemEnabled: enabled, sceneItemLocked: true,
    sceneItemTransform: { ...lista[0].sceneItemTransform, positionX: 1408, positionY: 778, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 640, boundsHeight: 360 },
  });
  lista.splice(2, 0, nowy(NAZWY.kamera, kameraWlaczona));
  st.wejscia.get(NAZWY.kamera).filtry.set(NAZWY.filtrSkali, { filterKind: 'scale_filter', filterSettings: { resolution: '640x360', sampling: 'lanczos' } });
  st.wejscia.set(STARE_ZRODLO_ZAPISU, { inputKind: 'dshow_input', inputSettings: { video_device_id: 'Camera (NVIDIA Broadcast):atrapa-broadcast' }, inputMuted: true, filtry: new Map(), uuid: 'stare' });
  lista.unshift({ ...nowy(STARE_ZRODLO_ZAPISU, false) });
}

test('przygotuj przerabia starą budowę sceny: kamera do sceny pośredniej, filtr skali ze źródła na okienko, ukryte drugie źródło znika; wyłączona kamera zostaje wyłączona', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'obszar', '--bez-kamery')).ok, true);
  staraBudowa(atrapa, { kameraWlaczona: false });
  zalozZalegly(atrapa, k);
  const st = atrapa.stan;
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [STARE_ZRODLO_ZAPISU, NAZWY.tlo, NAZWY.ekran, NAZWY.kamera, NAZWY.mikrofon]);

  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  const zmiany = w.dane.zmiany.join('\n');
  for (const wzor of [/utworzona scena pośrednia „Kamera – okienko”/, /zdjęty zaległy filtr „Zapis kamery”/, /usunięte źródło „Kamera do pliku”/, /źródło „Kamera” przeniesione ze sceny „Szkolenie”/, /filtr „Skalowanie kamery” zdjęty ze źródła „Kamera”/, /okienko kamery \(„Kamera – okienko”\) dodane do sceny/]) {
    assert.match(zmiany, wzor);
  }
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  assert.deepEqual(st.elementy.get(NAZWY.okienko).map((e) => e.sourceName), [NAZWY.kamera]);
  assert.equal(st.wejscia.has(STARE_ZRODLO_ZAPISU), false);
  assert.equal(st.wejscia.get(NAZWY.kamera).filtry.size, 0, 'źródło kamery bez filtra skali i bez zaległego filtra zapisu');
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, false, 'kamera była wyłączona w kadrze — okienko też jest wyłączone');
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemLocked, true);
  assert.equal(st.elementy.get(NAZWY.okienko)[0].sceneItemEnabled, true, 'samo źródło w scenie pośredniej jest zawsze włączone');
  assert.deepEqual(w.ostrzezenia, []);

  assert.deepEqual((await live(k, 'przygotuj')).dane.zmiany, [], 'drugi raz nic nie zmienia');

  // po włączeniu kamery okienko wygląda jak dotąd: filtr skali na scenie pośredniej, ten sam prostokąt
  assert.equal((await live(k, 'obszar', '--z-kamera')).ok, true);
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, true);
  assert.equal(st.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali).filterSettings.resolution, '526x296');
  assert.equal(st.wejscia.get(NAZWY.kamera).filtry.size, 0);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('przygotuj przerabia starą budowę z włączoną kamerą: okienko włączone, na miejscu kamery (nad ekranem)', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  staraBudowa(atrapa);
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  const lista = atrapa.stan.elementy.get(NAZWY.scena);
  assert.deepEqual(lista.map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  const okno = element(atrapa, NAZWY.okienko);
  assert.deepEqual([okno.sceneItemEnabled, okno.sceneItemTransform.positionX, okno.sceneItemTransform.boundsWidth, okno.sceneItemTransform.boundsHeight], [true, 2002, 526, 296]);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('zapisKamery: false — przygotuj zdejmuje zaległy filtr, nagranie idzie bez pliku kamery i bez ostrzeżeń', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  zapiszUstawienia(k.s.ustawienia, { ...czytajUstawienia(k.s.ustawienia), zapisKamery: false });
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(filtrZapisu(atrapa), undefined);
  assert.ok(w.dane.zmiany.some((z) => /zdjęty zaległy filtr/.test(z)), w.dane.zmiany.join('\n'));
  assert.deepEqual(w.ostrzezenia, []);
  assert.deepEqual((await live(k, 'przygotuj')).dane.zmiany, []);

  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true);
  assert.deepEqual(n.ostrzezenia, []);
  assert.ok(!n.linie.some((l) => /Plik kamery/.test(l)));
  const stop = await live(k, 'nagraj-stop');
  assert.deepEqual([stop.dane.plikKamery, stop.ostrzezenia], [null, []]);
  assert.deepEqual(zalozeniaFiltra(atrapa), []);
  assert.match((await live(k, 'stan')).linie.join('\n'), /Plik kamery: wyłączony w ustawieniach/);
});

test('wyłącznik działa od razu: zapisKamery: false i zaległy filtr w OBS — „nagraj” zdejmuje go przed nagraniem, plik kamery nie powstaje', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  zapiszUstawienia(k.s.ustawienia, { ...czytajUstawienia(k.s.ustawienia), zapisKamery: false }); // bez „live przygotuj”
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.deepEqual(n.ostrzezenia, []);
  assert.equal(filtrZapisu(atrapa), undefined);
  assert.equal(atrapa.stan.zapisKamery.wyjscie, null, 'wtyczka nie miała czego nagrać');
  const typy = atrapa.typyZadan;
  assert.ok(typy.indexOf('RemoveSourceFilter') !== -1 && typy.indexOf('RemoveSourceFilter') < typy.indexOf('StartRecord'));
  assert.equal((await live(k, 'nagraj-stop')).dane.plikKamery, null);
  assert.deepEqual(atrapa.naruszenia, []);
});

// ---------------------------------------------------------------------------------------------
// filtr tylko na czas nagrania

test('nagraj zakłada filtr PRZED StartRecord; nagraj-stop czyta ścieżkę przed StopRecord i zdejmuje filtr po zamknięciu pliku', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  atrapa.stan.zapisKamery.zamykanieMs = 300; // wtyczka zamyka plik chwilę po końcu nagrania
  const start = atrapa.zadania.length;
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.deepEqual(n.ostrzezenia, []);
  const f = filtrZapisu(atrapa);
  assert.deepEqual(f.filterSettings, ustawieniaFiltra(k.s.nagrania), 'folder filtra = folder nagrań OBS');
  assert.equal(atrapa.stan.zapisKamery.wyjscie.aktywne, true);
  const [utworzenie, startNagrania] = kolejnosc(atrapa, 'CreateSourceFilter', 'StartRecord');
  assert.ok(utworzenie > start && utworzenie < startNagrania, 'filtr przed nagraniem');
  assert.deepEqual(zalozeniaFiltra(atrapa).at(-1).dane, { sourceName: ZAPIS.zrodlo, filterName: ZAPIS.filtr, filterKind: ZAPIS.rodzajFiltra, filterSettings: ustawieniaFiltra(k.s.nagrania) });

  const stop = await live(k, 'nagraj-stop');
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.deepEqual(stop.ostrzezenia, []);
  assert.equal(filtrZapisu(atrapa), undefined, 'po nagraniu filtra nie ma');
  const typy = atrapa.typyZadan;
  assert.ok(typy.lastIndexOf('GetOutputSettings', typy.indexOf('StopRecord')) > startNagrania, 'ścieżka pliku kamery odczytana przed StopRecord');
  assert.ok(typy.indexOf('RemoveSourceFilter') > typy.indexOf('StopRecord'));
  assert.deepEqual(atrapa.naruszenia, [], 'filtr zdjęty dopiero po zamknięciu pliku kamery');
  assert.ok(!typy.includes('CallVendorRequest'), 'bez poleceń startu samej wtyczki');
  assert.ok(atrapa.zadaniaTypu('GetOutputSettings').every((z) => z.dane.outputName === ZAPIS.filtr), 'ustawienia tylko wyjścia wtyczki');
});

test('następne nagranie dostaje świeży filtr; zaległy filtr (po awarii) jest przed startem wymieniany', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.get(ZAPIS.filtr).filterSettings.record_mode = 1; // zepsuty stan
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(filtrZapisu(atrapa).filterSettings.record_mode, 3);
  const [zdjecie, utworzenie, startNagrania] = kolejnosc(atrapa, 'RemoveSourceFilter', 'CreateSourceFilter', 'StartRecord');
  assert.ok(zdjecie !== -1 && zdjecie < utworzenie && utworzenie < startNagrania);
  await live(k, 'nagraj-stop');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('start bez --nagrywaj: filtr założony przed StartStream; „live stop” go zdejmuje, gdy nic już nie trwa', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const w = await live(k, 'start', '--potwierdzam');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(w.ostrzezenia, []);
  assert.ok(filtrZapisu(atrapa), 'filtr czeka na ewentualne nagranie w trakcie');
  const [utworzenie, transmisja] = kolejnosc(atrapa, 'CreateSourceFilter', 'StartStream');
  assert.ok(utworzenie !== -1 && utworzenie < transmisja, 'przy wtyczce nic się nie rusza w trakcie transmisji');
  assert.equal(atrapa.stan.zapisKamery.wyjscie, null, 'bez nagrania nie ma pliku kamery');

  // nagranie dochodzi w trakcie transmisji: filtr już jest, nikt go nie rusza
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.ok(n.linie.some((l) => /^Plik kamery: nagrywa \(2026-11-25 12-00-00\.kamera\.mp4\)\.$/.test(l)), n.linie.join('\n'));
  assert.equal(zalozeniaFiltra(atrapa).length, 1, 'jedno założenie — przed transmisją');
  assert.ok(!atrapa.typyZadan.includes('RemoveSourceFilter'));

  const stop = await live(k, 'stop'); // kończy transmisję; nagranie z „live nagraj” trwa dalej
  assert.equal(stop.ok, true);
  assert.ok(filtrZapisu(atrapa), 'nagranie trwa — filtr zostaje');
  const koniec = await live(k, 'nagraj-stop');
  assert.equal(koniec.ok, true, JSON.stringify(koniec));
  assert.equal(filtrZapisu(atrapa), undefined);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('transmisja bez nagrania: stop zdejmuje filtr; start --nagrywaj: plik kamery rusza i kończy razem z nagraniem', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'start', '--potwierdzam')).ok, true);
  const stop = await live(k, 'stop');
  assert.equal(stop.ok, true);
  assert.deepEqual(stop.ostrzezenia, []);
  assert.equal(filtrZapisu(atrapa), undefined);
  assert.equal(stop.dane.plikKamery, null);

  const w = await live(k, 'start', '--potwierdzam', '--nagrywaj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.ok(w.linie.some((l) => /^Plik kamery: nagrywa/.test(l)), w.linie.join('\n'));
  const koniec = await live(k, 'stop');
  assert.equal(koniec.ok, true, JSON.stringify(koniec));
  assert.match(koniec.dane.plikKamery, /2026-11-25 12-00-00\.kamera\.mp4$/);
  assert.ok(koniec.linie.some((l) => /^Plik kamery: .*\(zaczyna się 233 ms po głównym nagraniu; opis: 2026-11-25 12-00-00\.kamera\.json\)\.$/.test(l)), koniec.linie.join('\n'));
  assert.equal(filtrZapisu(atrapa), undefined);
  assert.deepEqual(atrapa.naruszenia, []);
});

// ---------------------------------------------------------------------------------------------
// zmiana obrazu OBS

test('zmiana obrazu: zaległy filtr zdjęty PRZED SetVideoSettings — przy zmianie układu i w „przygotuj”', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  const od = atrapa.zadania.length;
  const w = await live(k, 'obszar', '--x', '0', '--y', '0', '--szer', '1920', '--wys', '1080', '--uklad', 'obszar');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(atrapa.stan.wideo.baseWidth, 1920);
  const typy = atrapa.typyZadan.slice(od);
  assert.ok(typy.indexOf('RemoveSourceFilter') !== -1 && typy.indexOf('RemoveSourceFilter') < typy.indexOf('SetVideoSettings'));
  assert.equal(filtrZapisu(atrapa), undefined);

  // układ zmieniony przy wyłączonym OBS, a w OBS został filtr: „przygotuj” też najpierw go zdejmuje
  zapiszUstawienia(k.s.ustawienia, { ...czytajUstawienia(k.s.ustawienia), uklad: 'pas', obszar: null });
  zalozZalegly(atrapa, k);
  assert.equal((await live(k, 'przygotuj')).ok, true);
  assert.equal(atrapa.stan.wideo.baseWidth, 2560);
  assert.deepEqual(atrapa.naruszenia, [], 'żadnej zmiany obrazu przy założonym filtrze');
});

test('zmiana obrazu: gdy OBS nie pozwala zdjąć filtra albo plik kamery się jeszcze zamyka — obraz bez zmian, ustawienia wracają', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  atrapa.odmowy.set('RemoveSourceFilter', { code: 604, comment: 'nie teraz' });
  const przed = czytajUstawienia(k.s.ustawienia);
  const w = await live(k, 'obszar', '--x', '0', '--y', '0', '--szer', '1920', '--wys', '1080', '--uklad', 'obszar');
  assert.equal(w.ok, false);
  assert.equal(w.kod, 'FILTR_ZAPISU_ZOSTAL');
  assert.match(w.wskazowka, /Usuń ten filtr w OBS/);
  assert.equal(atrapa.stan.wideo.baseWidth, 2560);
  assert.deepEqual(czytajUstawienia(k.s.ustawienia), przed);
  atrapa.odmowy.clear();

  // plik kamery jeszcze się zamyka (wyjście wtyczki wisi po końcu nagrania)
  atrapa.stan.zapisKamery.wyjscie = { nazwa: ZAPIS.filtr, zrodlo: ZAPIS.zrodlo, sciezka: 'x', aktywne: false, znikaO: Date.now() + 60_000 };
  const zajete = await live(k, 'obszar', '--x', '0', '--y', '0', '--szer', '1920', '--wys', '1080', '--uklad', 'obszar');
  assert.equal(zajete.kod, 'WYJSCIE_TRWA');
  assert.match(zajete.komunikat, /Trwa zamykanie pliku kamery/);
  assert.equal(atrapa.stan.wideo.baseWidth, 2560);
  assert.ok(!atrapa.typyZadan.includes('SetVideoSettings') || atrapa.zadaniaTypu('SetVideoSettings').length === 1, 'tylko pierwsze „przygotuj”');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('w trakcie nagrania „live obszar” (przesunięcie, kamera) nie rusza filtra; zmiana układu odmówiona jak dotąd', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'nagraj')).ok, true);
  const od = atrapa.zadania.length;
  assert.equal((await live(k, 'obszar', '--kamera', 'S', '--pozycja', 'srodek')).ok, true);
  assert.equal((await live(k, 'obszar', '--bez-kamery')).ok, true);
  assert.equal(atrapa.stan.zapisKamery.wyjscie.aktywne, true, 'plik kamery nagrywa się dalej, choć kamera w kadrze jest wyłączona');
  const odmowa = await live(k, 'obszar', '--uklad', 'obszar', '--x', '0', '--y', '0', '--szer', '1920', '--wys', '1080');
  assert.equal(odmowa.kod, 'WYJSCIE_TRWA');
  assert.match(odmowa.komunikat, /Trwa nagranie —/);
  const typy = atrapa.typyZadan.slice(od);
  assert.ok(!typy.includes('RemoveSourceFilter') && !typy.includes('CreateSourceFilter') && !typy.includes('SetVideoSettings'));
  assert.ok(filtrZapisu(atrapa));
  // zmiana kamery w kadrze dotyka tylko okienka: filtr skali sceny pośredniej i element okienka w scenie „Szkolenie”
  const wTrakcie = atrapa.zadania.slice(od);
  const filtry = wTrakcie.filter((z) => /^(Set|Create|Remove)SourceFilter/.test(z.typ));
  assert.ok(filtry.length > 0 && filtry.every((z) => z.dane.sourceName === NAZWY.okienko && z.dane.filterName === NAZWY.filtrSkali), JSON.stringify(filtry));
  assert.equal(atrapa.stan.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali).filterSettings.resolution, '384x216', 'kamera S przy całym monitorze 2560×1080: 1080/5 = 216 → 384×216');
  const idOkienka = element(atrapa, NAZWY.okienko).sceneItemId;
  const wlaczenia = wTrakcie.filter((z) => z.typ === 'SetSceneItemEnabled');
  assert.ok(wlaczenia.length > 0 && wlaczenia.every((z) => z.dane.sceneName === NAZWY.scena && z.dane.sceneItemId === idOkienka));
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, false);
  assert.ok(!wTrakcie.some((z) => z.typ === 'SetInputSettings' && z.dane.inputName === NAZWY.kamera), 'źródła kamery nikt nie rusza');
  await live(k, 'nagraj-stop');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('obraz OBS inny niż 16:9 (układ „obszar” 2552×1000): kamera rozciągnięta na cały obraz, filtr okienka 444×250 przywraca proporcje', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const w = await live(k, 'obszar', '--uklad', 'obszar', '--x', '0', '--y', '32', '--szer', '2552', '--wys', '1000');
  assert.equal(w.ok, true, JSON.stringify(w));
  const tk = atrapa.stan.elementy.get(NAZWY.okienko)[0].sceneItemTransform;
  assert.deepEqual([tk.boundsType, tk.boundsWidth, tk.boundsHeight, tk.positionX, tk.positionY], ['OBS_BOUNDS_STRETCH', 2552, 1000, 0, 0]);
  assert.equal(atrapa.stan.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali).filterSettings.resolution, '444x250');
  const okno = element(atrapa, NAZWY.okienko).sceneItemTransform;
  assert.deepEqual([okno.positionX, okno.positionY, okno.boundsWidth, okno.boundsHeight], [2078, 720, 444, 250]);
  assert.deepEqual(atrapa.naruszenia, []);
});

// ---------------------------------------------------------------------------------------------
// kontrola przed startem

test('scena „Kamera – okienko” rozregulowana (obcy element) albo kamera bez obrazu: tylko ostrzeżenie, start przechodzi', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const wOkienku = atrapa.stan.elementy.get(NAZWY.okienko);
  wOkienku.push({ ...wOkienku[0], sceneItemId: 9999, sourceName: NAZWY.tlo });
  const w = await live(k, 'start', '--potwierdzam');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.ostrzezenia.length, 1, w.ostrzezenia.join('\n'));
  assert.match(w.ostrzezenia[0], /Scena „Kamera – okienko” nie jest przygotowana/);
  await live(k, 'stop');
  wOkienku.pop();

  atrapa.stan.rozmiaryWejsc[NAZWY.kamera] = { w: 0, h: 0 };
  const bezObrazu = await live(k, 'start', '--potwierdzam', '--nagrywaj');
  assert.equal(bezObrazu.ok, true, JSON.stringify(bezObrazu));
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.ok(bezObrazu.ostrzezenia.some((o) => /Kamera nie daje obrazu \(rozmiar 0×0\)/.test(o)), bezObrazu.ostrzezenia.join('\n'));
  assert.ok(bezObrazu.ostrzezenia.some((o) => /Plik kamery nie ruszył w 4 s — główne nagranie trwa normalnie/.test(o)), bezObrazu.ostrzezenia.join('\n'));
  const stop = await live(k, 'stop');
  assert.equal(stop.ok, true);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.deepEqual(atrapa.naruszenia, []);
});
