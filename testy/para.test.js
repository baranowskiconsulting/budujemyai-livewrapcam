// Testy pary plików po nagraniu: nazwa pliku kamery jak główne nagranie, opis `.kamera.json`, zaległe pary.
// Prawdziwe pliki w folderze tymczasowym, ffprobe i ffmpeg udawane.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { FORMAT_OPISU, ZNAK_PRZESUNIECIA, czyPlikKamery, sciezkiPary, sparuj, sparujPonownie, sparujZalegle, znacznikCzasu, znajdzPlikKamery } from '../src/para.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

/** Kontekst i folder nagrań z podanymi plikami. */
function folderNagran(t, nazwy = []) {
  const k = kontekstTestowy(t);
  const folder = path.join(k.baza, 'nagrania');
  fs.mkdirSync(folder);
  for (const n of nazwy) fs.writeFileSync(path.join(folder, n), `plik ${n}`);
  return { k, folder, w: (n) => path.join(folder, n) };
}

const opis = (plik) => JSON.parse(fs.readFileSync(plik, 'utf8'));
const lista = (folder) => fs.readdirSync(folder).sort();

test('znacznikCzasu i czyPlikKamery: nazwy z OBS i z wtyczki', () => {
  assert.equal(znacznikCzasu('2026-12-11 10-00-00.mp4'), new Date(2026, 11, 11, 10, 0, 0).getTime());
  assert.equal(znacznikCzasu('C:\\x\\2026-12-11 10-00-01.kamera.mp4') - znacznikCzasu('2026-12-11 10-00-00.mkv'), 1000);
  assert.equal(znacznikCzasu('strona przykład.mp4'), null);
  assert.equal(czyPlikKamery('2026-12-11 10-00-00.kamera.mp4'), true);
  assert.equal(czyPlikKamery('2026-12-11 10-00-00.kamera-2.mp4'), true);
  assert.equal(czyPlikKamery('2026-12-11 10-00-00.mp4'), false);
  assert.equal(czyPlikKamery('2026-12-11 10-00-00.kamera.json'), false);
  assert.deepEqual(sciezkiPary('C:\\n\\2026-12-11 10-00-00.mkv'), {
    folder: 'C:\\n', baza: '2026-12-11 10-00-00', kamera: 'C:\\n\\2026-12-11 10-00-00.kamera.mp4', opis: 'C:\\n\\2026-12-11 10-00-00.kamera.json',
  });
});

test('sparuj: zmienia nazwę, gdy sekundy się różnią; opis pary z przesunięciem, znakiem i danymi obu plików', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4']);
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'), { plikZObs: `${folder}/2026-12-11 10-00-01.kamera.mp4` });
  assert.deepEqual(p.ostrzezenia, []);
  assert.equal(p.plikKamery, w('2026-12-11 10-00-00.kamera.mp4'));
  assert.equal(p.opis, w('2026-12-11 10-00-00.kamera.json'));
  assert.deepEqual([p.metoda, p.przesuniecieMs, p.pewnosc], ['dzwiek', 233, 'wysoka']);
  assert.deepEqual(lista(folder), ['2026-12-11 10-00-00.kamera.json', '2026-12-11 10-00-00.kamera.mp4', '2026-12-11 10-00-00.mp4']);
  assert.equal(fs.readFileSync(p.plikKamery, 'utf8'), 'plik 2026-12-11 10-00-01.kamera.mp4', 'ten sam plik pod nową nazwą');

  const o = opis(p.opis);
  assert.equal(o.format, FORMAT_OPISU);
  assert.equal(o.znak, ZNAK_PRZESUNIECIA);
  assert.match(o.utworzono, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(o.glowny, { plik: '2026-12-11 10-00-00.mp4', czasS: 10, szer: 1920, wys: 1080, kls: 30 });
  assert.deepEqual(o.kamera, { plik: '2026-12-11 10-00-00.kamera.mp4', nazwaZObs: '2026-12-11 10-00-01.kamera.mp4', czasS: 9.767, szer: 2560, wys: 1440, kls: 30, kodek: 'h264' });
  assert.deepEqual([o.przesuniecieMs, o.metoda, o.pewnosc, o.wspolczynnik, o.dryfMs, o.ostrzezenia], [233, 'dzwiek', 'wysoka', 1, 0, []]);
});

