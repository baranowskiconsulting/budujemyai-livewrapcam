// Testy klienta obs-websocket na atrapie serwera (testy/pomoc/atrapa-obs.js). Bez prawdziwego OBS.
import test from 'node:test';
import assert from 'node:assert/strict';

import { KlientObs, BladObs, odpowiedzNaWyzwanie, rozpoznajObs, SUBSKRYPCJE, ZADANIA_ZAKAZANE, STATUS } from '../src/obs.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';

const HASLO = 'haslo-do-testow-123';
const bladObs = (kod) => (e) => e instanceof BladObs && e.kod === kod;

/** Uruchamia atrapę na czas testu. */
async function zAtrapa(t, opcje) {
  const atrapa = new AtrapaObs(opcje);
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

/** Adres, pod którym na pewno nikt nie słucha (port po zamkniętej atrapie). */
async function martwyAdres() {
  const a = new AtrapaObs();
  const adres = await a.start();
  await a.stop();
  return adres;
}

test('odpowiedź na wyzwanie zgadza się z wektorem policzonym niezależnie (openssl + base64)', () => {
  // sekret = base64(sha256('haslo-testowe' + 'sol123')) = 7g+bgGmI1Kf3MOJHPpGZm7VADviq39GyW/tyBcM2phY=
  // wynik  = base64(sha256(sekret + 'wyzwanie456'))
  assert.equal(odpowiedzNaWyzwanie('haslo-testowe', 'sol123', 'wyzwanie456'), 'PTK3Rf326U9IsHbNxWQOMcbd6hv++N+8qySxMxFh5H0=');
});

test('połączenie bez hasła: powitanie i wersje OBS', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  const wersje = await k.polacz();
  assert.equal(wersje.obsStudioVersion, '33.0.3');
  assert.equal(wersje.rpcVersion, 1);
  assert.equal(k.polaczony, true);
  await k.zamknij();
  assert.equal(k.polaczony, false);
});

test('połączenie z hasłem: dobre hasło wpuszcza, złe daje ZLE_HASLO, brak hasła daje BRAK_HASLA', async (t) => {
  const atrapa = await zAtrapa(t, { haslo: HASLO });
  const dobry = new KlientObs({ adres: atrapa.adres, haslo: HASLO });
  await dobry.polacz();
  assert.equal((await dobry.zadanie('GetVersion')).obsVersion, '33.0.3');
  await dobry.zamknij();

  const zly = new KlientObs({ adres: atrapa.adres, haslo: 'inne-haslo' });
  await assert.rejects(zly.polacz(), (e) => bladObs('ZLE_HASLO')(e) && /live instaluj/.test(e.wskazowka) && !e.message.includes('inne-haslo'));

  const bez = new KlientObs({ adres: atrapa.adres });
  await assert.rejects(bez.polacz(), bladObs('BRAK_HASLA'));
});

test('nikt nie słucha na porcie: BRAK_POLACZENIA', async () => {
  const k = new KlientObs({ adres: await martwyAdres(), limitPolaczeniaMs: 1500 });
  await assert.rejects(k.polacz(), bladObs('BRAK_POLACZENIA'));
  await assert.rejects(k.zadanie('GetVersion'), bladObs('BRAK_POLACZENIA'));
});

test('serwer przyjmuje połączenie, ale się nie wita: BRAK_POWITANIA', async (t) => {
  const atrapa = await zAtrapa(t, { tryb: 'milczy' });
  const k = new KlientObs({ adres: atrapa.adres, limitPolaczeniaMs: 300 });
  await assert.rejects(k.polacz(), bladObs('BRAK_POWITANIA'));
});

test('żądanie: dane w obie strony, pusty wynik jako pusty obiekt', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  await k.polacz();
  t.after(() => k.zamknij());
  assert.deepEqual(await k.zadanie('SetVideoSettings', { baseWidth: 2560, baseHeight: 1440 }), {});
  const wideo = await k.zadanie('GetVideoSettings');
  assert.equal(wideo.baseWidth, 2560);
  assert.equal(wideo.baseHeight, 1440);
  assert.deepEqual(atrapa.zadaniaTypu('SetVideoSettings')[0].dane, { baseWidth: 2560, baseHeight: 1440 });
});

