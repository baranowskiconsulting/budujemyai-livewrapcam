// Testy scenariuszy z niezależnego przeglądu zapisu pliku kamery: nic przy wtyczce w trakcie transmisji albo nagrania,
// koniec nagrania nie czeka na odczyty o pliku kamery, monitor aplikacji nie myli kłopotu z plikiem kamery z utratą
// OBS, `live sparuj` patrzy, co trwa. Atrapa notuje „naruszenia” także przy zakładaniu i zdejmowaniu filtra w trakcie.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { MonitorObs } from '../aplikacja/wspolne/monitor.js';
import { uruchom } from '../src/live.js';
import { sparujZalegle } from '../src/para.js';
import { NAZWY } from '../src/scena.js';
import { zmierzPrzesuniecie } from '../src/synchronizacja.js';
import { czytajJson, czytajUstawienia, zapiszUstawienia } from '../src/ustawienia.js';
import { ZAPIS, ustawieniaFiltra } from '../src/zapis-kamery.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';
import { kontekstTestowy, udawaneProgramy } from './pomoc/kontekst.js';

const HASLO = 'haslo-testowe-przegladu';

async function zAtrapa(t, opcje = {}) {
  const atrapa = new AtrapaObs({ haslo: HASLO, ...opcje });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

function kontekst(t, atrapa, o = {}) {
  const k = kontekstTestowy(t, { adres: atrapa.adres, ...o });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.haslo, `${HASLO}\n`);
  return k;
}

const live = async (k, ...argv) => (await uruchom(argv, k)).wynik;
const element = (atrapa, nazwa) => atrapa.stan.elementy.get(NAZWY.scena)?.find((e) => e.sourceName === nazwa);
const filtrZapisu = (atrapa) => atrapa.stan.wejscia.get(ZAPIS.zrodlo)?.filtry.get(ZAPIS.filtr);
const zalozeniaFiltra = (atrapa) => atrapa.zadaniaTypu('CreateSourceFilter').filter((z) => z.dane.filterKind === ZAPIS.rodzajFiltra);
const opisPary = (plik) => JSON.parse(fs.readFileSync(plik, 'utf8'));

async function przygotowane(t) {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  return { atrapa, k };
}

function zalozZalegly(atrapa, k) {
  atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.set(ZAPIS.filtr, { filterKind: ZAPIS.rodzajFiltra, filterSettings: ustawieniaFiltra(k.s.nagrania) });
}

// ---------------------------------------------------------------------------------------------
// H1: w trakcie transmisji albo nagrania filtra nie zakładamy

test('transmisja trwa bez filtra (zaczęta poza „live”): nagraj i probka nie zakładają filtra — ostrzeżenie, nagranie idzie', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  atrapa.stan.transmisja.aktywna = true; // np. przycisk w samym OBS
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.ok(n.ostrzezenia.some((o) => /Plik kamery nie powstanie — filtr zakłada się tylko, gdy nic nie trwa/.test(o)), n.ostrzezenia.join('\n'));
  assert.equal(n.dane.kameraNagrywa, false);
  assert.equal(zalozeniaFiltra(atrapa).length, 0);
  const stop = await live(k, 'nagraj-stop');
  assert.deepEqual([stop.ok, stop.dane.plikKamery], [true, null]);

  atrapa.stan.czasNagrania = '2026-11-25 13-00-00';
  const p = await live(k, 'probka', '--sekundy', '2');
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.ok(p.ostrzezenia.some((o) => /filtr zakłada się tylko, gdy nic nie trwa/.test(o)));
  assert.equal(zalozeniaFiltra(atrapa).length, 0);
  assert.ok(!atrapa.typyZadan.includes('RemoveSourceFilter'));
  assert.deepEqual(atrapa.naruszenia, []);
});

test('atrapa notuje założenie i zdjęcie filtra zapisu w trakcie transmisji albo nagrania', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const { KlientObs } = await import('../src/obs.js');
  const klient = new KlientObs({ adres: atrapa.adres, haslo: HASLO });
  await klient.polacz();
  t.after(() => klient.zamknij());
  atrapa.stan.transmisja.aktywna = true;
  await klient.zadanie('CreateSourceFilter', { sourceName: ZAPIS.zrodlo, filterName: ZAPIS.filtr, filterKind: ZAPIS.rodzajFiltra, filterSettings: ustawieniaFiltra(k.s.nagrania) });
  await klient.zadanie('RemoveSourceFilter', { sourceName: ZAPIS.zrodlo, filterName: ZAPIS.filtr });
  assert.deepEqual(atrapa.naruszenia, [
    'CreateSourceFilter filtra zapisu w trakcie transmisji albo nagrania',
    'RemoveSourceFilter filtra zapisu w trakcie transmisji albo nagrania',
  ]);
});

