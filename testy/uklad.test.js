// Testy drugiego układu „kamera w obszarze” (decyzja Daniela 2026-11-28): rachunek kadru (wartości policzone ręcznie),
// `live obszar --uklad`, obraz OBS = obszar (SetVideoSettings na atrapie), odmowy w trakcie transmisji i nagrania,
// kontrola przed startem, aplikacja (przełączniki, okno wyboru obszaru).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import * as G from '../aplikacja/wspolne/geometria-obszaru.js';
import * as S from '../aplikacja/wspolne/sterowanie.js';
import { BladKadru, opisKadru, policzKadr, skaleTekstu } from '../src/kadr.js';
import { uruchom } from '../src/live.js';
import { NAZWY, wideoDlaKadru } from '../src/scena.js';
import { czytajUstawienia, kameraZUstawien, ukladZUstawien } from '../src/ustawienia.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const MONITOR = Object.freeze({ w: 2560, h: 1080 });
const HASLO = 'haslo-testowe-ukladu';
const blad = (kod) => (e) => e instanceof BladKadru && e.kod === kod;
const wideo = (w, h) => ({ baseWidth: w, baseHeight: h, outputWidth: w, outputHeight: h, fpsNumerator: 30, fpsDenominator: 1 });

// ---------------------------------------------------------------------------------------------
// rachunek kadru

test('obszar 1920×1080, kamera M: obraz 1920×1080, ekran od (0, 0), kamera 480×270 od (1408, 778)', () => {
  // wysokość = parzysta(1080/4 = 270) = 270; szerokość = parzysta(270·16/9 = 480) = 480; margines = parzysta(32,4) = 32
  // x = 1920 − 32 − 480 = 1408; y = 1080 − 32 − 270 = 778; promień = round(0,06·270 = 16,2) = 16
  const k = policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, kamera: { rozmiar: 'M' }, uklad: 'obszar' });
  assert.equal(k.uklad, 'obszar');
  assert.deepEqual(k.kadr, { W: 1920, H: 1080 });
  assert.deepEqual(k.ekran, { przyciecie: { lewo: 0, gora: 0, prawo: 640, dol: 0 }, x: 0, y: 0, w: 1920, h: 1080 });
  assert.equal(k.pas, null);
  assert.deepEqual(k.kamera, { x: 1408, y: 778, w: 480, h: 270, promien: 16, rozmiar: 'M', pozycja: 'prawo' });
  assert.deepEqual(k.ostrzezenia, []);
  // tekst: laptop min(1920/1920, 1080/1080) = 1; monitor min(2560/1920, 1440/1080) = 4/3
  assert.deepEqual(k.tekst, { laptop: 1, monitor: 4 / 3 });
  assert.deepEqual(wideoDlaKadru(k), wideo(1920, 1080));
  assert.deepEqual(policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, uklad: 'obszar' }).kamera.rozmiar, 'M', 'domyślnie M');
});

