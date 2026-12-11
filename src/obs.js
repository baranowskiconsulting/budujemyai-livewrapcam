// src/obs.js — klient obs-websocket 5 (sterowanie OBS Studio 28+), bez zależności: wbudowany WebSocket i node:crypto.
//
// Protokół (docs/generated/protocol.md w repo obsproject/obs-websocket):
//   serwer → Hello (op 0) → klient → Identify (op 1, z odpowiedzią na wyzwanie, gdy jest hasło) → serwer → Identified (op 2);
//   potem Request (op 6) / RequestResponse (op 7) oraz Event (op 5).
//
// Bezpieczeństwo:
// - żądanie GetStreamServiceSettings zwraca klucz transmisji, więc ten klient go NIE wysyła (ZADANIA_ZAKAZANE);
// - hasło nie trafia do komunikatów błędów ani do dziennika;
// - domyślny adres to 127.0.0.1 — narzędzie rozmawia tylko z OBS na tym samym komputerze.

import { createHash } from 'node:crypto';

/** Domyślny adres sterowania OBS. */
export const ADRES_DOMYSLNY = 'ws://127.0.0.1:4455';

/** Wersja protokołu, którą mówi ten klient. */
export const WERSJA_RPC = 1;

/** Numery komunikatów (WebSocketOpCode). */
export const OP = Object.freeze({
  Hello: 0, Identify: 1, Identified: 2, Reidentify: 3, Event: 5, Request: 6, RequestResponse: 7,
  RequestBatch: 8, RequestBatchResponse: 9,
});

/** Kody zamknięcia połączenia (WebSocketCloseCode). */
export const KOD_ZAMKNIECIA = Object.freeze({
  UnknownReason: 4000, MessageDecodeError: 4002, MissingDataField: 4003, InvalidDataFieldType: 4004,
  InvalidDataFieldValue: 4005, UnknownOpCode: 4006, NotIdentified: 4007, AlreadyIdentified: 4008,
  AuthenticationFailed: 4009, UnsupportedRpcVersion: 4010, SessionInvalidated: 4011, UnsupportedFeature: 4012,
});

/** Kody odpowiedzi na żądanie (RequestStatus) — te, które narzędzie rozróżnia. */
export const STATUS = Object.freeze({
  Success: 100, UnknownRequestType: 204, NotReady: 207, OutputRunning: 500, OutputNotRunning: 501,
  ResourceNotFound: 600, ResourceAlreadyExists: 601, InvalidResourceState: 604, InvalidInputKind: 605,
});

/** Grupy zdarzeń (EventSubscription). Mierniki głośności nie wchodzą do „All” — trzeba o nie poprosić osobno. */
export const SUBSKRYPCJE = Object.freeze({
  None: 0,
  General: 1 << 0, Config: 1 << 1, Scenes: 1 << 2, Inputs: 1 << 3, Transitions: 1 << 4, Filters: 1 << 5,
  Outputs: 1 << 6, SceneItems: 1 << 7, MediaInputs: 1 << 8, Vendors: 1 << 9, Ui: 1 << 10, Canvases: 1 << 11,
  All: (1 << 12) - 1,
  InputVolumeMeters: 1 << 16,
});

/**
 * Żądania, których ten klient nigdy nie wyśle. GetStreamServiceSettings zwraca klucz transmisji, a
 * SetStreamServiceSettings go zapisuje — klucz wpisuje w OBS wyłącznie Daniel.
 */
export const ZADANIA_ZAKAZANE = Object.freeze(new Set(['GetStreamServiceSettings', 'SetStreamServiceSettings']));

/** Stany wyjścia w zdarzeniach StreamStateChanged i RecordStateChanged. */
export const STAN_WYJSCIA = Object.freeze({
  STARTING: 'OBS_WEBSOCKET_OUTPUT_STARTING', STARTED: 'OBS_WEBSOCKET_OUTPUT_STARTED',
  STOPPING: 'OBS_WEBSOCKET_OUTPUT_STOPPING', STOPPED: 'OBS_WEBSOCKET_OUTPUT_STOPPED',
  RECONNECTING: 'OBS_WEBSOCKET_OUTPUT_RECONNECTING', RECONNECTED: 'OBS_WEBSOCKET_OUTPUT_RECONNECTED',
});

