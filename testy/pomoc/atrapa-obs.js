// testy/pomoc/atrapa-obs.js — atrapa serwera obs-websocket 5 do testów, bez zależności (node:http + node:crypto).
// Udaje OBS na tyle, na ile potrzebują go polecenia `live`: powitanie z hasłem, żądania na stanie w pamięci, zdarzenia.
// UWAGA: atrapa powtarza moje rozumienie protokołu. Zgodność z prawdziwym OBS sprawdza dopiero etap z żywym OBS
// (lista w docs/instrukcja.md, rozdział „Do sprawdzenia na prawdziwym OBS”).

import fs from 'node:fs';
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const GUID_WS = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** Odmowa żądania z kodem RequestStatus. */
export class Odmowa extends Error {
  constructor(code, comment) { super(comment); this.code = code; this.comment = comment; }
}

const TRANSFORMACJA_ZEROWA = () => ({
  positionX: 0, positionY: 0, rotation: 0, scaleX: 1, scaleY: 1, alignment: 5,
  boundsType: 'OBS_BOUNDS_NONE', boundsAlignment: 0, boundsWidth: 1, boundsHeight: 1,
  cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropToBounds: false,
});

/** Świeży stan atrapy: OBS po pierwszym uruchomieniu z pustą sceną. */
export function stanPoczatkowy() {
  return {
    wersja: { obsVersion: '33.0.3', obsWebSocketVersion: '5.7.6', rpcVersion: 1, platform: 'windows', platformDescription: 'Windows 11 (atrapa)' },
    wideo: { baseWidth: 1920, baseHeight: 1080, outputWidth: 1280, outputHeight: 720, fpsNumerator: 30, fpsDenominator: 1 },
    profil: 'Szkolenie',
    kolekcja: 'Szkolenie',
    /** Parametry profilu (basic.ini): klucz 'Sekcja/Nazwa'. */
    parametry: { 'Video/ColorSpace': '709', 'Video/ColorRange': 'Partial', 'Video/ColorFormat': 'NV12', 'Output/Mode': 'Simple', 'SimpleOutput/RecQuality': 'Stream' },
    sceny: [{ sceneName: 'Scena', sceneUuid: randomUUID() }],
    programowa: 'Scena',
    /**
     * Wejścia. Na starcie dwa globalne źródła dźwięku (jak w świeżym OBS): poza sceną, niewyciszone.
     * @type {Map<string, {inputKind: string, inputSettings: object, inputMuted: boolean, filtry: Map<string, {filterKind: string, filterSettings: object}>, uuid: string}>}
     */
    wejscia: new Map([
      ['Dźwięk pulpitu', { inputKind: 'wasapi_output_capture', inputSettings: { device_id: 'default' }, inputMuted: false, filtry: new Map(), uuid: randomUUID() }],
      ['Mikrofon/AUX', { inputKind: 'wasapi_input_capture', inputSettings: { device_id: 'default' }, inputMuted: false, filtry: new Map(), uuid: randomUUID() }],
    ]),
    /** @type {Map<string, Array<{sceneItemId: number, sourceName: string, sceneItemEnabled: boolean, sceneItemLocked: boolean, sceneItemTransform: object}>>} */
    elementy: new Map([['Scena', []]]),
    /** Filtry scen (scena też jest źródłem i może mieć filtry): nazwa sceny → filtry jak przy wejściach. */
    filtryScen: new Map(),
    licznikElementow: 0,
    rodzaje: ['color_source_v3', 'monitor_capture', 'dshow_input', 'wasapi_input_capture', 'wasapi_output_capture', 'image_source', 'window_capture'],
    /** Rodzaje filtrów. 'source_record_filter' = wtyczka Source Record wczytana; usuń go, żeby udać OBS bez wtyczki. */
    rodzajeFiltrow: ['scale_filter', 'mask_filter', 'crop_filter', 'color_filter', 'source_record_filter'],
    /** Listy wyboru we właściwościach źródeł: rodzaj → nazwa właściwości → pozycje. */
    listy: {
      monitor_capture: {
        monitor_id: [{ itemName: 'LG ULTRAWIDE: 2560x1080 @ 0,0 (Primary Monitor)', itemEnabled: true, itemValue: '\\\\?\\DISPLAY#GSM5B09#atrapa' }],
        method: [{ itemName: 'Automatic', itemEnabled: true, itemValue: 0 }, { itemName: 'DXGI Desktop Duplication', itemEnabled: true, itemValue: 1 }, { itemName: 'Windows 10 (1903 and up)', itemEnabled: true, itemValue: 2 }],
      },
      dshow_input: {
        video_device_id: [
          { itemName: 'Logitech BRIO', itemEnabled: true, itemValue: 'Logitech BRIO:\\\\?\\usb#atrapa-brio' },
          { itemName: 'Camera (NVIDIA Broadcast)', itemEnabled: true, itemValue: 'Camera (NVIDIA Broadcast):atrapa-broadcast' },
        ],
      },
      wasapi_input_capture: {
        device_id: [
          { itemName: 'Default', itemEnabled: true, itemValue: 'default' },
          { itemName: 'Mikrofon (NVIDIA Broadcast)', itemEnabled: true, itemValue: '{0.0.1.00000000}.{atrapa-broadcast}' },
          { itemName: 'Mikrofon (Logitech BRIO)', itemEnabled: true, itemValue: '{0.0.1.00000000}.{atrapa-brio}' },
        ],
      },
    },
    /** Rozmiar obrazu źródeł (sourceWidth/sourceHeight) według rodzaju. */
    rozmiary: { monitor_capture: { w: 2560, h: 1080 }, dshow_input: { w: 2560, h: 1440 }, color_source_v3: { w: 2560, h: 1440 } },
    /** Rozmiar obrazu konkretnego wejścia (ważniejszy niż `rozmiary`), np. { Kamera: { w: 0, h: 0 } }. */
    rozmiaryWejsc: {},
    specjalne: { desktop1: 'Dźwięk pulpitu', desktop2: null, mic1: 'Mikrofon/AUX', mic2: null, mic3: null, mic4: null },
    transmisja: { aktywna: false, laczyPonownie: false, startMs: 0, bajty: 0, klatki: 0, zgubione: 0 },
    /** Wirtualna kamera (true = działa). */
    wirtualnaKamera: false,
    /** Bufor powtórek: null = niedostępny (OBS odmawia GetReplayBufferStatus), false/true = wyłączony/działa. */
    buforPowtorek: null,
    nagranie: { aktywne: false, startMs: 0, bajty: 0, sciezka: null },
    folderNagran: 'C:\\Users\\atrapa\\Videos',
    /** Znacznik czasu w nazwie następnego nagrania (OBS bierze go z zegara). Pliki powstają tylko w istniejącym folderze. */
    czasNagrania: '2026-11-25 12-00-00',
    /**
     * Wtyczka Source Record: włączony filtr source_record_filter z record_mode 3 rusza i kończy razem z nagraniem.
     * `wyjscie` — działające albo zamykane wyjście wtyczki {nazwa, zrodlo, sciezka, aktywne, znikaO} albo null;
     * `nazwaPozniejS` — o ile sekund późniejszy znacznik dostaje plik kamery; `nieRusza` — wyjście nie startuje;
     * `zamykanieMs` — jak długo po końcu nagrania wyjście jeszcze wisi na liście (wtyczka zamyka plik w tle).
     */
    zapisKamery: { wyjscie: null, nazwaPozniejS: 0, nieRusza: false, zamykanieMs: 0 },
    /** true = StartRecord jest przyjmowany, ale nagranie nie rusza (błąd kodera albo duże opóźnienie). */
    nagranieNieRusza: false,
    /** Poziomy mikrofonu wysyłane w zdarzeniu InputVolumeMeters: nazwa wejścia → szczyt 0..1. */
    poziomy: {},
    statystyki: { cpuUsage: 3.5, memoryUsage: 512, availableDiskSpace: 400000, activeFps: 30, averageFrameRenderTime: 2.1, renderSkippedFrames: 0, renderTotalFrames: 9000, outputSkippedFrames: 0, outputTotalFrames: 9000 },
  };
}

