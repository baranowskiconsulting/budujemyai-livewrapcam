// Testy strażnika: logika na atrapie OBS z własnym zegarem, a na końcu prawdziwy proces strażnika (krótki limit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

import { KlientObs } from '../src/obs.js';
import {
  LIMIT_PLAKIETKI_MS, Straznik, argumentyProcesu, odmowaStraznika, procesStraznika, stanStraznika, uruchomStraznikaWTle,
} from '../src/straznik.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN = 60_000;

async function zAtrapa(t, przygotuj) {
  const atrapa = new AtrapaObs({ przygotuj });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

const nadaje = (s) => { s.transmisja.aktywna = true; s.transmisja.startMs = Date.now(); };
const nagrywa = (s) => { s.nagranie.aktywne = true; s.nagranie.startMs = Date.now(); s.nagranie.sciezka = 'C:\\nagranie.mkv'; };

/** Strażnik z ręcznym zegarem. */
function nowyStraznik(t, atrapa, o = {}) {
  const zegar = { t: 1_000_000 };
  const dziennik = [];
  const s = new Straznik({
    polacz: async () => {
      const k = new KlientObs({ adres: atrapa.adres, limitPolaczeniaMs: 800, subskrypcje: 0 });
      try { await k.polacz(); } catch (e) { await k.zamknij(); throw e; }
      return k;
    },
    teraz: () => zegar.t,
    czyProcesDziala: async () => o.proces ?? true,
    limitMs: o.limitMs ?? 240 * MIN,
    czasPulsu: o.czasPulsu,
    czasPlakietki: o.czasPlakietki,
    dziennik: (x) => dziennik.push(x),
  });
  t.after(() => s.zamknij());
  return { s, zegar, dziennik };
}

test('limit czasu: po 4 h zatrzymuje transmisję i nagranie, potem kończy pracę', async (t) => {
  const atrapa = await zAtrapa(t, (s) => { nadaje(s); nagrywa(s); });
  const { s, zegar } = nowyStraznik(t, atrapa);
  assert.deepEqual(await s.krok(), { koniec: false });
  zegar.t += 239 * MIN;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  zegar.t += 1 * MIN;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.deepEqual(s.zatrzymane.map((z) => z.co), ['transmisja', 'nagranie']);
  assert.deepEqual(await s.krok(), { koniec: true, powod: 'ZATRZYMANO' });
  assert.ok(!atrapa.typyZadan.includes('GetStreamServiceSettings'));
});

test('sygnał życia: po 30 s bez pulsu zatrzymuje transmisję, nagranie trwa dalej', async (t) => {
  const atrapa = await zAtrapa(t, (s) => { nadaje(s); nagrywa(s); });
  let puls = null;
  const { s, zegar } = nowyStraznik(t, atrapa, { czasPulsu: () => puls });
  puls = zegar.t;
  await s.krok();
  zegar.t += 20_000;
  puls = zegar.t; // plakietka żyje
  await s.krok();
  zegar.t += 29_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  zegar.t += 1_000; // 30 s od ostatniego pulsu
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.match(s.zatrzymane[0].powod, /brak sygnału życia od 30 s/);
  assert.deepEqual(await s.krok(), { koniec: false }, 'nagranie trwa — strażnik pilnuje dalej');
});

test('brak pliku pulsu od początku liczy się od startu strażnika', async (t) => {
  const atrapa = await zAtrapa(t, nadaje);
  const { s, zegar } = nowyStraznik(t, atrapa, { czasPulsu: () => null });
  await s.krok();
  zegar.t += 30_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
});

test('120 s bez połączenia z serwerem transmisji: stop transmisji; krótsza przerwa jest wybaczana', async (t) => {
  const atrapa = await zAtrapa(t, (s) => { nadaje(s); nagrywa(s); });
  const { s, zegar } = nowyStraznik(t, atrapa);
  atrapa.stan.transmisja.laczyPonownie = true;
  await s.krok();
  zegar.t += 100_000;
  await s.krok();
  atrapa.stan.transmisja.laczyPonownie = false; // połączenie wróciło
  zegar.t += 5_000;
  await s.krok();
  atrapa.stan.transmisja.laczyPonownie = true;
  zegar.t += 5_000;
  await s.krok();
  zegar.t += 119_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, true, 'licznik ruszył od nowa po powrocie połączenia');
  zegar.t += 1_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.match(s.zatrzymane[0].powod, /brak połączenia z serwerem transmisji od 120 s/);
});