test('obszar 1920×1080, kamera S i L (wartości ręcznie)', () => {
  const kam = (rozmiar) => policzKadr({ obszar: { x: 640, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, kamera: { rozmiar }, uklad: 'obszar' }).kamera;
  // S: wys. parzysta(216) = 216, szer. parzysta(384) = 384; x = 1920 − 32 − 384 = 1504; y = 1080 − 32 − 216 = 832; promień round(12,96) = 13
  assert.deepEqual(kam('S'), { x: 1504, y: 832, w: 384, h: 216, promien: 13, rozmiar: 'S', pozycja: 'prawo' });
  // L: wys. parzysta(360) = 360, szer. parzysta(640) = 640; x = 1920 − 32 − 640 = 1248; y = 1080 − 32 − 360 = 688; promień round(21,6) = 22
  assert.deepEqual(kam('L'), { x: 1248, y: 688, w: 640, h: 360, promien: 22, rozmiar: 'L', pozycja: 'prawo' });
});

test('cały monitor 2560×1080 i obszar z LocalCam 2552×1000: obraz = obszar, ostrzeżenie „nie 16:9”, skala tekstu', () => {
  const caly = policzKadr({ obszar: { x: 0, y: 0, w: 2560, h: 1080 }, monitor: MONITOR, kamera: { rozmiar: 'M' }, uklad: 'obszar' });
  // M: 270×480, margines 32 → x = 2560 − 32 − 480 = 2048, y = 778
  assert.deepEqual(caly.kamera, { x: 2048, y: 778, w: 480, h: 270, promien: 16, rozmiar: 'M', pozycja: 'prawo' });
  assert.deepEqual(caly.kadr, { W: 2560, H: 1080 });
  assert.deepEqual(caly.tekst, { laptop: 0.75, monitor: 1 }); // min(1920/2560, 1080/1080); min(2560/2560, 1440/1080)
  assert.equal(caly.ostrzezenia.length, 1);
  assert.match(caly.ostrzezenia[0], /nie ma proporcji 16:9 — YouTube doda czarne pasy/);
  const lc = policzKadr({ obszar: { x: 0, y: 32, w: 2552, h: 1000 }, monitor: MONITOR, kamera: { rozmiar: 'M' }, uklad: 'obszar' });
  // wys. parzysta(250) = 250; szer. parzysta(444,4) = 444; margines parzysta(30) = 30; x = 2552 − 30 − 444 = 2078; y = 1000 − 30 − 250 = 720
  assert.deepEqual(lc.kamera, { x: 2078, y: 720, w: 444, h: 250, promien: 15, rozmiar: 'M', pozycja: 'prawo' });
  assert.deepEqual(lc.ekran.przyciecie, { lewo: 0, gora: 32, prawo: 8, dol: 48 });
});

test('ostrzeżenia nie blokują: mniejszy niż 1280×720 i nie 16:9; 1280×720 bez ostrzeżeń', () => {
  const maly = policzKadr({ obszar: { x: 0, y: 0, w: 1000, h: 600 }, monitor: MONITOR, kamera: null, uklad: 'obszar' });
  assert.equal(maly.ostrzezenia.length, 2);
  assert.match(maly.ostrzezenia[0], /mniejszy niż 1280×720/);
  assert.deepEqual(policzKadr({ obszar: { x: 0, y: 0, w: 1280, h: 720 }, monitor: MONITOR, uklad: 'obszar' }).ostrzezenia, []);
  assert.deepEqual(policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR }).ostrzezenia, [], 'układ „pas” bez zmian');
});

test('odmowy w układzie „obszar”: nieparzyste boki, „cały pas”, kamera się nie mieści, poza monitorem, zły układ', () => {
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 1921, h: 1080 }, monitor: MONITOR, uklad: 'obszar' }), blad('NIEPARZYSTY'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, kamera: { rozmiar: 'pas' }, uklad: 'obszar' }), blad('ZLA_KAMERA'));
  // 320×1000, L: wys. parzysta(333,3) = 334, szer. parzysta(593,8) = 594 > 320
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 320, h: 1000 }, monitor: MONITOR, kamera: { rozmiar: 'L' }, uklad: 'obszar' }), blad('KAMERA_NIE_MIESCI'));
  assert.equal(policzKadr({ obszar: { x: 0, y: 0, w: 320, h: 1000 }, monitor: MONITOR, kamera: null, uklad: 'obszar' }).kamera, null);
  assert.throws(() => policzKadr({ obszar: { x: 1000, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, uklad: 'obszar' }), blad('POZA_MONITOREM'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, uklad: 'nakladka' }), blad('ZLY_UKLAD'));
  // ograniczenie tylko do monitora: na monitorze 3840×2160 obszar 3840×2160 jest dozwolony (w układzie „pas” nie)
  const duzy = { w: 3840, h: 2160 };
  assert.deepEqual(policzKadr({ obszar: { x: 0, y: 0, w: 3840, h: 2160 }, monitor: duzy, uklad: 'obszar' }).kadr, { W: 3840, H: 2160 });
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 3840, h: 2160 }, monitor: duzy }), blad('OBSZAR_ZA_DUZY'));
});

test('opisKadru w układzie „obszar”: obraz transmisji, kamera w prawym dolnym rogu, skala tekstu', () => {
  const linie = opisKadru(policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: MONITOR, uklad: 'obszar' }));
  assert.equal(linie.length, 4);
  assert.match(linie[0], /Układ „kamera w obszarze”: obszar 1920×1080 piksel w piksel od punktu \(0, 0\)/);
  assert.equal(linie[1], 'Obraz transmisji i nagrania: 1920×1080, 30 kl./s, bez skalowania.');
  assert.equal(linie[2], 'Kamera M w prawym dolnym rogu obszaru: 480×270 od punktu (1408, 778), promień rogu 16 px.');
  assert.match(linie[3], /Tekst u kursanta: 100% na laptopie 1920×1080, 133% na monitorze 2560×1440/);
  assert.deepEqual(skaleTekstu(), { laptop: 0.75, monitor: 1 }, 'domyślnie kadr 2560×1440');
});

