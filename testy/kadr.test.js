// Testy rachunku kadru. Wartości oczekiwane są wypisane RĘCZNIE (policzone na kartce z reguł w planie, w decyzji
// Daniela ze STOP 0 i w LocalCam), a nie tym samym kodem. Osobno testy niezmienników: całkowite współrzędne, obszar 1:1,
// nic nie jest ucinane.
//
// Układ jeden (STOP 0, 2026-11-25): pas na dole, obszar u góry 1:1, kamera w pasie, domyślnie po prawej na całą
// wysokość pasa minus marginesy; margines = parzysta(0,03·wys. obszaru), wysokość = pas − 2·margines,
// szerokość = parzysta(wysokość·16/9), promień rogu = round(0,06·krótszy bok).
import test from 'node:test';
import assert from 'node:assert/strict';

import { KADR, policzKadr, skalaTekstuUWidza, skaleTekstu, parzysta, opisKadru, procent, BladKadru } from '../src/kadr.js';

const MONITOR = { w: 2560, h: 1080 };
const CALY_EKRAN = { x: 0, y: 0, w: 2560, h: 1080 };
const Z_LOCALCAM = { x: 0, y: 32, w: 2552, h: 1000 }; // ostatni obszar z LocalCam (2026-11-25)

const bladKadru = (kod) => (e) => e instanceof BladKadru && e.kod === kod;
const kameraDla = (obszar, kamera) => policzKadr({ obszar, monitor: MONITOR, kamera }).kamera;

// ---------------------------------------------------------------------------------------------
// Wartości z próbek STOP 0

test('obszar z LocalCam 2552×1000: obszar na x = 4, przycięcie 0/32/8/48, pas 440 px', () => {
  const k = policzKadr({ obszar: Z_LOCALCAM, monitor: MONITOR });
  assert.deepEqual(k.kadr, { W: 2560, H: 1440 });
  assert.deepEqual(k.ekran, { przyciecie: { lewo: 0, gora: 32, prawo: 8, dol: 48 }, x: 4, y: 0, w: 2552, h: 1000 });
  assert.deepEqual(k.pas, { x: 0, y: 1000, w: 2560, h: 440 });
});

test('obszar 2552×1000, kamera domyślna: 676×380 w punkcie (1854, 1030), promień 23 (wartości z próbek STOP 0)', () => {
  // margines = parzysta(30) = 30; wysokość = 440 − 60 = 380; szerokość = parzysta(675,6) = 676
  // x = 2560 − 30 − 676 = 1854; y = 1000 + 30 = 1030; promień = round(0,06·380 = 22,8) = 23
  const k = policzKadr({ obszar: Z_LOCALCAM, monitor: MONITOR });
  assert.deepEqual(k.kamera, { x: 1854, y: 1030, w: 676, h: 380, promien: 23, rozmiar: 'pas', pozycja: 'prawo' });
});

test('obszar 2552×1000, kamera na cały pas pośrodku i po lewej', () => {
  assert.deepEqual(kameraDla(Z_LOCALCAM, { pozycja: 'srodek' }), { x: 942, y: 1030, w: 676, h: 380, promien: 23, rozmiar: 'pas', pozycja: 'srodek' });
  assert.deepEqual(kameraDla(Z_LOCALCAM, { pozycja: 'lewo' }), { x: 30, y: 1030, w: 676, h: 380, promien: 23, rozmiar: 'pas', pozycja: 'lewo' });
});

test('cały monitor 2560×1080: obszar w punkcie (0, 0) bez przycięcia, pas 360 px, kamera 526×296 w punkcie (2002, 1112)', () => {
  // margines = parzysta(32,4) = 32; wysokość = 360 − 64 = 296; szerokość = parzysta(526,2) = 526
  // x = 2560 − 32 − 526 = 2002; y = 1080 + 32 = 1112; promień = round(17,76) = 18
  const k = policzKadr({ obszar: CALY_EKRAN, monitor: MONITOR });
  assert.deepEqual(k.ekran, { przyciecie: { lewo: 0, gora: 0, prawo: 0, dol: 0 }, x: 0, y: 0, w: 2560, h: 1080 });
  assert.deepEqual(k.pas, { x: 0, y: 1080, w: 2560, h: 360 });
  assert.deepEqual(k.kamera, { x: 2002, y: 1112, w: 526, h: 296, promien: 18, rozmiar: 'pas', pozycja: 'prawo' });
});

