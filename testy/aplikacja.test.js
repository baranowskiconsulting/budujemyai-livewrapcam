// Testy aplikacji na pulpicie bez okien: czynności przycisków (te same polecenia co `live`) na atrapie OBS, stan dla
// plakietki, geometria i walidacja okna wyboru obszaru, bezpieczeństwo okien i kanałów, protokół app://live,
// pliki startowe. Electron nie jest tu uruchamiany.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as G from '../aplikacja/wspolne/geometria-obszaru.js';
import { MonitorObs } from '../aplikacja/wspolne/monitor.js';
import { opisMigawki } from '../aplikacja/wspolne/opis.js';
import * as S from '../aplikacja/wspolne/sterowanie.js';
import { KANALY, ZDARZENIA, czyWolno } from '../aplikacja/glowny/kanaly.js';
import { OKNA, PRELOAD, opcjeOkna, polozeniePlakietki, utworzOkno } from '../aplikacja/glowny/okna.js';
import { CSP, obsluzZadanie, plikDlaAdresu } from '../aplikacja/glowny/protokol.js';
import { plikIco } from '../aplikacja/zasoby/generuj-ikone.mjs';
import { NAZWY } from '../src/scena.js';
import { czytajUstawienia } from '../src/ustawienia.js';
import { ZAPIS } from '../src/zapis-kamery.js';
import { AtrapaObs } from './pomoc/atrapa-obs.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HASLO = 'haslo-testowe-aplikacji';
const LOCALCAM = { obszar: { ostatni: { x: 0, y: 32, w: 2552, h: 1000 } } };
const MONITOR = Object.freeze({ w: 2560, h: 1080, workArea: Object.freeze({ x: 0, y: 0, w: 2560, h: 1032 }) });

async function zAtrapa(t, opcje = {}) {
  const atrapa = new AtrapaObs({ haslo: HASLO, ...opcje });
  await atrapa.start();
  t.after(() => atrapa.stop());
  return atrapa;
}

/** Kontekst aplikacji (z plakietką) na atrapie: hasło zapisane, strażnik podmieniony. */
function kontekst(t, atrapa, o = {}) {
  const k = kontekstTestowy(t, { adres: atrapa?.adres, localcam: LOCALCAM, ...o });
  fs.mkdirSync(k.s.runtime, { recursive: true });
  fs.writeFileSync(k.s.haslo, `${HASLO}\n`);
  return { k0: k, k: S.zPlakietka(k) };
}

/** Scena przygotowana i mikrofon z sygnałem — start może przejść kontrolę. */
async function gotowyDoStartu(t) {
  const atrapa = await zAtrapa(t);
  const { k0, k } = kontekst(t, atrapa);
  const { uruchom } = await import('../src/live.js');
  assert.equal((await uruchom(['przygotuj'], k)).wynik.ok, true);
  atrapa.stan.poziomy[NAZWY.mikrofon] = 0.3;
  return { atrapa, k0, k };
}

// ---------------------------------------------------------------------------------------------
// obszar i kamera — te same polecenia co `live obszar`

test('ustawObszar: zapisuje obszar i ustawia go w OBS jak „live obszar --x --y --szer --wys”', async (t) => {
  const { atrapa, k } = await gotowyDoStartu(t);
  const w = await S.ustawObszar(k, { x: 0, y: 32, w: 2552, h: 1000 });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.match(w.komunikat, /Kadr ustawiony w OBS: obszar 2552×1000 od punktu \(0, 32\)/);
  assert.ok(w.linie.some((l) => /Tekst u kursanta: 75% na laptopie 1920×1080, 100% na monitorze 2560×1440/.test(l)));
  assert.deepEqual(czytajUstawienia(k.s.ustawienia).obszar, { x: 0, y: 32, w: 2552, h: 1000 });
  const ekran = atrapa.stan.elementy.get(NAZWY.scena).find((e) => e.sourceName === NAZWY.ekran);
  assert.deepEqual([ekran.sceneItemTransform.cropLeft, ekran.sceneItemTransform.cropTop, ekran.sceneItemTransform.cropRight, ekran.sceneItemTransform.cropBottom], [0, 32, 8, 48]);
});

test('ustawObszar: obszar poza ekranem odrzucony z wyjaśnieniem, ustawienia bez zmian; złe liczby — bez łączenia z OBS', async (t) => {
  const atrapa = await zAtrapa(t);
  const { k } = kontekst(t, atrapa);
  const poza = await S.ustawObszar(k, { x: 1000, y: 0, w: 1920, h: 1080 });
  assert.equal(poza.ok, false);
  assert.equal(poza.kod, 'POZA_MONITOREM');
  assert.match(poza.komunikat, /wychodzi poza monitor 2560×1080/);
  assert.equal(czytajUstawienia(k.s.ustawienia).obszar, null);
  for (const zly of [null, { x: 0, y: 0, w: 100.5, h: 50 }, { x: -2, y: 0, w: 400, h: 300 }, { x: 0, y: 0, w: '400', h: 300 }]) {
    assert.equal((await S.ustawObszar(k, zly)).kod, 'ZLE_ARGUMENTY', JSON.stringify(zly));
  }
  assert.equal(atrapa.liczbaPolaczen, 0);
});