test('ustawienia: układ domyślnie „pas”; kamera w układzie „obszar” z osobnego klucza kameraObszar (domyślnie M)', (t) => {
  const k = kontekstTestowy(t);
  const u = czytajUstawienia(k.s.ustawienia);
  assert.equal(u.uklad, 'pas');
  assert.deepEqual(u.kameraObszar, { rozmiar: 'M' });
  assert.deepEqual(kameraZUstawien(u), { rozmiar: 'pas', pozycja: 'prawo' });
  assert.deepEqual(kameraZUstawien({ ...u, uklad: 'obszar' }), { rozmiar: 'M', pozycja: 'prawo' });
  assert.equal(kameraZUstawien({ ...u, uklad: 'obszar', kameraWlaczona: false }), null);
  assert.equal(ukladZUstawien({ uklad: 'cos' }), 'pas');
});

// ---------------------------------------------------------------------------------------------
// live obszar --uklad, obraz OBS, odmowy w trakcie

async function zAtrapa(t) {
  const atrapa = new AtrapaObs({ haslo: HASLO });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

function kontekst(t, atrapa, o = {}) {
  const k = kontekstTestowy(t, { adres: atrapa?.adres, ...o });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.haslo, `${HASLO}\n`);
  return k;
}

const live = async (k, ...argv) => (await uruchom(argv.map(String), k)).wynik;
const element = (atrapa, nazwa) => atrapa.stan.elementy.get(NAZWY.scena)?.find((e) => e.sourceName === nazwa);

async function przygotowany(t) {
  const atrapa = await zAtrapa(t);
  const k = kontekst(t, atrapa);
  assert.equal((await live(k, 'przygotuj')).ok, true);
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  return { atrapa, k };
}

test('live obszar --uklad obszar: obraz OBS = obszar 1920×1080, ekran od (0, 0), kamera M w rogu, tło 1920×1080; powrót do „pas” — 2560×1440', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1440));
  const w = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1920, '--wys', 1080);
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.match(w.komunikat, /układ „kamera w obszarze”/);
  assert.ok(w.linie.includes('Obraz OBS zmieniony: 2560×1440, 30 kl./s → 1920×1080, 30 kl./s.'), w.linie.join('\n'));
  assert.deepEqual(atrapa.stan.wideo, wideo(1920, 1080));
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.positionY, e.cropLeft, e.cropTop, e.cropRight, e.cropBottom], [0, 0, 0, 0, 640, 0]);
  const c = element(atrapa, NAZWY.okienko).sceneItemTransform;
  assert.deepEqual([c.positionX, c.positionY, c.boundsWidth, c.boundsHeight], [1408, 778, 480, 270]);
  assert.equal(atrapa.stan.filtryScen.get(NAZWY.okienko).get(NAZWY.filtrSkali).filterSettings.resolution, '480x270');
  // po zmianie obrazu OBS źródło „Kamera” w scenie pośredniej znów wypełnia cały obraz
  const wOkienku = () => atrapa.stan.elementy.get(NAZWY.okienko)[0].sceneItemTransform;
  assert.deepEqual([wOkienku().boundsType, wOkienku().boundsWidth, wOkienku().boundsHeight], ['OBS_BOUNDS_STRETCH', 1920, 1080]);
  assert.deepEqual([atrapa.stan.wejscia.get(NAZWY.tlo).inputSettings.width, atrapa.stan.wejscia.get(NAZWY.tlo).inputSettings.height], [1920, 1080]);
  const u = czytajUstawienia(k.s.ustawienia);
  assert.equal(u.uklad, 'obszar');
  assert.deepEqual(u.kamera, { rozmiar: 'pas', pozycja: 'prawo' }, 'kamera układu „pas” nietknięta');

  // L w układzie „obszar” zmienia tylko kameraObszar
  assert.equal((await live(k, 'obszar', '--kamera', 'L')).ok, true);
  assert.deepEqual(czytajUstawienia(k.s.ustawienia).kameraObszar, { rozmiar: 'L' });
  assert.equal(element(atrapa, NAZWY.okienko).sceneItemTransform.positionX, 1248);
  assert.equal((await live(k, 'obszar', '--kamera', 'pas')).kod, 'ZLE_ARGUMENTY');
  assert.match((await live(k, 'obszar', '--pozycja', 'lewo')).komunikat, /zawsze w prawym dolnym rogu/);

  // stan: obraz zgodny z układem — bez ostrzeżenia
  const st = await live(k, 'stan');
  assert.ok(!st.ostrzezenia.some((o) => /nie zgadza się z układem/.test(o)), st.ostrzezenia.join('\n'));
  assert.match(st.linie.join('\n'), /układ „kamera w obszarze”/);

  // powrót do „pas”: 2560×1440, kamera na cały pas (pas 360 px przy obszarze 1920×1080)
  const pas = await live(k, 'obszar', '--uklad', 'pas');
  assert.equal(pas.ok, true, JSON.stringify(pas));
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1440));
  const c2 = element(atrapa, NAZWY.okienko).sceneItemTransform;
  assert.deepEqual([c2.positionX, c2.positionY, c2.boundsWidth, c2.boundsHeight], [2002, 1112, 526, 296]);
  assert.deepEqual([wOkienku().boundsWidth, wOkienku().boundsHeight], [2560, 1440]);
  assert.equal(element(atrapa, NAZWY.ekran).sceneItemTransform.positionX, 320);
});