// ---------------------------------------------------------------------------------------------
// Wysokość kamery jako ustawienie

test('obszar 2552×1000, wysokości S/M/L = 200, 250, 334 px, kamera wyśrodkowana w pionie pasa', () => {
  // S: 1000/5 = 200 → 356×200, y = 1000 + (440 − 200)/2 = 1120, x = 2560 − 30 − 356 = 2174, promień 12
  // M: 1000/4 = 250 → 444×250, y = 1000 + 95 = 1095, x = 2086, promień 15
  // L: 1000/3 = 333,3 → 334 → 594×334, y = 1000 + 53 = 1053, x = 1936, promień round(20,04) = 20
  assert.deepEqual(kameraDla(Z_LOCALCAM, { rozmiar: 'S' }), { x: 2174, y: 1120, w: 356, h: 200, promien: 12, rozmiar: 'S', pozycja: 'prawo' });
  assert.deepEqual(kameraDla(Z_LOCALCAM, { rozmiar: 'M' }), { x: 2086, y: 1095, w: 444, h: 250, promien: 15, rozmiar: 'M', pozycja: 'prawo' });
  assert.deepEqual(kameraDla(Z_LOCALCAM, { rozmiar: 'L' }), { x: 1936, y: 1053, w: 594, h: 334, promien: 20, rozmiar: 'L', pozycja: 'prawo' });
  // S pośrodku: x = (2560 − 356)/2 = 1102
  assert.deepEqual(kameraDla(Z_LOCALCAM, { rozmiar: 'S', pozycja: 'srodek' }), { x: 1102, y: 1120, w: 356, h: 200, promien: 12, rozmiar: 'S', pozycja: 'srodek' });
});

test('cały monitor: L (360 px) nie mieści się w pasie i zostaje zmniejszona do 296 px; M i S bez zmian', () => {
  assert.deepEqual(kameraDla(CALY_EKRAN, { rozmiar: 'L' }), { x: 2002, y: 1112, w: 526, h: 296, promien: 18, rozmiar: 'L', pozycja: 'prawo' });
  // M: 1080/4 = 270 → 480×270, y = 1080 + 45 = 1125, x = 2560 − 32 − 480 = 2048, promień round(16,2) = 16
  assert.deepEqual(kameraDla(CALY_EKRAN, { rozmiar: 'M' }), { x: 2048, y: 1125, w: 480, h: 270, promien: 16, rozmiar: 'M', pozycja: 'prawo' });
  // S: 1080/5 = 216 → 384×216, y = 1080 + 72 = 1152, środek: x = 1088, promień round(12,96) = 13
  assert.deepEqual(kameraDla(CALY_EKRAN, { rozmiar: 'S', pozycja: 'srodek' }), { x: 1088, y: 1152, w: 384, h: 216, promien: 13, rozmiar: 'S', pozycja: 'srodek' });
});

test('kamera null = bez kamery, pas zostaje', () => {
  const k = policzKadr({ obszar: CALY_EKRAN, monitor: MONITOR, kamera: null });
  assert.equal(k.kamera, null);
  assert.deepEqual(k.pas, { x: 0, y: 1080, w: 2560, h: 360 });
});

// ---------------------------------------------------------------------------------------------
// Położenie obszaru

test('obszar 1920×1080 z prawej strony monitora: wyśrodkowany w kadrze (x = 320), przycięcie z lewej 640', () => {
  const k = policzKadr({ obszar: { x: 640, y: 0, w: 1920, h: 1080 }, monitor: MONITOR });
  assert.deepEqual(k.ekran, { przyciecie: { lewo: 640, gora: 0, prawo: 0, dol: 0 }, x: 320, y: 0, w: 1920, h: 1080 });
  // kamera trzyma margines od krawędzi kadru, nie obszaru
  assert.deepEqual(k.kamera, { x: 2002, y: 1112, w: 526, h: 296, promien: 18, rozmiar: 'pas', pozycja: 'prawo' });
});

test('nieparzysta szerokość obszaru też daje całkowitą pozycję', () => {
  const k = policzKadr({ obszar: { x: 1, y: 0, w: 2551, h: 1000 }, monitor: MONITOR });
  assert.deepEqual(k.ekran.przyciecie, { lewo: 1, gora: 0, prawo: 8, dol: 80 });
  assert.equal(k.ekran.x, 4); // (2560 − 2551)/2 = 4,5 → 4
});