// ---------------------------------------------------------------------------------------------
// M1, L1: zdjęcie filtra tylko po świeżym odczycie „nic nie trwa”, przed dopasowaniem pary; pauzy

test('transmisja rusza tuż po końcu nagrania (w czasie pauzy przed zdjęciem filtra): filtr zostaje, pomiar odłożony', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'nagraj')).ok, true);
  const zwykle = k.czekaj;
  k.czekaj = async (ms) => {
    // ktoś zaczyna transmisję (aplikacja, OBS), gdy polecenie czeka sekundę przed zdjęciem filtra
    if (ms === 1000 && !atrapa.stan.nagranie.aktywne) atrapa.stan.transmisja.aktywna = true;
    return zwykle(ms);
  };
  const stop = await live(k, 'nagraj-stop');
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.ok(filtrZapisu(atrapa), 'filtr zostaje — trwa transmisja');
  assert.ok(!atrapa.typyZadan.includes('RemoveSourceFilter'));
  assert.match(stop.dane.plikKamery, /12-00-00\.kamera\.mp4$/);
  assert.equal(opisPary(path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.json')).metoda, 'odlozone');
  assert.deepEqual(k.programy.wywolania, [], 'w trakcie transmisji żadnego ffprobe ani ffmpeg');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('filtr zdejmowany PRZED dopasowaniem pary (pomiar po zdjęciu); plik sesji zapisany przed pomiarem', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'start', '--potwierdzam', '--nagrywaj')).ok, true);
  assert.equal(czytajJson(k.s.sesja).nagranieZeStartu, true);
  const zwykle = k.uruchomProgram;
  const przyPomiarze = [];
  k.uruchomProgram = (...a) => {
    przyPomiarze.push({ filtr: Boolean(filtrZapisu(atrapa)), sesja: czytajJson(k.s.sesja) });
    return zwykle(...a);
  };
  const stop = await live(k, 'stop');
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.ok(przyPomiarze.length > 0);
  assert.ok(przyPomiarze.every((p) => p.filtr === false), 'filtra już nie ma, gdy rusza pomiar');
  assert.ok(przyPomiarze.every((p) => p.sesja.nagranieZeStartu === false && p.sesja.transmisjaOd === null), 'sesja zapisana przed pomiarem');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('zaległy filtr przed startem: po zdjęciu pełna pauza, dopiero potem nowy filtr i rozbieg', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  zalozZalegly(atrapa, k);
  const czekania = [];
  const zwykle = k.czekaj;
  k.czekaj = async (ms) => { czekania.push({ ms, filtr: Boolean(filtrZapisu(atrapa)), nagranie: atrapa.stan.nagranie.aktywne }); return zwykle(ms); };
  assert.equal((await live(k, 'nagraj')).ok, true);
  const przedStartem = czekania.filter((c) => !c.nagranie && c.ms === 1000);
  assert.deepEqual(przedStartem.map((c) => [c.ms, c.filtr]), [[1000, false], [1000, true]], 'sekunda po zdjęciu starego, sekunda po założeniu nowego');
  await live(k, 'nagraj-stop');
  assert.deepEqual(atrapa.naruszenia, []);
});

// ---------------------------------------------------------------------------------------------
// M3: nagranie nie ruszyło w 10 s — żadnych porządków przy filtrze

test('OBS nie zaczął nagrywać w 10 s: odmowa jak dotąd, filtr zostaje nietknięty (nagranie może ruszyć z opóźnieniem)', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  atrapa.stan.nagranieNieRusza = true;
  let teraz = Date.now();
  k.teraz = () => (teraz += 4000); // limit 10 s mija po kilku odczytach
  const n = await live(k, 'nagraj');
  assert.equal(n.kod, 'NAGRANIE_NIE_RUSZYLO');
  assert.ok(filtrZapisu(atrapa), 'filtr został');
  assert.ok(!atrapa.typyZadan.includes('RemoveSourceFilter'));
  assert.deepEqual(atrapa.naruszenia, []);
});

