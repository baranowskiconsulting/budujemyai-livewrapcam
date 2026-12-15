// Testy poleceń `live` na atrapie OBS. Bez prawdziwego OBS, bez ekranu, kamery i mikrofonu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { uruchom } from '../src/live.js';
import { FORMAT_OPISU } from '../src/para.js';
import { NAZWY } from '../src/scena.js';
import { ZAPIS } from '../src/zapis-kamery.js';
import { AtrapaObs, PNG_1X1 } from './pomoc/atrapa-obs.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HASLO = 'haslo-testowe-polecen';
const LOCALCAM = { obszar: { ostatni: { x: 0, y: 32, w: 2552, h: 1000 }, preset: null }, kolko: { rozmiar: 'M', rog: 'PD' } };

async function zAtrapa(t, opcje = {}) {
  const atrapa = new AtrapaObs({ haslo: HASLO, ...opcje });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

/** Kontekst z atrapą i zapisanym hasłem. */
function kontekst(t, atrapa, o = {}) {
  const k = kontekstTestowy(t, { adres: atrapa.adres, ...o });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.haslo, `${HASLO}\n`);
  return k;
}

const live = async (k, ...argv) => (await uruchom(argv, k)).wynik;

/** Element sceny „Szkolenie” po nazwie źródła. */
const element = (atrapa, nazwa) => atrapa.stan.elementy.get(NAZWY.scena)?.find((e) => e.sourceName === nazwa);

// ---------------------------------------------------------------------------------------------
// start bez potwierdzenia

test('start bez --potwierdzam odmawia, zanim połączy się z OBS', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  const w = await live(k, 'start');
  assert.equal(w.ok, false);
  assert.equal(w.kod, 'BRAK_POTWIERDZENIA');
  assert.match(w.komunikat, /--potwierdzam/);
  assert.match(w.wskazowka, /Prywatna/);
  const zNagrywaniem = await live(k, 'start', '--nagrywaj');
  assert.equal(zNagrywaniem.kod, 'BRAK_POTWIERDZENIA');
  assert.equal(atrapa.liczbaPolaczen, 0);
  assert.deepEqual(atrapa.typyZadan, []);
  assert.deepEqual(k.straznik, []);
});

test('bin/live start bez --potwierdzam kończy się kodem 2 i nic nie nadaje', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  const env = { ...process.env, LIVE_ADRES: atrapa.adres, LIVE_RUNTIME: k.s.runtime, LIVE_OBS: k.s.obs };
  const r = spawnSync(process.execPath, [path.join(REPO, 'src', 'live.js'), 'start', '--json'], { env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  const w = JSON.parse(r.stdout);
  assert.equal(w.kod, 'BRAK_POTWIERDZENIA');
  assert.equal(atrapa.liczbaPolaczen, 0);
});

// ---------------------------------------------------------------------------------------------
// stan

test('stan bez OBS: „OBS nie działa” i co zrobić; bez zainstalowanego OBS — jak go rozpakować', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  const brak = await live(k, 'stan');
  assert.equal(brak.ok, false);
  assert.equal(brak.kod, 'OBS_NIEZAINSTALOWANY');
  assert.match(brak.komunikat, /OBS nie działa/);
  assert.match(brak.wskazowka, /Rozpakuj OBS Studio 33/);

  fs.mkdirSync(path.dirname(k.s.obsExe), { recursive: true });
  fs.writeFileSync(k.s.obsExe, '');
  const bezUstawien = await live(k, 'stan');
  assert.equal(bezUstawien.kod, 'OBS_NIE_DZIALA');
  assert.match(bezUstawien.wskazowka, /live instaluj/);

  fs.writeFileSync(k.s.plikStartowy, '');
  const zwykly = await live(k, 'stan');
  assert.equal(zwykly.kod, 'OBS_NIE_DZIALA');
  assert.match(zwykly.wskazowka, /Uruchom OBS plikiem/);
  assert.doesNotMatch(zwykly.wskazowka, /tryb awaryjny/);

  // po nieprawidłowym zamknięciu OBS zostawia plik w .sentinel — wskazówka mówi, co kliknąć
  fs.mkdirSync(path.join(k.s.konfiguracja, '.sentinel'), { recursive: true });
  fs.writeFileSync(path.join(k.s.konfiguracja, '.sentinel', 'run_1234'), '');
  assert.match((await live(k, 'stan')).wskazowka, /Uruchom normalnie/);
});

test('stan, gdy proces OBS działa, a sterowanie milczy: OBS_MILCZY z instrukcją, co kliknąć', async (t) => {
  const atrapa = await zAtrapa(t, { tryb: 'milczy' });
  const k = kontekst(t, atrapa, { proces: true });
  k.opcjeKlienta = { limitPolaczeniaMs: 300 };
  const w = await live(k, 'stan');
  assert.equal(w.kod, 'OBS_MILCZY');
  assert.match(w.komunikat, /Proces OBS działa, ale sterowanie nie odpowiada/);
  assert.match(w.wskazowka, /Ustawienia serwera WebSocket/);
  assert.match(w.wskazowka, /Nie zamykaj OBS przez Menedżera zadań/);
});