/** Atrapa serwera obs-websocket. */
export class AtrapaObs {
  /**
   * @param {object} [o]
   * @param {string} [o.haslo] gdy podane, serwer wymaga uwierzytelnienia
   * @param {'zwykly'|'milczy'|'gluchy'} [o.tryb] 'milczy' = przyjmuje połączenie i nie wysyła Hello;
   *   'gluchy' = wita się, ale nie odpowiada na żądania
   * @param {(stan: ReturnType<typeof stanPoczatkowy>) => void} [o.przygotuj] zmiana stanu początkowego
   */
  constructor({ haslo, tryb = 'zwykly', przygotuj } = {}) {
    this.haslo = haslo;
    this.tryb = tryb;
    this.stan = stanPoczatkowy();
    przygotuj?.(this.stan);
    /** Wszystkie odebrane żądania, po kolei. @type {Array<{typ: string, dane: any}>} */
    this.zadania = [];
    /** Żądania, na które atrapa nie odpowiada (do testów limitu czasu). @type {Set<string>} */
    this.bezOdpowiedzi = new Set();
    /** Wymuszone odmowy: typ żądania → {code, comment}. @type {Map<string, {code: number, comment?: string}>} */
    this.odmowy = new Map();
    /**
     * Rzeczy, których prawdziwy OBS z wtyczką Source Record mógłby nie przeżyć: zmiana obrazu przy założonym filtrze
     * zapisu, ruszanie filtra przy działającym wyjściu. Testy pilnują, że lista zostaje pusta. @type {string[]}
     */
    this.naruszenia = [];
    this.liczbaPolaczen = 0;
    /** @type {Set<{socket: import('node:net').Socket, zidentyfikowany: boolean, subskrypcje: number}>} */
    this.klienci = new Set();
    this.serwer = http.createServer((_req, res) => { res.writeHead(426); res.end(); });
    this.serwer.on('upgrade', (req, socket) => this.#przyjmij(req, socket));
    this.port = 0;
    this.#zegarPoziomow = null;
  }

  #zegarPoziomow;

  /** Uruchamia serwer na wolnym porcie 127.0.0.1. @returns {Promise<string>} adres ws:// */
  start() {
    return new Promise((resolve, reject) => {
      this.serwer.once('error', reject);
      this.serwer.listen(0, '127.0.0.1', () => {
        this.port = /** @type {any} */ (this.serwer.address()).port;
        this.#zegarPoziomow = setInterval(() => this.#wyslijPoziomy(), 50);
        this.#zegarPoziomow.unref();
        resolve(this.adres);
      });
    });
  }

  get adres() { return `ws://127.0.0.1:${this.port}`; }

  /** Zatrzymuje serwer i zrywa połączenia. */
  stop() {
    clearInterval(this.#zegarPoziomow);
    for (const k of this.klienci) k.socket.destroy();
    this.klienci.clear();
    return new Promise((resolve) => this.serwer.close(() => resolve()));
  }

  /** Zrywa wszystkie połączenia bez zamykania serwera (jak zawieszenie sieci albo zamknięcie OBS). */
  zerwijPolaczenia() {
    for (const k of this.klienci) k.socket.destroy();
    this.klienci.clear();
  }

  /** Typy odebranych żądań, po kolei. */
  get typyZadan() { return this.zadania.map((z) => z.typ); }

  /** Żądania danego typu. @param {string} typ */
  zadaniaTypu(typ) { return this.zadania.filter((z) => z.typ === typ); }

  /** Wysyła zdarzenie do klientów, którzy zamówili daną grupę. */
  emituj(eventType, eventData = {}, eventIntent = 1 << 6) {
    for (const k of this.klienci) {
      if (k.zidentyfikowany && (k.subskrypcje & eventIntent)) this.#wyslij(k.socket, { op: 5, d: { eventType, eventIntent, eventData } });
    }
  }

  #wyslijPoziomy() {
    const inputs = [...this.stan.wejscia.keys()].filter((n) => this.stan.poziomy[n] !== undefined).map((inputName) => {
      const p = this.stan.poziomy[inputName];
      return { inputName, inputUuid: this.stan.wejscia.get(inputName).uuid, inputLevelsMul: [[p * 0.5, p, p], [p * 0.5, p, p]] };
    });
    this.emituj('InputVolumeMeters', { inputs }, 1 << 16);
  }

  // ---------- warstwa WebSocket (RFC 6455, tyle ile trzeba) ----------

  #przyjmij(req, socket) {
    const klucz = req.headers['sec-websocket-key'];
    if (!klucz) { socket.destroy(); return; }
    const akcept = createHash('sha1').update(klucz + GUID_WS).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${akcept}\r\n\r\n`);
    this.liczbaPolaczen += 1;
    const klient = { socket, zidentyfikowany: false, subskrypcje: 0, wyzwanie: null, sol: null };
    this.klienci.add(klient);
    let bufor = Buffer.alloc(0);
    let fragmenty = [];
    socket.on('data', (kawalek) => {
      bufor = Buffer.concat([bufor, kawalek]);
      for (;;) {
        const ramka = czytajRamke(bufor);
        if (!ramka) break;
        bufor = bufor.subarray(ramka.dlugosc);
        if (ramka.opcode === 8) { socket.end(ramkaZamkniecia(1000, '')); this.klienci.delete(klient); return; }
        if (ramka.opcode === 9) { socket.write(ramka8(0x8a, ramka.dane)); continue; }
        if (ramka.opcode === 1 || ramka.opcode === 0) {
          fragmenty.push(ramka.dane);
          if (ramka.fin) {
            const tekst = Buffer.concat(fragmenty).toString('utf8');
            fragmenty = [];
            this.#odbierz(klient, tekst);
          }
        }
      }
    });
    socket.on('close', () => this.klienci.delete(klient));
    socket.on('error', () => this.klienci.delete(klient));

    if (this.tryb === 'milczy') return;
    const hello = { obsStudioVersion: this.stan.wersja.obsVersion, obsWebSocketVersion: this.stan.wersja.obsWebSocketVersion, rpcVersion: 1 };
    if (this.haslo) {
      klient.wyzwanie = randomBytes(32).toString('base64');
      klient.sol = randomBytes(32).toString('base64');
      hello.authentication = { challenge: klient.wyzwanie, salt: klient.sol };
    }
    this.#wyslij(socket, { op: 0, d: hello });
  }

  #wyslij(socket, obiekt) {
    if (!socket.destroyed) socket.write(ramka8(0x81, Buffer.from(JSON.stringify(obiekt), 'utf8')));
  }

  #zamknij(klient, kod, powod) {
    klient.socket.end(ramkaZamkniecia(kod, powod));
    this.klienci.delete(klient);
  }

  #odbierz(klient, tekst) {
    let m;
    try { m = JSON.parse(tekst); } catch { this.#zamknij(klient, 4002, 'Message decode error'); return; }
    const d = m.d ?? {};
    if (m.op === 1) {
      if (klient.zidentyfikowany) { this.#zamknij(klient, 4008, 'Already identified'); return; }
      if (d.rpcVersion !== 1) { this.#zamknij(klient, 4010, 'Unsupported RPC version'); return; }
      if (this.haslo) {
        const sekret = createHash('sha256').update(this.haslo + klient.sol).digest('base64');
        const oczekiwane = createHash('sha256').update(sekret + klient.wyzwanie).digest('base64');
        if (d.authentication !== oczekiwane) { this.#zamknij(klient, 4009, 'Authentication failed.'); return; }
      }
      klient.zidentyfikowany = true;
      klient.subskrypcje = typeof d.eventSubscriptions === 'number' ? d.eventSubscriptions : (1 << 11) - 1;
      this.#wyslij(klient.socket, { op: 2, d: { negotiatedRpcVersion: 1 } });
      return;
    }
    if (m.op === 6) {
      if (!klient.zidentyfikowany) { this.#zamknij(klient, 4007, 'Not identified'); return; }
      this.zadania.push({ typ: d.requestType, dane: d.requestData });
      if (this.tryb === 'gluchy' || this.bezOdpowiedzi.has(d.requestType)) return;
      let status, responseData;
      try {
        const wymuszona = this.odmowy.get(d.requestType);
        if (wymuszona) throw new Odmowa(wymuszona.code, wymuszona.comment);
        const fn = OBSLUGA[d.requestType];
        if (!fn) throw new Odmowa(204, `Your request type is not valid: ${d.requestType}`);
        responseData = fn(this, d.requestData ?? {});
        status = { result: true, code: 100 };
      } catch (e) {
        if (!(e instanceof Odmowa)) throw e;
        status = { result: false, code: e.code, comment: e.comment };
      }
      const odp = { requestType: d.requestType, requestId: d.requestId, requestStatus: status };
      if (responseData !== undefined) odp.responseData = responseData;
      this.#wyslij(klient.socket, { op: 7, d: odp });
    }
  }
}

function ramka8(pierwszyBajt, dane) {
  const n = dane.length;
  let naglowek;
  if (n < 126) naglowek = Buffer.from([pierwszyBajt, n]);
  else if (n < 65536) { naglowek = Buffer.alloc(4); naglowek[0] = pierwszyBajt; naglowek[1] = 126; naglowek.writeUInt16BE(n, 2); }
  else { naglowek = Buffer.alloc(10); naglowek[0] = pierwszyBajt; naglowek[1] = 127; naglowek.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([naglowek, dane]);
}

function ramkaZamkniecia(kod, powod) {
  const tresc = Buffer.alloc(2 + Buffer.byteLength(powod));
  tresc.writeUInt16BE(kod, 0);
  tresc.write(powod, 2, 'utf8');
  return ramka8(0x88, tresc);
}

/** Czyta jedną ramkę z bufora; null, gdy ramka jest jeszcze niepełna. */
function czytajRamke(b) {
  if (b.length < 2) return null;
  const fin = (b[0] & 0x80) !== 0;
  const opcode = b[0] & 0x0f;
  const maska = (b[1] & 0x80) !== 0;
  let n = b[1] & 0x7f;
  let p = 2;
  if (n === 126) { if (b.length < 4) return null; n = b.readUInt16BE(2); p = 4; }
  else if (n === 127) { if (b.length < 10) return null; n = Number(b.readBigUInt64BE(2)); p = 10; }
  const klucz = maska ? b.subarray(p, p + 4) : null;
  if (maska) p += 4;
  if (b.length < p + n) return null;
  const dane = Buffer.from(b.subarray(p, p + n));
  if (klucz) for (let i = 0; i < n; i++) dane[i] ^= klucz[i & 3];
  return { fin, opcode, dane, dlugosc: p + n };
}

// ---------- obsługa żądań ----------

const wymagaj = (d, pole) => {
  if (d[pole] === undefined || d[pole] === null) throw new Odmowa(300, `Your request is missing the \`${pole}\` field.`);
  return d[pole];
};

