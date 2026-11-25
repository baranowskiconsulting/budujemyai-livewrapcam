// testy/pomoc/kontekst.js — kontekst poleceń dla testów: foldery tymczasowe, atrapa OBS, skrócone czekanie.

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

/**
 * Kontekst poleceń: runtime i „folder OBS” w folderze tymczasowym, adres atrapy, czekanie skrócone do 150 ms.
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
  return {
    s,
    baza,
    straznik,
    czyProcesDziala: async () => proces,
    czekaj: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 150))),
    teraz: () => Date.now(),
    uruchomStraznika: async (opcje) => {
      straznik.push(opcje);
      return { uruchomiony: true, pid: 1, opis: 'Strażnik (atrapa) uruchomiony.' };
    },
    opcjeKlienta: { limitPolaczeniaMs: 1500 },
  };
}