test('ustawKamere: pozycja, rozmiar, wyłącz i włącz — przez „live obszar”; złe wartości odrzucone', async (t) => {
  const { k } = await gotowyDoStartu(t);
  await S.ustawObszar(k, { x: 0, y: 32, w: 2552, h: 1000 });
  assert.equal((await S.ustawKamere(k, { pozycja: 'srodek' })).ok, true);
  const m = await S.ustawKamere(k, { rozmiar: 'S' });
  assert.ok(m.linie.some((l) => /Kamera pośrodku: 356×200 od punktu \(1102, 1120\)/.test(l)), m.linie.join('\n'));
  const wyl = await S.ustawKamere(k, { wlaczona: false });
  assert.ok(wyl.linie.includes('Kamera: wyłączona.'));
  let kadr = await S.obecnyKadr(k);
  assert.deepEqual(kadr.kamera, { uklad: 'pas', rozmiar: 'S', pozycja: 'srodek', wlaczona: false });
  assert.equal((await S.ustawKamere(k, { wlaczona: true })).ok, true);
  kadr = await S.obecnyKadr(k);
  assert.equal(kadr.kamera.wlaczona, true);
  assert.deepEqual(kadr.dane.obszar, { x: 0, y: 32, w: 2552, h: 1000 });
  for (const zle of [{ pozycja: 'gora' }, { rozmiar: 'XL' }, { wlaczona: 'tak' }, {}]) {
    assert.equal((await S.ustawKamere(k, zle)).kod, 'ZLE_ARGUMENTY', JSON.stringify(zle));
  }
});

test('daneWyboruObszaru: zapisany obszar, ostatni z LocalCam (plik nietknięty), kamera; bez LocalCam — powód', (t) => {
  const { k } = kontekst(t, null);
  const przed = fs.readFileSync(k.s.localcam, 'utf8');
  const d = S.daneWyboruObszaru(k, MONITOR);
  assert.deepEqual(d.obecny, { x: 0, y: 0, w: 2560, h: 1080 });
  assert.deepEqual(d.localcam, { x: 0, y: 32, w: 2552, h: 1000 });
  assert.deepEqual(d.kamera, { rozmiar: 'pas', pozycja: 'prawo' });
  assert.equal(fs.readFileSync(k.s.localcam, 'utf8'), przed);
  fs.rmSync(k.s.localcam);
  const bez = S.daneWyboruObszaru(k, MONITOR);
  assert.equal(bez.localcam, null);
  assert.match(bez.localcamBlad, /Nie mogę odczytać ustawień LocalCam/);
});

// ---------------------------------------------------------------------------------------------
// transmisja, nagranie, stop

test('transmituj bez potwierdzenia: ta sama odmowa co „live start”, bez łączenia z OBS i bez strażnika', async (t) => {
  const atrapa = await zAtrapa(t);
  const { k0, k } = kontekst(t, atrapa);
  for (const d of [{}, { nagrywaj: true }, { potwierdzam: 'tak' }, { potwierdzam: 1 }]) {
    const w = await S.transmituj(k, d);
    assert.equal(w.kod, 'BRAK_POTWIERDZENIA', JSON.stringify(d));
    assert.match(w.wskazowka, /Prywatna/);
  }
  assert.equal(atrapa.liczbaPolaczen, 0);
  assert.deepEqual(k0.straznik, []);
});

test('transmituj: odmowy kontroli przed startem po polsku, nic nie rusza', async (t) => {
  const atrapa = await zAtrapa(t);
  const { k } = kontekst(t, atrapa);
  const w = await S.transmituj(k, { potwierdzam: true, nagrywaj: true });
  assert.equal(w.kod, 'KONTROLA_NIE_PRZESZLA');
  assert.match(w.komunikat, /Nie zaczynam transmisji/);
  assert.ok(w.linie.length >= 3 && w.linie.every((l) => l.startsWith('• ')), w.linie.join('\n'));
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
});

test('transmituj z nagrywaniem: strażnik z plakietką (20 s), transmisja i nagranie; Stop kończy oba', async (t) => {
  const { atrapa, k0, k } = await gotowyDoStartu(t);
  const w = await S.transmituj(k, { potwierdzam: true, nagrywaj: true });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.komunikat, 'TRANSMISJA TRWA.');
  assert.deepEqual(k0.straznik, [{ limitMin: 240, plakietkaPlik: k.s.plakietka, plakietkaLimitS: 20 }]);
  assert.equal(atrapa.stan.transmisja.aktywna, true);
  assert.equal(atrapa.stan.nagranie.aktywne, true);

  const stop = await S.zatrzymaj(k);
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.equal(stop.komunikat, 'Zatrzymane.');
  assert.ok(stop.linie.includes('Transmisja zakończona.'), stop.linie.join('\n'));
  assert.ok(stop.linie.some((l) => /^Nagranie zakończone: .*\.mkv\.$/.test(l)), stop.linie.join('\n'));
  assert.equal(atrapa.stan.transmisja.aktywna, false);
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  assert.ok(!atrapa.typyZadan.includes('GetStreamServiceSettings'));
});

test('Stop kończy też nagranie zaczęte osobno (samo „live stop” by je zostawiło); bez niczego — „Nic nie trwało”', async (t) => {
  const { atrapa, k0, k } = await gotowyDoStartu(t);
  const n = await S.nagraj(k);
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(k0.straznik[0].plakietkaPlik, k.s.plakietka);
  assert.ok(await S.transmituj(k, { potwierdzam: true }).then((w) => w.ok));
  const stop = await S.zatrzymaj(k);
  assert.ok(stop.linie.includes('Transmisja zakończona.'));
  assert.ok(stop.linie.some((l) => /^Nagranie zakończone:/.test(l)));
  assert.equal(atrapa.stan.nagranie.aktywne, false);
  const nic = await S.zatrzymaj(k);
  assert.equal(nic.ok, true);
  assert.match(nic.komunikat, /Nic nie trwało/);
  assert.deepEqual(nic.linie, []);
});