test('stan przy złym haśle: ZLE_HASLO ze wskazówką, bez hasła w treści', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  fs.writeFileSync(k.s.haslo, 'zupelnie-inne-haslo\n');
  const w = await live(k, 'stan');
  assert.equal(w.kod, 'ZLE_HASLO');
  assert.match(w.wskazowka, /live instaluj/);
  assert.ok(!JSON.stringify(w).includes('zupelnie-inne-haslo'));
  assert.ok(!JSON.stringify(w).includes(HASLO));
});

test('stan przy działającym OBS: wersje, obraz, transmisja, nagranie, strażnik', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  const w = await live(k, 'stan');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.match(w.komunikat, /OBS działa i odpowiada \(OBS 33\.0\.3/);
  const tekst = w.linie.join('\n');
  assert.match(tekst, /Transmisja: nie trwa/);
  assert.match(tekst, /Nagranie: nie trwa/);
  assert.match(tekst, /Strażnik: nie czuwa/);
  assert.ok(w.ostrzezenia.some((o) => /2560×1440/.test(o)), 'ostrzeżenie o obrazie 1920×1080');
});

// ---------------------------------------------------------------------------------------------
// przygotuj, obszar, zrzut

test('przygotuj buduje scenę: obraz 2560×1440@30, źródła, urządzenia, kadr, dźwięk; drugi raz nic nie zmienia', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  const w = await live(k, 'przygotuj');
  assert.equal(w.ok, true, JSON.stringify(w));

  const st = atrapa.stan;
  assert.deepEqual(st.wideo, { baseWidth: 2560, baseHeight: 1440, outputWidth: 2560, outputHeight: 1440, fpsNumerator: 30, fpsDenominator: 1 });
  assert.equal(st.programowa, NAZWY.scena);
  // od spodu: tło, ekran, okienko kamery (scena pośrednia); mikrofon bez obrazu. Sama „Kamera” leży w scenie okienka.
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.okienko, NAZWY.mikrofon]);
  const wOkienku = st.elementy.get(NAZWY.okienko);
  assert.deepEqual(wOkienku.map((e) => e.sourceName), [NAZWY.kamera]);
  const tk = wOkienku[0].sceneItemTransform;
  assert.deepEqual([tk.positionX, tk.positionY, tk.boundsType, tk.boundsWidth, tk.boundsHeight], [0, 0, 'OBS_BOUNDS_STRETCH', 2560, 1440], 'kamera wypełnia obraz OBS');
  assert.ok(wOkienku[0].sceneItemLocked && wOkienku[0].sceneItemEnabled);
  assert.equal(st.wejscia.get(NAZWY.kamera).filtry.size, 0, 'źródło kamery bez filtrów — pełny obraz dla pliku kamery');
  assert.equal(st.wejscia.get(NAZWY.tlo).inputKind, 'color_source_v3');
  assert.equal(st.wejscia.get(NAZWY.ekran).inputSettings.method, 2);
  assert.equal(st.wejscia.get(NAZWY.ekran).inputSettings.monitor_id, '\\\\?\\DISPLAY#GSM5B09#atrapa');
  assert.equal(st.wejscia.get(NAZWY.kamera).inputSettings.video_device_id, 'Camera (NVIDIA Broadcast):atrapa-broadcast');
  assert.equal(st.wejscia.get(NAZWY.mikrofon).inputSettings.device_id, '{0.0.1.00000000}.{atrapa-brio}', 'BRIO, nie „Mikrofon (NVIDIA Broadcast)”');

  // cały monitor 2560×1080: ekran od (0, 0) bez przycięcia, kamera na cały pas 360 px (526×296)
  const ekran = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([ekran.positionX, ekran.positionY, ekran.cropLeft, ekran.cropTop, ekran.cropRight, ekran.cropBottom], [0, 0, 0, 0, 0, 0]);
  const kamera = element(atrapa, NAZWY.okienko).sceneItemTransform;
  assert.deepEqual([kamera.positionX, kamera.positionY, kamera.boundsWidth, kamera.boundsHeight, kamera.boundsType], [2002, 1112, 526, 296, 'OBS_BOUNDS_SCALE_INNER']);
  assert.deepEqual(st.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali), { filterKind: 'scale_filter', filterSettings: { resolution: '526x296', sampling: 'lanczos' } });
  assert.ok([NAZWY.tlo, NAZWY.ekran, NAZWY.okienko].every((n) => element(atrapa, n).sceneItemLocked));

  // dźwięk: pulpit i globalny mikrofon wyciszone, dźwięk kamery wyciszony, mikrofon BRIO włączony
  assert.equal(st.wejscia.get('Dźwięk pulpitu').inputMuted, true);
  assert.equal(st.wejscia.get('Mikrofon/AUX').inputMuted, true);
  assert.equal(st.wejscia.get(NAZWY.kamera).inputMuted, true);
  assert.equal(st.wejscia.get(NAZWY.mikrofon).inputMuted, false);
  assert.equal(st.folderNagran, k.s.nagrania);
  assert.ok(fs.existsSync(k.s.nagrania));

  const drugi = await live(k, 'przygotuj');
  assert.equal(drugi.ok, true);
  assert.deepEqual(drugi.dane.zmiany, []);
  assert.equal(st.elementy.get(NAZWY.scena).length, 4);
  assert.equal(st.elementy.get(NAZWY.okienko).length, 1);
  assert.ok(!atrapa.typyZadan.includes('GetStreamServiceSettings'));
});

