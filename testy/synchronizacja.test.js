// Testy pomiaru przesunięcia między nagraniem a plikiem kamery. ffprobe i ffmpeg są udawane (testy/pomoc/kontekst.js):
// oba pliki dostają ten sam szum ze wspólnej osi czasu, więc znana różnica początków musi wyjść co do próbki.
import test from 'node:test';
import assert from 'node:assert/strict';

import { POMIAR, dekodujPcm, korelacja, sonda, zmierzPrzesuniecie } from '../src/synchronizacja.js';
import { udawaneProgramy } from './pomoc/kontekst.js';

const GLOWNY = 'C:\\nagrania z OBS\\2026-12-11 10-00-00.mp4';
const KAMERA = 'C:\\nagrania z OBS\\2026-12-11 10-00-00.kamera.mp4';

/** Kontekst z udawanymi programami i opisem dwóch plików (nie muszą istnieć na dysku). */
function kontekst({ glowny = {}, kamera = {} } = {}) {
  const programy = udawaneProgramy();
  programy.media['2026-12-11 10-00-00.mp4'] = { czasS: 10, poczatekS: 0, ...glowny };
  programy.media['2026-12-11 10-00-00.kamera.mp4'] = { czasS: 9.767, poczatekS: 0.233, ...kamera };
  return { s: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }, programy, uruchomProgram: (p, a, o) => programy.uruchom(p, a, o) };
}

/** Szum o stałym ziarnie do testów samej korelacji. */
function szum(n, ziarno = 1) {
  const a = new Float32Array(n);
  let x = ziarno;
  for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; a[i] = x / 0x80000000 - 1; }
  return a;
}

// ---------------------------------------------------------------------------------------------
// korelacja

test('korelacja: znane przesunięcie co do próbki, także ujemne', () => {
  const b = szum(6000);
  const a = b.subarray(1234, 1234 + 2000);
  const w = korelacja(a, b, 0, 4000);
  assert.equal(w.lag, 1234);
  assert.ok(w.wspolczynnik > 0.999, String(w.wspolczynnik));
  assert.ok(w.drugi < 0.2, `drugi szczyt ${w.drugi}`);

  // a zaczyna się 300 próbek PRZED b: a[i] ↔ b[i − 300]
  const wspolne = szum(3000, 7);
  const ujemne = korelacja(wspolne, wspolne.subarray(300), -1000, 1000);
  assert.equal(ujemne.lag, -300);
  assert.ok(ujemne.wspolczynnik > 0.999);
});

test('korelacja: cisza cyfrowa albo pusty fragment → brak wyniku', () => {
  assert.equal(korelacja(new Float32Array(1000), szum(3000), 0, 2000), null);
  assert.equal(korelacja(szum(1000), new Float32Array(3000), 0, 2000), null);
  assert.equal(korelacja(new Float32Array(0), szum(100), 0, 10), null);
  assert.equal(korelacja(szum(100), szum(100), 5, 1), null, 'pusty zakres');
  // przesunięcie poza zakresem, w którym fragmenty mają dość wspólnych próbek
  assert.equal(korelacja(szum(1000), szum(1000, 3), 900, 950), null);
});

test('korelacja: sygnał powtarzalny ma drugi szczyt równy pierwszemu', () => {
  const okres = szum(50, 5);
  const b = Float32Array.from({ length: 4000 }, (_, i) => okres[i % 50]);
  const w = korelacja(b.subarray(100, 1100), b, 0, 2000);
  assert.ok(w.wspolczynnik > 0.999);
  assert.ok(w.wspolczynnik - w.drugi < POMIAR.progPrzewagi, 'bez przewagi nad drugim szczytem');
});

// ---------------------------------------------------------------------------------------------
// ffprobe i ffmpeg