const scena = (a, nazwa) => {
  if (!a.stan.elementy.has(nazwa)) throw new Odmowa(600, `No source was found by the name of \`${nazwa}\`.`);
  return a.stan.elementy.get(nazwa);
};

const wejscie = (a, nazwa) => {
  const w = a.stan.wejscia.get(nazwa);
  if (!w) throw new Odmowa(600, `No source was found by the name of \`${nazwa}\`.`);
  return w;
};

const element = (a, d) => {
  const lista = scena(a, wymagaj(d, 'sceneName'));
  const e = lista.find((x) => x.sceneItemId === wymagaj(d, 'sceneItemId'));
  if (!e) throw new Odmowa(600, 'No scene items were found in the specified scene by that ID.');
  return e;
};

/** Źródło z filtrami: wejście albo scena (scena dostaje pustą mapę filtrów przy pierwszym użyciu). */
const zrodloFiltrow = (a, nazwa) => {
  const w = a.stan.wejscia.get(nazwa);
  if (w) return w;
  if (a.stan.elementy.has(nazwa)) {
    if (!a.stan.filtryScen.has(nazwa)) a.stan.filtryScen.set(nazwa, new Map());
    return { filtry: a.stan.filtryScen.get(nazwa) };
  }
  throw new Odmowa(600, `No source was found by the name of \`${nazwa}\`.`);
};