test('Stop z plikiem kamery: linie o obu plikach; plik kamery ma nazwę nagrania', async (t) => {
  const { atrapa, k } = await gotowyDoStartu(t);
  atrapa.stan.zapisKamery.nazwaPozniejS = 1;
  const n = await S.nagraj(k);
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.ok(n.linie.some((l) => /^Plik kamery: nagrywa/.test(l)), n.linie.join('\n'));
  const stop = await S.zatrzymaj(k);
  assert.equal(stop.ok, true, JSON.stringify(stop));
  assert.deepEqual(stop.ostrzezenia, []);
  assert.deepEqual(stop.linie.map((l) => l.replace(/: .*[\\/]/, ': ')), ['Nagranie zakończone: 2026-11-25 12-00-00.mkv.', 'Plik kamery: 2026-11-25 12-00-00.kamera.mp4.']);
  assert.equal(atrapa.stan.wejscia.get(ZAPIS.zrodlo).filtry.size, 0, 'po Stop filtra zapisu nie ma');
  assert.deepEqual(atrapa.naruszenia, []);
});

test('Stop bez OBS: wynik „OBS nie działa” ze wskazówką', async (t) => {
  const { k } = kontekst(t, null, { proces: false });
  const w = await S.zatrzymaj(k);
  assert.equal(w.ok, false);
  assert.match(w.kod, /^OBS_NIE/);
  assert.ok(w.wskazowka);
});

test('zrzutKadru: obraz z OBS jako data:image/png (plik runtime nadpisywany przy każdym odświeżeniu)', async (t) => {
  const { k } = await gotowyDoStartu(t);
  const a = await S.zrzutKadru(k);
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.match(a.dane.obraz, /^data:image\/png;base64,iVBORw0KGgo/);
  assert.ok(fs.existsSync(k.s.podglad));
  assert.equal((await S.zrzutKadru(k)).ok, true, 'drugi zrzut nadpisuje plik');
});

test('uruchomObs: przez explorer.exe na plik startowy, w tle; bez pliku startowego — odmowa i nic nie rusza', (t) => {
  const { k } = kontekst(t, null);
  const wywolania = [];
  const spawn = (plik, argumenty, opcje) => { wywolania.push({ plik, argumenty, opcje }); return { on() {}, unref() {} }; };
  const brak = S.uruchomObs(k.s, { spawn, systemRoot: 'C:\\Windows' });
  assert.equal(brak.kod, 'BRAK_PLIKU_STARTOWEGO');
  assert.equal(wywolania.length, 0);
  fs.mkdirSync(k.s.obs, { recursive: true });
  fs.writeFileSync(k.s.plikStartowy, '@echo off\r\n');
  const w = S.uruchomObs(k.s, { spawn, systemRoot: 'C:\\Windows' });
  assert.equal(w.ok, true);
  assert.deepEqual(wywolania.map((x) => [x.plik, x.argumenty]), [['C:\\Windows\\explorer.exe', [k.s.plikStartowy]]]);
  assert.equal(wywolania[0].opcje.detached, true);
});

test('kolejka: czynności idą jedna po drugiej, błąd jednej nie blokuje następnej', async () => {
  const w = S.kolejka();
  const slad = [];
  const pauza = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = w(async () => { slad.push('a+'); await pauza(30); slad.push('a-'); return 1; });
  const b = w(async () => { slad.push('b+'); throw new Error('b'); });
  const c = w(async () => { slad.push('c+'); return 3; });
  assert.equal(await a, 1);
  await assert.rejects(b, /b/);
  assert.equal(await c, 3);
  assert.deepEqual(slad, ['a+', 'a-', 'b+', 'c+']);
});

test('odswiezPlakietke: plik znaku życia powstaje i dostaje nowy czas zmiany', (t) => {
  const { k } = kontekst(t, null);
  S.odswiezPlakietke(k.s, new Date('2026-11-27T10:00:00Z'));
  const t1 = fs.statSync(k.s.plakietka).mtimeMs;
  fs.utimesSync(k.s.plakietka, new Date(t1 - 60_000), new Date(t1 - 60_000));
  S.odswiezPlakietke(k.s);
  assert.ok(fs.statSync(k.s.plakietka).mtimeMs > t1 - 30_000);
  assert.equal(S.LIMIT_PLAKIETKI_S, 20);
  assert.equal(S.OKRES_PLAKIETKI_MS, 2000);
});

// ---------------------------------------------------------------------------------------------
// stan dla okna głównego i plakietki

function monitorTestowy(k, zegar) {
  return new MonitorObs({ s: k.s, czyProcesDziala: k.czyProcesDziala, teraz: () => zegar.t, opcjeKlienta: { limitPolaczeniaMs: 1500 } });
}

test('MonitorObs: OBS nie działa — opis z „live stan” i „Uruchom OBS” tylko przy pliku startowym', async (t) => {
  const { k } = kontekst(t, null, { proces: false });
  const zegar = { t: 1_000 };
  const m = monitorTestowy(k, zegar);
  t.after(() => m.zamknij());
  let w = await m.krok();
  assert.equal(w.obs.stan, 'nie-dziala');
  assert.equal(w.obs.moznaUruchomic, false);
  assert.equal(w.cosTrwa, false);
  fs.mkdirSync(path.dirname(k.s.obsExe), { recursive: true });
  fs.writeFileSync(k.s.obsExe, '');
  fs.writeFileSync(k.s.plikStartowy, '');
  w = await m.krok();
  assert.equal(w.obs.kod, 'OBS_NIE_DZIALA');
  assert.equal(w.obs.komunikat, 'OBS nie działa.');
  assert.match(w.obs.wskazowka, /Uruchom OBS plikiem/);
  assert.equal(w.obs.moznaUruchomic, true);
  const o = opisMigawki(w);
  assert.equal(o.obs.tytul, 'OBS nie działa');
  assert.equal(o.obs.poziom, 'blad');
});

test('MonitorObs: OBS milczy (proces żyje, sterowanie nie odpowiada) — bez „Uruchom OBS”', async (t) => {
  const { k } = kontekst(t, null, { proces: true });
  const m = monitorTestowy(k, { t: 0 });
  const w = await m.krok();
  assert.equal(w.obs.stan, 'milczy');
  assert.equal(w.obs.moznaUruchomic, false);
  assert.match(w.obs.wskazowka, /Uruchom normalnie/);
  assert.equal(opisMigawki(w).obs.tytul, 'OBS milczy');
});

