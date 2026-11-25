// src/proces.js — czy proces OBS istnieje. Tylko odczyt listy procesów (tasklist); narzędzie NIGDY nie zamyka OBS.

import { execFile } from 'node:child_process';
import path from 'node:path';

export const NAZWA_PROCESU_OBS = 'obs64.exe';

/**
 * Czy działa proces obs64.exe. Zwraca null, gdy nie da się tego ustalić.
 * @param {{wykonaj?: (plik: string, argumenty: string[]) => Promise<string>}} [o] podmiana w testach
 * @returns {Promise<boolean|null>}
 */
export async function czyObsDziala({ wykonaj = wykonajPolecenie } = {}) {
  if (process.platform !== 'win32' && wykonaj === wykonajPolecenie) return null;
  const tasklist = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe');
  try {
    const wynik = await wykonaj(tasklist, ['/FI', `IMAGENAME eq ${NAZWA_PROCESU_OBS}`, '/FO', 'CSV', '/NH']);
    return wynik.toLowerCase().includes(NAZWA_PROCESU_OBS);
  } catch {
    return null;
  }
}

function wykonajPolecenie(plik, argumenty) {
  return new Promise((resolve, reject) => {
    execFile(plik, argumenty, { windowsHide: true, timeout: 5000 }, (blad, stdout) => (blad ? reject(blad) : resolve(String(stdout))));
  });
}

/**
 * Czy proces o danym PID istnieje (sygnał 0 niczego nie wysyła — tylko sprawdza). Służy strażnikowi, nie OBS.
 * @param {number} pid
 */
export function czyProcesZyje(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}
