// aplikacja/glowny/protokol.js — strony okien pod adresem app://live/<ścieżka względem repo> (wzorzec: LocalCam
// aplikacja/glowny/protokol.js, uproszczony). Tylko pliki z białej listy, bez „..”, z typem MIME i ścisłą CSP:
// skrypty i style wyłącznie z app://live, obrazy także data: (podgląd kadru), żadnych połączeń sieciowych z okien.

import fs from 'node:fs';
import path from 'node:path';

export const SCHEMAT = 'app';
export const HOST = 'live';
export const ZRODLO = `${SCHEMAT}://${HOST}`;

/** Pliki i foldery repo widoczne dla okien (folder kończy się „/”). */
export const DOZWOLONE = Object.freeze([
  'aplikacja/okna/',
  'aplikacja/wspolne/geometria-obszaru.js',
  'src/kadr.js',
  'aplikacja/zasoby/',
]);

export const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
});

export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const NAGLOWKI = Object.freeze({
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
});

/**
 * Plik dla adresu app://live/… albo null (obcy host, „..”, plik spoza listy, nieznany typ).
 * @param {string} adres
 * @param {string} repo folder repo
 */
export function plikDlaAdresu(adres, repo) {
  let u;
  try { u = new URL(adres); } catch { return null; }
  if (u.protocol !== `${SCHEMAT}:` || u.host !== HOST) return null;
  let rel;
  try { rel = decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch { return null; }
  if (!rel || rel.includes('\\') || rel.split('/').some((c) => c === '..' || c === '.' || c === '')) return null;
  if (!DOZWOLONE.some((d) => (d.endsWith('/') ? rel.startsWith(d) : rel === d))) return null;
  if (!MIME[path.extname(rel).toLowerCase()]) return null;
  const plik = path.resolve(repo, ...rel.split('/'));
  if (!plik.startsWith(path.resolve(repo) + path.sep)) return null;
  return plik;
}

/**
 * Obsługa żądania protokołu (protocol.handle).
 * @param {Request} zadanie
 * @param {string} repo
 * @returns {Promise<Response>}
 */
export async function obsluzZadanie(zadanie, repo) {
  const plik = plikDlaAdresu(zadanie.url, repo);
  if (!plik) return new Response('Nie znaleziono', { status: 404, headers: { ...NAGLOWKI, 'content-type': 'text/plain; charset=utf-8' } });
  try {
    const tresc = await fs.promises.readFile(plik);
    return new Response(tresc, { status: 200, headers: { ...NAGLOWKI, 'content-type': MIME[path.extname(plik).toLowerCase()] } });
  } catch {
    return new Response('Nie znaleziono', { status: 404, headers: { ...NAGLOWKI, 'content-type': 'text/plain; charset=utf-8' } });
  }
}