test('MonitorObs: transmisja i nagranie — czas, bitrate z przyrostu bajtów, zgubione klatki; hasło nigdzie', async (t) => {
  const atrapa = await zAtrapa(t, {
    przygotuj: (s) => {
      Object.assign(s.transmisja, { aktywna: true, startMs: Date.now() - 65_000, bajty: 1_000_000, klatki: 1950, zgubione: 3 });
      Object.assign(s.nagranie, { aktywne: true, startMs: Date.now() - 65_000, bajty: 50 * 1024 * 1024 });
    },
  });
  const { k } = kontekst(t, atrapa);
  const zegar = { t: 10_000 };
  const m = monitorTestowy(k, zegar);
  t.after(() => m.zamknij());
  let w = await m.krok();
  assert.equal(w.obs.stan, 'odpowiada');
  assert.equal(w.transmisja.trwa, true);
  assert.equal(w.transmisja.kbps, null, 'pierwszy odczyt — bitrate jeszcze nieznany');
  zegar.t += 1000;
  atrapa.stan.transmisja.bajty += 1_875_000; // 15 000 kb/s przez 1 s
  w = await m.krok();
  assert.equal(w.transmisja.kbps, 15_000);
  assert.equal(w.transmisja.zgubione, 3);
  assert.equal(w.cosTrwa, true);
  assert.ok(!JSON.stringify(w).includes(HASLO));
  const o = opisMigawki(w);
  assert.equal(o.plakietka.etykieta, 'NA ŻYWO');
  assert.equal(o.plakietka.dodatek, 'i nagrywanie lokalne');
  assert.match(o.plakietka.bitrate, /^15\s000 kb\/s$/);
  assert.match(o.plakietka.zgubione, /^3 klatek \(0,2%\)$/);
  assert.match(o.plakietka.czas, /^00:01:0[5-6]$/);
  assert.equal(o.plakietka.polaczenie.tekst, 'Połączenie z YouTube: dobre');
  assert.equal(o.linie.length, 2);
  assert.equal(m.klient.polaczony, true, 'jedno stałe połączenie');
  assert.equal(atrapa.liczbaPolaczen, 1);
});

test('MonitorObs: plik kamery obok nagrania — pole w migawce i linia w oknie głównym; plakietka bez zmian', async (t) => {
  const atrapa = await zAtrapa(t, {
    przygotuj: (s) => { Object.assign(s.nagranie, { aktywne: true, startMs: Date.now() - 5_000, bajty: 1024 * 1024 }); },
  });
  const { k } = kontekst(t, atrapa);
  const m = monitorTestowy(k, { t: 1_000 });
  t.after(() => m.zamknij());
  let w = await m.krok();
  assert.equal(w.nagranie.plikKamery, false, 'nagranie bez wyjścia wtyczki');
  const bez = opisMigawki(w);
  assert.equal(bez.linie.length, 1);

  atrapa.stan.zapisKamery.wyjscie = { nazwa: ZAPIS.filtr, zrodlo: ZAPIS.zrodlo, sciezka: 'x', aktywne: true, znikaO: 0 };
  w = await m.krok();
  assert.equal(w.nagranie.plikKamery, true);
  const o = opisMigawki(w);
  assert.deepEqual(o.linie.map((l) => l.split(':')[0]), ['Nagranie', 'Plik kamery']);
  assert.deepEqual(o.plakietka, { ...bez.plakietka, czas: o.plakietka.czas }, 'plakietka taka sama jak bez pliku kamery');
  assert.deepEqual(atrapa.zadaniaTypu('GetOutputStatus').map((z) => z.dane), [{ outputName: ZAPIS.filtr }, { outputName: ZAPIS.filtr }]);

  // nagranie skończone: monitor nie pyta już o wyjście wtyczki
  atrapa.stan.nagranie.aktywne = false;
  atrapa.stan.zapisKamery.wyjscie = null;
  w = await m.krok();
  assert.deepEqual([w.nagranie.trwa, w.nagranie.plikKamery], [false, false]);
  assert.equal(atrapa.zadaniaTypu('GetOutputStatus').length, 2);
  assert.equal(atrapa.liczbaPolaczen, 1);
});

test('MonitorObs: YouTube łączy ponownie; utrata kontaktu z OBS w trakcie — plakietka zostaje z ostatnimi wartościami', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { Object.assign(s.transmisja, { aktywna: true, startMs: Date.now(), laczyPonownie: true }); } });
  const { k } = kontekst(t, atrapa, { proces: true });
  const m = monitorTestowy(k, { t: 0 });
  t.after(() => m.zamknij());
  const w = await m.krok();
  assert.equal(opisMigawki(w).plakietka.polaczenie.tekst, 'YouTube: łączy ponownie…');
  await atrapa.stop();
  const utracone = await m.krok();
  assert.equal(utracone.polaczenie, 'utracone');
  assert.equal(utracone.cosTrwa, true);
  assert.equal(utracone.transmisja.trwa, true);
  const o = opisMigawki(utracone);
  assert.equal(o.plakietka.polaczenie.tekst, 'Brak kontaktu z OBS — łączę ponownie…');
  assert.equal(o.trwa.cokolwiek, true);
  const dalej = await m.krok();
  assert.equal(dalej.cosTrwa, true, 'kolejne odczyty bez OBS dalej trzymają plakietkę');
});