// ---------------------------------------------------------------------------------------------
// koniec nagrania nie czeka na odczyty o pliku kamery

test('OBS milczy przy obu odczytach przed końcem nagrania (w trakcie transmisji): StopRecord i tak idzie, po najwyżej 2 s', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  assert.equal((await live(k, 'start', '--potwierdzam')).ok, true);
  assert.equal((await live(k, 'nagraj')).ok, true);
  atrapa.bezOdpowiedzi.add('GetOutputSettings');
  atrapa.bezOdpowiedzi.add('GetSourceFilterList');
  const t0 = Date.now();
  const stop = await live(k, 'nagraj-stop');
  const trwalo = Date.now() - t0;
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.equal(atrapa.stan.nagranie.aktywne, false, 'nagranie zatrzymane');
  assert.equal(atrapa.stan.transmisja.aktywna, true, 'transmisja nietknięta');
  assert.ok(trwalo < 4000, `koniec nagrania po ${trwalo} ms (dwa odczyty po 1 s, nie po 5 s)`);
  assert.match(stop.dane.plik, /12-00-00\.mkv$/);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('nieprzewidziany błąd programu przy pliku kamery: start nagrania i tak przechodzi, z ostrzeżeniem', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const zwykle = k.czekaj;
  k.czekaj = async (ms) => {
    if (ms === 1000 && filtrZapisu(atrapa) && !atrapa.stan.nagranie.aktywne) throw new TypeError('błąd w kodzie pliku kamery');
    return zwykle(ms);
  };
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.ok(n.ostrzezenia.some((o) => /Plik kamery nie powstanie: przygotowanie filtra .* nie powiodło się \(błąd w kodzie pliku kamery\)/.test(o)), n.ostrzezenia.join('\n'));
  k.czekaj = zwykle;
  assert.equal((await live(k, 'nagraj-stop')).ok, true);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
});

// ---------------------------------------------------------------------------------------------
// L5: przygotuj i scena nieprzygotowana

test('scena bez „live przygotuj” (brak sceny pośredniej): nagranie idzie bez pliku kamery, z jednym ostrzeżeniem; stan mówi, co zrobić', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  // ktoś usunął scenę pośrednią w OBS
  const st = atrapa.stan;
  st.elementy.set(NAZWY.scena, st.elementy.get(NAZWY.scena).filter((e) => e.sourceName !== NAZWY.okienko));
  st.elementy.delete(NAZWY.okienko);
  st.sceny = st.sceny.filter((s) => s.sceneName !== NAZWY.okienko);
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.ok(n.ostrzezenia.some((o) => /scena nie jest przygotowana \(brak źródła „Kamera” w scenie „Kamera – okienko”\)/.test(o)), n.ostrzezenia.join('\n'));
  assert.deepEqual(zalozeniaFiltra(atrapa), []);
  assert.match((await live(k, 'stan')).linie.join('\n'), /Plik kamery: nie będzie zapisywany — scena nie jest przygotowana/);
  assert.equal((await live(k, 'nagraj-stop')).dane.plikKamery, null);
});

test('przygotuj: źródło „Kamera” istnieje w OBS, ale wypadło ze sceny pośredniej, a okienko ze sceny „Szkolenie” — oba wracają na miejsce', async (t) => {
  const { atrapa, k } = await przygotowane(t);
  const st = atrapa.stan;
  st.elementy.set(NAZWY.okienko, []); // ktoś usunął element w OBS
  st.elementy.set(NAZWY.scena, st.elementy.get(NAZWY.scena).filter((e) => e.sourceName !== NAZWY.okienko));
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(st.elementy.get(NAZWY.okienko).map((e) => e.sourceName), [NAZWY.kamera]);
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, true);
  assert.equal(st.elementy.get(NAZWY.okienko)[0].sceneItemTransform.boundsType, 'OBS_BOUNDS_STRETCH');
  assert.deepEqual((await live(k, 'przygotuj')).dane.zmiany, []);
});

// ---------------------------------------------------------------------------------------------
// M2 i wyłącznik: monitor aplikacji

function monitorTestowy(k, zegar) {
  return new MonitorObs({ s: k.s, czyProcesDziala: k.czyProcesDziala, teraz: () => zegar.t, opcjeKlienta: { limitPolaczeniaMs: 1500, limitZadaniaMs: 400 } });
}