/**
 * Błąd rozmowy z OBS.
 * `kod`: BRAK_POLACZENIA | BRAK_POWITANIA | BRAK_HASLA | ZLE_HASLO | ZLA_WERSJA | POLACZENIE_ZERWANE |
 *        BRAK_ODPOWIEDZI | ZADANIE_ODRZUCONE | ZADANIE_ZAKAZANE | NIE_POLACZONO | ZLA_ODPOWIEDZ
 */
export class BladObs extends Error {
  /**
   * @param {string} kod
   * @param {string} komunikat po polsku
   * @param {{wskazowka?: string, zadanie?: string, status?: number, komentarz?: string, kodZamkniecia?: number}} [d]
   */
  constructor(kod, komunikat, d = {}) {
    super(komunikat);
    this.name = 'BladObs';
    this.kod = kod;
    if (d.wskazowka) this.wskazowka = d.wskazowka;
    if (d.zadanie) this.zadanie = d.zadanie;
    if (d.status !== undefined) this.status = d.status;
    if (d.komentarz) this.komentarz = d.komentarz;
    if (d.kodZamkniecia !== undefined) this.kodZamkniecia = d.kodZamkniecia;
  }
}

/**
 * Odpowiedź na wyzwanie z Hello: base64(sha256(base64(sha256(hasło + sól)) + wyzwanie)).
 * @param {string} haslo @param {string} sol @param {string} wyzwanie
 */
export function odpowiedzNaWyzwanie(haslo, sol, wyzwanie) {
  const sekret = createHash('sha256').update(haslo + sol).digest('base64');
  return createHash('sha256').update(sekret + wyzwanie).digest('base64');
}

/** Polski opis najczęstszych odmów OBS. @param {number} status @param {string} zadanie */
function opisStatusu(status, zadanie) {
  switch (status) {
    case STATUS.UnknownRequestType: return `OBS nie zna żądania ${zadanie} (za stara albo inna wersja obs-websocket).`;
    case STATUS.NotReady: return 'OBS jeszcze się uruchamia albo właśnie zmienia profil lub kolekcję scen.';
    case STATUS.OutputRunning: return 'Wyjście już działa (transmisja albo nagranie trwa).';
    case STATUS.OutputNotRunning: return 'Wyjście nie działa (transmisja albo nagranie nie trwa).';
    case STATUS.ResourceNotFound: return 'OBS nie znalazł wskazanej sceny, źródła albo elementu.';
    case STATUS.ResourceAlreadyExists: return 'Taki element już istnieje w OBS.';
    case STATUS.InvalidResourceState: return 'Element w OBS jest w stanie, który nie pozwala na tę operację.';
    case STATUS.InvalidInputKind: return 'OBS nie zna tego rodzaju źródła.';
    default: return `OBS odrzucił żądanie ${zadanie} (kod ${status}).`;
  }
}

/** Klient jednego połączenia z OBS. Po zamknięciu utwórz nowy obiekt. */
export class KlientObs {
  /**
   * @param {object} [o]
   * @param {string} [o.adres] adres ws://, domyślnie 127.0.0.1:4455
   * @param {string} [o.haslo] hasło obs-websocket
   * @param {number} [o.limitPolaczeniaMs] czas na połączenie i powitanie
   * @param {number} [o.limitZadaniaMs] czas na odpowiedź na jedno żądanie
   * @param {number} [o.subskrypcje] maska zdarzeń (SUBSKRYPCJE), domyślnie tylko Outputs i General
   * @param {typeof globalThis.WebSocket} [o.WebSocket] do podmiany w testach
   */
  constructor({ adres = ADRES_DOMYSLNY, haslo, limitPolaczeniaMs = 3000, limitZadaniaMs = 5000,
    subskrypcje = SUBSKRYPCJE.General | SUBSKRYPCJE.Outputs, WebSocket = globalThis.WebSocket } = {}) {
    this.adres = adres;
    this.limitPolaczeniaMs = limitPolaczeniaMs;
    this.limitZadaniaMs = limitZadaniaMs;
    this.subskrypcje = subskrypcje;
    /** Wersje podane przez OBS w Hello. */
    this.wersje = null;
    this.#haslo = haslo;
    this.#WebSocket = WebSocket;
  }