test('odmowa OBS: ZADANIE_ODRZUCONE z kodem, komentarzem i polskim opisem; zadanieLubNull zamienia „nie znaleziono” na null', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  await k.polacz();
  t.after(() => k.zamknij());
  await assert.rejects(k.zadanie('StopStream'), (e) => bladObs('ZADANIE_ODRZUCONE')(e) && e.status === STATUS.OutputNotRunning
    && e.zadanie === 'StopStream' && /nie działa/.test(e.message) && /not running/.test(e.komentarz));
  await assert.rejects(k.zadanie('NieMaTakiegoZadania'), (e) => bladObs('ZADANIE_ODRZUCONE')(e) && e.status === STATUS.UnknownRequestType);
  assert.equal(await k.zadanieLubNull('GetSceneItemId', { sceneName: 'Scena', sourceName: 'Brak' }), null);
  await assert.rejects(k.zadanieLubNull('StopStream'), bladObs('ZADANIE_ODRZUCONE'));
});

test('OBS nie odpowiada na żądanie: BRAK_ODPOWIEDZI ze wskazówką o oknie OBS', async (t) => {
  const atrapa = await zAtrapa(t, { tryb: 'gluchy' });
  const k = new KlientObs({ adres: atrapa.adres, limitZadaniaMs: 200 });
  await k.polacz();
  t.after(() => k.zamknij());
  await assert.rejects(k.zadanie('GetVersion'), (e) => bladObs('BRAK_ODPOWIEDZI')(e) && /okno OBS/i.test(e.wskazowka));
});

test('żądanie GetStreamServiceSettings (klucz transmisji) jest zablokowane i nie trafia do OBS', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  await k.polacz();
  t.after(() => k.zamknij());
  assert.ok(ZADANIA_ZAKAZANE.has('GetStreamServiceSettings'));
  await assert.rejects(k.zadanie('GetStreamServiceSettings'), bladObs('ZADANIE_ZAKAZANE'));
  await assert.rejects(k.zadanie('SetStreamServiceSettings', { streamServiceType: 'rtmp_custom', streamServiceSettings: {} }), bladObs('ZADANIE_ZAKAZANE'));
  await assert.rejects(k.zadanieLubNull('GetStreamServiceSettings'), bladObs('ZADANIE_ZAKAZANE'));
  await k.zadanie('GetVersion');
  assert.deepEqual(atrapa.typyZadan, ['GetVersion']);
});

test('zdarzenia: nasłuch, wyłączenie nasłuchu i czekanie z limitem', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  await k.polacz();
  t.after(() => k.zamknij());
  const odebrane = [];
  const wylacz = k.na('StreamStateChanged', (d) => odebrane.push(d.outputState));
  const start = k.czekajNaZdarzenie('StreamStateChanged', (d) => d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED', 2000);
  await k.zadanie('StartStream');
  assert.equal((await start).outputActive, true);
  assert.deepEqual(odebrane, ['OBS_WEBSOCKET_OUTPUT_STARTING', 'OBS_WEBSOCKET_OUTPUT_STARTED']);
  wylacz();
  await k.zadanie('StopStream');
  assert.equal(odebrane.length, 2);
  assert.equal(await k.czekajNaZdarzenie('RecordStateChanged', () => true, 100), null);
});

test('zdarzenia o dużej częstości (mierniki głośności) przychodzą tylko po zamówieniu', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { s.poziomy.Mikrofon = 0.25; } });
  const bez = new KlientObs({ adres: atrapa.adres });
  await bez.polacz();
  t.after(() => bez.zamknij());
  await bez.zadanie('CreateInput', { sceneName: 'Scena', inputName: 'Mikrofon', inputKind: 'wasapi_input_capture' });
  assert.equal(await bez.czekajNaZdarzenie('InputVolumeMeters', () => true, 200), null);

  const z = new KlientObs({ adres: atrapa.adres, subskrypcje: SUBSKRYPCJE.InputVolumeMeters });
  await z.polacz();
  t.after(() => z.zamknij());
  const zdarzenie = await z.czekajNaZdarzenie('InputVolumeMeters', (d) => d.inputs.length > 0, 2000);
  assert.equal(zdarzenie.inputs[0].inputName, 'Mikrofon');
  assert.equal(zdarzenie.inputs[0].inputLevelsMul[0][1], 0.25);
});