test('przygotuj odmawia przebudowy w trakcie transmisji', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.transmisja.aktywna = true; s.transmisja.startMs = Date.now(); } });
  const k = kontekst(t, atrapa);
  const w = await live(k, 'przygotuj');
  assert.equal(w.kod, 'WYJSCIE_TRWA');
  assert.ok(!atrapa.typyZadan.includes('SetVideoSettings'));
});

test('obszar --z-localcam: przycięcie 0/32/8/48, pas 440 px, kamera 676×380; plik LocalCam nietknięty', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa, { localcam: LOCALCAM });
  assert.equal((await live(k, 'przygotuj')).ok, true);
  const przed = fs.readFileSync(k.s.localcam);
  const czasPrzed = fs.statSync(k.s.localcam).mtimeMs;

  const w = await live(k, 'obszar', '--z-localcam');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(w.dane.obszar, { x: 0, y: 32, w: 2552, h: 1000 });
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.positionY, e.cropLeft, e.cropTop, e.cropRight, e.cropBottom, e.scaleX, e.scaleY], [4, 0, 0, 32, 8, 48, 1, 1]);
  const kam = element(atrapa, NAZWY.okienko).sceneItemTransform;
  assert.deepEqual([kam.positionX, kam.positionY, kam.boundsWidth, kam.boundsHeight], [1854, 1030, 676, 380]);

  assert.deepEqual(fs.readFileSync(k.s.localcam), przed);
  assert.equal(fs.statSync(k.s.localcam).mtimeMs, czasPrzed);
  assert.deepEqual(JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8')).obszar, { x: 0, y: 32, w: 2552, h: 1000 });
});

test('obszar: liczby, cały ekran, odmowa obszaru poza ekranem (ustawienia bez zmian), na sucho', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  const w = await live(k, 'obszar', '--x', '640', '--y', '0', '--szer', '1920', '--wys', '1080');
  assert.equal(w.ok, true);
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.cropLeft, e.cropRight], [320, 640, 0]);

  const zly = await live(k, 'obszar', '--x', '100', '--y', '0', '--szer', '2500', '--wys', '1000');
  assert.equal(zly.kod, 'POZA_MONITOREM');
  assert.deepEqual(JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8')).obszar, { x: 640, y: 0, w: 1920, h: 1080 });

  const sucho = await live(k, 'obszar', '--caly-ekran', '--na-sucho');
  assert.equal(sucho.dane.zapisano, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8')).obszar, { x: 640, y: 0, w: 1920, h: 1080 });

  assert.equal((await live(k, 'obszar', '--caly-ekran')).ok, true);
  assert.equal(JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8')).obszar, null);

  assert.equal((await live(k, 'obszar', '--x', '0', '--y', '0')).kod, 'ZLE_ARGUMENTY');
  assert.equal((await live(k, 'obszar', '--z-localcam', '--caly-ekran')).kod, 'ZLE_ARGUMENTY');
});

test('obszar bez OBS: zapisuje ustawienie i mówi, że kadr ustawi „live przygotuj”', async (t) => {
  const k = kontekstTestowy(t, { proces: false, localcam: LOCALCAM });
  const w = await live(k, 'obszar', '--z-localcam');
  assert.equal(w.ok, true);
  assert.equal(w.dane.zastosowano, false);
  assert.match(w.komunikat, /live przygotuj/);
});

test('obszar --z-localcam bez pliku LocalCam: BRAK_LOCALCAM', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  assert.equal((await live(k, 'obszar', '--z-localcam')).kod, 'BRAK_LOCALCAM');
});

test('obszar: kamera S pośrodku, potem bez kamery i z powrotem; obszar zostaje na miejscu', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa, { localcam: LOCALCAM });
  await live(k, 'przygotuj');
  await live(k, 'obszar', '--z-localcam');

  const w = await live(k, 'obszar', '--kamera', 'S', '--pozycja', 'srodek');
  assert.equal(w.ok, true, JSON.stringify(w));
  const kam = element(atrapa, NAZWY.okienko).sceneItemTransform;
  // S: 1000/5 = 200 → 356×200; x = (2560 − 356)/2 = 1102; y = 1000 + (440 − 200)/2 = 1120
  assert.deepEqual([kam.positionX, kam.positionY, kam.boundsWidth, kam.boundsHeight], [1102, 1120, 356, 200]);
  assert.deepEqual(atrapa.stan.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali).filterSettings.resolution, '356x200');
  assert.equal(atrapa.stan.wejscia.get(NAZWY.kamera).filtry.size, 0);
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.positionY, e.cropTop], [4, 0, 32]);
  const zapis = JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8'));
  assert.deepEqual(zapis.kamera, { rozmiar: 'S', pozycja: 'srodek' });
  assert.deepEqual(zapis.obszar, { x: 0, y: 32, w: 2552, h: 1000 });

  await live(k, 'obszar', '--bez-kamery');
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, false);
  await live(k, 'obszar', '--z-kamera');
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemEnabled, true);

  assert.equal((await live(k, 'obszar', '--pozycja', 'gora')).kod, 'ZLE_ARGUMENTY');
  assert.equal((await live(k, 'obszar', '--bez-kamery', '--z-kamera')).kod, 'ZLE_ARGUMENTY');
});