test('MonitorObs: odmowa albo milczenie OBS przy pytaniu o plik kamery nie wygląda jak utrata OBS', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { Object.assign(s.nagranie, { aktywne: true, startMs: Date.now() - 5_000, bajty: 1024 }); } });
  const k = kontekst(t, atrapa);
  const m = monitorTestowy(k, { t: 1_000 });
  t.after(() => m.zamknij());
  atrapa.odmowy.set('GetOutputStatus', { code: 702, comment: 'Unexpected.' });
  let w = await m.krok();
  assert.deepEqual([w.polaczenie, w.nagranie.trwa, w.nagranie.plikKamery], ['jest', true, false]);
  atrapa.odmowy.clear();
  atrapa.bezOdpowiedzi.add('GetOutputStatus');
  w = await m.krok();
  assert.deepEqual([w.polaczenie, w.nagranie.trwa, w.nagranie.plikKamery], ['jest', true, false]);
  assert.equal(atrapa.liczbaPolaczen, 1, 'połączenie nie było zrywane');
});

test('zapisKamery: false — monitor pyta OBS dokładnie o to samo co przed zmianą (bez pytania o wyjście wtyczki)', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { Object.assign(s.nagranie, { aktywne: true, startMs: Date.now() - 5_000, bajty: 1024 }); } });
  const k = kontekst(t, atrapa);
  zapiszUstawienia(k.s.ustawienia, { ...czytajUstawienia(k.s.ustawienia), zapisKamery: false });
  const m = monitorTestowy(k, { t: 1_000 });
  t.after(() => m.zamknij());
  const od = atrapa.zadania.length;
  await m.krok();
  await m.krok();
  assert.deepEqual(atrapa.typyZadan.slice(od), ['GetStreamStatus', 'GetRecordStatus', 'GetStreamStatus', 'GetRecordStatus']);
});

// ---------------------------------------------------------------------------------------------
// M4, L2, L3: live sparuj

function nagraniaZalegle(k, nazwy) {
  fs.mkdirSync(k.s.nagrania, { recursive: true });
  const dawno = new Date(Date.now() - 60_000);
  for (const n of nazwy) {
    fs.writeFileSync(path.join(k.s.nagrania, n), 'x');
    fs.utimesSync(path.join(k.s.nagrania, n), dawno, dawno);
  }
}

