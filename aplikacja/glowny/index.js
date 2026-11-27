// aplikacja/glowny/index.js — proces główny aplikacji „Transmisja na żywo” (Electron 45, czysty JS ESM).
// Cienka warstwa: okna, kanały IPC i pętla stanu. Każda czynność to wywołanie tego samego polecenia co `live`
// (aplikacja/wspolne/sterowanie.js), stan OBS liczy aplikacja/wspolne/monitor.js, napisy aplikacja/wspolne/opis.js.
//
// Bezpieczeństwo:
// - okna: contextIsolation, sandbox, bez Node, jeden preload (most.cjs), strony tylko z app://live, ścisła CSP,
//   bez nawigacji, bez nowych okien, bez uprawnień (kamera, mikrofon, ekran — nic nie jest potrzebne);
// - kanały IPC: każdy kanał ma listę okien, które mogą go wywołać (kanaly.js);
// - hasło obs-websocket czytają tylko moduły z src\ w procesie głównym; do okien i dziennika trafiają wyłącznie wyniki
//   poleceń (te same, które `live` wypisuje w konsoli) i napisy stanu;
// - transmisja: tylko z okna głównego, tylko z `potwierdzam: true` po oknie potwierdzenia, a w procesie i tak przez
//   `live start --potwierdzam` z jego kontrolą przed startem;
// - plakietka: dopóki coś trwa, jest na ekranie (zawsze na wierzchu, niewidoczna w przechwytywaniu) i co 2 s odświeża
//   znak życia; strażnik uruchomiony przez aplikację kończy transmisję i nagranie po 20 s bez niego.

import { app, BrowserWindow, ipcMain, protocol, screen, session } from 'electron';
import fs from 'node:fs';

import { kontekstDomyslny } from '../../src/polaczenie.js';
import { MonitorObs } from '../wspolne/monitor.js';
import { opisMigawki } from '../wspolne/opis.js';
import * as S from '../wspolne/sterowanie.js';
import { czyWolno, KANALY } from './kanaly.js';
import { IKONA, OKNA, REPO, polozeniePlakietki, utworzOkno } from './okna.js';
import { obsluzZadanie, SCHEMAT, ZRODLO } from './protokol.js';