test('nic nie ruszyło przez minutę: strażnik kończy pracę bez zatrzymywania', async (t) => {
  const atrapa = await zAtrapa(t);
  const { s, zegar } = nowyStraznik(t, atrapa);
  assert.deepEqual(await s.krok(), { koniec: false });
  zegar.t += 60_000;
  assert.deepEqual(await s.krok(), { koniec: true, powod: 'NIC_NIE_RUSZYLO' });
  assert.ok(!atrapa.typyZadan.includes('StopStream'));
});

test('transmisję zakończył ktoś inny: strażnik kończy pracę', async (t) => {
  const atrapa = await zAtrapa(t, nadaje);
  const { s } = nowyStraznik(t, atrapa);
  await s.krok();
  atrapa.stan.transmisja.aktywna = false;
  assert.deepEqual(await s.krok(), { koniec: true, powod: 'NIC_NIE_TRWA' });
});

test('OBS zamknięty: koniec pracy; sterowanie milczy przy żywym procesie: alarm po 120 s, bez zabijania', async (t) => {
  const atrapa = await zAtrapa(t, nadaje);
  const adres = atrapa.adres;
  await atrapa.stop();
  const zamkniety = nowyStraznik(t, { adres }, { proces: false });
  assert.deepEqual(await zamkniety.s.krok(), { koniec: true, powod: 'OBS_ZAMKNIETY' });

  const milczy = nowyStraznik(t, { adres }, { proces: true });
  await milczy.s.krok();
  milczy.zegar.t += 119_000;
  await milczy.s.krok();
  assert.equal(milczy.dziennik.length, 0);
  milczy.zegar.t += 1_000;
  assert.deepEqual(await milczy.s.krok(), { koniec: false });
  assert.match(milczy.dziennik.join('\n'), /ALARM: od 120 s nie mogę połączyć się ze sterowaniem OBS/);
});

test('zerwane połączenie w trakcie: strażnik łączy się ponownie i dalej pilnuje limitu', async (t) => {
  const atrapa = await zAtrapa(t, nadaje);
  const { s, zegar } = nowyStraznik(t, atrapa, { limitMs: 10 * MIN });
  await s.krok();
  atrapa.zerwijPolaczenia();
  await new Promise((r) => setTimeout(r, 50));
  zegar.t += 10 * MIN;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.ok(atrapa.liczbaPolaczen >= 2);
});

test('proces strażnika: z krótkim limitem zatrzymuje nagranie, zapisuje stan i dziennik, sam się kończy', async (t) => {
  const atrapa = await zAtrapa(t, nagrywa);
  const k = kontekstTestowy(t);
  const env = { ...process.env, LIVE_ADRES: atrapa.adres, LIVE_RUNTIME: k.s.runtime, LIVE_OBS: k.s.obs };
  // limit 0,01 min = 0,6 s, obrót co 100 ms
  const proces = spawn(process.execPath, [path.join(REPO, 'src', 'straznik.js'), '--limit-min', '0.01', '--okres-ms', '100'], { env, stdio: 'ignore' });
  const kod = await new Promise((resolve, reject) => {
    const zegar = setTimeout(() => { proces.kill(); reject(new Error('strażnik nie skończył w 15 s')); }, 15000);
    proces.on('exit', (c) => { clearTimeout(zegar); resolve(c); });
  });
  assert.equal(kod, 0);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  const stan = JSON.parse(fs.readFileSync(k.s.straznik, 'utf8'));
  assert.equal(stan.stan, 'zakonczony');
  assert.equal(stan.powod, 'ZATRZYMANO');
  assert.deepEqual(stan.zatrzymane.map((z) => z.co), ['nagranie']);
  assert.match(fs.readFileSync(k.s.dziennikStraznika, 'utf8'), /ZATRZYMANO nagranie: limit czasu/);
  assert.equal(stanStraznika(k.s).czuwa, false);
});