test('MonitorObs: OBS zamknięty w trakcie — nic już nie trwa, plakietka znika', async (t) => {
  const atrapa = await zAtrapa(t, { przygotuj: (s) => { Object.assign(s.nagranie, { aktywne: true, startMs: Date.now() }); } });
  const proces = { zyje: true };
  const { k } = kontekst(t, atrapa);
  k.czyProcesDziala = async () => proces.zyje;
  const m = monitorTestowy(k, { t: 0 });
  assert.equal((await m.krok()).cosTrwa, true);
  assert.equal(opisMigawki(m.ostatnia).plakietka.etykieta, 'NAGRYWANIE');
  await atrapa.stop();
  proces.zyje = false;
  const w = await m.krok();
  assert.equal(w.obs.stan, 'nie-dziala');
  assert.equal(w.cosTrwa, false);
});

test('MonitorObs: start potwierdzony przez polecenie, a OBS milknie przed pierwszym odczytem — „utracone”, plakietka zostaje', async (t) => {
  const { k } = kontekst(t, null, { proces: true });
  const m = monitorTestowy(k, { t: 0 });
  m.zaznaczStart({ nagranie: true });
  const w = await m.krok();
  assert.equal(w.polaczenie, 'utracone');
  assert.equal(w.cosTrwa, true);
  assert.equal(w.nagranie.trwa, true);
  assert.equal(w.transmisja.trwa, false);
  assert.equal(opisMigawki(w).plakietka.etykieta, 'NAGRYWANIE');
  assert.equal((await m.krok()).cosTrwa, true);

  const zamkniety = monitorTestowy(kontekst(t, null, { proces: false }).k, { t: 0 });
  zamkniety.zaznaczStart({ transmisja: true });
  assert.equal((await zamkniety.krok()).cosTrwa, false, 'OBS zamknięty — nic nie trwa');
  m.zaznaczStart({});
  assert.equal(m.start.nagranie, true, 'pusty start niczego nie zmienia');
});

test('MonitorObs: pierwszy udany odczyt kasuje zaznaczony start (liczy się to, co mówi OBS)', async (t) => {
  const atrapa = await zAtrapa(t);
  const { k } = kontekst(t, atrapa);
  const m = monitorTestowy(k, { t: 0 });
  t.after(() => m.zamknij());
  m.zaznaczStart({ transmisja: true });
  assert.equal((await m.krok()).cosTrwa, false);
  assert.equal(m.start, null);
});

test('start i nagraj z aplikacji: strażnik nie ruszył albo czuwa bez plakietki — odmowa, nic nie rusza w OBS', async (t) => {
  const { atrapa, k0, k } = await gotowyDoStartu(t);
  k0.uruchomStraznika = async () => ({ czuwa: false, uruchomiony: false, kod: 'STRAZNIK_NIE_RUSZYL', opis: 'Strażnik nie ruszył (test).', wskazowka: 'Sprawdź dziennik.' });
  const t1 = await S.transmituj(k, { potwierdzam: true, nagrywaj: true });
  assert.equal(t1.ok, false);
  assert.equal(t1.kod, 'STRAZNIK_NIE_RUSZYL');
  assert.equal(t1.komunikat, 'Strażnik nie ruszył (test).');
  const n1 = await S.nagraj(k);
  assert.equal(n1.kod, 'STRAZNIK_NIE_RUSZYL');
  assert.ok(!atrapa.typyZadan.includes('StartStream'));
  assert.ok(!atrapa.typyZadan.includes('StartRecord'));

  // prawdziwe uruchomStraznikaWTle: czuwa strażnik z wiersza poleceń (bez plakietki)
  const { uruchomStraznikaWTle } = await import('../src/straznik.js');
  fs.writeFileSync(k.s.straznik, JSON.stringify({ stan: 'czuwa', pid: process.pid, start: '12:00', limitDo: '16:00', plakietka: false, tetnoIso: new Date().toISOString() }));
  k0.uruchomStraznika = (o) => uruchomStraznikaWTle(k.s, o);
  const t2 = await S.transmituj(S.zPlakietka(k0), { potwierdzam: true });
  assert.equal(t2.kod, 'STRAZNIK_BEZ_PLAKIETKI');
  assert.match(t2.komunikat, /nie pilnuje plakietki aplikacji/);
  assert.ok(t2.wskazowka);
  assert.equal((await S.nagraj(S.zPlakietka(k0))).kod, 'STRAZNIK_BEZ_PLAKIETKI');
  assert.ok(!atrapa.typyZadan.includes('StartStream') && !atrapa.typyZadan.includes('StartRecord'));
});

// ---------------------------------------------------------------------------------------------
// okno wyboru obszaru: geometria i walidacja tym samym rachunkiem co `live obszar`

test('geometria: przeciągnięcie do prawej/dolnej krawędzi (wskaźnik najwyżej na ostatnim pikselu) daje cały ekran', () => {
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 0, y: 0 }, { x: 2559, y: 1079 }, { monitor: MONITOR }), { x: 0, y: 0, w: 2560, h: 1080 });
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 0, y: 32 }, { x: 2559, y: 1079 }, { monitor: MONITOR, krawedz: 1 }), { x: 0, y: 32, w: 2560, h: 1048 }, 'uchwyt: kotwica (0, 32)');
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 2559, y: 1079 }, { x: 0, y: 0 }, { monitor: MONITOR }), { x: 0, y: 0, w: 2560, h: 1080 }, 'od prawego dolnego rogu');
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 0, y: 0 }, { x: 2558, y: 1078 }, { monitor: MONITOR, krawedz: 2 }), { x: 0, y: 0, w: 2560, h: 1080 }, 'skala 200%: ostatni piksel to 2558');
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 0, y: 0 }, { x: 2557, y: 1077 }, { monitor: MONITOR }), { x: 0, y: 0, w: 2556, h: 1076 }, 'dalej od krawędzi — bez dosuwania');
  const g169 = G.prostokatZPrzeciagniecia({ x: 640, y: 0 }, { x: 2559, y: 1079 }, { proporcje169: true, monitor: MONITOR });
  assert.deepEqual(g169, { x: 640, y: 0, w: 1920, h: 1080 });
});