test('w trakcie transmisji: przesunięcie obszaru i kamera — tak; inny rozmiar obszaru albo zmiana układu — odmowa, nic nie zmienione', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1920, '--wys', 1080)).ok, true);
  const start = await live(k, 'start', '--potwierdzam');
  assert.equal(start.ok, true, JSON.stringify(start));

  assert.equal((await live(k, 'obszar', '--x', 640, '--y', 0, '--szer', 1920, '--wys', 1080)).ok, true, 'ten sam rozmiar — wolno');
  assert.equal(element(atrapa, NAZWY.ekran).sceneItemTransform.cropLeft, 640);
  assert.equal((await live(k, 'obszar', '--kamera', 'S')).ok, true, 'kamera — wolno');

  const przed = fs.readFileSync(k.s.ustawienia, 'utf8');
  const ustawienObrazu = atrapa.typyZadan.filter((x) => x === 'SetVideoSettings').length;
  const inny = await live(k, 'obszar', '--x', 0, '--y', 0, '--szer', 1280, '--wys', 720);
  assert.equal(inny.ok, false);
  assert.equal(inny.kod, 'WYJSCIE_TRWA');
  assert.match(inny.komunikat, /Trwa transmisja — ten kadr wymaga obrazu OBS 1280×720, 30 kl\./);
  assert.match(inny.wskazowka, /nie zmienić rozmiaru obszaru ani układu/);
  const uklad = await live(k, 'obszar', '--uklad', 'pas');
  assert.equal(uklad.kod, 'WYJSCIE_TRWA');
  assert.equal(fs.readFileSync(k.s.ustawienia, 'utf8'), przed, 'ustawienia przywrócone');
  assert.deepEqual(atrapa.stan.wideo, wideo(1920, 1080));
  assert.equal(element(atrapa, NAZWY.ekran).sceneItemTransform.cropLeft, 640, 'kadr w OBS nietknięty');
  assert.equal(atrapa.typyZadan.filter((x) => x === 'SetVideoSettings').length, ustawienObrazu, 'w trakcie żadnego SetVideoSettings');
  assert.equal((await live(k, 'stop')).ok, true);
});

test('w trakcie nagrania w układzie „pas”: przejście na „obszar” odmówione; zmiana obszaru w „pas” — jak dotąd dozwolona', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  assert.equal((await live(k, 'nagraj')).ok, true);
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar')).kod, 'WYJSCIE_TRWA');
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas');
  assert.equal((await live(k, 'obszar', '--x', 0, '--y', 32, '--szer', 2552, '--wys', 1000)).ok, true);
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1440));
  await live(k, 'nagraj-stop');
});