test('sparuj: nazwa już pasuje — pliku nie rusza; bez ścieżki z OBS znajduje plik po nazwie', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mkv', '2026-12-11 10-00-00.kamera.mp4']);
  const zmiany = t.mock.method(fs, 'renameSync');
  const p = await sparuj(k, w('2026-12-11 10-00-00.mkv'));
  assert.equal(p.plikKamery, w('2026-12-11 10-00-00.kamera.mp4'));
  // jedyna zmiana nazwy to zapis opisu (plik tymczasowy → .json)
  assert.deepEqual(zmiany.mock.calls.map((c) => path.extname(c.arguments[1])), ['.json']);
  assert.equal(opis(p.opis).glowny.plik, '2026-12-11 10-00-00.mkv');
  assert.equal(lista(folder).length, 3);
});

test('sparuj: brak pliku kamery to tylko ostrzeżenie, bez opisu', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 09-00-00.kamera.mp4', '2026-12-11 10-00-06.kamera.mp4']);
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'), { plikZObs: w('nie-ma-takiego.kamera.mp4') });
  assert.equal(p.plikKamery, null);
  assert.equal(p.opis, null);
  assert.equal(p.metoda, 'brak');
  assert.equal(p.ostrzezenia.length, 1);
  assert.match(p.ostrzezenia[0], /Nie ma pliku kamery do nagrania 2026-12-11 10-00-00\.mp4/);
  assert.equal(lista(folder).length, 3, 'cudze pliki kamery (godzinę wcześniej, 6 s później) nietknięte');
});

test('dwa nagrania w odstępie 3 s nie mylą się: każde dostaje swój plik kamery', async (t) => {
  const { k, folder, w } = folderNagran(t, [
    '2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4',
    '2026-12-11 10-00-03.mp4', '2026-12-11 10-00-03.kamera.mp4',
  ]);
  assert.equal(znajdzPlikKamery(w('2026-12-11 10-00-00.mp4')), w('2026-12-11 10-00-01.kamera.mp4'));
  assert.equal(znajdzPlikKamery(w('2026-12-11 10-00-03.mp4')), w('2026-12-11 10-00-03.kamera.mp4'));

  const pary = await sparujZalegle(k, folder, { minWiekMs: 0 });
  assert.equal(pary.length, 2);
  assert.deepEqual(pary.flatMap((p) => p.ostrzezenia), []);
  assert.equal(opis(w('2026-12-11 10-00-00.kamera.json')).kamera.nazwaZObs, '2026-12-11 10-00-01.kamera.mp4');
  assert.equal(opis(w('2026-12-11 10-00-03.kamera.json')).kamera.nazwaZObs, '2026-12-11 10-00-03.kamera.mp4');
  assert.deepEqual(lista(folder).filter((n) => n.endsWith('.mp4')), [
    '2026-12-11 10-00-00.kamera.mp4', '2026-12-11 10-00-00.mp4', '2026-12-11 10-00-03.kamera.mp4', '2026-12-11 10-00-03.mp4',
  ]);
  assert.deepEqual(await sparujZalegle(k, folder, { minWiekMs: 0 }), [], 'drugi raz nie ma nic do zrobienia');
});