protocol.registerSchemesAsPrivileged([{ scheme: SCHEMAT, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const k = S.zPlakietka(kontekstDomyslny());
const s = k.s;
const wKolejce = S.kolejka();
const monitor = new MonitorObs({ s, czyProcesDziala: k.czyProcesDziala, teraz: k.teraz });
const ikona = fs.existsSync(IKONA) ? IKONA : null;

/** @type {Map<string, import('electron').BrowserWindow>} */
const okna = new Map();
/** @type {ReturnType<typeof opisMigawki> | null} */
let ostatniStan = null;
/** Start transmisji albo nagrania w toku — plakietka jest na ekranie, zanim cokolwiek ruszy. */
let startWToku = false;
let koniecAplikacji = false;
/** @type {null | {rozwiaz: (w: any) => void, glowneBylo: boolean}} */
let wyborObszaru = null;
let ostatnieUruchomienieObs = 0;
/** Plakietka czeka na pierwsze narysowanie, żeby się pokazać. */
let plakietkaPokazywana = false;

// ---------- dziennik (bez hasła i bez treści odpowiedzi OBS) ----------

function dziennik(tekst) {
  try {
    fs.mkdirSync(s.runtime, { recursive: true });
    fs.appendFileSync(s.dziennikAplikacji, `${new Date().toISOString()} ${tekst}\n`);
  } catch { /* dziennik nie może zatrzymać aplikacji */ }
}

const skrot = (w) => (w?.ok ? 'ok' : `${w?.kod ?? 'BLAD'}`);

// ---------- okna ----------

const zywe = (nazwa) => { const o = okna.get(nazwa); return o && !o.isDestroyed() ? o : null; };

function nazwaOkna(webContents) {
  for (const [nazwa, o] of okna) if (!o.isDestroyed() && o.webContents.id === webContents.id) return nazwa;
  return null;
}

/** Okna, które już się narysowały (ready-to-show) — można je pokazać od razu. */
const narysowane = new WeakSet();

function otworz(nazwa, granice) {
  const istniejace = zywe(nazwa);
  if (istniejace) return istniejace;
  const o = utworzOkno(BrowserWindow, nazwa, { granice, ikona });
  okna.set(nazwa, o);
  o.once('ready-to-show', () => narysowane.add(o));
  o.on('closed', () => { if (okna.get(nazwa) === o) okna.delete(nazwa); });
  return o;
}

/** Wykonuje `fn`, gdy okno jest narysowane (od razu albo po ready-to-show). */
function gdyGotowe(o, fn) {
  if (narysowane.has(o)) fn();
  else o.once('ready-to-show', fn);
}

function wyslij(nazwa, zdarzenie, dane) {
  const o = zywe(nazwa);
  if (o && !o.webContents.isDestroyed()) o.webContents.send(zdarzenie, dane);
}

function pokazGlowne() {
  const o = zywe('glowne') ?? utworzGlowne();
  gdyGotowe(o, () => {
    if (o.isMinimized()) o.restore();
    o.show();
    o.focus();
  });
}

function utworzGlowne() {
  const o = otworz('glowne');
  gdyGotowe(o, () => o.show());
  o.on('close', (e) => {
    if (koniecAplikacji) return;
    // Gdy coś trwa, zamknięcie okna tylko je chowa — plakietka zostaje, a z nią Stop.
    if (ostatniStan?.trwa.cokolwiek || startWToku) { e.preventDefault(); o.hide(); return; }
    koniecAplikacji = true;
    app.quit();
  });
  return o;
}

/** Czy plakietka ma być na ekranie (ostatnia decyzja). */
let plakietkaPotrzebna = false;

function ustawPlakietke(widoczna) {
  plakietkaPotrzebna = widoczna;
  if (widoczna) {
    const nowa = !zywe('plakietka');
    const o = otworz('plakietka', polozeniePlakietki(screen.getPrimaryDisplay().workArea));
    // okno zniknęło przed ready-to-show — flaga nie może zostać ustawiona na zawsze
    if (nowa) o.once('closed', () => { plakietkaPokazywana = false; });
    if (!o.isVisible() && !plakietkaPokazywana) {
      try { S.odswiezPlakietke(s); } catch (e) { dziennik(`Nie udało się zapisać znaku życia plakietki: ${e?.message ?? e}`); }
      plakietkaPokazywana = true;
      gdyGotowe(o, () => {
        plakietkaPokazywana = false;
        if (plakietkaPotrzebna && !o.isDestroyed()) { o.showInactive(); dziennik('Plakietka: pokazana.'); }
      });
    }
    if (ostatniStan) wyslij('plakietka', 'stan', ostatniStan);
  } else {
    const o = zywe('plakietka');
    if (o?.isVisible()) {
      o.hide();
      dziennik('Plakietka: schowana.');
      // Koniec bez naszego Stop (limit strażnika, Stop w OBS): bez plakietki aplikacja nie może zostać bez okna.
      if (!wyborObszaru) pokazGlowne();
    }
  }
}

// ---------- pętla stanu ----------

async function obrot() {
  let trwa = false;
  try {
    const m = await monitor.krok();
    ostatniStan = opisMigawki(m);
    trwa = m.cosTrwa;
    wyslij('glowne', 'stan', ostatniStan);
    ustawPlakietke(trwa || startWToku);
  } catch (e) {
    dziennik(`Błąd odczytu stanu: ${e?.message ?? e}`);
  }
  if (!koniecAplikacji) setTimeout(obrot, trwa ? 1000 : 2000);
}

// ---------- kanały IPC ----------

function obsluz(kanal, fn) {
  if (!Object.hasOwn(KANALY, kanal)) throw new Error(`Kanał spoza listy: ${kanal}`);
  ipcMain.handle(kanal, async (e, dane) => {
    const nazwa = nazwaOkna(e.sender);
    const url = String(e.senderFrame?.url ?? '');
    if (!czyWolno(kanal, nazwa) || !url.startsWith(`${ZRODLO}/`)) {
      dziennik(`Odmowa kanału ${kanal} dla okna ${nazwa ?? '?'}.`);
      return { ok: false, kod: 'ODMOWA', komunikat: 'To okno nie może wykonać tej czynności.' };
    }
    try {
      return await fn(dane && typeof dane === 'object' ? dane : {}, nazwa);
    } catch (err) {
      dziennik(`Błąd w kanale ${kanal}: ${err?.stack ?? err}`);
      return { ok: false, kod: 'BLAD_APLIKACJI', komunikat: `Nieoczekiwany błąd aplikacji: ${err?.message ?? err}` };
    }
  });
}

/** Ekran główny w pikselach fizycznych (obszar zapisywany jest w pikselach ekranu, jak w `live obszar`). */
function monitorFizyczny() {
  const d = screen.getPrimaryDisplay();
  const f = d.scaleFactor || 1;
  const fiz = (v) => Math.round(v * f);
  return {
    w: fiz(d.bounds.width), h: fiz(d.bounds.height), skala: f,
    workArea: { x: fiz(d.workArea.x - d.bounds.x), y: fiz(d.workArea.y - d.bounds.y), w: fiz(d.workArea.width), h: fiz(d.workArea.height) },
  };
}

function zakonczWybor(wynik) {
  const w = wyborObszaru;
  if (!w) return;
  wyborObszaru = null;
  const o = zywe('obszar');
  if (o) o.destroy();
  if (w.glowneBylo) pokazGlowne();
  w.rozwiaz(wynik);
}

/** Start transmisji albo nagrania: plakietka i znak życia PRZED poleceniem (strażnik od razu je widzi). */
async function zacznij(fn, opis) {
  startWToku = true;
  try {
    ustawPlakietke(true);
    const w = await wKolejce(fn);
    dziennik(`${opis}: ${skrot(w)}.`);
    if (w.ok) {
      // Gdy OBS zamilknie, zanim monitor zobaczy wyjście, plakietka i tak zostaje („utracone”).
      monitor.zaznaczStart({ transmisja: w.dane?.transmisja === true, nagranie: w.dane?.nagranie === true });
      zywe('glowne')?.hide();
    }
    // Odmowa (np. STRAZNIK_BEZ_PLAKIETKI, kontrola przed startem): okno główne zostaje z komunikatem.
    return w;
  } finally {
    startWToku = false;
  }
}

function zarejestrujKanaly() {
  obsluz('stan:pobierz', () => ({ ok: true, stan: ostatniStan }));
  obsluz('kadr:pobierz', () => wKolejce(() => S.obecnyKadr(k)));

  obsluz('obs:uruchom', () => {
    if (!ostatniStan?.obs.moznaUruchomic) {
      return { ok: false, kod: 'OBS_NIE_DO_URUCHOMIENIA', komunikat: 'OBS nie jest w stanie „nie działa” albo nie ma pliku startowego — nic nie uruchamiam.' };
    }
    if (Date.now() - ostatnieUruchomienieObs < 15_000) {
      return { ok: false, kod: 'OBS_URUCHAMIA_SIE', komunikat: 'OBS już się uruchamia — odczekaj kilka sekund.' };
    }
    ostatnieUruchomienieObs = Date.now();
    const w = S.uruchomObs(s);
    dziennik(`Uruchom OBS: ${skrot(w)}.`);
    return w;
  });

  obsluz('obszar:wybierz', async () => {
    if (wyborObszaru) { zywe('obszar')?.focus(); return { ok: false, kod: 'WYBOR_TRWA', komunikat: 'Okno wyboru obszaru jest już otwarte.' }; }
    const d = screen.getPrimaryDisplay();
    const glowne = zywe('glowne');
    const glowneBylo = Boolean(glowne?.isVisible());
    const obietnica = new Promise((rozwiaz) => { wyborObszaru = { rozwiaz, glowneBylo }; });
    const o = otworz('obszar', { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height });
    o.on('closed', () => zakonczWybor({ ok: true, anulowano: true, komunikat: 'Wybór obszaru anulowany.' }));
    if (glowneBylo) glowne.hide();
    gdyGotowe(o, () => { o.show(); o.setBounds(d.bounds); o.focus(); });
    return obietnica;
  });
  obsluz('obszar:dane', () => S.daneWyboruObszaru(k, monitorFizyczny()));
  obsluz('obszar:ustaw', async (d) => {
    const w = await wKolejce(() => S.ustawObszar(k, d.obszar));
    dziennik(`Obszar ${JSON.stringify(d.obszar ?? null)}: ${skrot(w)}.`);
    // okno zamykamy po odesłaniu odpowiedzi (nie w trakcie obsługi jego własnego wywołania)
    if (w.ok) setTimeout(() => zakonczWybor(w), 0);
    return w;
  });
  obsluz('obszar:anuluj', () => {
    setTimeout(() => zakonczWybor({ ok: true, anulowano: true, komunikat: 'Wybór obszaru anulowany.' }), 0);
    return { ok: true };
  });

  obsluz('kamera:ustaw', async (d) => {
    const w = await wKolejce(() => S.ustawKamere(k, d));
    dziennik(`Kamera ${JSON.stringify(d)}: ${skrot(w)}.`);
    return w;
  });

  obsluz('podglad:otworz', () => {
    const o = otworz('podglad');
    gdyGotowe(o, () => { if (o.isMinimized()) o.restore(); o.show(); o.focus(); });
    return { ok: true };
  });
  obsluz('podglad:zrzut', () => wKolejce(() => S.zrzutKadru(k)));

  obsluz('transmisja:start', (d) => {
    // Bez potwierdzenia z okna — ta sama odmowa co `live start` bez flagi (bez łączenia z OBS, bez plakietki).
    if (d.potwierdzam !== true) return S.transmituj(k, {});
    return zacznij(() => S.transmituj(k, { potwierdzam: true, nagrywaj: d.nagrywaj === true }), `Transmituj (nagrywaj: ${d.nagrywaj === true})`);
  });
  obsluz('nagranie:start', () => zacznij(() => S.nagraj(k), 'Nagraj'));

  obsluz('stop', async () => {
    const w = await wKolejce(() => S.zatrzymaj(k));
    dziennik(`Stop: ${skrot(w)}.`);
    pokazGlowne();
    wyslij('glowne', 'wynik', w);
    return w;
  });

  obsluz('plakietka:zyje', () => {
    if (zywe('plakietka')?.isVisible()) S.odswiezPlakietke(s);
    return { ok: true };
  });
  obsluz('okno:glowne', () => { pokazGlowne(); return { ok: true }; });
}

// ---------- start ----------

function zabezpieczSesje() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _uprawnienie, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((szczegoly, cb) => {
    const u = szczegoly.url;
    cb({ cancel: !(u.startsWith(`${ZRODLO}/`) || u.startsWith('data:') || u.startsWith('devtools:')) });
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e, url) => { if (!url.startsWith(`${ZRODLO}/`)) e.preventDefault(); });
    wc.on('will-attach-webview', (e) => e.preventDefault());
  });
}

async function start() {
  app.setAppUserModelId('pl.budujemyai.transmisja');
  zabezpieczSesje();
  protocol.handle(SCHEMAT, (zadanie) => obsluzZadanie(zadanie, REPO));
  zarejestrujKanaly();
  dziennik(`Start aplikacji (Electron ${process.versions.electron}, okna: ${Object.keys(OKNA).join(', ')}).`);
  utworzGlowne();
  obrot();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => pokazGlowne());
  app.on('window-all-closed', () => { if (!ostatniStan?.trwa.cokolwiek) app.quit(); });
  app.on('before-quit', () => { koniecAplikacji = true; });
  app.on('will-quit', () => { monitor.zamknij().catch(() => {}); dziennik('Koniec aplikacji.'); });
  app.whenReady().then(start).catch((e) => { dziennik(`Błąd startu: ${e?.stack ?? e}`); app.quit(); });
}