test('polecenia „uklad” już nie ma (jeden układ: pas na dole, obszar 1:1)', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  assert.equal((await live(k, 'uklad', 'nakladka')).kod, 'NIEZNANE_POLECENIE');
});

test('zrzut zapisuje PNG z OBS; nie nadpisuje bez --nadpisz', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  const plik = path.join(k.baza, 'kadr.png');
  const w = await live(k, 'zrzut', plik);
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(fs.readFileSync(plik), PNG_1X1);
  assert.equal((await live(k, 'zrzut', plik)).kod, 'PLIK_ISTNIEJE');
  assert.equal((await live(k, 'zrzut', plik, '--nadpisz')).ok, true);
  assert.equal((await live(k, 'zrzut', path.join(k.baza, 'kadr.jpg'))).kod, 'ZLE_ARGUMENTY');
  assert.equal((await live(k, 'zrzut')).kod, 'ZLE_ARGUMENTY');
  const z = atrapa.zadaniaTypu('GetSourceScreenshot')[0].dane;
  assert.deepEqual(z, { sourceName: NAZWY.scena, imageFormat: 'png' });
});

// ---------------------------------------------------------------------------------------------
// start, stop, nagraj, probka

test('start --potwierdzam przed „przygotuj”: kontrola nie przechodzi, nic nie rusza', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy['Mikrofon/AUX'] = 0.3; } });
  const k = kontekst(t, atrapa);
  const w = await live(k, 'start', '--potwierdzam');
  assert.equal(w.kod, 'KONTROLA_NIE_PRZESZLA');
  assert.ok(w.linie.length >= 3, w.linie.join('\n'));
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
  assert.deepEqual(k.straznik, []);
});

test('start --potwierdzam: cichy mikrofon i niewyciszony dźwięk pulpitu blokują start', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  const cisza = await live(k, 'start', '--potwierdzam');
  assert.equal(cisza.kod, 'KONTROLA_NIE_PRZESZLA');
  assert.ok(cisza.linie.some((l) => /poziomu mikrofonu/.test(l)), cisza.linie.join('\n'));

  atrapa.stan.poziomy[NAZWY.mikrofon] = 0;
  const zero = await live(k, 'start', '--potwierdzam');
  assert.ok(zero.linie.some((l) => /nie daje sygnału/.test(l)), zero.linie.join('\n'));

  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  atrapa.stan.wejscia.get('Dźwięk pulpitu').inputMuted = false;
  const pulpit = await live(k, 'start', '--potwierdzam');
  assert.ok(pulpit.linie.some((l) => /Dźwięk pulpitu/.test(l)), pulpit.linie.join('\n'));
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
});

test('start --potwierdzam --nagrywaj: strażnik przed transmisją, transmisja i nagranie; stop kończy oba', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  let zadaniaPrzyStrazniku = null;
  k.uruchomStraznika = async (o) => { k.straznik.push(o); zadaniaPrzyStrazniku = [...atrapa.typyZadan]; return { uruchomiony: true, pid: 1, opis: 'Strażnik (atrapa).' }; };

  const w = await live(k, 'start', '--potwierdzam', '--nagrywaj', '--limit-godzin', '2');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.komunikat, 'TRANSMISJA TRWA.');
  assert.ok(w.linie.some((l) => /Logitech BRIO/.test(l)));
  assert.deepEqual(k.straznik, [{ limitMin: 120 }]);
  assert.ok(!zadaniaPrzyStrazniku.includes('StartStream'), 'strażnik rusza przed StartStream');
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  assert.equal(atrapa.stan.nagranie.aktywne, true);

  const ponownie = await live(k, 'start', '--potwierdzam');
  assert.equal(ponownie.kod, 'TRANSMISJA_TRWA');

  const stan = await live(k, 'stan');
  assert.match(stan.linie.join('\n'), /Transmisja: TRWA/);
  assert.match(stan.linie.join('\n'), /Nagranie: TRWA/);

  const stop = await live(k, 'stop');
  assert.equal(stop.ok, true);
  assert.equal(stop.komunikat, 'Transmisja zakończona.');
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.match(stop.dane.plik, /\.mkv$/);

  const drugiStop = await live(k, 'stop');
  assert.equal(drugiStop.ok, true);
  assert.equal(drugiStop.komunikat, 'Transmisja nie trwa.');
  assert.ok(!atrapa.typyZadan.includes('GetStreamServiceSettings'));
});

