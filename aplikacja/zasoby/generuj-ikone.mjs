#!/usr/bin/env node
// aplikacja/zasoby/generuj-ikone.mjs — ikona aplikacji „Transmisja na żywo” (wzorzec: LocalCam
// zasoby/ikona/generuj-ikony.mjs, uproszczony). Własny, prosty znak bez cudzych marek: ciemny zaokrąglony kwadrat,
// czerwona kropka „na żywo” i jasny pierścień wokół niej. Bez zależności, antyaliasing 8×8 próbek na piksel.
// ICO: 16, 20, 24, 32, 40, 48, 64, 128 jako 32-bitowe BMP i 256 jako PNG. Wynik deterministyczny.
//   node aplikacja/zasoby/generuj-ikone.mjs [--folder <folder>]   → transmisja.ico; na stdout JSON (ASCII)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROZMIARY = Object.freeze([16, 20, 24, 32, 40, 48, 64, 128, 256]);
export const PLIK = 'transmisja.ico';

const KOLORY = Object.freeze({
  tlo: [0x11, 0x18, 0x27],
  pierscien: [0xe8, 0xed, 0xf6],
  czerwony: [0xef, 0x44, 0x44],
});
const PROBKI = 8;

function wZaokraglonymKwadracie(x, y, s, r) {
  const qx = Math.max(r - x, 0, x - (s - r));
  const qy = Math.max(r - y, 0, y - (s - r));
  return qx * qx + qy * qy <= r * r;
}

/** Ikona s×s jako RGBA (bez premultiplikacji). @param {number} s */
export function rysujIkone(s) {
  const wynik = new Uint8Array(s * s * 4);
  const c = s / 2;
  const kropka = 0.2 * s;
  const pierscien = { wew: 0.29 * s, zew: 0.36 * s };
  for (let py = 0; py < s; py++) {
    for (let px = 0; px < s; px++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let jy = 0; jy < PROBKI; jy++) {
        for (let jx = 0; jx < PROBKI; jx++) {
          const x = px + (jx + 0.5) / PROBKI;
          const y = py + (jy + 0.5) / PROBKI;
          if (!wZaokraglonymKwadracie(x, y, s, 0.22 * s)) continue;
          const d = Math.hypot(x - c, y - c);
          const kol = d <= kropka ? KOLORY.czerwony : d >= pierscien.wew && d <= pierscien.zew ? KOLORY.pierscien : KOLORY.tlo;
          sr += kol[0]; sg += kol[1]; sb += kol[2]; sa += 1;
        }
      }
      const i = (py * s + px) * 4;
      if (sa > 0) {
        wynik[i] = Math.round(sr / sa);
        wynik[i + 1] = Math.round(sg / sa);
        wynik[i + 2] = Math.round(sb / sa);
        wynik[i + 3] = Math.round((sa / (PROBKI * PROBKI)) * 255);
      }
    }
  }
  return wynik;
}

const TABLICA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bufor) {
  let c = 0xffffffff;
  for (const b of bufor) c = TABLICA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function kawalek(typ, dane) {
  const dl = Buffer.alloc(4); dl.writeUInt32BE(dane.length);
  const td = Buffer.concat([Buffer.from(typ, 'ascii'), dane]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([dl, td, crc]);
}

/** PNG RGBA 8 bitów. */
export function png(s, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const surowe = Buffer.alloc(s * (s * 4 + 1));
  for (let y = 0; y < s; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * s * 4, s * 4).copy(surowe, y * (s * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    kawalek('IHDR', ihdr), kawalek('IDAT', zlib.deflateSync(surowe, { level: 9 })), kawalek('IEND', Buffer.alloc(0)),
  ]);
}

/** Wpis ICO jako DIB: BITMAPINFOHEADER, piksele BGRA od dołu, maska AND (1 = przezroczysty). */
function bmpIco(s, rgba) {
  const naglowek = Buffer.alloc(40);
  const wierszMaski = Math.ceil(s / 32) * 4;
  naglowek.writeUInt32LE(40, 0);
  naglowek.writeInt32LE(s, 4);
  naglowek.writeInt32LE(s * 2, 8);
  naglowek.writeUInt16LE(1, 12);
  naglowek.writeUInt16LE(32, 14);
  naglowek.writeUInt32LE(s * s * 4 + wierszMaski * s, 20);
  const piksele = Buffer.alloc(s * s * 4);
  const maska = Buffer.alloc(wierszMaski * s);
  for (let y = 0; y < s; y++) {
    const yb = s - 1 - y;
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, o = (yb * s + x) * 4;
      piksele[o] = rgba[i + 2]; piksele[o + 1] = rgba[i + 1]; piksele[o + 2] = rgba[i]; piksele[o + 3] = rgba[i + 3];
      if (rgba[i + 3] === 0) maska[yb * wierszMaski + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([naglowek, piksele, maska]);
}

/** Bajty pliku ICO. */
export function plikIco() {
  const obrazy = ROZMIARY.map((s) => { const rgba = rysujIkone(s); return { s, dane: s >= 256 ? png(s, rgba) : bmpIco(s, rgba) }; });
  const naglowek = Buffer.alloc(6);
  naglowek.writeUInt16LE(1, 2); naglowek.writeUInt16LE(obrazy.length, 4);
  let przesuniecie = 6 + 16 * obrazy.length;
  const wpisy = obrazy.map(({ s, dane }) => {
    const w = Buffer.alloc(16);
    w[0] = s >= 256 ? 0 : s; w[1] = s >= 256 ? 0 : s;
    w.writeUInt16LE(1, 4); w.writeUInt16LE(32, 6);
    w.writeUInt32LE(dane.length, 8); w.writeUInt32LE(przesuniecie, 12);
    przesuniecie += dane.length;
    return w;
  });
  return Buffer.concat([naglowek, ...wpisy, ...obrazy.map((o) => o.dane)]);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const i = process.argv.indexOf('--folder');
  const folder = path.resolve(i >= 0 ? process.argv[i + 1] : path.dirname(fileURLToPath(import.meta.url)));
  fs.mkdirSync(folder, { recursive: true });
  const dane = plikIco();
  const plik = path.join(folder, PLIK);
  fs.writeFileSync(plik, dane);
  process.stdout.write(`${JSON.stringify({ ok: true, plik, bajty: dane.length }).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`);
}