  #haslo;
  #WebSocket;
  /** @type {WebSocket|null} */
  #ws = null;
  #zidentyfikowany = false;
  #licznik = 0;
  /** @type {Map<string, {typ: string, resolve: Function, reject: Function, zegar: any}>} */
  #oczekujace = new Map();
  /** @type {Map<string, Set<Function>>} */
  #sluchacze = new Map();
  /** @type {Set<Function>} */
  #sluchaczeZamkniecia = new Set();
  /** @type {BladObs|null} */
  #powodZamkniecia = null;

  /** Czy połączenie jest otwarte i po powitaniu. */
  get polaczony() {
    return this.#zidentyfikowany && this.#ws?.readyState === 1;
  }

  /**
   * Łączy się i przechodzi powitanie. Zwraca wersje podane przez OBS.
   * Błędy: BRAK_POLACZENIA (nikt nie słucha na porcie), BRAK_POWITANIA (połączenie jest, OBS milczy),
   * BRAK_HASLA, ZLE_HASLO, ZLA_WERSJA.
   * @returns {Promise<{obsStudioVersion?: string, obsWebSocketVersion?: string, rpcVersion?: number}>}
   */
  polacz() {
    if (this.#ws) return Promise.reject(new BladObs('NIE_POLACZONO', 'Ten klient był już używany. Utwórz nowy obiekt KlientObs.'));
    if (typeof this.#WebSocket !== 'function') {
      return Promise.reject(new BladObs('BRAK_POLACZENIA', 'Ten Node nie ma wbudowanego WebSocket (potrzebny Node 22 lub nowszy).'));
    }
    return new Promise((resolve, reject) => {
      let otwarte = false;
      let rozstrzygniete = false;
      const koniec = (blad, wynik) => {
        if (rozstrzygniete) return;
        rozstrzygniete = true;
        clearTimeout(zegar);
        if (blad) {
          this.#powodZamkniecia = blad;
          try { this.#ws?.close(); } catch { /* już zamknięte */ }
          reject(blad);
        } else resolve(wynik);
      };

      let ws;
      try {
        ws = new this.#WebSocket(this.adres);
      } catch (e) {
        reject(new BladObs('BRAK_POLACZENIA', `Zły adres sterowania OBS: ${this.adres} (${e?.message ?? e}).`));
        return;
      }
      this.#ws = ws;

      const zegar = setTimeout(() => {
        koniec(otwarte
          ? new BladObs('BRAK_POWITANIA', `OBS przyjął połączenie na ${this.adres}, ale nie przywitał się w ${this.limitPolaczeniaMs} ms.`)
          : new BladObs('BRAK_POLACZENIA', `Brak odpowiedzi z ${this.adres} w ${this.limitPolaczeniaMs} ms.`));
      }, this.limitPolaczeniaMs);

      ws.addEventListener('open', () => { otwarte = true; });

      ws.addEventListener('error', () => {
        // Zdarzenie 'close' przyjdzie zaraz potem; tu tylko przypadek, gdy połączenie w ogóle nie powstało.
        if (!otwarte) koniec(new BladObs('BRAK_POLACZENIA', `Nikt nie odpowiada pod adresem ${this.adres}.`));
      });

      ws.addEventListener('close', (ev) => {
        const blad = this.#bladZamkniecia(ev?.code, ev?.reason, otwarte);
        this.#zidentyfikowany = false;
        koniec(blad);
        this.#powodZamkniecia ??= blad;
        this.#odrzucOczekujace(blad.kod === 'POLACZENIE_ZERWANE' ? blad : this.#powodZamkniecia);
        for (const fn of this.#sluchaczeZamkniecia) { try { fn(blad); } catch { /* słuchacz nie psuje klienta */ } }
      });

      ws.addEventListener('message', (ev) => {
        let m;
        try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
        if (!m || typeof m.op !== 'number') return;
        const d = m.d ?? {};
        if (m.op === OP.Hello) {
          this.wersje = { obsStudioVersion: d.obsStudioVersion, obsWebSocketVersion: d.obsWebSocketVersion, rpcVersion: d.rpcVersion };
          const identyfikacja = { rpcVersion: WERSJA_RPC, eventSubscriptions: this.subskrypcje };
          if (d.authentication) {
            if (!this.#haslo) {
              koniec(new BladObs('BRAK_HASLA', 'OBS wymaga hasła do sterowania, a narzędzie go nie ma.', {
                wskazowka: 'Uruchom „live instaluj” przy zamkniętym OBS — zapisze hasło po obu stronach.',
              }));
              return;
            }
            identyfikacja.authentication = odpowiedzNaWyzwanie(this.#haslo, d.authentication.salt, d.authentication.challenge);
          }
          this.#wyslij(OP.Identify, identyfikacja);
        } else if (m.op === OP.Identified) {
          this.#zidentyfikowany = true;
          koniec(null, this.wersje);
        } else if (m.op === OP.RequestResponse) {
          this.#odbierzOdpowiedz(d);
        } else if (m.op === OP.Event) {
          this.#rozeslij(d.eventType, d.eventData ?? {});
        }
      });
    });
  }

  /** @param {number} [kod] @param {string} [powod] @param {boolean} [bylOtwarty] */
  #bladZamkniecia(kod, powod, bylOtwarty) {
    if (kod === KOD_ZAMKNIECIA.AuthenticationFailed) {
      return new BladObs('ZLE_HASLO', 'OBS odrzucił hasło do sterowania.', {
        kodZamkniecia: kod,
        wskazowka: 'Hasło w narzędziu i w OBS się różnią. Zamknij OBS (Plik → Zakończ) i uruchom „live instaluj”, żeby zapisać je ponownie po obu stronach.',
      });
    }
    if (kod === KOD_ZAMKNIECIA.UnsupportedRpcVersion) {
      return new BladObs('ZLA_WERSJA', `OBS nie obsługuje wersji ${WERSJA_RPC} protokołu sterowania.`, { kodZamkniecia: kod });
    }
    if (!bylOtwarty) return new BladObs('BRAK_POLACZENIA', `Nikt nie odpowiada pod adresem ${this.adres}.`, { kodZamkniecia: kod });
    const opis = powod ? ` (${powod})` : '';
    return new BladObs('POLACZENIE_ZERWANE', `Połączenie z OBS zostało zamknięte${kod ? `, kod ${kod}` : ''}${opis}.`, { kodZamkniecia: kod });
  }

  #wyslij(op, d) {
    this.#ws.send(JSON.stringify({ op, d }));
  }

  #odbierzOdpowiedz(d) {
    const o = this.#oczekujace.get(d.requestId);
    if (!o) return;
    this.#oczekujace.delete(d.requestId);
    clearTimeout(o.zegar);
    const s = d.requestStatus ?? {};
    if (s.result === true) {
      o.resolve(d.responseData ?? {});
    } else {
      const komentarz = typeof s.comment === 'string' ? s.comment : undefined;
      o.reject(new BladObs('ZADANIE_ODRZUCONE', `${opisStatusu(s.code, o.typ)}${komentarz ? ` Odpowiedź OBS: ${komentarz}` : ''}`, {
        zadanie: o.typ, status: s.code, komentarz,
      }));
    }
  }

  #odrzucOczekujace(blad) {
    for (const [, o] of this.#oczekujace) {
      clearTimeout(o.zegar);
      o.reject(blad);
    }
    this.#oczekujace.clear();
  }