test('stop zostawia nagranie zaczęte osobno („live nagraj”)', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  assert.equal((await live(k, 'nagraj')).ok, true);
  assert.equal((await live(k, 'start', '--potwierdzam')).ok, true);
  const stop = await live(k, 'stop');
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.ok(stop.linie.some((l) => /trwa dalej/.test(l)));
  assert.equal((await live(k, 'nagraj-stop')).ok, true);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
});

test('nagraj i nagraj-stop: nagranie lokalne bez YouTube, ze strażnikiem', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj'); // obraz OBS zgodny z układem (nagraj i probka to sprawdzają)
  const w = await live(k, 'nagraj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.deepEqual(k.straznik, [{ limitMin: 240 }]);
  assert.equal((await live(k, 'nagraj')).komunikat, 'Nagranie już trwa.');
  const stop = await live(k, 'nagraj-stop');
  assert.equal(stop.ok, true);
  assert.match(stop.komunikat, /Nagranie zakończone: .*\.mkv/);
  assert.equal((await live(k, 'nagraj-stop')).komunikat, 'Nagranie nie trwa.');
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
});

test('nagraj odmawia, gdy mikrofon jest martwy (brak poziomu, cisza, wyciszony, urządzenie zniknęło) — bez StartRecord i bez strażnika', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');

  const brak = await live(k, 'nagraj');
  assert.equal(brak.ok, false);
  assert.equal(brak.kod, 'KONTROLA_NIE_PRZESZLA');
  assert.ok(brak.linie.some((l) => /poziomu mikrofonu/.test(l)), brak.linie.join('\n'));

  atrapa.stan.poziomy[NAZWY.mikrofon] = 0;
  const cisza = await live(k, 'nagraj');
  assert.ok(cisza.linie.some((l) => /nie daje sygnału/.test(l)), cisza.linie.join('\n'));

  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  atrapa.stan.wejscia.get(NAZWY.mikrofon).inputMuted = true;
  const wyciszony = await live(k, 'nagraj');
  assert.ok(wyciszony.linie.some((l) => /wyciszony/.test(l)), wyciszony.linie.join('\n'));
  atrapa.stan.wejscia.get(NAZWY.mikrofon).inputMuted = false;

  atrapa.stan.wejscia.get(NAZWY.mikrofon).inputSettings.device_id = 'nie-ma-takiego';
  const zniknal = await live(k, 'nagraj');
  assert.ok(zniknal.linie.some((l) => /urządzenie zniknęło/.test(l)), zniknal.linie.join('\n'));

  assert.ok(!atrapa.typyZadan.includes('StartRecord'));
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.equal(k.straznik.length, 0, 'strażnik nie rusza przy odmowie');
});

test('probka: krótkie nagranie lokalne, potem stop; ostrzega, gdy nagranie ma własną jakość', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj'); // obraz OBS zgodny z układem (nagraj i probka to sprawdzają)
  const w = await live(k, 'probka', '--sekundy', '2');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(w.ostrzezenia, []);
  assert.deepEqual(atrapa.typyZadan.filter((x) => /Record$/.test(x)), ['StartRecord', 'StopRecord']);
  assert.equal(atrapa.stan.nagranie.aktywne, false);

  atrapa.stan.parametry['SimpleOutput/RecQuality'] = 'HQ';
  const hq = await live(k, 'probka', '--sekundy', '2');
  assert.ok(hq.ostrzezenia.some((o) => /Taka sama jak transmisji/.test(o)));

  atrapa.stan.nagranie.aktywne = true;
  assert.equal((await live(k, 'probka')).kod, 'NAGRANIE_TRWA');
  assert.equal((await live(k, 'probka', '--sekundy', '1')).kod, 'ZLE_ARGUMENTY');
});

// ---------------------------------------------------------------------------------------------
// plik kamery obok nagrania (wtyczka Source Record w atrapie; ffprobe i ffmpeg udawane)

const opisPary = (plik) => JSON.parse(fs.readFileSync(plik, 'utf8'));