test('geometria: przeciąganie w dowolnych proporcjach (boki parzyste), z Shift dokładnie 16:9, w granicach ekranu', () => {
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 100, y: 50 }, { x: 1101, y: 707 }, { monitor: MONITOR }), { x: 100, y: 50, w: 1000, h: 656 });
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 1100, y: 700 }, { x: 99, y: 43 }, { monitor: MONITOR }), { x: 100, y: 44, w: 1000, h: 656 });
  const r169 = G.prostokatZPrzeciagniecia({ x: 0, y: 0 }, { x: 1000, y: 300 }, { proporcje169: true, monitor: MONITOR });
  assert.deepEqual(r169, { x: 0, y: 0, w: 992, h: 558 });
  assert.equal(G.czy16na9(r169), true);
  assert.deepEqual(G.prostokatZPrzeciagniecia({ x: 2000, y: 500 }, { x: 9999, y: 9999 }, { monitor: MONITOR }), { x: 2000, y: 500, w: 560, h: 580 });
  assert.deepEqual(G.wymusMinimum({ x: 2500, y: 1000, w: 10, h: 10 }, { monitor: MONITOR, kotwica: { x: 2500, y: 1000 } }), { x: 2240, y: 900, w: 320, h: 180 });
  assert.deepEqual(G.przesun({ x: 10, y: 10, w: 2552, h: 1000 }, 50, 500, MONITOR), { x: 8, y: 80, w: 2552, h: 1000 });
  assert.equal(G.opisProporcji({ w: 2552, h: 1000 }), '2,55 : 1');
  assert.equal(G.opisProporcji({ w: 1920, h: 1080 }), '16:9');
});

test('ocenObszar: obszar z LocalCam — pas 440 px, kamera 676×380, tekst u kursanta 75% / 100%', () => {
  const o = G.ocenObszar({ x: 0, y: 32, w: 2552, h: 1000 }, MONITOR, { rozmiar: 'pas', pozycja: 'prawo' });
  assert.equal(o.ok, true);
  assert.deepEqual(o.tekst, { laptop: '75%', monitor: '100%' });
  assert.deepEqual([o.kadr.pas.h, o.kadr.kamera.w, o.kadr.kamera.h, o.kadr.kamera.x, o.kadr.kamera.y], [440, 676, 380, 1854, 1030]);
  assert.ok(o.linie.includes('Pas pod obszarem: 440 px.'));
  const caly = G.ocenObszar({ x: 0, y: 0, w: 2560, h: 1080 }, MONITOR, null);
  assert.equal(caly.ok, true);
  assert.ok(caly.linie.includes('Kamera: wyłączona.'));
});

test('ocenObszar: odrzuca tak jak „live obszar” — poza ekranem, za duży na kadr, za niski pas, za mały', () => {
  const poza = G.ocenObszar({ x: 1000, y: 0, w: 1920, h: 1080 }, MONITOR, {});
  assert.equal(poza.kod, 'POZA_MONITOREM');
  const duzy = { w: 3840, h: 2160 };
  const zaSzeroki = G.ocenObszar({ x: 0, y: 0, w: 2600, h: 1000 }, duzy, {});
  assert.equal(zaSzeroki.kod, 'OBSZAR_ZA_DUZY');
  assert.match(zaSzeroki.komunikat, /nie mieści się w kadrze 2560×1440 piksel w piksel/);
  const wysoki = G.ocenObszar({ x: 0, y: 0, w: 1920, h: 1300 }, duzy, { rozmiar: 'pas' });
  assert.equal(wysoki.kod, 'PAS_ZA_NISKI');
  assert.match(wysoki.komunikat, /Zmniejsz wysokość obszaru albo wyłącz kamerę/);
  assert.equal(G.ocenObszar({ x: 0, y: 0, w: 1920, h: 1300 }, duzy, null).ok, true, 'bez kamery pas nie jest potrzebny');
  assert.equal(G.ocenObszar({ x: 0, y: 0, w: 300, h: 300 }, MONITOR, {}).kod, 'ZA_MALY');
  // ten sam komunikat co polecenie
  return import('../src/kadr.js').then(({ policzKadr }) => {
    assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 1920, h: 1300 }, monitor: duzy, kamera: { rozmiar: 'pas' } }), { message: wysoki.komunikat });
  });
});

test('presety: zapisany, ostatni z LocalCam, cały ekran, bez paska zadań, lewa i prawa 1920×1080; tylko te na ekranie', () => {
  const p = G.presety(MONITOR, { obecny: { x: 0, y: 32, w: 2552, h: 1000 }, localcam: { x: 0, y: 32, w: 2552, h: 1000 } });
  assert.deepEqual(p.map((x) => x.id), ['obecny', 'localcam', 'caly-ekran', 'bez-paska', 'lewa', 'prawa']);
  assert.deepEqual(p.find((x) => x.id === 'bez-paska'), { id: 'bez-paska', nazwa: 'Bez paska zadań', dopisek: 'obszar roboczy', x: 0, y: 0, w: 2560, h: 1032 });
  assert.deepEqual(p.find((x) => x.id === 'prawa'), { id: 'prawa', nazwa: 'Prawa 16:9', dopisek: '1920 × 1080', x: 640, y: 0, w: 1920, h: 1080 });
  assert.equal(p.find((x) => x.id === 'localcam').nazwa, 'Ostatni z LocalCam');
  const maly = G.presety({ w: 1920, h: 1080 }, { localcam: { x: 0, y: 32, w: 2552, h: 1000 } });
  assert.deepEqual(maly.map((x) => x.id), ['caly-ekran', 'bez-paska']);
  for (const x of p) assert.equal(G.ocenObszar(x, MONITOR, { rozmiar: 'pas' }).ok, true, x.id);
});

// ---------------------------------------------------------------------------------------------
// okna, kanały, protokół, strony