test('stanStraznika: „czuwa” tylko przy świeżym znaku życia i żywym procesie', (t) => {
  const k = kontekstTestowy(t);
  fs.mkdirSync(k.s.runtime, { recursive: true });
  const teraz = Date.parse('2026-11-25T12:00:00Z');
  const zapisz = (o) => fs.writeFileSync(k.s.straznik, JSON.stringify({ stan: 'czuwa', pid: process.pid, start: '12:00', limitDo: '16:00', ...o }));
  zapisz({ tetnoIso: '2026-11-25T11:59:50Z' });
  assert.equal(stanStraznika(k.s, teraz).czuwa, true);
  zapisz({ tetnoIso: '2026-11-25T11:58:00Z' });
  assert.equal(stanStraznika(k.s, teraz).czuwa, false, 'stary znak życia');
  zapisz({ tetnoIso: '2026-11-25T11:59:50Z', pid: 2147483646 });
  assert.equal(stanStraznika(k.s, teraz).czuwa, false, 'proces nie żyje');
  zapisz({ tetnoIso: '2026-11-25T11:59:50Z', stan: 'zakonczony' });
  assert.equal(stanStraznika(k.s, teraz).czuwa, false);
});

// ---------------------------------------------------------------------------------------------
// plakietka aplikacji na pulpicie (etap 2)

test('plakietka: po 20 s bez znaku życia zatrzymuje transmisję I nagranie; odświeżana — nic nie rusza', async (t) => {
  const atrapa = await zAtrapa(t, (s) => { nadaje(s); nagrywa(s); });
  let plakietka = null;
  const { s, zegar, dziennik } = nowyStraznik(t, atrapa, { czasPlakietki: () => plakietka });
  assert.equal(LIMIT_PLAKIETKI_MS, 20_000);
  plakietka = zegar.t;
  await s.krok();
  for (let i = 0; i < 10; i++) { zegar.t += 2_000; plakietka = zegar.t; await s.krok(); } // aplikacja odświeża co 2 s
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  zegar.t += 19_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, true, '19 s bez znaku życia to jeszcze nie koniec');
  zegar.t += 1_000;
  await s.krok();
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.deepEqual(s.zatrzymane.map((z) => z.co), ['transmisja', 'nagranie']);
  assert.match(s.zatrzymane[0].powod, /brak znaku życia plakietki od 20 s/);
  assert.match(dziennik.join('\n'), /ZATRZYMANO nagranie: brak znaku życia plakietki/);
  assert.deepEqual(await s.krok(), { koniec: true, powod: 'ZATRZYMANO' });
});

test('plakietka: samo nagranie lokalne też jest zatrzymywane; brak pliku liczy się od startu strażnika', async (t) => {
  const atrapa = await zAtrapa(t, nagrywa);
  const { s, zegar } = nowyStraznik(t, atrapa, { czasPlakietki: () => null });
  await s.krok();
  zegar.t += 19_999;
  await s.krok();
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  zegar.t += 1;
  await s.krok();
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.ok(!atrapa.typyZadan.includes('StopStream'), 'transmisja nie trwała — bez StopStream');
});

test('strażnik bez plakietki (wiersz poleceń): nagranie trwa mimo braku jakiegokolwiek znaku życia', async (t) => {
  const atrapa = await zAtrapa(t, nagrywa);
  const { s, zegar } = nowyStraznik(t, atrapa);
  await s.krok();
  zegar.t += 60 * MIN;
  await s.krok();
  assert.equal(atrapa.stan.nagranie.aktywne, true);
  assert.deepEqual(s.zatrzymane, []);
});

test('argumenty procesu: --plakietka-plik i --plakietka-limit-s; bez nich plakietka wyłączona', () => {
  const o = argumentyProcesu(['--plakietka-plik', 'C:\\x\\plakietka.puls', '--plakietka-limit-s', '5']);
  assert.equal(o.plakietkaPlik, 'C:\\x\\plakietka.puls');
  assert.equal(o.plakietkaLimitS, 5);
  const bez = argumentyProcesu(['--limit-min', '10']);
  assert.equal(bez.plakietkaPlik, null);
  assert.equal(bez.plakietkaLimitS, 20);
  assert.throws(() => argumentyProcesu(['--plakietka-plik']), /wymaga ścieżki/);
  assert.throws(() => argumentyProcesu(['--plakietka-limit-s', '0']), /liczbą dodatnią/);
});

