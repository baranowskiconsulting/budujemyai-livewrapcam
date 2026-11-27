// aplikacja/preload/most.cjs — jedyny most między oknem a procesem głównym (contextBridge, contextIsolation, sandbox).
// Okno widzi tylko window.live:
//   okno                    nazwa okna (z argumentu --live-okno=<nazwa>)
//   wywolaj(kanal, dane)    → Promise<wynik>; tylko kanały z listy poniżej
//   nasluchuj(kanal, cb)    → funkcja odpinająca; tylko zdarzenia z listy poniżej
// Lista kanałów = KANALY z aplikacja/glowny/kanaly.js (preload w piaskownicy nie importuje plików; test pilnuje
// zgodności). Proces główny i tak sprawdza, które okno woła który kanał.
const { contextBridge, ipcRenderer } = require('electron');

const KANALY = new Set([
  'stan:pobierz', 'kadr:pobierz', 'obs:uruchom', 'obszar:wybierz', 'obszar:dane', 'obszar:ustaw', 'obszar:anuluj',
  'kamera:ustaw', 'podglad:otworz', 'podglad:zrzut', 'transmisja:start', 'nagranie:start', 'stop', 'plakietka:zyje',
  'okno:glowne',
]);
const ZDARZENIA = new Set(['stan', 'wynik', 'kadr']);

const PREFIKS = '--live-okno=';
const argument = (process.argv || []).find((a) => typeof a === 'string' && a.startsWith(PREFIKS));

contextBridge.exposeInMainWorld('live', Object.freeze({
  okno: argument ? argument.slice(PREFIKS.length) : null,
  wywolaj: (kanal, dane) => {
    if (!KANALY.has(kanal)) return Promise.resolve({ ok: false, kod: 'ODMOWA', komunikat: `Nieznany kanał: ${kanal}` });
    return ipcRenderer.invoke(kanal, dane);
  },
  nasluchuj: (kanal, cb) => {
    if (!ZDARZENIA.has(kanal) || typeof cb !== 'function') return () => {};
    const f = (_e, d) => cb(d);
    ipcRenderer.on(kanal, f);
    return () => { ipcRenderer.off(kanal, f); };
  },
}));