class AtrapaOkna {
  static ostatnie = null;
  constructor(opcje) { this.opcje = opcje; this.slad = []; AtrapaOkna.ostatnie = this; }
  setContentProtection(v) { this.slad.push(['setContentProtection', v]); }
  setAlwaysOnTop(v, poziom) { this.slad.push(['setAlwaysOnTop', v, poziom]); }
  removeMenu() { this.slad.push(['removeMenu']); }
  loadURL(u) { this.slad.push(['loadURL', u]); }
  show() { this.slad.push(['show']); }
}

test('okna: izolacja, piaskownica, bez Node, preload most.cjs; każde wykluczone z przechwytywania PRZED treścią i pokazaniem', () => {
  assert.deepEqual(Object.keys(OKNA).sort(), ['glowne', 'obszar', 'plakietka', 'podglad']);
  assert.ok(fs.existsSync(PRELOAD));
  for (const nazwa of Object.keys(OKNA)) {
    const o = opcjeOkna(nazwa, { granice: { x: 1, y: 2, width: 3, height: 4 } });
    assert.equal(o.show, false, nazwa);
    assert.equal(o.x, 1);
    const wp = o.webPreferences;
    assert.deepEqual([wp.contextIsolation, wp.sandbox, wp.nodeIntegration, wp.nodeIntegrationInWorker, wp.webSecurity], [true, true, false, false, true], nazwa);
    assert.equal(wp.preload, PRELOAD);
    assert.deepEqual(wp.additionalArguments, [`--live-okno=${nazwa}`]);

    const okno = utworzOkno(AtrapaOkna, nazwa);
    const kroki = okno.slad.map((k) => k[0]);
    assert.deepEqual(okno.slad[0], ['setContentProtection', true], nazwa);
    assert.ok(kroki.indexOf('setContentProtection') < kroki.indexOf('loadURL'), nazwa);
    assert.ok(!kroki.includes('show'), `${nazwa}: utworzOkno nie pokazuje okna`);
    assert.equal(okno.slad.at(-1)[1], `app://live/${OKNA[nazwa].plik}`);
  }
  assert.deepEqual(utworzOkno(AtrapaOkna, 'plakietka').slad[1], ['setAlwaysOnTop', true, 'screen-saver']);
  assert.deepEqual(utworzOkno(AtrapaOkna, 'obszar').slad[1], ['setAlwaysOnTop', true, 'screen-saver']);
  assert.equal(opcjeOkna('plakietka').webPreferences.backgroundThrottling, false, 'znak życia plakietki nie może zwalniać');
  assert.equal(opcjeOkna('plakietka').skipTaskbar, true);
  assert.deepEqual(polozeniePlakietki({ x: 0, y: 0, width: 2560, height: 1032 }), { x: 2244, y: 16, width: 300, height: 112 });
});

