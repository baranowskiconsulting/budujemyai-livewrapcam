// testy/pomoc/kontekst.js — kontekst poleceń dla testów: foldery tymczasowe, atrapa OBS, skrócone czekanie,
// udawane ffprobe i ffmpeg (żadnych prawdziwych procesów).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { sciezki } from '../../src/ustawienia.js';

/** Nowy pusty folder tymczasowy, usuwany po teście. */
export function folderTymczasowy(t, nazwa = 'live-test-') {
  const f = fs.mkdtempSync(path.join(os.tmpdir(), nazwa));
  t.after(() => fs.rmSync(f, { recursive: true, force: true }));
  return f;
}

/** Częstotliwość wspólnej osi czasu udawanego dźwięku. */
const HZ_BAZOWE = 16000;

/** Szum o stałym ziarnie: wartość −1…1 dla próbki nr n wspólnej osi czasu (ta sama w każdym pliku). */
function szum(n) {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x = (x ^ (x >>> 16)) >>> 0;
  return (x / 0xffffffff) * 2 - 1;
}

/**
 * Udawane ffprobe i ffmpeg dla k.uruchomProgram. Opis plików w `media` (klucz: nazwa pliku małymi literami):
 * { czasS, szer, wys, kls, kodek, dzwiek: true, cisza: false, poczatekS, okresS } — `poczatekS` to chwila na wspólnej
 * osi czasu, w której zaczyna się plik (główne nagranie 0, plik kamery np. 0.233): dźwięk każdego pliku to ten sam szum
 * ze wspólnej osi, więc korelacja znajduje różnicę początków. `okresS` zamienia szum w sygnał powtarzalny.
 * Plik bez opisu musi istnieć na dysku; dostaje wtedy wartości domyślne (kamera: 2560×1440, start 0,233 s po głównym).
 * @returns {{wywolania: Array<{program: string, argumenty: string[]}>, media: Record<string, object>, brak: boolean, limit: boolean, uruchom: Function}}
 */
export function udawaneProgramy() {
  const p = {
    /** Wszystkie wywołania po kolei. */
    wywolania: [],
    media: {},
    /** true = programów nie ma na komputerze (ENOENT). */
    brak: false,
    /** true = program nie kończy w czasie. */
    limit: false,
    domyslne(plik) {
      const kamera = /\.kamera(-\d+)?\.mp4$/i.test(plik);
      return kamera
        ? { czasS: 9.767, szer: 2560, wys: 1440, kls: 30, kodek: 'h264', dzwiek: true, cisza: false, poczatekS: 0.233 }
        : { czasS: 10, szer: 1920, wys: 1080, kls: 30, kodek: 'h264', dzwiek: true, cisza: false, poczatekS: 0 };
    },
    opis(plik) {
      const wlasny = p.media[path.basename(plik).toLowerCase()];
      if (wlasny) return { ...p.domyslne(plik), ...wlasny };
      return fs.existsSync(plik) ? p.domyslne(plik) : null;
    },
    async uruchom(program, argumenty) {
      p.wywolania.push({ program, argumenty: [...argumenty] });
      if (p.brak) return { kod: null, stdout: Buffer.alloc(0), stderr: '', blad: `nie znaleziono programu ${program}` };
      if (p.limit) return { kod: null, stdout: Buffer.alloc(0), stderr: '', blad: `program ${program} nie skończył w 60000 ms` };
      const arg = (nazwa) => { const i = argumenty.indexOf(nazwa); return i === -1 ? null : argumenty[i + 1]; };
      const sonda = /ffprobe/i.test(path.basename(program));
      const plik = sonda ? argumenty.at(-1) : arg('-i');
      const m = p.opis(plik);
      if (!m) return { kod: 1, stdout: Buffer.alloc(0), stderr: `${plik}: No such file or directory\n` };
      if (sonda) {
        const streams = [{ codec_type: 'video', codec_name: m.kodek, width: m.szer, height: m.wys, avg_frame_rate: `${m.kls}/1`, r_frame_rate: `${m.kls}/1` }];
        // `startDzwiekuS` — dźwięk zaczyna się tyle po początku pliku (ffmpeg nie dopełnia tej przerwy ciszą)
        if (m.dzwiek) streams.push({ codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2, start_time: (m.startDzwiekuS ?? 0).toFixed(6) });
        return { kod: 0, stdout: Buffer.from(JSON.stringify({ streams, format: { duration: String(m.czasS) } })), stderr: '' };
      }
      if (!m.dzwiek) return { kod: 1, stdout: Buffer.alloc(0), stderr: 'Stream map \'0:a:0\' matches no streams.\n' };
      const chcianeOd = Number(arg('-ss') ?? 0), hz = Number(arg('-ar'));
      // jak prawdziwy ffmpeg: pierwsza próbka to pierwsza próbka dźwięku nie wcześniejsza niż -ss, bez dopełniania ciszą
      const od = Math.max(chcianeOd, m.startDzwiekuS ?? 0);
      const czas = Number(arg('-t') ?? m.czasS) - (od - chcianeOd);
      const krok = HZ_BAZOWE / hz; // całkowity dla 1000 i 16000 Hz
      const n = Math.max(0, Math.round(Math.min(czas, m.czasS - od) * hz));
      const start = Math.round((m.poczatekS + od) * HZ_BAZOWE);
      const okres = m.okresS ? Math.round(m.okresS * HZ_BAZOWE) : 0;
      const wyjscie = Buffer.alloc(n * 2);
      for (let i = 0; i < n && !m.cisza; i++) {
        let s = 0;
        for (let j = 0; j < krok; j++) {
          const nr = start + i * krok + j;
          s += szum(okres ? ((nr % okres) + okres) % okres : nr);
        }
        wyjscie.writeInt16LE(Math.round((s / Math.sqrt(krok)) * 0.25 * 32767), i * 2);
      }
      return { kod: 0, stdout: wyjscie, stderr: '' };
    },
  };
  return p;
}

/**
 * Kontekst poleceń: runtime i „folder OBS” w folderze tymczasowym, adres atrapy, czekanie skrócone do 150 ms,
 * ffprobe i ffmpeg udawane (`k.programy`).
 * @param {import('node:test').TestContext} t
 * @param {{adres?: string, proces?: boolean|null, localcam?: object|null}} [o]
 */
export function kontekstTestowy(t, { adres = 'ws://127.0.0.1:9', proces = true, localcam = null } = {}) {
  const baza = folderTymczasowy(t);
  const plikLocalcam = path.join(baza, 'localcam-ustawienia.json');
  if (localcam) fs.writeFileSync(plikLocalcam, JSON.stringify(localcam, null, 2));
  const s = sciezki({
    LIVE_RUNTIME: path.join(baza, 'runtime'),
    LIVE_OBS: path.join(baza, 'obs'),
    LIVE_ADRES: adres,
    LIVE_LOCALCAM_USTAWIENIA: plikLocalcam,
  });
  /** Wywołania strażnika (zamiast prawdziwego procesu) i ich kolejność względem żądań atrapy. */
  const straznik = [];
  const programy = udawaneProgramy();
  return {
    s,
    baza,
    straznik,
    programy,
    czyProcesDziala: async () => proces,
    czekaj: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 150))),
    teraz: () => Date.now(),
    uruchomStraznika: async (opcje) => {
      straznik.push(opcje);
      return { uruchomiony: true, pid: 1, opis: 'Strażnik (atrapa) uruchomiony.' };
    },
    uruchomProgram: (program, argumenty, opcje) => programy.uruchom(program, argumenty, opcje),
    opcjeKlienta: { limitPolaczeniaMs: 1500 },
  };
}