test('kontrola przed startem: w układzie „obszar” wymaga obrazu = obszar, nie 2560×1440', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar', '--caly-ekran')).ok, true);
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1080));
  Object.assign(atrapa.stan.wideo, wideo(2560, 1440)); // ktoś przestawił obraz w OBS
  const w = await live(k, 'start', '--potwierdzam');
  assert.equal(w.kod, 'KONTROLA_NIE_PRZESZLA');
  assert.ok(w.linie.some((l) => /układ „kamera w obszarze” z zapisanym obszarem wymaga 2560×1080, 30 kl\./.test(l)), w.linie.join('\n'));
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
  const st = await live(k, 'stan');
  assert.ok(st.ostrzezenia.some((o) => /ma być 2560×1080/.test(o)), st.ostrzezenia.join('\n'));

  const p = await live(k, 'przygotuj');
  assert.ok(p.dane.zmiany.some((z) => z === 'obraz OBS: 2560×1440, 30 kl./s → 2560×1080, 30 kl./s'), p.dane.zmiany.join('\n'));
  assert.equal((await live(k, 'start', '--potwierdzam')).ok, true);
  await live(k, 'stop');
});

test('live obszar --uklad obszar bez OBS: zapisane, obraz ustawi „live przygotuj”; na sucho nic nie zapisuje', async (t) => {
  const k = kontekst(t, null, { proces: false });
  const sucho = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1000, '--wys', 600, '--na-sucho');
  assert.equal(sucho.ok, true);
  assert.equal(sucho.ostrzezenia.length, 2);
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas');
  const w = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1920, '--wys', 1080);
  assert.equal(w.ok, true);
  assert.match(w.komunikat, /ustawię go \(razem z obrazem OBS\) przy „live przygotuj”/);
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'obszar');
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar', '--x', 1, '--y', 0, '--szer', 1921, '--wys', 1080)).kod, 'NIEPARZYSTY');
});

// ---------------------------------------------------------------------------------------------
// aplikacja

test('aplikacja: przełączniki układu przez „live obszar --uklad”; obecny kadr podaje układ i rozmiar kamery tego układu', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  const w = await S.ustawKamere(k, { uklad: 'obszar', wlaczona: true });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1080));
  let kadr = await S.obecnyKadr(k);
  assert.deepEqual(kadr.kamera, { uklad: 'obszar', rozmiar: 'M', pozycja: 'prawo', wlaczona: true });
  assert.ok(kadr.ostrzezenia.some((o) => /16:9/.test(o)));
  assert.equal((await S.ustawKamere(k, { rozmiar: 'S' })).ok, true);
  assert.equal((await S.obecnyKadr(k)).kamera.rozmiar, 'S');
  assert.equal((await S.ustawKamere(k, { wlaczona: false })).ok, true, 'oba przełączniki wyłączone = bez kamery');
  kadr = await S.obecnyKadr(k);
  assert.deepEqual([kadr.kamera.uklad, kadr.kamera.wlaczona], ['obszar', false]);
  assert.equal((await S.ustawKamere(k, { uklad: 'pas', wlaczona: true })).ok, true);
  kadr = await S.obecnyKadr(k);
  assert.deepEqual(kadr.kamera, { uklad: 'pas', rozmiar: 'pas', pozycja: 'prawo', wlaczona: true });
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1440));
  assert.equal((await S.ustawKamere(k, { uklad: 'rog' })).kod, 'ZLE_ARGUMENTY');
  assert.equal(S.daneWyboruObszaru(k, { ...MONITOR }).uklad, 'pas');
});

test('okno wyboru obszaru w układzie „obszar”: rozdzielczość wynikowa, ostrzeżenia bez blokady, skala tekstu', () => {
  const o = G.ocenObszar({ x: 0, y: 0, w: 1920, h: 1080 }, MONITOR, { rozmiar: 'M' }, 'obszar');
  assert.equal(o.ok, true);
  assert.deepEqual(o.rozdzielczosc, { W: 1920, H: 1080 });
  assert.deepEqual(o.tekst, { laptop: '100%', monitor: '133%' });
  assert.deepEqual(o.ostrzezenia, []);
  const szeroki = G.ocenObszar({ x: 0, y: 32, w: 2552, h: 1000 }, MONITOR, { rozmiar: 'M' }, 'obszar');
  assert.equal(szeroki.ok, true, 'nie 16:9 to tylko ostrzeżenie');
  assert.equal(szeroki.ostrzezenia.length, 1);
  const maly = G.ocenObszar({ x: 0, y: 0, w: 640, h: 360 }, MONITOR, { rozmiar: 'M' }, 'obszar');
  assert.equal(maly.ok, true);
  assert.match(maly.ostrzezenia[0], /mniejszy niż 1280×720/);
  const pas = G.ocenObszar({ x: 0, y: 0, w: 1920, h: 1080 }, MONITOR, { rozmiar: 'pas' });
  assert.deepEqual([pas.rozdzielczosc, pas.tekst], [{ W: 2560, H: 1440 }, { laptop: '75%', monitor: '100%' }], 'układ „pas” bez zmian');
});