test('kanały: lista w preloadzie = lista w procesie głównym; plakietka nie zaczyna transmisji, okno obszaru nie zatrzymuje', () => {
  const most = fs.readFileSync(PRELOAD, 'utf8');
  const blok = (nazwa) => [...most.match(new RegExp(`const ${nazwa} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(blok('KANALY'), Object.keys(KANALY).sort());
  assert.deepEqual(blok('ZDARZENIA'), [...ZDARZENIA].sort());
  assert.match(most, /contextBridge\.exposeInMainWorld\('live'/);
  assert.equal(czyWolno('transmisja:start', 'glowne'), true);
  for (const okno of ['plakietka', 'obszar', 'podglad', null, 'nieznane']) assert.equal(czyWolno('transmisja:start', okno), false, String(okno));
  assert.equal(czyWolno('stop', 'plakietka'), true);
  assert.equal(czyWolno('stop', 'obszar'), false);
  assert.equal(czyWolno('plakietka:zyje', 'glowne'), false);
  assert.equal(czyWolno('__proto__', 'glowne'), false);
  // proces główny rejestruje tylko kanały z listy, a każdy z listy jest zarejestrowany
  const glowny = fs.readFileSync(path.join(REPO, 'aplikacja', 'glowny', 'index.js'), 'utf8');
  const zarejestrowane = [...glowny.matchAll(/obsluz\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(zarejestrowane, Object.keys(KANALY).sort());
});

test('protokół app://live: tylko strony okien, geometria i src/kadr.js; „..”, obcy host i inne pliki — 404; ścisła CSP', async () => {
  assert.equal(plikDlaAdresu('app://live/aplikacja/okna/glowne/index.html', REPO), path.join(REPO, 'aplikacja', 'okna', 'glowne', 'index.html'));
  assert.equal(plikDlaAdresu('app://live/src/kadr.js', REPO), path.join(REPO, 'src', 'kadr.js'));
  assert.ok(plikDlaAdresu('app://live/aplikacja/wspolne/geometria-obszaru.js', REPO));
  for (const zly of [
    'app://live/src/obs.js', 'app://live/runtime/obs-haslo.txt', 'app://live/aplikacja/wspolne/sterowanie.js',
    'app://live/aplikacja/okna/../../runtime/obs-haslo.txt', 'app://live/aplikacja/okna/%2e%2e/%2e%2e/src/obs.js',
    'app://live/aplikacja/okna/glowne/..%5C..%5C..%5Csrc%5Cobs.js', 'app://inny/aplikacja/okna/glowne/index.html',
    'file:///C:/dev/budujemyai-live/src/kadr.js', 'app://live/package.json', 'nie adres',
  ]) assert.equal(plikDlaAdresu(zly, REPO), null, zly);
  const ok = await obsluzZadanie(new Request('app://live/aplikacja/okna/glowne/index.html'), REPO);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-security-policy'), CSP);
  assert.match(CSP, /script-src 'self'(;|$)/);
  assert.match(CSP, /connect-src 'none'/);
  assert.equal((await obsluzZadanie(new Request('app://live/runtime/obs-haslo.txt'), REPO)).status, 404);
});

test('strony okien: wszystkie odnośniki i importy prowadzą do plików dostępnych przez app://live; bez skryptów w treści HTML', () => {
  const okna = path.join(REPO, 'aplikacja', 'okna');
  const sprawdzone = [];
  const adresDla = (plikZrodla, ref) => (ref.startsWith('/') ? `app://live${ref}` : new URL(ref, `app://live/${path.relative(REPO, plikZrodla).replaceAll('\\', '/')}`).href);
  const nazwyEksportow = (plik) => new Set([...fs.readFileSync(plik, 'utf8').matchAll(/export (?:async )?(?:function|const|class|let) (\w+)/g)].map((m) => m[1]));
  for (const nazwa of Object.keys(OKNA)) {
    const html = path.join(REPO, ...OKNA[nazwa].plik.split('/'));
    const tresc = fs.readFileSync(html, 'utf8');
    assert.doesNotMatch(tresc, /<script(?![^>]*\bsrc=)[^>]*>/, `${nazwa}: skrypt w treści HTML (CSP go zablokuje)`);
    assert.doesNotMatch(tresc, /\son[a-z]+=/i, `${nazwa}: atrybut on…=`);
    assert.doesNotMatch(tresc, /\sstyle=/i, `${nazwa}: atrybut style= (CSP)`);
    for (const [, ref] of tresc.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const plik = plikDlaAdresu(adresDla(html, ref), REPO);
      assert.ok(plik && fs.existsSync(plik), `${nazwa}: ${ref}`);
      sprawdzone.push(plik);
    }
  }
  // importy w skryptach stron: plik istnieje, jest dostępny, a importowane nazwy są eksportowane
  for (const js of sprawdzone.filter((p) => p.endsWith('.js'))) {
    for (const [, nazwy, ref] of fs.readFileSync(js, 'utf8').matchAll(/import (?:\{([^}]*)\}|\* as \w+) from '([^']+)'/g)) {
      const plik = plikDlaAdresu(adresDla(js, ref), REPO);
      assert.ok(plik && fs.existsSync(plik), `${path.relative(REPO, js)}: ${ref}`);
      const eksporty = nazwyEksportow(plik);
      for (const n of (nazwy ?? '').split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        assert.ok(eksporty.has(n), `${path.relative(REPO, js)}: ${n} z ${ref}`);
      }
    }
  }
  assert.ok(fs.existsSync(path.join(okna, 'wspolne.css')));
});

test('proces główny: importowane nazwy istnieją w modułach (bez uruchamiania Electrona)', async () => {
  const plik = path.join(REPO, 'aplikacja', 'glowny', 'index.js');
  const tresc = fs.readFileSync(plik, 'utf8');
  let sprawdzone = 0;
  for (const [, nazwy, gwiazdka, ref] of tresc.matchAll(/import (?:\{([^}]*)\}|\* as (\w+)) from '([^']+)'/g)) {
    if (!ref.startsWith('.')) continue;
    const modul = await import(new URL(ref, `file:///${plik.replaceAll('\\', '/')}`).href);
    if (gwiazdka) { assert.ok(Object.keys(modul).length > 0, ref); sprawdzone++; continue; }
    for (const n of nazwy.split(',').map((x) => x.trim()).filter(Boolean)) {
      assert.ok(n in modul, `${n} z ${ref}`);
      sprawdzone++;
    }
  }
  assert.ok(sprawdzone >= 10);
  const S2 = await import('../aplikacja/wspolne/sterowanie.js');
  for (const n of [...tresc.matchAll(/\bS\.(\w+)/g)].map((m) => m[1])) assert.equal(typeof S2[n], 'function', `S.${n}`);
});

// ---------------------------------------------------------------------------------------------
// pliki startowe

test('Transmisja na zywo.cmd i skrypt skrótu: ASCII, końce wierszy CRLF; cmd uruchamia electron.exe z repo', () => {
  for (const plik of ['Transmisja na zywo.cmd', path.join('narzedzia', 'skrot-na-pulpicie.ps1')]) {
    const b = fs.readFileSync(path.join(REPO, plik));
    assert.ok(b.every((x) => x < 0x80), `${plik}: tylko ASCII`);
    const t = b.toString('latin1');
    assert.equal((t.match(/\r\n/g) ?? []).length, (t.match(/\n/g) ?? []).length, `${plik}: każdy wiersz CRLF`);
  }
  const cmd = fs.readFileSync(path.join(REPO, 'Transmisja na zywo.cmd'), 'latin1');
  assert.match(cmd, /node_modules\\electron\\dist\\electron\.exe/);
  assert.match(cmd, /SET "ELECTRON_RUN_AS_NODE="\r\nSTART "" "%ELECTRON%" "%REPO%\."/, 'zmienna z powłoki rodzica nie może zrobić z aplikacji zwykłego Node');
  const ps1 = fs.readFileSync(path.join(REPO, 'narzedzia', 'skrot-na-pulpicie.ps1'), 'latin1');
  assert.match(ps1, /\[char\]0x017C/);
  assert.match(ps1, /AppData/, 'odmawia zapisu do AppData (kontener)');
});

test('ikona: własny plik ICO (9 rozmiarów, 256 jako PNG), zgodny z generatorem; package.json: electron 45.3.2, start', () => {
  const ico = fs.readFileSync(path.join(REPO, 'aplikacja', 'zasoby', 'transmisja.ico'));
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 9, 0]);
  assert.ok(ico.equals(plikIco()), 'plik w repo = wynik generatora');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.equal(pkg.devDependencies.electron, '45.3.2');
  assert.equal(pkg.main, 'aplikacja/glowny/index.js');
  assert.equal(pkg.scripts.start, 'electron .');
  assert.ok(fs.existsSync(path.join(REPO, pkg.main)));
});