test('plik zajęty przez wtyczkę: ponawia zmianę nazwy; gdy się nie da — plik zostaje pod swoją nazwą, opis i ostrzeżenie', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4']);
  const prawdziwa = fs.renameSync;
  let odmowy = 2;
  const zmiana = t.mock.method(fs, 'renameSync', (z, c) => {
    if (c.endsWith('.kamera.mp4') && odmowy-- > 0) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    return prawdziwa(z, c);
  });
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'));
  assert.equal(p.plikKamery, w('2026-12-11 10-00-00.kamera.mp4'));
  assert.deepEqual(p.ostrzezenia, []);
  assert.equal(zmiana.mock.calls.filter((c) => c.arguments[1].endsWith('.kamera.mp4')).length, 3, 'dwie odmowy i udana próba');

  // drugie nagranie: plik zajęty przez cały czas
  fs.writeFileSync(w('2026-12-11 11-00-00.mp4'), 'x');
  fs.writeFileSync(w('2026-12-11 11-00-01.kamera.mp4'), 'x');
  odmowy = Infinity;
  const q = await sparuj(k, w('2026-12-11 11-00-00.mp4'));
  assert.equal(q.plikKamery, w('2026-12-11 11-00-01.kamera.mp4'));
  assert.equal(q.ostrzezenia.length, 1);
  assert.match(q.ostrzezenia[0], /został pod nazwą .*11-00-01\.kamera\.mp4 — plik jest zajęty/);
  assert.equal(q.opis, w('2026-12-11 11-00-00.kamera.json'), 'opis nazywa się jak główne nagranie');
  assert.equal(opis(q.opis).kamera.plik, '2026-12-11 11-00-01.kamera.mp4');
  assert.equal(q.metoda, 'dzwiek', 'pomiar zrobiony mimo starej nazwy');

  // później plik jest już wolny: ponowne dopasowanie nadaje mu nazwę nagrania
  odmowy = 0;
  const r = await sparujPonownie(k, w('2026-12-11 11-00-00.mp4'));
  assert.equal(r.plikKamery, w('2026-12-11 11-00-00.kamera.mp4'));
  assert.deepEqual(r.ostrzezenia, []);
  assert.equal(opis(w('2026-12-11 11-00-00.kamera.json')).kamera.plik, '2026-12-11 11-00-00.kamera.mp4');
  assert.equal(lista(folder).filter((n) => n.startsWith('2026-12-11 11')).length, 3);
});

test('nie nadpisuje istniejącego pliku kamery: drugi plik tego samego nagrania dostaje „-2” i własny opis', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-00.kamera.mp4']);
  await sparuj(k, w('2026-12-11 10-00-00.mp4'));
  // wtyczka zaczęła plik od nowa w trakcie nagrania (np. kamera zmieniła rozmiar): drugi plik kamery
  fs.writeFileSync(w('2026-12-11 10-00-04.kamera.mp4'), 'druga część');
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'), { plikZObs: w('2026-12-11 10-00-04.kamera.mp4') });
  assert.equal(p.plikKamery, w('2026-12-11 10-00-00.kamera-2.mp4'));
  assert.equal(p.opis, w('2026-12-11 10-00-00.kamera-2.json'));
  assert.equal(fs.readFileSync(w('2026-12-11 10-00-00.kamera.mp4'), 'utf8'), 'plik 2026-12-11 10-00-00.kamera.mp4', 'pierwszy plik nietknięty');
  assert.equal(fs.readFileSync(w('2026-12-11 10-00-00.kamera-2.mp4'), 'utf8'), 'druga część');
  assert.equal(opis(w('2026-12-11 10-00-00.kamera.json')).kamera.plik, '2026-12-11 10-00-00.kamera.mp4');
  assert.equal(lista(folder).length, 5);
});

test('plik kamery na innym dysku: zostaje, gdzie był; opis obok nagrania z pełną ścieżką i ostrzeżeniem', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4']);
  const inny = path.join(k.baza, 'inny-dysk');
  fs.mkdirSync(inny);
  const kamera = path.join(inny, '2026-12-11 10-00-00.kamera.mp4');
  fs.writeFileSync(kamera, 'x');
  const prawdziwa = fs.renameSync;
  t.mock.method(fs, 'renameSync', (z, c) => {
    if (c.endsWith('.kamera.mp4')) throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' });
    return prawdziwa(z, c);
  });
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'), { plikZObs: kamera });
  assert.equal(p.plikKamery, kamera);
  assert.match(p.ostrzezenia[0], /leży na innym dysku niż nagranie/);
  assert.equal(p.opis, w('2026-12-11 10-00-00.kamera.json'));
  assert.equal(opis(p.opis).kamera.plik, kamera);
  assert.deepEqual(lista(folder), ['2026-12-11 10-00-00.kamera.json', '2026-12-11 10-00-00.mp4']);
});

