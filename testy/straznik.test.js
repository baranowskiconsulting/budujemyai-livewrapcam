// Testy strażnika: logika na atrapie OBS z własnym zegarem, a na końcu prawdziwy proces strażnika (krótki limit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { KlientObs } from '../src/obs.js';
import { Straznik, stanStraznika } from '../src/straznik.js';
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