test('nagraj i nagraj-stop z plikiem kamery: dwa pliki o wspólnej nazwie i opis .kamera.json z przesunięciem', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.zapisKamery.nazwaPozniejS = 1; // wtyczka nadaje nazwę sekundę później niż OBS

  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.deepEqual(n.ostrzezenia, []);
  assert.ok(n.linie.includes('Plik kamery: nagrywa (2026-11-25 12-00-01.kamera.mp4).'), n.linie.join('\n'));
  assert.equal(n.dane.kameraNagrywa, true);
  assert.match((await live(k, 'stan')).linie.join('\n'), /Plik kamery: NAGRYWA\./);

  const stop = await live(k, 'nagraj-stop');
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.deepEqual(stop.ostrzezenia, []);
  const kamera = path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.mp4');
  assert.equal(stop.dane.plikKamery, kamera);
  assert.equal(stop.dane.plik, path.join(k.s.nagrania, '2026-11-25 12-00-00.mkv'));
  assert.deepEqual(stop.linie, [`Plik kamery: ${kamera} (zaczyna się 233 ms po głównym nagraniu; opis: 2026-11-25 12-00-00.kamera.json).`]);
  assert.deepEqual(fs.readdirSync(k.s.nagrania).sort(), ['2026-11-25 12-00-00.kamera.json', '2026-11-25 12-00-00.kamera.mp4', '2026-11-25 12-00-00.mkv']);
  const o = opisPary(path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.json'));
  assert.equal(o.format, FORMAT_OPISU);
  assert.deepEqual([o.glowny.plik, o.kamera.plik, o.kamera.nazwaZObs], ['2026-11-25 12-00-00.mkv', '2026-11-25 12-00-00.kamera.mp4', '2026-11-25 12-00-01.kamera.mp4']);
  assert.deepEqual([o.przesuniecieMs, o.metoda, o.pewnosc, o.kamera.szer, o.kamera.wys], [233, 'dzwiek', 'wysoka', 2560, 1440]);
  assert.match((await live(k, 'stan')).linie.join('\n'), /Plik kamery: gotowy \(źródło 2560×1440\)\./);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('trzy nagrania jedno po drugim: pary się nie mylą, nic nie jest nadpisane', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  for (const [czas, pozniej] of [['2026-12-11 10-00-00', 1], ['2026-12-11 10-00-03', 0], ['2026-12-11 10-00-05', 1]]) {
    atrapa.stan.czasNagrania = czas;
    atrapa.stan.zapisKamery.nazwaPozniejS = pozniej;
    assert.equal((await live(k, 'nagraj')).ok, true);
    const stop = await live(k, 'nagraj-stop');
    assert.deepEqual(stop.ostrzezenia, []);
    assert.equal(stop.dane.plikKamery, path.join(k.s.nagrania, `${czas}.kamera.mp4`));
  }
  assert.deepEqual(fs.readdirSync(k.s.nagrania).sort(), ['00', '03', '05'].flatMap((s) => [`2026-12-11 10-00-${s}.kamera.json`, `2026-12-11 10-00-${s}.kamera.mp4`, `2026-12-11 10-00-${s}.mkv`]));
  assert.deepEqual(atrapa.naruszenia, []);
});

test('kłopot z plikiem kamery to tylko ostrzeżenie: wtyczka nie ruszyła, brak wtyczki, brak ffmpeg — nagranie zawsze przechodzi', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');

  // 1. wtyczka nie zaczęła pliku
  atrapa.stan.zapisKamery.nieRusza = true;
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.equal(n.ostrzezenia.length, 1);
  assert.match(n.ostrzezenia[0], /Plik kamery nie ruszył w 4 s — główne nagranie trwa normalnie/);
  assert.equal(n.dane.kameraNagrywa, false);
  assert.ok((await live(k, 'stan')).ostrzezenia.some((o) => /Nagranie trwa bez pliku kamery/.test(o)));
  const stop = await live(k, 'nagraj-stop');
  assert.equal(stop.ok, true);
  assert.match(stop.komunikat, /Nagranie zakończone: .*\.mkv/);
  assert.equal(stop.dane.plikKamery, null);
  assert.ok(stop.ostrzezenia.some((o) => /Nie ma pliku kamery do nagrania/.test(o)), stop.ostrzezenia.join('\n'));
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 0, 'filtr i tak zdjęty');
  atrapa.stan.zapisKamery.nieRusza = false;

  // 2. brak ffmpeg i ffprobe: para powstaje, przesunięcie niezmierzone
  k.programy.brak = true;
  atrapa.stan.czasNagrania = '2026-11-25 13-00-00';
  assert.equal((await live(k, 'nagraj')).ok, true);
  const bezFfmpeg = await live(k, 'nagraj-stop');
  assert.equal(bezFfmpeg.ok, true);
  assert.match(bezFfmpeg.dane.plikKamery, /13-00-00\.kamera\.mp4$/);
  assert.ok(bezFfmpeg.ostrzezenia.some((o) => /Nie zmierzyłem przesunięcia/.test(o)));
  assert.equal(opisPary(path.join(k.s.nagrania, '2026-11-25 13-00-00.kamera.json')).metoda, 'brak');
  k.programy.brak = false;

  // 3. wtyczka zniknęła z OBS (np. tryb awaryjny): ostrzeżenie przy starcie, nagranie trwa
  atrapa.stan.rodzajeFiltrow = atrapa.stan.rodzajeFiltrow.filter((r) => r !== ZAPIS.rodzajFiltra);
  atrapa.stan.czasNagrania = '2026-11-25 14-00-00';
  const bezWtyczki = await live(k, 'nagraj');
  assert.equal(bezWtyczki.ok, true);
  assert.match(bezWtyczki.ostrzezenia[0], /Plik kamery nie powstanie: OBS nie ma wtyczki Source Record/);
  assert.match((await live(k, 'stan')).linie.join('\n'), /Plik kamery: nie będzie zapisywany — OBS nie ma wtyczki Source Record/);
  const koniec = await live(k, 'nagraj-stop');
  assert.deepEqual([koniec.ok, koniec.dane.plikKamery, koniec.ostrzezenia], [true, null, []]);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('OBS odmawia założenia filtra albo milczy przy pliku kamery: nagraj i probka przechodzą, nagranie zawsze kończone', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');

  // nagraj: OBS odrzuca filtr wtyczki
  atrapa.odmowy.set('CreateSourceFilter', { code: 607, comment: 'Your specified filter kind is not supported by OBS.' });
  const n = await live(k, 'nagraj');
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.match(n.ostrzezenia[0], /Plik kamery nie powstanie: przygotowanie filtra „Zapis kamery” nie powiodło się/);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.equal((await live(k, 'nagraj-stop')).ok, true);
  atrapa.odmowy.clear();

  // probka: OBS nie odpowiada na pytanie o ścieżkę pliku kamery — próbka i tak kończy nagranie
  k.opcjeKlienta = { ...k.opcjeKlienta, limitZadaniaMs: 300 };
  atrapa.bezOdpowiedzi.add('GetOutputSettings');
  atrapa.stan.czasNagrania = '2026-11-25 15-00-00';
  const p = await live(k, 'probka', '--sekundy', '2');
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(atrapa.stan.nagranie.aktywne, false, 'nagranie zatrzymane');
  assert.match(p.dane.plik, /15-00-00\.mkv$/);
  assert.ok(p.ostrzezenia.some((o) => /Nie sprawdziłem, czy plik kamery ruszył/.test(o)), p.ostrzezenia.join('\n'));
  // ścieżki z OBS nie było, ale plik kamery znalazł się po nazwie
  assert.match(p.dane.plikKamery, /15-00-00\.kamera\.mp4$/);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('probka z plikiem kamery: bez ostrzeżeń, oba pliki i opis; start --nagrywaj: plik kamery nie ruszył — transmisja trwa', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  const p = await live(k, 'probka', '--sekundy', '2');
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.deepEqual(p.ostrzezenia, []);
  assert.equal(p.dane.plikKamery, path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.mp4'));
  assert.ok(p.linie.some((l) => /^Plik kamery: .*zaczyna się 233 ms po głównym nagraniu/.test(l)), p.linie.join('\n'));
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 0);

  atrapa.stan.zapisKamery.nieRusza = true;
  atrapa.stan.czasNagrania = '2026-11-25 16-00-00';
  const w = await live(k, 'start', '--potwierdzam', '--nagrywaj');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.komunikat, 'TRANSMISJA TRWA.');
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.ok(w.ostrzezenia.some((o) => /Plik kamery nie ruszył/.test(o)), w.ostrzezenia.join('\n'));
  assert.equal((await live(k, 'stop')).ok, true);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('nagranie zakończone w trakcie transmisji: przesunięcie odłożone, filtr zostaje; po „live stop” pomiar dokończony i filtr zdjęty', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  assert.equal((await live(k, 'start', '--potwierdzam')).ok, true);
  assert.equal((await live(k, 'nagraj')).ok, true);

  const koniec = await live(k, 'nagraj-stop');
  assert.equal(koniec.ok, true, JSON.stringify(koniec));
  assert.deepEqual(koniec.ostrzezenia, []);
  assert.ok(koniec.linie.some((l) => /przesunięcie zmierzę po końcu transmisji/.test(l)), koniec.linie.join('\n'));
  assert.ok(koniec.linie.some((l) => /Transmisja trwa dalej/.test(l)));
  const plikOpisu = path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.json');
  assert.deepEqual([opisPary(plikOpisu).metoda, opisPary(plikOpisu).przesuniecieMs], ['odlozone', null]);
  assert.equal(k.programy.wywolania.some((x) => x.program === 'ffmpeg'), false, 'w trakcie transmisji bez dekodowania dźwięku');
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 1, 'transmisja trwa — filtra nie ruszamy');

  const stop = await live(k, 'stop');
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.deepEqual(stop.ostrzezenia, []);
  assert.ok(stop.linie.some((l) => /^Zaległa para: Plik kamery: .*zaczyna się 233 ms po głównym nagraniu/.test(l)), stop.linie.join('\n'));
  assert.deepEqual([opisPary(plikOpisu).metoda, opisPary(plikOpisu).przesuniecieMs], ['dzwiek', 233]);
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 0);
  assert.deepEqual(atrapa.naruszenia, []);
});

