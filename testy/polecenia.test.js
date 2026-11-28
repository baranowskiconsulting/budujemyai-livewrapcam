// Testy poleceń `live` na atrapie OBS. Bez prawdziwego OBS, bez ekranu, kamery i mikrofonu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { uruchom } from '../src/live.js';
import { NAZWY } from '../src/scena.js';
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
  assert.deepEqual(st.elementy.get(NAZWY.scena).map((e) => e.sourceName), [NAZWY.tlo, NAZWY.ekran, NAZWY.kamera, NAZWY.mikrofon]);
  assert.equal(st.wejscia.get(NAZWY.tlo).inputKind, 'color_source_v3');
  assert.equal(st.wejscia.get(NAZWY.ekran).inputSettings.method, 2);
  assert.equal(st.wejscia.get(NAZWY.ekran).inputSettings.monitor_id, '\\\\?\\DISPLAY#GSM5B09#atrapa');
  assert.equal(st.wejscia.get(NAZWY.kamera).inputSettings.video_device_id, 'Camera (NVIDIA Broadcast):atrapa-broadcast');
  assert.equal(st.wejscia.get(NAZWY.mikrofon).inputSettings.device_id, '{0.0.1.00000000}.{atrapa-brio}', 'BRIO, nie „Mikrofon (NVIDIA Broadcast)”');

  // cały monitor 2560×1080: ekran od (0, 0) bez przycięcia, kamera na cały pas 360 px (526×296)
  const ekran = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([ekran.positionX, ekran.positionY, ekran.cropLeft, ekran.cropTop, ekran.cropRight, ekran.cropBottom], [0, 0, 0, 0, 0, 0]);
  const kamera = element(atrapa, NAZWY.kamera).sceneItemTransform;
  assert.deepEqual([kamera.positionX, kamera.positionY, kamera.boundsWidth, kamera.boundsHeight, kamera.boundsType], [2002, 1112, 526, 296, 'OBS_BOUNDS_SCALE_INNER']);
  assert.deepEqual(st.wejscia.get(NAZWY.kamera).filtry.get(NAZWY.filtrSkali), { filterKind: 'scale_filter', filterSettings: { resolution: '526x296', sampling: 'lanczos' } });
  assert.ok([NAZWY.tlo, NAZWY.ekran, NAZWY.kamera].every((n) => element(atrapa, n).sceneItemLocked));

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
  const kam = element(atrapa, NAZWY.kamera).sceneItemTransform;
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
  const kam = element(atrapa, NAZWY.kamera).sceneItemTransform;
  // S: 1000/5 = 200 → 356×200; x = (2560 − 356)/2 = 1102; y = 1000 + (440 − 200)/2 = 1120
  assert.deepEqual([kam.positionX, kam.positionY, kam.boundsWidth, kam.boundsHeight], [1102, 1120, 356, 200]);
  assert.deepEqual(atrapa.stan.wejscia.get(NAZWY.kamera).filtry.get(NAZWY.filtrSkali).filterSettings.resolution, '356x200');
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.positionY, e.cropTop], [4, 0, 32]);
  const zapis = JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8'));
  assert.deepEqual(zapis.kamera, { rozmiar: 'S', pozycja: 'srodek' });
  assert.deepEqual(zapis.obszar, { x: 0, y: 32, w: 2552, h: 1000 });

  await live(k, 'obszar', '--bez-kamery');
  assert.equal(element(atrapa, NAZWY.kamera).sceneItemEnabled, false);
  await live(k, 'obszar', '--z-kamera');
  assert.equal(element(atrapa, NAZWY.kamera).sceneItemEnabled, true);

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
  const atrapa = await zAtrapa(t);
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
