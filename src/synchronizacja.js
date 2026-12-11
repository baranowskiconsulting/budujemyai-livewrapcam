// src/synchronizacja.js — pomiar przesunięcia między głównym nagraniem a plikiem kamery po dźwięku.
//
// Oba pliki niosą tę samą ścieżkę dźwięku OBS (ścieżka 1), więc korelacja ich dźwięku ma jeden ostry szczyt.
// Kolejność: pierwsze przybliżenie z różnicy długości plików, korelacja zgrubna (1 kHz, ±3 s), doprecyzowanie
// (16 kHz, ±15 ms), drugi pomiar przy końcu pliku (dryf). Znak: czas w głównym = czas w kamerze + przesunięcie.
//
// ffprobe i ffmpeg idą przez k.uruchomProgram (argumenty jako tablica). Nic stąd nie rzuca: brak programu, błąd albo
// limit czasu dają wynik z `metoda: 'brak'` i powodem, a cisza — przybliżenie z długości (`metoda: 'dlugosc'`).

/** Liczby pomiaru. */
export const POMIAR = Object.freeze({
  /** Najdłuższy porównywany fragment dźwięku. */
  oknoS: 20,
  /** Krok zgrubny: częstotliwość i zakres szukania wokół przybliżenia z długości. */
  zgrubnieHz: 1000, zakresS: 3,
  /** Krok dokładny wokół wyniku zgrubnego. */
  dokladnieHz: 16000, zakresDokladnyS: 0.015,
  /** Od tej długości pliku kamery mierzymy w dwóch miejscach (początek i koniec); krótszy plik — jeden pomiar. */
  dwaOknaOdS: 8,
  /** Poniżej tej długości nie mierzymy po dźwięku. */
  minCzasS: 1.5,
  /** Najmniejszy współczynnik korelacji i najmniejsza przewaga nad drugim szczytem, żeby wynik uznać. */
  progWspolczynnika: 0.5, progPrzewagi: 0.05,
  /** Średnia energia próbki (skala −1…1), poniżej której fragment to cisza. */
  progCiszy: 1e-10,
  limitProgramuMs: 60000,
});

const liczbaLubNull = (v) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== '' && Number.isFinite(n) ? n : null;
};

/** „30/1” albo „30000/1001” jako liczba klatek na sekundę. */
function ulamek(tekst) {
  const m = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(String(tekst ?? ''));
  if (!m || Number(m[2]) === 0) return null;
  return Math.round((Number(m[1]) / Number(m[2])) * 1000) / 1000;
}

/** Uruchamia program z kontekstu i sprowadza wynik do {ok, stdout} albo {ok: false, powod}. */
async function program(k, plik, argumenty) {
  if (typeof k?.uruchomProgram !== 'function') return { ok: false, powod: 'narzędzie nie ma jak uruchomić programu' };
  let r;
  try {
    r = await k.uruchomProgram(plik, argumenty, { limitMs: POMIAR.limitProgramuMs });
  } catch (e) {
    return { ok: false, powod: String(e?.message ?? e) };
  }
  if (r.kod !== 0) return { ok: false, powod: r.blad ?? (String(r.stderr ?? '').trim().split('\n').pop() || `kod ${r.kod}`) };
  return { ok: true, stdout: r.stdout };
}

/**
 * Opis pliku wideo z ffprobe.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} plik
 * @returns {Promise<{ok: true, czasS: number|null, wideo: {szer: number, wys: number, kls: number|null, kodek: string}|null,
 *   dzwiek: {probkowanie: number|null, kanaly: number|null, kodek: string}|null} | {ok: false, powod: string}>}
 */