test('nagranie zatrzymane poza „live” (strażnik, przycisk w OBS): następne „nagraj-stop” zdejmuje filtr i dopasowuje zaległą parę', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.3; } });
  const k = kontekst(t, atrapa);
  await live(k, 'przygotuj');
  atrapa.stan.zapisKamery.nazwaPozniejS = 1;
  assert.equal((await live(k, 'nagraj')).ok, true);
  // strażnik kończy nagranie samym StopRecord — wtyczka zamyka swój plik razem z nim
  atrapa.stan.nagranie.aktywne = false;
  atrapa.stan.zapisKamery.wyjscie = null;
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 1, 'filtr został');

  const w = await live(k, 'nagraj-stop');
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.komunikat, 'Nagranie nie trwa.');
  assert.deepEqual(w.ostrzezenia, []);
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 0);
  assert.ok(w.linie.some((l) => /^Zaległa para: Plik kamery: .*12-00-00\.kamera\.mp4/.test(l)), w.linie.join('\n'));
  assert.ok(fs.existsSync(path.join(k.s.nagrania, '2026-11-25 12-00-00.kamera.json')));
  assert.deepEqual((await live(k, 'nagraj-stop')).linie, [], 'drugi raz nie ma już nic do zrobienia');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('sparuj bez OBS: zaległe pary z folderu nagrań, wskazane nagranie od nowa, błędy użycia', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  fs.mkdirSync(k.s.nagrania, { recursive: true });
  const w = (n) => path.join(k.s.nagrania, n);
  const dawno = new Date(Date.now() - 60_000);
  for (const n of ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4', '2026-12-11 11-00-00.mp4']) {
    fs.writeFileSync(w(n), 'x');
    fs.utimesSync(w(n), dawno, dawno);
  }
  const wynik = await live(k, 'sparuj');
  assert.equal(wynik.ok, true, JSON.stringify(wynik));
  assert.equal(wynik.komunikat, 'Dopasowane pary: 1.');
  assert.deepEqual(wynik.linie, ['2026-12-11 10-00-00.mp4 + 2026-12-11 10-00-00.kamera.mp4: przesunięcie 233 ms (pewność: wysoka).']);
  assert.deepEqual(wynik.dane.pary.map((p) => [p.metoda, p.przesuniecieMs]), [['dzwiek', 233]]);
  assert.equal((await live(k, 'sparuj')).komunikat, 'Nie ma zaległych par: każdy plik kamery ma już swój opis.');

  // wskazane nagranie: pomiar od nowa (np. po zmianie plików); nagranie bez pliku kamery — tylko ostrzeżenie
  k.programy.media['2026-12-11 10-00-00.kamera.mp4'] = { czasS: 9.5, poczatekS: 0.5 };
  const ponownie = await live(k, 'sparuj', w('2026-12-11 10-00-00.mp4'));
  assert.deepEqual(ponownie.dane.pary.map((p) => p.przesuniecieMs), [500]);
  const bezKamery = await live(k, 'sparuj', w('2026-12-11 11-00-00.mp4'));
  assert.equal(bezKamery.ok, true);
  assert.deepEqual(bezKamery.linie, ['2026-12-11 11-00-00.mp4: bez pliku kamery.']);
  assert.equal(bezKamery.ostrzezenia.length, 1);

  assert.equal((await live(k, 'sparuj', w('nie-ma.mp4'))).kod, 'BRAK_PLIKU');
  assert.equal((await live(k, 'sparuj', w('2026-12-11 10-00-00.kamera.mp4'))).kod, 'ZLE_ARGUMENTY');
  assert.equal((await live(k, 'sparuj', 'a', 'b')).kod, 'ZLE_ARGUMENTY');
});