test('sparujZalegle po zatrzymaniu przez strażnika: plik kamery bez opisu dostaje nazwę i opis; świeżych plików nie rusza', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4', 'strona przykład.mp4', 'notatki.txt']);
  assert.deepEqual(await sparujZalegle(k, folder), [], 'pliki zmienione przed chwilą mogą być jeszcze zapisywane');
  assert.equal(lista(folder).length, 4);

  const dawno = new Date(Date.now() - 60_000);
  fs.utimesSync(w('2026-12-11 10-00-01.kamera.mp4'), dawno, dawno);
  const pary = await sparujZalegle(k, folder);
  assert.equal(pary.length, 1);
  assert.equal(pary[0].plikKamery, w('2026-12-11 10-00-00.kamera.mp4'));
  assert.equal(pary[0].przesuniecieMs, 233);
  assert.deepEqual(lista(folder), ['2026-12-11 10-00-00.kamera.json', '2026-12-11 10-00-00.kamera.mp4', '2026-12-11 10-00-00.mp4', 'notatki.txt', 'strona przykład.mp4']);
  assert.deepEqual(await sparujZalegle(k, path.join(k.baza, 'nie-ma-folderu')), []);
});

test('pomiar odłożony na czas transmisji: opis bez przesunięcia, sparujZalegle kończy go później', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-01.kamera.mp4']);
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'), { odlozPomiar: true });
  assert.deepEqual([p.metoda, p.przesuniecieMs], ['odlozone', null]);
  assert.deepEqual(p.ostrzezenia, []);
  assert.equal(k.programy.wywolania.some((x) => x.program === 'ffmpeg'), false, 'w trakcie transmisji żadnego dekodowania dźwięku');
  assert.equal(opis(p.opis).metoda, 'odlozone');

  assert.deepEqual(await sparujZalegle(k, folder, { odlozPomiar: true, minWiekMs: 0 }), [], 'transmisja dalej trwa');
  const pary = await sparujZalegle(k, folder, { minWiekMs: 0 });
  assert.equal(pary.length, 1);
  assert.deepEqual([pary[0].metoda, pary[0].przesuniecieMs], ['dzwiek', 233]);
  assert.equal(opis(w('2026-12-11 10-00-00.kamera.json')).przesuniecieMs, 233);
  assert.equal(lista(folder).length, 3);
});

test('brak ffmpeg: para i opis powstają, przesunięcie niezmierzone z ostrzeżeniem; „ponowBrak” mierzy później', async (t) => {
  const { k, folder, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-00.kamera.mp4']);
  k.programy.brak = true;
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'));
  assert.equal(p.plikKamery, w('2026-12-11 10-00-00.kamera.mp4'));
  assert.deepEqual([p.metoda, p.przesuniecieMs], ['brak', null]);
  assert.match(p.ostrzezenia[0], /Nie zmierzyłem przesunięcia .*nie znaleziono programu ffprobe.*live sparuj/);
  const o = opis(p.opis);
  assert.deepEqual([o.metoda, o.przesuniecieMs, o.glowny.czasS, o.kamera.szer], ['brak', null, null, null]);

  k.programy.brak = false;
  assert.deepEqual(await sparujZalegle(k, folder, { minWiekMs: 0 }), [], 'zwykłe porządki nie powtarzają nieudanych pomiarów');
  const pary = await sparujZalegle(k, folder, { minWiekMs: 0, ponowBrak: true });
  assert.deepEqual([pary[0].metoda, pary[0].przesuniecieMs], ['dzwiek', 233]);
});

test('plik kamery mniejszy niż 1920×1080 albo cichy: ostrzeżenia w wyniku i w opisie', async (t) => {
  const { k, w } = folderNagran(t, ['2026-12-11 10-00-00.mp4', '2026-12-11 10-00-00.kamera.mp4']);
  k.programy.media['2026-12-11 10-00-00.kamera.mp4'] = { szer: 1280, wys: 720, cisza: true };
  k.programy.media['2026-12-11 10-00-00.mp4'] = { cisza: true };
  const p = await sparuj(k, w('2026-12-11 10-00-00.mp4'));
  assert.deepEqual([p.metoda, p.przesuniecieMs, p.pewnosc], ['dlugosc', 233, 'niska']);
  assert.equal(p.ostrzezenia.length, 2);
  assert.match(p.ostrzezenia[0], /tylko w przybliżeniu/);
  assert.match(p.ostrzezenia[1], /1280×720 — mniej niż 1920×1080/);
  assert.deepEqual(opis(p.opis).ostrzezenia, p.ostrzezenia);
});