test('okno główne: dwa przełączniki układu, rozmiar bez „Cały pas” w układzie „obszar”; okno obszaru pokazuje rozdzielczość', () => {
  const html = fs.readFileSync(new URL('../aplikacja/okna/glowne/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="kamera-w-kadrze"/);
  assert.match(html, /id="kamera-w-obszarze"/);
  assert.doesNotMatch(html, /id="kamera-wlaczona"/);
  const js = fs.readFileSync(new URL('../aplikacja/okna/glowne/glowne.js', import.meta.url), 'utf8');
  assert.match(js, /\{ uklad, wlaczona: true \} : \{ wlaczona: false \}/);
  assert.match(js, /b\.hidden = wObszarze && b\.dataset\.wartosc === 'pas'/);
  const ob = fs.readFileSync(new URL('../aplikacja/okna/obszar/obszar.js', import.meta.url), 'utf8');
  assert.match(ob, /G\.ocenObszar\(zazn, monitor, kamera, uklad\)/);
  assert.match(ob, /transmisja \$\{ocena\.rozdzielczosc\.W\}/);
});

// ---------------------------------------------------------------------------------------------
// poprawki po przeglądzie: kontrola obrazu w nagraj/probka, niezgodność sprzed polecenia, przywracanie obrazu,
// wirtualna kamera i bufor powtórek, minimum obszaru i kamery

/** Zapis ustawień „przy wyłączonym OBS” (bez żądań do OBS). */
function zmienUstawienia(k, zmiana) {
  const u = fs.existsSync(k.s.ustawienia) ? JSON.parse(fs.readFileSync(k.s.ustawienia, 'utf8')) : {};
  fs.writeFileSync(k.s.ustawienia, JSON.stringify({ ...u, ...zmiana }, null, 2));
}

test('nagraj i probka: obraz OBS niezgodny z zapisanym układem (zmiana przy wyłączonym OBS) — odmowa bez startu i bez strażnika', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  zmienUstawienia(k, { uklad: 'obszar', obszar: null });
  for (const polecenie of [['nagraj'], ['probka', '--sekundy', 2]]) {
    const w = await live(k, ...polecenie);
    assert.equal(w.ok, false, polecenie[0]);
    assert.equal(w.kod, 'ZLY_OBRAZ');
    assert.match(w.komunikat, /Obraz OBS to 2560×1440, 30 kl\.\/s, a układ „kamera w obszarze” z zapisanym obszarem wymaga 2560×1080, 30 kl\./);
    assert.match(w.wskazowka, /live przygotuj/);
  }
  assert.ok(!atrapa.typyZadan.includes('StartRecord'));
  assert.deepEqual(k.straznik, []);
  assert.equal((await live(k, 'przygotuj')).ok, true);
  assert.equal((await live(k, 'nagraj')).ok, true, 'po „live przygotuj” nagranie rusza');
  await live(k, 'nagraj-stop');
});

test('niezgodność sprzed polecenia w trakcie nagrania: przesunięcie obszaru przechodzi z ostrzeżeniem; zmiana wymaganego obrazu — odmowa', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1920, '--wys', 1080)).ok, true);
  zmienUstawienia(k, { uklad: 'pas' }); // przełączone przy wyłączonym OBS: obraz dalej 1920×1080
  Object.assign(atrapa.stan.nagranie, { aktywne: true, startMs: Date.now() });

  const przesun = await live(k, 'obszar', '--x', 640, '--y', 0, '--szer', 1920, '--wys', 1080);
  assert.equal(przesun.ok, true, JSON.stringify(przesun));
  assert.ok(przesun.ostrzezenia.some((o) => /Obraz OBS to 1920×1080, 30 kl\.\/s, a układ „pas na dole” wymaga 2560×1440.*live przygotuj/.test(o)), przesun.ostrzezenia.join('\n'));
  const e = element(atrapa, NAZWY.ekran).sceneItemTransform;
  assert.deepEqual([e.positionX, e.cropLeft], [320, 640], 'przekształcenia ustawione jak dotąd');
  assert.deepEqual(atrapa.stan.wideo, wideo(1920, 1080));

  const inny = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1280, '--wys', 720);
  assert.equal(inny.kod, 'WYJSCIE_TRWA');
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas');
});