test('ustawienia wyjść OBS: narzędzie pyta wyłącznie o wyjście wtyczki, i tylko w jednym miejscu kodu', () => {
  const folder = path.join(REPO, 'src');
  const trafienia = [];
  for (const f of fs.readdirSync(folder, { recursive: true }).filter((n) => n.endsWith('.js'))) {
    for (const [i, wiersz] of fs.readFileSync(path.join(folder, f), 'utf8').split('\n').entries()) {
      if (/'GetOutputSettings'/.test(wiersz)) trafienia.push(`${f}:${i + 1}: ${wiersz.trim()}`);
      if (/'CallVendorRequest'/.test(wiersz)) assert.fail(`${f}:${i + 1} woła polecenia wtyczki (zapisują w OBS tryb „nagrywaj zawsze”)`);
    }
  }
  assert.equal(trafienia.length, 1, trafienia.join('\n'));
  assert.match(trafienia[0], /^zapis-kamery\.js:\d+: .*\{ outputName: ZAPIS\.filtr \}/);
});

// ---------------------------------------------------------------------------------------------
// argumenty i pomoc

test('nieznane polecenie i nieznany argument: kod użycia ze wskazówką', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  const zle = await live(k, 'transmituj');
  assert.equal(zle.kod, 'NIEZNANE_POLECENIE');
  assert.match(zle.wskazowka, /start/);
  const arg = await live(k, 'stan', '--glosno');
  assert.equal(arg.kod, 'ZLE_ARGUMENTY');
  const pomoc = await live(k, 'obszar', '--pomoc');
  assert.equal(pomoc.ok, true);
  assert.match(pomoc.komunikat, /--z-localcam/);
});

test('żadne polecenie nie wysyła GetStreamServiceSettings (przegląd kodu źródłowego)', () => {
  const folder = path.join(REPO, 'src');
  const pliki = fs.readdirSync(folder, { recursive: true }).filter((f) => f.endsWith('.js'));
  for (const f of pliki) {
    const tekst = fs.readFileSync(path.join(folder, f), 'utf8');
    for (const [i, wiersz] of tekst.split('\n').entries()) {
      if (/zadanie(LubNull)?\(\s*'(Get|Set)StreamServiceSettings'/.test(wiersz)) assert.fail(`${f}:${i + 1} wysyła żądanie z kluczem transmisji`);
      if (/service\.json/.test(wiersz) && !/PLIKI_ZAKAZANE|\/\/|\*|wskazowka|komunikat|nie czyta/.test(wiersz)) assert.fail(`${f}:${i + 1} odwołuje się do service.json`);
    }
  }
});