/**
 * Rozmiar obrazu źródła. Włączony filtr skali podaje swój rozmiar (tak zachowuje się prawdziwy OBS, także dla sceny
 * zagnieżdżonej); scena bez filtra ma rozmiar obrazu OBS.
 */
const rozmiarZrodla = (a, nazwa) => {
  const w = a.stan.wejscia.get(nazwa);
  if (a.stan.rozmiaryWejsc[nazwa]) return a.stan.rozmiaryWejsc[nazwa];
  const filtry = w ? w.filtry : a.stan.filtryScen.get(nazwa);
  const filtrSkali = filtry && [...filtry.values()].find((f) => f.filterKind === 'scale_filter' && f.filterEnabled !== false && /^\d+x\d+$/.test(f.filterSettings.resolution ?? ''));
  if (filtrSkali) { const [sw, sh] = filtrSkali.filterSettings.resolution.split('x').map(Number); return { w: sw, h: sh }; }
  if (!w && a.stan.elementy.has(nazwa)) return { w: a.stan.wideo.baseWidth, h: a.stan.wideo.baseHeight };
  return (w && a.stan.rozmiary[w.inputKind]) || { w: 0, h: 0 };
};

const transformacjaPelna = (a, e) => {
  const r = rozmiarZrodla(a, e.sourceName);
  const t = e.sceneItemTransform;
  const w = Math.max(0, r.w - t.cropLeft - t.cropRight) * t.scaleX;
  const h = Math.max(0, r.h - t.cropTop - t.cropBottom) * t.scaleY;
  return { ...t, sourceWidth: r.w, sourceHeight: r.h, width: t.boundsType === 'OBS_BOUNDS_NONE' ? w : t.boundsWidth, height: t.boundsType === 'OBS_BOUNDS_NONE' ? h : t.boundsHeight };
};