// ---------------------------------------------------------------------------------------------
// Odmowy: nigdy ucinanie

test('pas za niski na kamerę: PAS_ZA_NISKI zamiast ucinania; bez kamery ten sam obszar przechodzi', () => {
  const monitor1440 = { w: 2560, h: 1440 };
  // pas 40 px, margines parzysta(42) = 42 → brak miejsca
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 2560, h: 1400 }, monitor: monitor1440 }), bladKadru('PAS_ZA_NISKI'));
  // pas 140 px, margines parzysta(39) = 40 → zostaje 60 px < 90
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 2560, h: 1300 }, monitor: monitor1440 }), bladKadru('PAS_ZA_NISKI'));
  // pas 200 px, margines parzysta(37,2) = 38 → kamera 220×124 w punkcie (2302, 1278), promień round(7,44) = 7
  assert.deepEqual(policzKadr({ obszar: { x: 0, y: 0, w: 2560, h: 1240 }, monitor: monitor1440 }).kamera,
    { x: 2302, y: 1278, w: 220, h: 124, promien: 7, rozmiar: 'pas', pozycja: 'prawo' });
  assert.equal(policzKadr({ obszar: { x: 0, y: 0, w: 2560, h: 1400 }, monitor: monitor1440, kamera: null }).pas.h, 40);
});

test('obszar wychodzący poza monitor: POZA_MONITOREM (bez cichego przycinania)', () => {
  assert.throws(() => policzKadr({ obszar: { x: 100, y: 0, w: 2500, h: 1000 }, monitor: MONITOR }), bladKadru('POZA_MONITOREM'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 100, w: 1920, h: 1000 }, monitor: MONITOR }), bladKadru('POZA_MONITOREM'));
});

test('obszar większy niż kadr: OBSZAR_ZA_DUZY (bez zmniejszania)', () => {
  const duzy = { w: 3840, h: 2160 };
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 3000, h: 1000 }, monitor: duzy }), bladKadru('OBSZAR_ZA_DUZY'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 2000, h: 1500 }, monitor: duzy }), bladKadru('OBSZAR_ZA_DUZY'));
});

test('złe dane: ułamki, liczby ujemne, braki, nieznana wysokość i pozycja kamery', () => {
  assert.throws(() => policzKadr({ obszar: { x: 0.5, y: 0, w: 1920, h: 1080 }, monitor: MONITOR }), bladKadru('ZLE_DANE'));
  assert.throws(() => policzKadr({ obszar: { x: -1, y: 0, w: 1920, h: 1080 }, monitor: MONITOR }), bladKadru('ZLE_DANE'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 0, h: 1080 }, monitor: MONITOR }), bladKadru('ZLE_DANE'));
  assert.throws(() => policzKadr({ obszar: { x: 0, y: 0, w: 1920 }, monitor: MONITOR }), bladKadru('ZLE_DANE'));
  assert.throws(() => policzKadr({ obszar: CALY_EKRAN, monitor: null }), bladKadru('ZLE_DANE'));
  assert.throws(() => policzKadr({ obszar: CALY_EKRAN, monitor: MONITOR, kamera: { rozmiar: 'XL' } }), bladKadru('ZLA_KAMERA'));
  assert.throws(() => policzKadr({ obszar: CALY_EKRAN, monitor: MONITOR, kamera: { pozycja: 'gora' } }), bladKadru('ZLA_KAMERA'));
});

// ---------------------------------------------------------------------------------------------
// Skala tekstu u widza

test('skala tekstu przy 1:1: 75% na laptopie 1920×1080, 100% na monitorze 2560×1440', () => {
  assert.equal(skalaTekstuUWidza({ W: 1920, H: 1080 }), 0.75);
  assert.equal(skalaTekstuUWidza({ W: 2560, H: 1440 }), 1);
  assert.deepEqual(skaleTekstu(), { laptop: 0.75, monitor: 1 });
  assert.deepEqual(policzKadr({ obszar: Z_LOCALCAM, monitor: MONITOR }).tekst, { laptop: 0.75, monitor: 1 });
  assert.equal(procent(0.75), '75%');
});