test('błąd po zmianie obrazu: obraz OBS i ustawienia wracają; zły kolor tła — odmowa przed zmianą obrazu', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  const ustawienObrazu = atrapa.typyZadan.filter((x) => x === 'SetVideoSettings').length;
  atrapa.odmowy.set('SetSceneItemTransform', { code: 600, comment: 'atrapa: element zniknął' });
  const w = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 1920, '--wys', 1080);
  assert.equal(w.ok, false);
  assert.deepEqual(atrapa.stan.wideo, wideo(2560, 1440), 'obraz przywrócony');
  assert.equal(atrapa.typyZadan.filter((x) => x === 'SetVideoSettings').length - ustawienObrazu, 2, 'zmiana i przywrócenie');
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas', 'ustawienia przywrócone');
  atrapa.odmowy.delete('SetSceneItemTransform');

  zmienUstawienia(k, { kolorTla: 'czerwony' });
  const przed = atrapa.typyZadan.length;
  const kolor = await live(k, 'obszar', '--uklad', 'obszar');
  assert.equal(kolor.kod, 'ZLE_USTAWIENIA');
  assert.ok(!atrapa.typyZadan.slice(przed).includes('SetVideoSettings'));
});

test('wirtualna kamera i bufor powtórek blokują zmianę obrazu — WYJSCIE_TRWA po polsku; surowa odmowa OBS też przetłumaczona', async (t) => {
  const { atrapa, k } = await przygotowany(t);
  atrapa.stan.wirtualnaKamera = true;
  const wk = await live(k, 'obszar', '--uklad', 'obszar');
  assert.equal(wk.kod, 'WYJSCIE_TRWA');
  assert.match(wk.komunikat, /^Trwa wirtualna kamera — ten kadr wymaga obrazu OBS 2560×1080/);
  atrapa.stan.wirtualnaKamera = false;
  atrapa.stan.buforPowtorek = true;
  assert.match((await live(k, 'obszar', '--uklad', 'obszar')).komunikat, /^Trwa bufor powtórek/);
  atrapa.stan.buforPowtorek = null; // niedostępny: OBS odmawia GetReplayBufferStatus — liczy się jako wyłączony
  atrapa.odmowy.set('SetVideoSettings', { code: 500, comment: 'Video settings cannot be changed while an output is active.' });
  const surowa = await live(k, 'obszar', '--uklad', 'obszar');
  assert.equal(surowa.kod, 'WYJSCIE_TRWA');
  assert.match(surowa.komunikat, /OBS odmówił zmiany obrazu na 2560×1080/);
  assert.match(surowa.wskazowka, /wirtualną kamerę i bufor powtórek/);
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas');
  atrapa.odmowy.delete('SetVideoSettings');
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar')).ok, true);
});

test('układ „obszar”: obszar co najmniej 320×180, kamera co najmniej 90 px wysokości (także z wiersza poleceń)', async (t) => {
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 400, h: 20 }, monitor: MONITOR, uklad: 'obszar' }), blad('OBSZAR_ZA_MALY'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 318, h: 180 }, monitor: MONITOR, uklad: 'obszar', kamera: null }), blad('OBSZAR_ZA_MALY'));
  // 320×180, M: wysokość parzysta(45) = 46 < 90
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 320, h: 180 }, monitor: MONITOR, uklad: 'obszar' }), blad('KAMERA_ZA_MALA'));
  assert.equal(policzKadr({ obszar: { x: 0, y: 0, w: 320, h: 180 }, monitor: MONITOR, uklad: 'obszar', kamera: null }).kamera, null);
  // 640×360, M: parzysta(90) = 90 — dokładnie minimum
  assert.equal(policzKadr({ obszar: { x: 0, y: 0, w: 640, h: 360 }, monitor: MONITOR, uklad: 'obszar' }).kamera.h, 90);
  const k = kontekst(t, null, { proces: false });
  const w = await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 400, '--wys', 20);
  assert.equal(w.kod, 'OBSZAR_ZA_MALY');
  assert.match(w.komunikat, /co najmniej 320×180 \(jest: 400×20\)/);
  assert.equal((await live(k, 'obszar', '--uklad', 'obszar', '--x', 0, '--y', 0, '--szer', 320, '--wys', 180)).kod, 'KAMERA_ZA_MALA');
  assert.equal(czytajUstawienia(k.s.ustawienia).uklad, 'pas');
});