const dodajElement = (a, sceneName, sourceName, enabled = true) => {
  const lista = scena(a, sceneName);
  const e = { sceneItemId: ++a.stan.licznikElementow, sourceName, sceneItemEnabled: enabled, sceneItemLocked: false, sceneItemTransform: TRANSFORMACJA_ZEROWA() };
  lista.push(e);
  return e;
};

// ---------- wtyczka Source Record (tyle, ile wynika z jej kodu źródłowego 0.5.0) ----------

const RODZAJ_FILTRA_ZAPISU = 'source_record_filter';

/** Pierwszy filtr zapisu w OBS: {zrodlo, nazwa, f} albo null. */
const filtrZapisu = (a) => {
  for (const [zrodlo, w] of a.stan.wejscia) for (const [nazwa, f] of w.filtry) if (f.filterKind === RODZAJ_FILTRA_ZAPISU) return { zrodlo, nazwa, f };
  return null;
};

/** Wyjście wtyczki: działa albo jeszcze się zamyka; po czasie zamykania znika. */
const wyjscieKamery = (a) => {
  const z = a.stan.zapisKamery;
  if (z.wyjscie && !z.wyjscie.aktywne && Date.now() >= z.wyjscie.znikaO) z.wyjscie = null;
  return z.wyjscie;
};

/** „2026-11-25 12-00-00” przesunięte o podaną liczbę sekund. */
function przesunZnacznik(znacznik, sekundy) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2})-(\d{2})$/.exec(znacznik);
  if (!m || !sekundy) return znacznik;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]) + sekundy);
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

const wyjscieZajete = (a) => a.stan.transmisja.aktywna || a.stan.nagranie.aktywne || a.stan.wirtualnaKamera || a.stan.buforPowtorek === true || Boolean(wyjscieKamery(a));