test('zerwane połączenie: czekające żądanie dostaje POLACZENIE_ZERWANE, następne też jest odrzucane', async (t) => {
  const atrapa = await zAtrapa(t);
  atrapa.bezOdpowiedzi.add('GetStats');
  const k = new KlientObs({ adres: atrapa.adres, limitZadaniaMs: 5000 });
  await k.polacz();
  let zamkniecie = null;
  k.naZamkniecie((e) => { zamkniecie = e; });
  const wToku = k.zadanie('GetStats');
  await new Promise((r) => setTimeout(r, 50));
  atrapa.zerwijPolaczenia();
  await assert.rejects(wToku, bladObs('POLACZENIE_ZERWANE'));
  assert.equal(k.polaczony, false);
  assert.equal(zamkniecie?.kod, 'POLACZENIE_ZERWANE');
  await assert.rejects(k.zadanie('GetVersion'), bladObs('POLACZENIE_ZERWANE'));
});

test('klienta nie da się użyć drugi raz', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = new KlientObs({ adres: atrapa.adres });
  await k.polacz();
  await k.zamknij();
  await assert.rejects(k.polacz(), bladObs('NIE_POLACZONO'));
  await assert.rejects(k.zadanie('GetVersion'), bladObs('NIE_POLACZONO'));
});

// ---------------------------------------------------------------------------------------------
// rozpoznajObs: „OBS nie działa” kontra „proces działa, ale sterowanie milczy”

test('rozpoznanie: OBS odpowiada', async (t) => {
  const atrapa = await zAtrapa(t, { haslo: HASLO });
  const r = await rozpoznajObs({ adres: atrapa.adres, haslo: HASLO, czyProcesDziala: async () => true });
  assert.equal(r.stan, 'odpowiada');
  assert.equal(r.wersje.obsStudioVersion, '33.0.3');
  await r.klient.zamknij();
});

test('rozpoznanie: nikt nie słucha i nie ma procesu → „nie-dziala”', async () => {
  const r = await rozpoznajObs({ adres: await martwyAdres(), czyProcesDziala: async () => false, opcjeKlienta: { limitPolaczeniaMs: 1500 } });
  assert.equal(r.stan, 'nie-dziala');
  assert.equal(r.proces, false);
  assert.equal(r.klient, undefined);
});

test('rozpoznanie: nikt nie słucha, ale proces OBS działa → „milczy”', async () => {
  const r = await rozpoznajObs({ adres: await martwyAdres(), czyProcesDziala: async () => true, opcjeKlienta: { limitPolaczeniaMs: 1500 } });
  assert.equal(r.stan, 'milczy');
  assert.equal(r.proces, true);
});

test('rozpoznanie: połączenie jest, powitania brak → „milczy” przy procesie, „obcy-serwer” bez procesu', async (t) => {
  const atrapa = await zAtrapa(t, { tryb: 'milczy' });
  const zProcesem = await rozpoznajObs({ adres: atrapa.adres, czyProcesDziala: async () => true, opcjeKlienta: { limitPolaczeniaMs: 300 } });
  assert.equal(zProcesem.stan, 'milczy');
  const bezProcesu = await rozpoznajObs({ adres: atrapa.adres, czyProcesDziala: async () => false, opcjeKlienta: { limitPolaczeniaMs: 300 } });
  assert.equal(bezProcesu.stan, 'obcy-serwer');
});

test('rozpoznanie: złe hasło i brak hasła', async (t) => {
  const atrapa = await zAtrapa(t, { haslo: HASLO });
  const zle = await rozpoznajObs({ adres: atrapa.adres, haslo: 'nie-to', czyProcesDziala: async () => true });
  assert.equal(zle.stan, 'zle-haslo');
  const brak = await rozpoznajObs({ adres: atrapa.adres, czyProcesDziala: async () => true });
  assert.equal(brak.stan, 'brak-hasla');
});

test('rozpoznanie: gdy nie da się sprawdzić procesu, brak połączenia liczy się jako „nie-dziala”', async () => {
  const r = await rozpoznajObs({ adres: await martwyAdres(), czyProcesDziala: async () => { throw new Error('tasklist niedostępny'); }, opcjeKlienta: { limitPolaczeniaMs: 1500 } });
  assert.equal(r.stan, 'nie-dziala');
  assert.equal(r.proces, null);
});