test('skala tekstu: 4K daje 150%, ekran 1280×1024 ogranicza szerokość do 50%; złe dane dają błąd', () => {
  assert.equal(skalaTekstuUWidza({ W: 3840, H: 2160 }), 1.5);
  assert.equal(skalaTekstuUWidza({ W: 1280, H: 1024 }), 0.5);
  assert.throws(() => skalaTekstuUWidza({ W: 0, H: 1080 }), bladKadru('ZLE_DANE'));
  assert.throws(() => skalaTekstuUWidza(null), bladKadru('ZLE_DANE'));
});

// ---------------------------------------------------------------------------------------------
// Niezmienniki dla wielu obszarów

const OBSZARY = [
  CALY_EKRAN, Z_LOCALCAM,
  { x: 0, y: 0, w: 1920, h: 1080 }, { x: 640, y: 0, w: 1920, h: 1080 }, { x: 0, y: 0, w: 1280, h: 720 },
  { x: 3, y: 7, w: 1313, h: 739 }, { x: 320, y: 180, w: 320, h: 180 }, { x: 0, y: 40, w: 2554, h: 1034 },
  { x: 1000, y: 100, w: 801, h: 601 }, { x: 2238, y: 0, w: 322, h: 1080 },
];

const calkowite = (o, nazwa) => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') assert.ok(Number.isInteger(v), `${nazwa}.${k} = ${v} nie jest liczbą całkowitą`);
  }
};

test('niezmienniki: całkowite współrzędne, obszar 1:1 w całości w kadrze, kamera w pasie, nic nie ucięte', () => {
  for (const obszar of OBSZARY) {
    for (const rozmiar of ['pas', 'S', 'M', 'L']) {
      for (const pozycja of ['prawo', 'srodek', 'lewo']) {
        const k = policzKadr({ obszar, monitor: MONITOR, kamera: { rozmiar, pozycja } });
        const e = k.ekran, p = e.przyciecie, c = k.kamera;
        const opis = `${JSON.stringify(obszar)} ${rozmiar} ${pozycja}`;
        calkowite(p, 'przyciecie');
        calkowite(e, 'ekran');
        calkowite(c, 'kamera');
        // przycięcie zostawia dokładnie obszar, a obraz w kadrze ma jego rozmiar (1:1)
        assert.equal(p.lewo, obszar.x, opis);
        assert.equal(p.gora, obszar.y, opis);
        assert.equal(MONITOR.w - p.lewo - p.prawo, obszar.w, opis);
        assert.equal(MONITOR.h - p.gora - p.dol, obszar.h, opis);
        assert.deepEqual([e.w, e.h, e.y], [obszar.w, obszar.h, 0], opis);
        assert.ok(e.x >= 0 && e.x + e.w <= KADR.W, opis);
        assert.ok(Math.abs(e.x - (KADR.W - e.w - e.x)) <= 1, `obszar wyśrodkowany w poziomie: ${opis}`);
        // kamera cała w pasie, o parzystych wymiarach, nie zasłania obszaru
        assert.deepEqual(k.pas, { x: 0, y: obszar.h, w: KADR.W, h: KADR.H - obszar.h }, opis);
        assert.ok(c.x >= 0 && c.x + c.w <= KADR.W && c.y >= k.pas.y && c.y + c.h <= KADR.H, `kamera poza pasem: ${opis}`);
        assert.equal(c.w % 2, 0, opis);
        assert.equal(c.h % 2, 0, opis);
        assert.ok(c.promien > 0 && c.promien < c.h / 2, opis);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Drobiazgi

test('parzysta: zaokrągla do najbliższej liczby parzystej, bez −0', () => {
  assert.equal(parzysta(333.33), 334);
  assert.equal(parzysta(675.56), 676);
  assert.equal(parzysta(32.4), 32);
  assert.ok(Object.is(parzysta(-0.4), 0));
});

test('opisKadru: wiersze po polsku z obszarem 1:1, pasem, kamerą i skalą tekstu', () => {
  const tekst = opisKadru(policzKadr({ obszar: Z_LOCALCAM, monitor: MONITOR })).join('\n');
  assert.match(tekst, /piksel w piksel: 2552×1000 od punktu \(4, 0\)/);
  assert.match(tekst, /Pas pod obszarem: 440 px/);
  assert.match(tekst, /Kamera po prawej: 676×380 od punktu \(1854, 1030\), promień rogu 23 px/);
  assert.match(tekst, /75% na laptopie/);
  assert.match(tekst, /100% na monitorze/);
});