/** @type {Record<string, (a: AtrapaObs, d: any) => any>} */
const OBSLUGA = {
  GetVersion: (a) => ({ ...a.stan.wersja, availableRequests: Object.keys(OBSLUGA), supportedImageFormats: ['png', 'jpg', 'bmp'] }),
  GetStats: (a) => ({ ...a.stan.statystyki, webSocketSessionIncomingMessages: a.zadania.length, webSocketSessionOutgoingMessages: a.zadania.length }),

  GetVideoSettings: (a) => ({ ...a.stan.wideo }),
  SetVideoSettings: (a, d) => {
    if (wyjscieZajete(a)) throw new Odmowa(500, 'Video settings cannot be changed while an output is active.');
    if (filtrZapisu(a)) a.naruszenia.push('SetVideoSettings przy założonym filtrze zapisu kamery');
    for (const k of ['baseWidth', 'baseHeight', 'outputWidth', 'outputHeight', 'fpsNumerator', 'fpsDenominator']) if (d[k] !== undefined) a.stan.wideo[k] = d[k];
  },

  GetVirtualCamStatus: (a) => ({ outputActive: a.stan.wirtualnaKamera }),
  GetReplayBufferStatus: (a) => {
    if (a.stan.buforPowtorek === null) throw new Odmowa(604, 'Replay buffer is not available.');
    return { outputActive: a.stan.buforPowtorek };
  },

  GetProfileList: (a) => ({ currentProfileName: a.stan.profil, profiles: [a.stan.profil] }),
  GetSceneCollectionList: (a) => ({ currentSceneCollectionName: a.stan.kolekcja, sceneCollections: [a.stan.kolekcja] }),
  GetProfileParameter: (a, d) => {
    const v = a.stan.parametry[`${wymagaj(d, 'parameterCategory')}/${wymagaj(d, 'parameterName')}`];
    return { parameterValue: v ?? null, defaultParameterValue: null };
  },
  SetProfileParameter: (a, d) => { a.stan.parametry[`${wymagaj(d, 'parameterCategory')}/${wymagaj(d, 'parameterName')}`] = d.parameterValue; },

  GetSceneList: (a) => ({
    currentProgramSceneName: a.stan.programowa,
    currentProgramSceneUuid: a.stan.sceny.find((s) => s.sceneName === a.stan.programowa)?.sceneUuid ?? null,
    currentPreviewSceneName: null,
    currentPreviewSceneUuid: null,
    scenes: a.stan.sceny.map((s, i) => ({ sceneIndex: i, ...s })),
  }),
  CreateScene: (a, d) => {
    const nazwa = wymagaj(d, 'sceneName');
    if (a.stan.elementy.has(nazwa) || a.stan.wejscia.has(nazwa)) throw new Odmowa(601, 'A source already exists by that scene name.');
    const s = { sceneName: nazwa, sceneUuid: randomUUID() };
    a.stan.sceny.push(s);
    a.stan.elementy.set(nazwa, []);
    return { sceneUuid: s.sceneUuid };
  },
  SetCurrentProgramScene: (a, d) => { scena(a, wymagaj(d, 'sceneName')); a.stan.programowa = d.sceneName; },

  GetInputKindList: (a) => ({ inputKinds: [...a.stan.rodzaje] }),
  GetInputList: (a, d) => ({
    inputs: [...a.stan.wejscia].filter(([, w]) => !d.inputKind || w.inputKind === d.inputKind)
      .map(([inputName, w]) => ({ inputName, inputUuid: w.uuid, inputKind: w.inputKind, unversionedInputKind: w.inputKind.replace(/_v\d+$/, '') })),
  }),
  CreateInput: (a, d) => {
    const nazwa = wymagaj(d, 'inputName');
    const rodzaj = wymagaj(d, 'inputKind');
    if (a.stan.wejscia.has(nazwa) || a.stan.elementy.has(nazwa)) throw new Odmowa(601, 'A source already exists by that input name.');
    if (!a.stan.rodzaje.includes(rodzaj)) throw new Odmowa(605, 'Your specified input kind is not supported by OBS.');
    const w = { inputKind: rodzaj, inputSettings: { ...(d.inputSettings ?? {}) }, inputMuted: false, filtry: new Map(), uuid: randomUUID() };
    scena(a, wymagaj(d, 'sceneName'));
    a.stan.wejscia.set(nazwa, w);
    const e = dodajElement(a, d.sceneName, nazwa, d.sceneItemEnabled ?? true);
    return { inputUuid: w.uuid, sceneItemId: e.sceneItemId };
  },
  GetInputSettings: (a, d) => { const w = wejscie(a, wymagaj(d, 'inputName')); return { inputSettings: { ...w.inputSettings }, inputKind: w.inputKind }; },
  SetInputSettings: (a, d) => {
    const w = wejscie(a, wymagaj(d, 'inputName'));
    w.inputSettings = d.overlay === false ? { ...wymagaj(d, 'inputSettings') } : { ...w.inputSettings, ...wymagaj(d, 'inputSettings') };
  },
  GetInputPropertiesListPropertyItems: (a, d) => {
    const w = wejscie(a, wymagaj(d, 'inputName'));
    const lista = a.stan.listy[w.inputKind]?.[wymagaj(d, 'propertyName')];
    if (!lista) throw new Odmowa(600, 'Unable to find a property by that name.');
    return { propertyItems: lista.map((x) => ({ ...x })) };
  },
  RemoveInput: (a, d) => {
    const nazwa = wymagaj(d, 'inputName');
    wejscie(a, nazwa);
    a.stan.wejscia.delete(nazwa);
    for (const [scenaNazwa, lista] of a.stan.elementy) a.stan.elementy.set(scenaNazwa, lista.filter((e) => e.sourceName !== nazwa));
  },
  GetInputMute: (a, d) => ({ inputMuted: wejscie(a, wymagaj(d, 'inputName')).inputMuted }),
  SetInputMute: (a, d) => { wejscie(a, wymagaj(d, 'inputName')).inputMuted = wymagaj(d, 'inputMuted'); },
  GetSpecialInputs: (a) => ({ ...a.stan.specjalne }),

  GetSceneItemList: (a, d) => ({
    sceneItems: scena(a, wymagaj(d, 'sceneName')).map((e, i) => ({
      sceneItemId: e.sceneItemId, sceneItemIndex: i, sourceName: e.sourceName, sourceType: a.stan.wejscia.has(e.sourceName) ? 'OBS_SOURCE_TYPE_INPUT' : 'OBS_SOURCE_TYPE_SCENE',
      inputKind: a.stan.wejscia.get(e.sourceName)?.inputKind ?? null, isGroup: null,
      sceneItemEnabled: e.sceneItemEnabled, sceneItemLocked: e.sceneItemLocked, sceneItemTransform: transformacjaPelna(a, e),
    })),
  }),
  GetSceneItemId: (a, d) => {
    const e = scena(a, wymagaj(d, 'sceneName')).find((x) => x.sourceName === wymagaj(d, 'sourceName'));
    if (!e) throw new Odmowa(600, 'No scene items were found in the specified scene by that name or offset.');
    return { sceneItemId: e.sceneItemId };
  },
  CreateSceneItem: (a, d) => {
    const zrodlo = wymagaj(d, 'sourceName');
    // elementem sceny może być wejście albo inna scena (scena zagnieżdżona), ale nie ta sama scena
    if (!a.stan.wejscia.has(zrodlo) && !a.stan.elementy.has(zrodlo)) throw new Odmowa(600, `No source was found by the name of \`${zrodlo}\`.`);
    if (zrodlo === wymagaj(d, 'sceneName')) throw new Odmowa(703, 'Creating scene items within the same scene would result in an infinite recursion.');
    return { sceneItemId: dodajElement(a, d.sceneName, zrodlo, d.sceneItemEnabled ?? true).sceneItemId };
  },
  RemoveSceneItem: (a, d) => {
    const lista = scena(a, wymagaj(d, 'sceneName'));
    lista.splice(lista.indexOf(element(a, d)), 1);
  },
  GetSceneItemTransform: (a, d) => ({ sceneItemTransform: transformacjaPelna(a, element(a, d)) }),
  SetSceneItemTransform: (a, d) => {
    const e = element(a, d);
    const t = wymagaj(d, 'sceneItemTransform');
    for (const k of Object.keys(t)) {
      if (!(k in e.sceneItemTransform)) throw new Odmowa(400, `Unknown transform field: ${k}`);
      if (k.startsWith('crop') && k !== 'cropToBounds' && (t[k] < 0 || !Number.isInteger(t[k]))) throw new Odmowa(402, `The field \`${k}\` is out of range.`);
    }
    Object.assign(e.sceneItemTransform, t);
  },
  SetSceneItemIndex: (a, d) => {
    const lista = scena(a, wymagaj(d, 'sceneName'));
    const e = element(a, d);
    const cel = wymagaj(d, 'sceneItemIndex');
    if (cel < 0 || cel >= lista.length) throw new Odmowa(402, 'The field `sceneItemIndex` is out of range.');
    lista.splice(lista.indexOf(e), 1);
    lista.splice(cel, 0, e);
  },
  SetSceneItemEnabled: (a, d) => { element(a, d).sceneItemEnabled = wymagaj(d, 'sceneItemEnabled'); },
  SetSceneItemLocked: (a, d) => { element(a, d).sceneItemLocked = wymagaj(d, 'sceneItemLocked'); },

  GetSourceFilterKindList: (a) => ({ sourceFilterKinds: [...a.stan.rodzajeFiltrow] }),
  GetSourceFilterList: (a, d) => ({
    filters: [...zrodloFiltrow(a, wymagaj(d, 'sourceName')).filtry].map(([filterName, f], i) => ({ filterName, filterKind: f.filterKind, filterIndex: i, filterEnabled: f.filterEnabled !== false, filterSettings: { ...f.filterSettings } })),
  }),
  CreateSourceFilter: (a, d) => {
    const w = zrodloFiltrow(a, wymagaj(d, 'sourceName'));
    if (w.filtry.has(wymagaj(d, 'filterName'))) throw new Odmowa(601, 'A filter already exists by that name.');
    if (!a.stan.rodzajeFiltrow.includes(wymagaj(d, 'filterKind'))) throw new Odmowa(607, 'Your specified filter kind is not supported by OBS.');
    if (d.filterKind === RODZAJ_FILTRA_ZAPISU && wyjscieKamery(a)) a.naruszenia.push('CreateSourceFilter przy działającym wyjściu pliku kamery');
    if (d.filterKind === RODZAJ_FILTRA_ZAPISU && (a.stan.transmisja.aktywna || a.stan.nagranie.aktywne)) a.naruszenia.push('CreateSourceFilter filtra zapisu w trakcie transmisji albo nagrania');
    // zwykłe pola (bez filterEnabled) — istniejące testy porównują filtr skali w całości
    w.filtry.set(d.filterName, { filterKind: d.filterKind, filterSettings: { ...(d.filterSettings ?? {}) } });
  },
  RemoveSourceFilter: (a, d) => {
    const w = zrodloFiltrow(a, wymagaj(d, 'sourceName'));
    const f = w.filtry.get(wymagaj(d, 'filterName'));
    if (!f) throw new Odmowa(600, 'No filter was found by that name.');
    if (f.filterKind === RODZAJ_FILTRA_ZAPISU && wyjscieKamery(a)) a.naruszenia.push('RemoveSourceFilter przy działającym wyjściu pliku kamery');
    if (f.filterKind === RODZAJ_FILTRA_ZAPISU && (a.stan.transmisja.aktywna || a.stan.nagranie.aktywne)) a.naruszenia.push('RemoveSourceFilter filtra zapisu w trakcie transmisji albo nagrania');
    w.filtry.delete(d.filterName);
  },
  SetSourceFilterEnabled: (a, d) => {
    const f = zrodloFiltrow(a, wymagaj(d, 'sourceName')).filtry.get(wymagaj(d, 'filterName'));
    if (!f) throw new Odmowa(600, 'No filter was found by that name.');
    f.filterEnabled = wymagaj(d, 'filterEnabled');
  },
  SetSourceFilterSettings: (a, d) => {
    const f = zrodloFiltrow(a, wymagaj(d, 'sourceName')).filtry.get(wymagaj(d, 'filterName'));
    if (!f) throw new Odmowa(600, 'No filter was found by that name.');
    f.filterSettings = d.overlay === false ? { ...wymagaj(d, 'filterSettings') } : { ...f.filterSettings, ...wymagaj(d, 'filterSettings') };
  },

  GetSourceScreenshot: (a, d) => {
    const nazwa = wymagaj(d, 'sourceName');
    if (!a.stan.elementy.has(nazwa) && !a.stan.wejscia.has(nazwa)) throw new Odmowa(600, `No source was found by the name of \`${nazwa}\`.`);
    if (wymagaj(d, 'imageFormat') !== 'png') throw new Odmowa(400, 'Your specified image format is invalid or not supported by this system.');
    return { imageData: `data:image/png;base64,${PNG_1X1.toString('base64')}` };
  },

  GetStreamStatus: (a) => {
    const t = a.stan.transmisja;
    const ms = t.aktywna ? Date.now() - t.startMs : 0;
    return { outputActive: t.aktywna, outputReconnecting: t.laczyPonownie, outputTimecode: kodCzasu(ms), outputDuration: ms, outputCongestion: 0, outputBytes: t.bajty, outputSkippedFrames: t.zgubione, outputTotalFrames: t.klatki };
  },
  StartStream: (a) => {
    const t = a.stan.transmisja;
    if (t.aktywna) throw new Odmowa(500, 'The stream output is already running.');
    Object.assign(t, { aktywna: true, startMs: Date.now(), bajty: 0, klatki: 0, zgubione: 0, laczyPonownie: false });
    a.emituj('StreamStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_STARTING' });
    a.emituj('StreamStateChanged', { outputActive: true, outputState: 'OBS_WEBSOCKET_OUTPUT_STARTED' });
  },
  StopStream: (a) => {
    const t = a.stan.transmisja;
    if (!t.aktywna) throw new Odmowa(501, 'The stream output is not running.');
    t.aktywna = false;
    t.laczyPonownie = false;
    a.emituj('StreamStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_STOPPING' });
    a.emituj('StreamStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_STOPPED' });
  },

  GetRecordStatus: (a) => {
    const n = a.stan.nagranie;
    const ms = n.aktywne ? Date.now() - n.startMs : 0;
    return { outputActive: n.aktywne, outputPaused: false, outputTimecode: kodCzasu(ms), outputDuration: ms, outputBytes: n.bajty };
  },
  StartRecord: (a) => {
    const n = a.stan.nagranie;
    if (n.aktywne) throw new Odmowa(500, 'The record output is already running.');
    if (a.stan.nagranieNieRusza) return; // OBS przyjął polecenie, ale nagranie (jeszcze) nie ruszyło
    Object.assign(n, { aktywne: true, startMs: Date.now(), bajty: 0, sciezka: `${a.stan.folderNagran}\\${a.stan.czasNagrania}.mkv` });
    if (fs.existsSync(a.stan.folderNagran)) fs.writeFileSync(n.sciezka, 'atrapa nagrania');
    // Wtyczka Source Record: jej wyjście nazywa się jak filtr i rusza razem z nagraniem, o ile źródło ma obraz.
    const fz = filtrZapisu(a);
    const z = a.stan.zapisKamery;
    if (fz && fz.f.filterEnabled !== false && fz.f.filterSettings.record_mode === 3 && !z.nieRusza && rozmiarZrodla(a, fz.zrodlo).w > 0) {
      const folder = String(fz.f.filterSettings.path ?? '');
      const sciezka = `${folder}/${przesunZnacznik(a.stan.czasNagrania, z.nazwaPozniejS)}.kamera.mp4`;
      z.wyjscie = { nazwa: fz.nazwa, zrodlo: fz.zrodlo, sciezka, aktywne: true, znikaO: 0 };
      if (folder && fs.existsSync(folder)) fs.writeFileSync(sciezka, 'atrapa pliku kamery');
    }
    a.emituj('RecordStateChanged', { outputActive: true, outputState: 'OBS_WEBSOCKET_OUTPUT_STARTED', outputPath: n.sciezka });
  },
  StopRecord: (a) => {
    const n = a.stan.nagranie;
    if (!n.aktywne) throw new Odmowa(501, 'The record output is not running.');
    n.aktywne = false;
    const z = a.stan.zapisKamery;
    if (z.wyjscie) {
      if (z.zamykanieMs > 0) Object.assign(z.wyjscie, { aktywne: false, znikaO: Date.now() + z.zamykanieMs });
      else z.wyjscie = null;
    }
    a.emituj('RecordStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_STOPPED', outputPath: n.sciezka });
    return { outputPath: n.sciezka };
  },

  // Wyjście wtyczki (nazwa = nazwa filtra) istnieje od startu pliku kamery do jego zamknięcia; innych wyjść atrapa
  // po nazwie nie podaje.
  GetOutputStatus: (a, d) => {
    const w = wyjscieKamery(a);
    if (!w || w.nazwa !== wymagaj(d, 'outputName')) throw new Odmowa(600, `No output was found by the name of \`${d.outputName}\`.`);
    return { outputActive: w.aktywne, outputReconnecting: false, outputTimecode: kodCzasu(0), outputDuration: 0, outputCongestion: 0, outputBytes: 0, outputSkippedFrames: 0, outputTotalFrames: 0 };
  },
  // Narzędzie pyta o ustawienia WYŁĄCZNIE wyjścia wtyczki (ścieżka pliku kamery) — testy tego pilnują.
  GetOutputSettings: (a, d) => {
    const w = wyjscieKamery(a);
    if (!w || w.nazwa !== wymagaj(d, 'outputName')) throw new Odmowa(600, `No output was found by the name of \`${d.outputName}\`.`);
    return { outputSettings: { path: w.sciezka } };
  },
  GetRecordDirectory: (a) => ({ recordDirectory: a.stan.folderNagran }),
  SetRecordDirectory: (a, d) => { a.stan.folderNagran = wymagaj(d, 'recordDirectory'); },

  // Prawdziwy OBS zwraca tu klucz transmisji. Narzędzie nie może tego żądania wysłać — testy pilnują, że nie wysyła.
  GetStreamServiceSettings: () => ({ streamServiceType: 'rtmp_common', streamServiceSettings: { key: 'ATRAPA-KLUCZ-NIE-POWINIEN-BYC-CZYTANY' } }),
};

function kodCzasu(ms) {
  const p = (v, n = 2) => String(v).padStart(n, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
}

/** Najmniejszy poprawny PNG 1×1 (przezroczysty piksel). */
export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
