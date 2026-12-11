// live stan — czy OBS działa i odpowiada, co nadaje i nagrywa, bitrate, zgubione klatki, strażnik.

import { nazwaUkladu, opisKadru, policzKadr } from '../kadr.js';
import { zObs } from '../polaczenie.js';
import { NAZWY, opisWideo, wideoDlaKadru, wideoZgodne } from '../scena.js';
import { stanStraznika } from '../straznik.js';
import { czytajUstawienia, kameraZUstawien, ukladZUstawien } from '../ustawienia.js';
import { czasTekst, liczba, rozmiarTekst } from '../wynik.js';
import { ZAPIS, stanZapisuKamery } from '../zapis-kamery.js';

export const opis = {
  nazwa: 'stan',
  opis: 'czy OBS działa i odpowiada, czy trwa transmisja i nagranie, bitrate, zgubione klatki',
  argumenty: {},
};

const procent = (czesc, calosc) => (calosc > 0 ? `${liczba((100 * czesc) / calosc, 1)}%` : '0%');

export async function wykonaj(_arg, k) {
  const ustawienia = czytajUstawienia(k.s.ustawienia);
  return zObs(k, async (klient, wersje) => {
    const wideo = await klient.zadanie('GetVideoSettings');
    const profil = await klient.zadanie('GetProfileList');
    const kolekcja = await klient.zadanie('GetSceneCollectionList');
    const sceny = await klient.zadanie('GetSceneList');
    const nagranie = await klient.zadanie('GetRecordStatus');
    const statystyki = await klient.zadanie('GetStats');
    let transmisja = await klient.zadanie('GetStreamStatus');

    // Bitrate = przyrost wysłanych bajtów między dwoma odczytami
    let kbps = null;
    if (transmisja.outputActive) {
      const t0 = k.teraz();
      const pierwszy = transmisja;
      await k.czekaj(1000);
      transmisja = await klient.zadanie('GetStreamStatus');
      const dt = Math.max(1, k.teraz() - t0);
      kbps = Math.max(0, Math.round(((transmisja.outputBytes - pierwszy.outputBytes) * 8) / dt));
    }

    const straznik = stanStraznika(k.s, k.teraz());
    const linie = [];
    const ostrzezenia = [];
    linie.push(`Profil: ${profil.currentProfileName}; kolekcja scen: ${kolekcja.currentSceneCollectionName}; scena na wizji: ${sceny.currentProgramSceneName ?? '—'}.`);
    linie.push(`Obraz: ${opisWideo(wideo)}.`);
    if (sceny.currentProgramSceneName !== NAZWY.scena) ostrzezenia.push(`Na wizji nie ma sceny „${NAZWY.scena}”. Uruchom „live przygotuj”.`);

    if (transmisja.outputActive) {
      linie.push(`Transmisja: TRWA ${czasTekst(transmisja.outputDuration)}, ${liczba(kbps)} kb/s, zgubione klatki sieci ${liczba(transmisja.outputSkippedFrames)} z ${liczba(transmisja.outputTotalFrames)} (${procent(transmisja.outputSkippedFrames, transmisja.outputTotalFrames)}), przeciążenie łącza ${liczba(100 * (transmisja.outputCongestion ?? 0))}%.`);
      if (transmisja.outputReconnecting) ostrzezenia.push('Transmisja straciła połączenie z serwerem i łączy się ponownie.');
      if (!straznik.czuwa) ostrzezenia.push('Transmisja trwa, a strażnik nie czuwa (start był poza „live start”?). Koniec transmisji nie jest pilnowany.');
    } else {
      linie.push(`Transmisja: nie trwa${transmisja.outputReconnecting ? ' (OBS próbuje się połączyć)' : ''}.`);
    }
    linie.push(nagranie.outputActive
      ? `Nagranie: TRWA ${czasTekst(nagranie.outputDuration)}, ${rozmiarTekst(nagranie.outputBytes)}${nagranie.outputPaused ? ' (wstrzymane)' : ''}.`
      : 'Nagranie: nie trwa.');
    // Plik samej kamery obok nagrania (wtyczka Source Record): jedna linia, co z nim będzie
    const zapis = await stanZapisuKamery(klient, NAZWY.okienko);
    const zapisWlaczony = ustawienia.zapisKamery !== false;
    if (!zapisWlaczony) linie.push('Plik kamery: wyłączony w ustawieniach (zapisKamery).');
    else if (!zapis.wtyczka) linie.push('Plik kamery: nie będzie zapisywany — OBS nie ma wtyczki Source Record.');
    else if (!zapis.zrodlo) linie.push(`Plik kamery: nie będzie zapisywany — scena nie jest przygotowana, brak źródła „${ZAPIS.zrodlo}” w scenie „${NAZWY.okienko}” (uruchom „live przygotuj”).`);
    else if (zapis.nagrywa) linie.push('Plik kamery: NAGRYWA.');
    else linie.push(`Plik kamery: gotowy (źródło ${zapis.obraz.w}×${zapis.obraz.h}${zapis.filtr ? ', filtr czeka na nagranie' : ''}).`);
    if (zapisWlaczony && zapis.wtyczka && zapis.zrodlo) {
      if (nagranie.outputActive && !zapis.nagrywa) ostrzezenia.push('Nagranie trwa bez pliku kamery (zaczęte poza „live” albo wtyczka nie ruszyła).');
      if (!(zapis.obraz.w > 0)) ostrzezenia.push(`Źródło „${ZAPIS.zrodlo}” nie daje obrazu — plik kamery nie powstanie, dopóki kamera się nie odezwie.`);
    }
    linie.push(`Klatki: opóźnione w renderowaniu ${liczba(statystyki.renderSkippedFrames)} z ${liczba(statystyki.renderTotalFrames)} (${procent(statystyki.renderSkippedFrames, statystyki.renderTotalFrames)}), pominięte przez koder ${liczba(statystyki.outputSkippedFrames)} z ${liczba(statystyki.outputTotalFrames)} (${procent(statystyki.outputSkippedFrames, statystyki.outputTotalFrames)}).`);
    linie.push(`Komputer: procesor ${liczba(statystyki.cpuUsage, 1)}%, pamięć OBS ${liczba(statystyki.memoryUsage)} MB, wolne miejsce na dysku nagrań ${liczba(statystyki.availableDiskSpace / 1024, 1)} GB.`);
    linie.push(straznik.czuwa
      ? `Strażnik: czuwa od ${straznik.start}, zakończy transmisję i nagranie najpóźniej o ${straznik.limitDo}.`
      : 'Strażnik: nie czuwa.');

    // Kadr z ustawień (bez pytania OBS o elementy sceny)
    try {
      const monitor = ustawienia.monitor;
      const obszar = ustawienia.obszar ?? { x: 0, y: 0, w: monitor.w, h: monitor.h };
      const uklad = ukladZUstawien(ustawienia);
      const kadr = policzKadr({ obszar, monitor, kamera: kameraZUstawien(ustawienia), uklad });
      linie.push(`Zapisany obszar: ${obszar.w}×${obszar.h} od punktu (${obszar.x}, ${obszar.y}), układ „${nazwaUkladu(uklad)}”. ${opisKadru(kadr)[1]}`);
      const oczekiwane = wideoDlaKadru(kadr);
      if (!wideoZgodne(wideo, oczekiwane)) ostrzezenia.push(`Obraz OBS (${opisWideo(wideo)}) nie zgadza się z układem „${nazwaUkladu(uklad)}”: ma być ${opisWideo(oczekiwane)}. Uruchom „live przygotuj”.`);
    } catch (e) {
      ostrzezenia.push(`Zapisany obszar jest niepoprawny: ${e.message}`);
    }
    if (ustawienia.uszkodzony) ostrzezenia.push('Plik ustawień narzędzia jest uszkodzony — użyłem ustawień domyślnych.');

    return {
      ok: true,
      komunikat: `OBS działa i odpowiada (OBS ${wersje.obsStudioVersion ?? '?'}, obs-websocket ${wersje.obsWebSocketVersion ?? '?'}).`,
      linie,
      ostrzezenia,
      dane: {
        stanObs: 'odpowiada', wersje, profil: profil.currentProfileName, kolekcja: kolekcja.currentSceneCollectionName,
        scena: sceny.currentProgramSceneName, wideo,
        transmisja: { ...transmisja, kbps }, nagranie, statystyki,
        plikKamery: { wlaczony: zapisWlaczony, ...zapis },
        straznik: { czuwa: straznik.czuwa, start: straznik.start ?? null, limitDo: straznik.limitDo ?? null },
      },
    };
  });
}
