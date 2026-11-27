// aplikacja/glowny/kanaly.js — kanały IPC i okna, które mogą ich używać. Proces główny odrzuca każde wywołanie spoza
// tej listy (np. plakietka nie może zacząć transmisji, okno wyboru obszaru nie może jej zatrzymać).
// Ta sama lista stoi w aplikacja/preload/most.cjs (preload w piaskownicy nie importuje plików); test pilnuje zgodności.

/** Kanał → okna, które mogą go wywołać. */
export const KANALY = Object.freeze({
  'stan:pobierz': Object.freeze(['glowne', 'plakietka']),
  'kadr:pobierz': Object.freeze(['glowne']),
  'obs:uruchom': Object.freeze(['glowne']),
  'obszar:wybierz': Object.freeze(['glowne']),
  'obszar:dane': Object.freeze(['obszar']),
  'obszar:ustaw': Object.freeze(['obszar']),
  'obszar:anuluj': Object.freeze(['obszar']),
  'kamera:ustaw': Object.freeze(['glowne']),
  'podglad:otworz': Object.freeze(['glowne']),
  'podglad:zrzut': Object.freeze(['podglad']),
  'transmisja:start': Object.freeze(['glowne']),
  'nagranie:start': Object.freeze(['glowne']),
  'stop': Object.freeze(['glowne', 'plakietka']),
  'plakietka:zyje': Object.freeze(['plakietka']),
  'okno:glowne': Object.freeze(['plakietka']),
});

/** Zdarzenia wysyłane przez proces główny do okien. */
export const ZDARZENIA = Object.freeze(['stan', 'wynik', 'kadr']);

/** Czy okno `okno` może wywołać kanał `kanal`. */
export function czyWolno(kanal, okno) {
  return Object.hasOwn(KANALY, kanal) && typeof okno === 'string' && KANALY[kanal].includes(okno);
}