test('procesStraznika: plakietka w argumentach; w Electronie ELECTRON_RUN_AS_NODE=1, w Node bez tej zmiennej', (t) => {
  const k = kontekstTestowy(t);
  const zAplikacji = procesStraznika(k.s, { limitMin: 120, plakietkaPlik: k.s.plakietka, plakietkaLimitS: 20 },
    { execPath: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe', electron: '45.3.2', env: { PATH: 'x' } });
  assert.equal(zAplikacji.plik, 'C:\\repo\\node_modules\\electron\\dist\\electron.exe');
  assert.match(zAplikacji.argumenty[0], /straznik\.js$/);
  assert.deepEqual(zAplikacji.argumenty.slice(1), ['--limit-min', '120', '--plakietka-plik', k.s.plakietka, '--plakietka-limit-s', '20']);
  assert.equal(zAplikacji.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(zAplikacji.env.LIVE_RUNTIME, k.s.runtime);
  const zWierszaPolecen = procesStraznika(k.s, { limitMin: 240 }, { execPath: 'node.exe', electron: undefined, env: {} });
  assert.deepEqual(zWierszaPolecen.argumenty.slice(1), ['--limit-min', '240']);
  assert.equal(zWierszaPolecen.env.ELECTRON_RUN_AS_NODE, undefined);
});

test('proces strażnika z plakietką: nieodświeżany plik zatrzymuje nagranie po limicie, stan mówi „plakietka: true”', async (t) => {
  const atrapa = await zAtrapa(t, nagrywa);
  const k = kontekstTestowy(t);
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.plakietka, 'start');
  const env = { ...process.env, LIVE_ADRES: atrapa.adres, LIVE_RUNTIME: k.s.runtime, LIVE_OBS: k.s.obs };
  const proces = spawn(process.execPath, [path.join(REPO, 'src', 'straznik.js'), '--limit-min', '60', '--okres-ms', '100',
    '--plakietka-plik', k.s.plakietka, '--plakietka-limit-s', '1'], { env, stdio: 'ignore' });
  let stanWTrakcie = null;
  const kod = await new Promise((resolve, reject) => {
    const zegar = setTimeout(() => { proces.kill(); reject(new Error('strażnik nie skończył w 15 s')); }, 15000);
    const podglad = setInterval(() => { stanWTrakcie ??= (() => { try { return JSON.parse(fs.readFileSync(k.s.straznik, 'utf8')); } catch { return null; } })(); }, 50);
    proces.on('exit', (c) => { clearTimeout(zegar); clearInterval(podglad); resolve(c); });
  });
  assert.equal(kod, 0);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.equal(stanWTrakcie?.plakietka, true);
  const stan = JSON.parse(fs.readFileSync(k.s.straznik, 'utf8'));
  assert.equal(stan.powod, 'ZATRZYMANO');
  assert.match(stan.zatrzymane[0].powod, /brak znaku życia plakietki/);
  assert.match(fs.readFileSync(k.s.dziennikStraznika, 'utf8'), /plakietka z pliku .*limit 1 s/);
});

// ---------------------------------------------------------------------------------------------
// uruchomStraznikaWTle: start potwierdzony stanem „czuwa” z właściwym PID

/** Proces-atrapa dla podmienionego spawn. */
function procesAtrapa(pid = 2147483000) {
  const p = new EventEmitter();
  p.pid = pid;
  p.unref = () => {};
  return p;
}

/** Czeka, aż plik stanu strażnika pokaże `stan`. */
async function czekajNaStan(plik, stan, ms = 15000) {
  const koniec = Date.now() + ms;
  for (;;) {
    try { const s = JSON.parse(fs.readFileSync(plik, 'utf8')); if (s.stan === stan) return s; } catch { /* jeszcze nie ma */ }
    if (Date.now() > koniec) throw new Error(`stan „${stan}” nie pojawił się w ${ms} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('uruchomStraznikaWTle: prawdziwy proces — wynik dopiero po „czuwa” z jego PID i z plakietką', async (t) => {
  const atrapa = await zAtrapa(t);
  const k = kontekstTestowy(t, { adres: atrapa.adres });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  const w = await uruchomStraznikaWTle(k.s, { limitMin: 60, plakietkaPlik: k.s.plakietka, plakietkaLimitS: 20 });
  t.after(() => { try { process.kill(w.pid); } catch { /* już się skończył */ } });
  assert.equal(w.czuwa, true, JSON.stringify(w));
  assert.equal(w.uruchomiony, true);
  const stan = stanStraznika(k.s);
  assert.equal(stan.czuwa, true);
  assert.equal(stan.pid, w.pid);
  assert.equal(stan.plakietka, true);
  assert.match(w.opis, /po 20 s bez znaku życia plakietki/);
  const drugi = await uruchomStraznikaWTle(k.s, { limitMin: 60, plakietkaPlik: k.s.plakietka });
  assert.deepEqual([drugi.czuwa, drugi.uruchomiony, drugi.pid], [true, false, w.pid], 'czuwający strażnik z plakietką wystarcza');
});

test('uruchomStraznikaWTle: błąd uruchomienia, koniec procesu, brak zgłoszenia — STRAZNIK_NIE_RUSZYL', async (t) => {
  const k = kontekstTestowy(t);
  const zBledem = await uruchomStraznikaWTle(k.s, {}, {
    spawn: () => { const p = procesAtrapa(); setImmediate(() => p.emit('error', new Error('spawn electron.exe ENOENT'))); return p; },
    limitMs: 2000, krokMs: 10,
  });
  assert.equal(zBledem.czuwa, false);
  assert.equal(zBledem.kod, 'STRAZNIK_NIE_RUSZYL');
  assert.match(zBledem.opis, /błąd uruchomienia: spawn electron\.exe ENOENT/);
  const wyjatek = await uruchomStraznikaWTle(k.s, {}, { spawn: () => { throw new Error('EPERM'); }, limitMs: 200, krokMs: 10 });
  assert.equal(wyjatek.kod, 'STRAZNIK_NIE_RUSZYL');
  const zakonczony = await uruchomStraznikaWTle(k.s, {}, {
    spawn: () => { const p = procesAtrapa(); setImmediate(() => p.emit('exit', 1)); return p; }, limitMs: 2000, krokMs: 10,
  });
  assert.match(zakonczony.opis, /zakończył się z kodem 1/);
  const milczy = await uruchomStraznikaWTle(k.s, {}, { spawn: () => procesAtrapa(), limitMs: 200, krokMs: 10 });
  assert.match(milczy.opis, /nie zgłosił się/);
  const o = odmowaStraznika(milczy);
  assert.equal(o.ok, false);
  assert.equal(o.kod, 'STRAZNIK_NIE_RUSZYL');
  assert.match(o.wskazowka, /straznik\.log/);
});

test('uruchomStraznikaWTle: czuwa strażnik z wiersza poleceń bez plakietki — aplikacja dostaje STRAZNIK_BEZ_PLAKIETKI', async (t) => {
  const k = kontekstTestowy(t);
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.straznik, JSON.stringify({ stan: 'czuwa', pid: process.pid, start: '12:00', limitDo: '16:00', plakietka: false, tetnoIso: new Date().toISOString() }));
  let uruchomiono = 0;
  const spawn = () => { uruchomiono++; return procesAtrapa(); };
  const zAplikacji = await uruchomStraznikaWTle(k.s, { plakietkaPlik: k.s.plakietka }, { spawn });
  assert.equal(zAplikacji.czuwa, false);
  assert.equal(zAplikacji.kod, 'STRAZNIK_BEZ_PLAKIETKI');
  assert.match(zAplikacji.opis, /nie pilnuje plakietki aplikacji — nie zaczynam z aplikacji/);
  const zWierszaPolecen = await uruchomStraznikaWTle(k.s, {}, { spawn });
  assert.equal(zWierszaPolecen.czuwa, true, 'wiersz poleceń dalej korzysta z czuwającego strażnika');
  assert.equal(uruchomiono, 0);
});

const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe');
test('strażnik na prawdziwym electron.exe z ELECTRON_RUN_AS_NODE=1 (bez okien): czuwa, zatrzymuje nagranie atrapy po limicie, kończy się',
  { skip: !fs.existsSync(ELECTRON) && 'brak node_modules\\electron\\dist\\electron.exe' }, async (t) => {
    const atrapa = await zAtrapa(t, nagrywa);
    const k = kontekstTestowy(t, { adres: atrapa.adres });
    fs.mkdirSync(k.s.runtime, { recursive: true });
    fs.writeFileSync(k.s.haslo, '');
    fs.writeFileSync(k.s.plakietka, 'start');
    const w = await uruchomStraznikaWTle(k.s, { limitMin: 0.01, plakietkaPlik: k.s.plakietka, plakietkaLimitS: 20 },
      { srodowisko: { execPath: ELECTRON, electron: '45.3.2' } });
    t.after(() => { try { process.kill(w.pid); } catch { /* już się skończył */ } });
    assert.equal(w.czuwa, true, JSON.stringify(w));
    assert.equal(stanStraznika(k.s).plakietka, true);
    const koniec = await czekajNaStan(k.s.straznik, 'zakonczony');
    assert.equal(koniec.pid, w.pid);
    assert.equal(koniec.powod, 'ZATRZYMANO');
    assert.deepEqual(koniec.zatrzymane.map((z) => z.co), ['nagranie']);
    assert.equal(atrapa.stan.nagranie.aktywne, false);
  });