  #rozeslij(typ, dane) {
    for (const fn of this.#sluchacze.get(typ) ?? []) { try { fn(dane); } catch { /* słuchacz nie psuje klienta */ } }
    for (const fn of this.#sluchacze.get('*') ?? []) { try { fn(dane, typ); } catch { /* jw. */ } }
  }

  /**
   * Wysyła żądanie i czeka na odpowiedź. Zwraca `responseData` (pusty obiekt, gdy żądanie nic nie zwraca).
   * Błędy: ZADANIE_ZAKAZANE, NIE_POLACZONO, BRAK_ODPOWIEDZI, ZADANIE_ODRZUCONE (z polem `status`), POLACZENIE_ZERWANE.
   * @param {string} typ nazwa żądania, np. 'GetVersion'
   * @param {object} [dane] pola żądania
   * @param {{limitMs?: number}} [o]
   * @returns {Promise<any>}
   */
  zadanie(typ, dane, { limitMs = this.limitZadaniaMs } = {}) {
    if (ZADANIA_ZAKAZANE.has(typ)) {
      return Promise.reject(new BladObs('ZADANIE_ZAKAZANE', `Żądanie ${typ} jest zablokowane w narzędziu: dotyczy klucza transmisji.`, { zadanie: typ }));
    }
    if (!this.polaczony) {
      return Promise.reject(this.#powodZamkniecia ?? new BladObs('NIE_POLACZONO', 'Brak połączenia z OBS. Najpierw polacz().', { zadanie: typ }));
    }
    const requestId = `live-${++this.#licznik}`;
    return new Promise((resolve, reject) => {
      const zegar = setTimeout(() => {
        this.#oczekujace.delete(requestId);
        reject(new BladObs('BRAK_ODPOWIEDZI', `OBS nie odpowiedział na ${typ} w ${limitMs} ms.`, {
          zadanie: typ,
          wskazowka: 'OBS może czekać na odpowiedź w otwartym oknie (pytanie, ustawienia). Sprawdź okno OBS.',
        }));
      }, limitMs);
      this.#oczekujace.set(requestId, { typ, resolve, reject, zegar });
      try {
        this.#wyslij(OP.Request, dane === undefined ? { requestType: typ, requestId } : { requestType: typ, requestId, requestData: dane });
      } catch (e) {
        clearTimeout(zegar);
        this.#oczekujace.delete(requestId);
        reject(new BladObs('POLACZENIE_ZERWANE', `Nie udało się wysłać ${typ}: ${e?.message ?? e}.`, { zadanie: typ }));
      }
    });
  }

  /**
   * Jak zadanie(), ale odmowa OBS o wskazanym kodzie zwraca `null` zamiast błędu (np. „nie znaleziono”).
   * @param {string} typ @param {object} [dane] @param {number[]} [kody] @param {{limitMs?: number}} [o]
   */
  async zadanieLubNull(typ, dane, kody = [STATUS.ResourceNotFound], o = {}) {
    try {
      return await this.zadanie(typ, dane, o);
    } catch (e) {
      if (e instanceof BladObs && e.kod === 'ZADANIE_ODRZUCONE' && kody.includes(e.status)) return null;
      throw e;
    }
  }

  /**
   * Nasłuch zdarzenia OBS ('*' = wszystkie; wtedy słuchacz dostaje też nazwę). Zwraca funkcję wyłączającą.
   * @param {string} typ @param {(dane: any, typ?: string) => void} fn
   */
  na(typ, fn) {
    if (!this.#sluchacze.has(typ)) this.#sluchacze.set(typ, new Set());
    this.#sluchacze.get(typ).add(fn);
    return () => this.#sluchacze.get(typ)?.delete(fn);
  }

  /** Nasłuch zamknięcia połączenia (słuchacz dostaje BladObs). Zwraca funkcję wyłączającą. */
  naZamkniecie(fn) {
    this.#sluchaczeZamkniecia.add(fn);
    return () => this.#sluchaczeZamkniecia.delete(fn);
  }

  /**
   * Czeka na zdarzenie spełniające warunek. Po czasie zwraca `null` (to nie jest błąd).
   * @param {string} typ @param {(dane: any) => boolean} [warunek] @param {number} [limitMs]
   * @returns {Promise<any|null>}
   */
  czekajNaZdarzenie(typ, warunek = () => true, limitMs = 5000) {
    return new Promise((resolve) => {
      const koniec = (v) => { clearTimeout(zegar); wylacz(); wylaczZamkniecie(); resolve(v); };
      const wylacz = this.na(typ, (dane) => { if (warunek(dane)) koniec(dane); });
      const wylaczZamkniecie = this.naZamkniecie(() => koniec(null));
      const zegar = setTimeout(() => koniec(null), limitMs);
    });
  }

  /** Zamyka połączenie (kod 1000). Bezpieczne do wielokrotnego wołania. */
  zamknij() {
    const ws = this.#ws;
    if (!ws || ws.readyState >= 2) return Promise.resolve();
    this.#powodZamkniecia = new BladObs('NIE_POLACZONO', 'Połączenie z OBS zostało zamknięte przez narzędzie.');
    return new Promise((resolve) => {
      const zegar = setTimeout(resolve, 1000);
      ws.addEventListener('close', () => { clearTimeout(zegar); resolve(); });
      try { ws.close(1000); } catch { clearTimeout(zegar); resolve(); }
    });
  }
}

/**
 * Łączy się z OBS i mówi, w jakim stanie jest sterowanie. Nie rzuca błędów połączenia — zwraca rozpoznanie.
 *
 * Stany:
 * - 'odpowiada'   — połączenie i powitanie udane; `klient` jest otwarty (zamknij go po użyciu);
 * - 'nie-dziala'  — nikt nie słucha i nie ma procesu OBS;
 * - 'milczy'      — proces OBS działa, ale sterowanie nie odpowiada (wyłączony serwer, okno z pytaniem, start w toku);
 * - 'obcy-serwer' — ktoś słucha na porcie, ale to nie OBS (brak procesu, brak powitania);
 * - 'zle-haslo' | 'brak-hasla' | 'zla-wersja' — OBS odpowiada, ale nie wpuszcza.
 *
 * @param {object} o
 * @param {string} [o.adres]
 * @param {string} [o.haslo]
 * @param {() => Promise<boolean|null>} o.czyProcesDziala czy proces OBS istnieje (null = nie udało się sprawdzić)
 * @param {object} [o.opcjeKlienta] dodatkowe opcje KlientObs (limity, subskrypcje, WebSocket)
 * @returns {Promise<{stan: string, klient?: KlientObs, wersje?: object, blad?: BladObs, proces: boolean|null}>}
 */
export async function rozpoznajObs({ adres = ADRES_DOMYSLNY, haslo, czyProcesDziala, opcjeKlienta = {} }) {
  const klient = new KlientObs({ adres, haslo, ...opcjeKlienta });
  try {
    const wersje = await klient.polacz();
    return { stan: 'odpowiada', klient, wersje, proces: true };
  } catch (e) {
    await klient.zamknij();
    if (!(e instanceof BladObs)) throw e;
    if (e.kod === 'ZLE_HASLO') return { stan: 'zle-haslo', blad: e, proces: true };
    if (e.kod === 'BRAK_HASLA') return { stan: 'brak-hasla', blad: e, proces: true };
    if (e.kod === 'ZLA_WERSJA') return { stan: 'zla-wersja', blad: e, proces: true };
    let proces = null;
    try { proces = await czyProcesDziala(); } catch { proces = null; }
    if (e.kod === 'BRAK_POLACZENIA') return { stan: proces ? 'milczy' : 'nie-dziala', blad: e, proces };
    // BRAK_POWITANIA albo POLACZENIE_ZERWANE przed powitaniem
    return { stan: proces === false ? 'obcy-serwer' : 'milczy', blad: e, proces };
  }
}