test('sparuj, gdy OBS nagrywa: niczego nie rusza; gdy trwa tylko transmisja: nazywa pliki, pomiar odłożony, żadnych programów', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  nagraniaZalegle(k, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4']);

  atrapa.stan.nagranie.aktywne = true;
  const wTrakcie = await live(k, 'sparuj');
  assert.equal(wTrakcie.ok, true, JSON.stringify(wTrakcie));
  assert.match(wTrakcie.komunikat, /Trwa nagranie — niczego teraz nie dopasowuję/);
  assert.deepEqual(fs.readdirSync(k.s.nagrania).sort(), ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4']);
  assert.equal((await live(k, 'sparuj', path.join(k.s.nagrania, '2026-12-11 10-00-00.mp4'))).dane.nagranieTrwa, true);

  atrapa.stan.nagranie.aktywne = false;
  atrapa.stan.transmisja.aktywna = true;
  const wTransmisji = await live(k, 'sparuj');
  assert.equal(wTransmisji.ok, true, JSON.stringify(wTransmisji));
  assert.deepEqual(wTransmisji.linie, ['2026-12-11 10-00-00.mp4 + 2026-12-11 10-00-00.kamera.mp4: przesunięcie zmierzę po końcu transmisji.']);
  assert.ok(wTransmisji.ostrzezenia.some((o) => /Trwa transmisja — przesunięć nie mierzę/.test(o)));
  assert.deepEqual(k.programy.wywolania, [], 'ani ffprobe, ani ffmpeg w trakcie transmisji');
  // wskazana para w trakcie transmisji: opis zostaje bez zmian
  const wskazane = await live(k, 'sparuj', path.join(k.s.nagrania, '2026-12-11 10-00-00.mp4'));
  assert.equal(wskazane.dane.pary[0].metoda, 'odlozone');
  assert.deepEqual(k.programy.wywolania, []);

  atrapa.stan.transmisja.aktywna = false;
  const po = await live(k, 'sparuj');
  assert.deepEqual(po.dane.pary.map((p) => [p.metoda, p.przesuniecieMs]), [['dzwiek', 233]]);
  assert.ok(atrapa.typyZadan.every((typ) => ['GetStreamStatus', 'GetRecordStatus'].includes(typ)), 'sparuj tylko czyta stan OBS');
});

test('sparuj: plik kamery spóźniony o ponad 5 s zostaje bez pary i jest wymieniony, zamiast „wszystko sparowane”', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  nagraniaZalegle(k, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-09.kamera.mp4']);
  const w = await live(k, 'sparuj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.komunikat, 'Nie dopasowałem żadnej pary — zostały pliki kamery bez pary.');
  assert.deepEqual(w.dane.bezPary, ['2026-12-11 10-00-09.kamera.mp4']);
  assert.ok(w.ostrzezenia.some((o) => /Pliki kamery bez pary \(1\): 2026-12-11 10-00-09\.kamera\.mp4/.test(o)));
  assert.deepEqual(fs.readdirSync(k.s.nagrania).sort(), ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-09.kamera.mp4'], 'nic nie zmienione');
});

// ---------------------------------------------------------------------------------------------
// L4: kłopot z jedną parą nie porzuca pozostałych

test('sparujZalegle: opis jednej pary nie daje się zastąpić — ostrzeżenie przy niej, druga para i tak dokończona', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  nagraniaZalegle(k, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-00.kamera.mp4', '2026-12-11 11-00-00.mp4', '2026-12-11 11-00-00.kamera.mp4']);
  const odlozone = await sparujZalegle(k, k.s.nagrania, { odlozPomiar: true });
  assert.deepEqual(odlozone.map((p) => p.metoda), ['odlozone', 'odlozone']);
  const prawdziwe = fs.rmSync;
  t.mock.method(fs, 'rmSync', (plik, o) => {
    if (/10-00-00\.kamera\.json$/.test(String(plik))) throw Object.assign(new Error('EBUSY: plik otwarty w innym programie'), { code: 'EBUSY' });
    return prawdziwe(plik, o);
  });
  const w = await sparujZalegle(k, k.s.nagrania);
  assert.equal(w.length, 2);
  const [zla, dobra] = [w.find((p) => p.blad), w.find((p) => !p.blad)];
  assert.match(zla.ostrzezenia[0], /Nie dopasowałem pary dla 2026-12-11 10-00-00\.mp4: EBUSY/);
  assert.deepEqual([path.basename(dobra.plikGlowny), dobra.metoda, dobra.przesuniecieMs], ['2026-12-11 11-00-00.mp4', 'dzwiek', 233]);
});

// ---------------------------------------------------------------------------------------------
// M5: dźwięk zaczyna się chwilę po początku pliku

test('zmierzPrzesuniecie: dźwięk obu plików zaczyna się kilkanaście ms po początku pliku — wynik bez błędu, dryf 0', async () => {
  const programy = udawaneProgramy();
  programy.media['2026-12-11 10-00-00.mp4'] = { czasS: 10, poczatekS: 0, startDzwiekuS: 0.013 };
  programy.media['2026-12-11 10-00-00.kamera.mp4'] = { czasS: 9.767, poczatekS: 0.233, startDzwiekuS: 0.021 };
  const k = { s: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }, programy, uruchomProgram: (p, a, o) => programy.uruchom(p, a, o) };
  const w = await zmierzPrzesuniecie(k, 'C:\\n\\2026-12-11 10-00-00.mp4', 'C:\\n\\2026-12-11 10-00-00.kamera.mp4');
  assert.deepEqual([w.metoda, w.przesuniecieMs, w.dryfMs, w.pewnosc], ['dzwiek', 233, 0, 'wysoka']);
  // żaden fragment nie jest zamawiany sprzed pierwszej próbki dźwięku pliku
  for (const x of programy.wywolania.filter((y) => y.program === 'ffmpeg')) {
    const plik = x.argumenty[x.argumenty.indexOf('-i') + 1];
    const od = Number(x.argumenty[x.argumenty.indexOf('-ss') + 1]);
    assert.ok(od >= (/kamera/.test(plik) ? 0.021 : 0.013) - 1e-9, `${plik}: -ss ${od}`);
  }
});