test('sonda: długość, rozdzielczość, klatki, kodek, dźwięk; błąd programu i nieczytelny wynik bez wyjątku', async () => {
  const k = kontekst();
  const s = await sonda(k, KAMERA);
  assert.deepEqual(s, { ok: true, czasS: 9.767, wideo: { szer: 2560, wys: 1440, kls: 30, kodek: 'h264' }, dzwiek: { probkowanie: 48000, kanaly: 2, kodek: 'aac', startS: 0 } });

  const brak = await sonda(k, 'C:\\nie-ma\\plik.mp4');
  assert.equal(brak.ok, false);
  assert.match(brak.powod, /No such file/);

  k.uruchomProgram = async () => ({ kod: 0, stdout: Buffer.from('to nie jest JSON'), stderr: '' });
  assert.deepEqual(await sonda(k, KAMERA), { ok: false, powod: 'ffprobe zwrócił nieczytelny wynik' });
});

test('ścieżki ze spacjami idą jako osobne argumenty; dźwięk: pierwsza ścieżka, mono, podana częstotliwość', async () => {
  const k = kontekst();
  const d = await dekodujPcm(k, GLOWNY, { odS: 1.5, czasS: 2, hz: 1000 });
  assert.equal(d.ok, true);
  assert.equal(d.probki.length, 2000);
  const { program, argumenty } = k.programy.wywolania.at(-1);
  assert.equal(program, 'ffmpeg');
  assert.equal(argumenty[argumenty.indexOf('-i') + 1], GLOWNY, 'cała ścieżka jako jeden argument');
  assert.deepEqual(argumenty.slice(argumenty.indexOf('-ss'), argumenty.indexOf('-i')), ['-ss', '1.500000', '-t', '2.000000']);
  for (const para of [['-map', '0:a:0'], ['-ac', '1'], ['-ar', '1000'], ['-f', 's16le']]) {
    assert.equal(argumenty[argumenty.indexOf(para[0]) + 1], para[1]);
  }
  assert.ok(argumenty.includes('-vn') && argumenty.includes('-nostdin'));
  await sonda(k, GLOWNY);
  assert.equal(k.programy.wywolania.at(-1).argumenty.at(-1), GLOWNY);
});

// ---------------------------------------------------------------------------------------------
// zmierzPrzesuniecie

test('zmierzPrzesuniecie: plik kamery rusza 233 ms po głównym — wynik z dźwięku, pewność wysoka, dryf 0', async () => {
  const k = kontekst();
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.deepEqual(w, { metoda: 'dzwiek', przesuniecieMs: 233, pewnosc: 'wysoka', wspolczynnik: 1, dryfMs: 0, powod: null });
  // zgrubnie 1 kHz i dokładnie 16 kHz, na początku i przy końcu pliku
  const hz = k.programy.wywolania.filter((x) => x.program === 'ffmpeg').map((x) => x.argumenty[x.argumenty.indexOf('-ar') + 1]);
  assert.deepEqual(hz, ['1000', '1000', '16000', '16000', '1000', '1000', '16000', '16000']);
});

test('zmierzPrzesuniecie: kamera kończy przed głównym (różnica długości myli o 67 ms) — liczy się dźwięk', async () => {
  const k = kontekst({ kamera: { czasS: 9.7 } });
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.equal(w.metoda, 'dzwiek');
  assert.equal(w.przesuniecieMs, 233);
  assert.equal(w.dryfMs, 0);
});

test('zmierzPrzesuniecie: kamera ruszyła półtorej minuty po głównym — okno szukania z różnicy długości', async () => {
  const k = kontekst({ glowny: { czasS: 120 }, kamera: { czasS: 24.6, poczatekS: 95.4 } });
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.equal(w.metoda, 'dzwiek');
  assert.equal(w.przesuniecieMs, 95400);
  assert.equal(w.pewnosc, 'wysoka');
});

test('zmierzPrzesuniecie: kamera zaczyna PRZED głównym — przesunięcie ujemne', async () => {
  const k = kontekst({ glowny: { czasS: 10, poczatekS: 0.1 }, kamera: { czasS: 10.1, poczatekS: 0 } });
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.equal(w.metoda, 'dzwiek');
  assert.equal(w.przesuniecieMs, -100);
});