export async function sonda(k, plik) {
  const r = await program(k, k.s.ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', plik]);
  if (!r.ok) return { ok: false, powod: r.powod };
  let j;
  try { j = JSON.parse(r.stdout.toString('utf8')); } catch { return { ok: false, powod: 'ffprobe zwrócił nieczytelny wynik' }; }
  const strumienie = Array.isArray(j?.streams) ? j.streams : [];
  const v = strumienie.find((s) => s.codec_type === 'video');
  const a = strumienie.find((s) => s.codec_type === 'audio');
  return {
    ok: true,
    czasS: liczbaLubNull(j?.format?.duration) ?? liczbaLubNull(v?.duration) ?? liczbaLubNull(a?.duration),
    wideo: v ? { szer: Number(v.width) || 0, wys: Number(v.height) || 0, kls: ulamek(v.avg_frame_rate) ?? ulamek(v.r_frame_rate), kodek: String(v.codec_name ?? '') } : null,
    // startS: o ile dźwięk zaczyna się po początku pliku (ffmpeg nie dopełnia tej przerwy ciszą przy dekodowaniu)
    dzwiek: a ? {
      probkowanie: liczbaLubNull(a.sample_rate), kanaly: liczbaLubNull(a.channels), kodek: String(a.codec_name ?? ''),
      startS: Math.max(0, (liczbaLubNull(a.start_time) ?? 0) - (liczbaLubNull(j?.format?.start_time) ?? 0)),
    } : null,
  };
}

/**
 * Fragment dźwięku pliku jako próbki mono w skali −1…1.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} plik
 * @param {{odS: number, czasS: number, hz: number}} o
 * @returns {Promise<{ok: true, probki: Float32Array} | {ok: false, powod: string}>}
 */
export async function dekodujPcm(k, plik, { odS, czasS, hz }) {
  const r = await program(k, k.s.ffmpeg, [
    '-v', 'error', '-nostdin', '-ss', odS.toFixed(6), '-t', czasS.toFixed(6), '-i', plik,
    '-vn', '-map', '0:a:0', '-ac', '1', '-ar', String(hz), '-f', 's16le', '-threads', '1', 'pipe:1',
  ]);
  if (!r.ok) return { ok: false, powod: r.powod };
  const n = Math.floor(r.stdout.length / 2);
  const probki = new Float32Array(n);
  for (let i = 0; i < n; i++) probki[i] = r.stdout.readInt16LE(2 * i) / 32768;
  return { ok: true, probki };
}

/**
 * Korelacja wzajemna: szuka przesunięcia L (w próbkach), przy którym a[i] najlepiej pasuje do b[i + L].
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @param {number} minLag @param {number} maxLag zakres L (całkowite; mogą być ujemne)
 * @param {number} [odstep] ile próbek wokół szczytu nie liczy się jako „drugi szczyt”
 * @returns {{lag: number, wspolczynnik: number, drugi: number}|null} null = cisza albo brak wspólnego fragmentu;
 *   `wspolczynnik` −1…1 (1 = identyczne), `drugi` = najlepszy wynik poza sąsiedztwem szczytu
 */
export function korelacja(a, b, minLag, maxLag, odstep = 3) {
  const n = a.length, m = b.length;
  if (n === 0 || m === 0 || maxLag < minLag) return null;
  // sumy kwadratów narastająco: energia dowolnego odcinka w jednym odejmowaniu
  const ea = new Float64Array(n + 1), eb = new Float64Array(m + 1);
  for (let i = 0; i < n; i++) ea[i + 1] = ea[i] + a[i] * a[i];
  for (let i = 0; i < m; i++) eb[i + 1] = eb[i] + b[i] * b[i];
  if (ea[n] <= POMIAR.progCiszy * n || eb[m] <= POMIAR.progCiszy * m) return null;

  const minWspolne = Math.max(1, Math.floor(n / 2));
  const wyniki = new Float64Array(maxLag - minLag + 1).fill(Number.NaN);
  let najlepszy = null;
  for (let L = minLag; L <= maxLag; L++) {
    const i0 = Math.max(0, -L), i1 = Math.min(n, m - L); // a[i] ↔ b[i + L] dla i w [i0, i1)
    if (i1 - i0 < minWspolne) continue;
    const energia = (ea[i1] - ea[i0]) * (eb[i1 + L] - eb[i0 + L]);
    if (!(energia > 0)) continue;
    let s = 0;
    for (let i = i0; i < i1; i++) s += a[i] * b[i + L];
    const r = s / Math.sqrt(energia);
    wyniki[L - minLag] = r;
    if (!najlepszy || r > najlepszy.wspolczynnik) najlepszy = { lag: L, wspolczynnik: r };
  }
  if (!najlepszy) return null;
  let drugi = -1;
  for (let L = minLag; L <= maxLag; L++) {
    const r = wyniki[L - minLag];
    if (!Number.isNaN(r) && Math.abs(L - najlepszy.lag) > odstep && r > drugi) drugi = r;
  }
  return { ...najlepszy, drugi };
}

/**
 * Pomiar w jednym miejscu pliku kamery: zgrubnie, potem dokładnie.
 * @returns {Promise<{dS: number, wspolczynnik: number, drugi: number} | {niepewne: true} | {blad: string}>}
 */
async function pomiarOkna(k, plikGlowny, plikKamery, { startKam: chcianyStart, okno, d0, zakresS, dzwiekOdGl = 0, dzwiekOdKam = 0 }) {
  // Próbka i pliku kamery (czas startKam + i/hz) odpowiada próbce i + L głównego: D = L/hz + startGl − startKam.
  // Żaden fragment nie zaczyna się przed pierwszą próbką dźwięku pliku: ffmpeg nie dopełnia ciszą przerwy między
  // początkiem pliku a początkiem dźwięku, więc „próbka 0” wypadłaby później, niż zakładamy, i wynik byłby przesunięty.
  const startKam = Math.max(chcianyStart, dzwiekOdKam);
  const hz = POMIAR.zgrubnieHz;
  const startGl = Math.max(dzwiekOdGl, startKam + d0 - zakresS);
  const kam = await dekodujPcm(k, plikKamery, { odS: startKam, czasS: okno, hz });
  if (!kam.ok) return { blad: kam.powod };
  const gl = await dekodujPcm(k, plikGlowny, { odS: startGl, czasS: okno + 2 * zakresS, hz });
  if (!gl.ok) return { blad: gl.powod };
  const srodek = Math.round((startKam + d0 - startGl) * hz);
  const z = Math.round(zakresS * hz);
  const r1 = korelacja(kam.probki, gl.probki, srodek - z, srodek + z, Math.round(0.005 * hz));
  if (!r1 || r1.wspolczynnik < POMIAR.progWspolczynnika || r1.wspolczynnik - r1.drugi < POMIAR.progPrzewagi) return { niepewne: true };
  const d1 = r1.lag / hz + startGl - startKam;

  const hz2 = POMIAR.dokladnieHz;
  const z2 = POMIAR.zakresDokladnyS;
  const startGl2 = Math.max(dzwiekOdGl, startKam + d1 - z2);
  const kam2 = await dekodujPcm(k, plikKamery, { odS: startKam, czasS: okno, hz: hz2 });
  if (!kam2.ok) return { blad: kam2.powod };
  const gl2 = await dekodujPcm(k, plikGlowny, { odS: startGl2, czasS: okno + 2 * z2, hz: hz2 });
  if (!gl2.ok) return { blad: gl2.powod };
  const srodek2 = Math.round((startKam + d1 - startGl2) * hz2);
  const zz = Math.round(z2 * hz2);
  const r2 = korelacja(kam2.probki, gl2.probki, srodek2 - zz, srodek2 + zz, zz);
  // gdy krok dokładny nic nie dał (np. sam szum powyżej 500 Hz), zostaje wynik zgrubny (dokładność 1 ms)
  if (!r2 || r2.wspolczynnik < POMIAR.progWspolczynnika) return { dS: d1, wspolczynnik: r1.wspolczynnik, drugi: r1.drugi };
  return { dS: r2.lag / hz2 + startGl2 - startKam, wspolczynnik: r2.wspolczynnik, drugi: r1.drugi };
}

const zaokr = (v, miejsca) => Math.round(v * 10 ** miejsca) / 10 ** miejsca;

/**
 * Mierzy przesunięcie między plikami: czas w głównym = czas w kamerze + przesuniecieMs.
 * @param {import('./polaczenie.js').Kontekst} k
 * @param {string} plikGlowny
 * @param {string} plikKamery
 * @param {{sondaGlowny?: Awaited<ReturnType<typeof sonda>>, sondaKamery?: Awaited<ReturnType<typeof sonda>>}} [o] gotowe opisy plików
 * @returns {Promise<{metoda: 'dzwiek'|'dlugosc'|'brak', przesuniecieMs: number|null, pewnosc: 'wysoka'|'srednia'|'niska'|'brak',
 *   wspolczynnik: number|null, dryfMs: number|null, powod: string|null}>}
 */
export async function zmierzPrzesuniecie(k, plikGlowny, plikKamery, { sondaGlowny = null, sondaKamery = null } = {}) {
  const brak = (powod) => ({ metoda: 'brak', przesuniecieMs: null, pewnosc: 'brak', wspolczynnik: null, dryfMs: null, powod });
  try {
    const g = sondaGlowny ?? await sonda(k, plikGlowny);
    if (!g.ok) return brak(`nie odczytałem głównego pliku (${g.powod})`);
    const c = sondaKamery ?? await sonda(k, plikKamery);
    if (!c.ok) return brak(`nie odczytałem pliku kamery (${c.powod})`);
    if (!(g.czasS > 0) || !(c.czasS > 0)) return brak('ffprobe nie podał długości plików');

    // Plik kamery rusza chwilę po głównym i kończy się razem z nim, więc różnica długości ≈ przesunięcie.
    const d0 = g.czasS - c.czasS;
    const zDlugosci = (powod) => ({ metoda: 'dlugosc', przesuniecieMs: zaokr(d0 * 1000, 0), pewnosc: 'niska', wspolczynnik: null, dryfMs: null, powod });
    if (!g.dzwiek || !c.dzwiek) return zDlugosci('jeden z plików nie ma dźwięku');
    if (c.czasS < POMIAR.minCzasS) return zDlugosci('nagranie za krótkie na pomiar po dźwięku');

    const dwa = c.czasS >= POMIAR.dwaOknaOdS;
    const okno = Math.min(POMIAR.oknoS, dwa ? c.czasS / 2 - 0.25 : c.czasS - 0.2);
    // oba okna (początek i koniec) mierzone tak samo, z tą samą poprawką na początek dźwięku — dryf to ich różnica
    const o = { okno, d0, zakresS: POMIAR.zakresS, dzwiekOdGl: g.dzwiek.startS ?? 0, dzwiekOdKam: c.dzwiek.startS ?? 0 };
    const pomiary = [];
    const miejsca = dwa ? [0, c.czasS - okno - 0.25] : [0];
    for (const startKam of miejsca) {
      const p = await pomiarOkna(k, plikGlowny, plikKamery, { ...o, startKam });
      if (p.blad) return brak(p.blad);
      pomiary.push(p.niepewne ? null : p);
    }
    if (dwa && pomiary.every((p) => p === null)) {
      // cisza na początku i na końcu — jeszcze środek
      const p = await pomiarOkna(k, plikGlowny, plikKamery, { ...o, startKam: (c.czasS - okno) / 2 });
      if (p.blad) return brak(p.blad);
      pomiary.push(p.niepewne ? null : p);
    }
    const dobre = pomiary.filter(Boolean);
    if (dobre.length === 0) return zDlugosci('dźwięk nie dał jednoznacznego wyniku (cisza albo powtarzalny sygnał)');

    const glowny = dobre[0];
    const dryfMs = pomiary[0] && pomiary[1] ? zaokr((pomiary[1].dS - pomiary[0].dS) * 1000, 2) : null;
    const przewaga = glowny.wspolczynnik - glowny.drugi;
    const pewna = glowny.wspolczynnik >= 0.8 && przewaga >= 0.1 && (dryfMs === null || Math.abs(dryfMs) <= 5);
    return {
      metoda: 'dzwiek',
      przesuniecieMs: zaokr(glowny.dS * 1000, 2),
      pewnosc: pewna ? 'wysoka' : 'srednia',
      wspolczynnik: zaokr(glowny.wspolczynnik, 3),
      dryfMs,
      powod: null,
    };
  } catch (e) {
    return brak(`błąd pomiaru: ${e?.message ?? e}`);
  }
}