test('zmierzPrzesuniecie: krótkie nagranie — jeden pomiar, dryf nieznany; za krótkie — przybliżenie z długości', async () => {
  const k = kontekst({ glowny: { czasS: 5 }, kamera: { czasS: 4.8, poczatekS: 0.2 } });
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.equal(w.metoda, 'dzwiek');
  assert.equal(w.przesuniecieMs, 200);
  assert.equal(w.dryfMs, null);

  const kr = kontekst({ glowny: { czasS: 1.4 }, kamera: { czasS: 1.2, poczatekS: 0.2 } });
  const krotkie = await zmierzPrzesuniecie(kr, GLOWNY, KAMERA);
  assert.deepEqual([krotkie.metoda, krotkie.przesuniecieMs, krotkie.pewnosc], ['dlugosc', 200, 'niska']);
  assert.match(krotkie.powod, /za krótkie/);
  assert.equal(kr.programy.wywolania.some((x) => x.program === 'ffmpeg'), false);
});

test('zmierzPrzesuniecie: cisza cyfrowa i sygnał powtarzalny → przybliżenie z długości, pewność niska (także środek pliku sprawdzony)', async () => {
  const cisza = kontekst({ glowny: { cisza: true }, kamera: { cisza: true } });
  const w = await zmierzPrzesuniecie(cisza, GLOWNY, KAMERA);
  assert.deepEqual([w.metoda, w.przesuniecieMs, w.pewnosc, w.dryfMs], ['dlugosc', 233, 'niska', null]);
  assert.match(w.powod, /cisza albo powtarzalny sygnał/);
  const miejsca = new Set(cisza.programy.wywolania.filter((x) => x.program === 'ffmpeg' && x.argumenty.at(x.argumenty.indexOf('-i') + 1) === KAMERA).map((x) => x.argumenty[x.argumenty.indexOf('-ss') + 1]));
  assert.equal(miejsca.size, 3, 'początek, koniec i środek');

  const okresowy = kontekst({ glowny: { okresS: 0.05 }, kamera: { okresS: 0.05 } });
  const o = await zmierzPrzesuniecie(okresowy, GLOWNY, KAMERA);
  assert.deepEqual([o.metoda, o.pewnosc], ['dlugosc', 'niska']);
});

test('zmierzPrzesuniecie: plik bez dźwięku → przybliżenie z długości', async () => {
  const k = kontekst({ kamera: { dzwiek: false } });
  const w = await zmierzPrzesuniecie(k, GLOWNY, KAMERA);
  assert.deepEqual([w.metoda, w.przesuniecieMs], ['dlugosc', 233]);
  assert.match(w.powod, /nie ma dźwięku/);
});

test('zmierzPrzesuniecie: brak ffmpeg, limit czasu, wyjątek programu, brak programów w kontekście → „brak” z powodem, bez wyjątku', async () => {
  const brak = kontekst();
  brak.programy.brak = true;
  const w = await zmierzPrzesuniecie(brak, GLOWNY, KAMERA);
  assert.deepEqual([w.metoda, w.przesuniecieMs, w.pewnosc], ['brak', null, 'brak']);
  assert.match(w.powod, /nie znaleziono programu ffprobe/);

  // ffprobe działa, ffmpeg nie kończy w czasie
  const limit = kontekst();
  const zwykly = limit.uruchomProgram;
  limit.uruchomProgram = async (p, a, o) => (p === 'ffmpeg' ? { kod: null, stdout: Buffer.alloc(0), stderr: '', blad: 'program ffmpeg nie skończył w 60000 ms' } : zwykly(p, a, o));
  const l = await zmierzPrzesuniecie(limit, GLOWNY, KAMERA);
  assert.equal(l.metoda, 'brak');
  assert.match(l.powod, /nie skończył w 60000 ms/);

  const wyjatek = kontekst();
  wyjatek.uruchomProgram = async () => { throw new Error('spawn EPERM'); };
  const e = await zmierzPrzesuniecie(wyjatek, GLOWNY, KAMERA);
  assert.equal(e.metoda, 'brak');
  assert.match(e.powod, /spawn EPERM/);

  const bez = await zmierzPrzesuniecie({ s: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } }, GLOWNY, KAMERA);
  assert.equal(bez.metoda, 'brak');
});
