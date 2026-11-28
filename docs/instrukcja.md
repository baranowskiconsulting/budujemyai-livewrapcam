# Narzędzie `live` — instrukcja

`live` steruje OBS Studio 33 (wersja przenośna w `C:\OBS-BudujemyAI\`) przez wbudowane sterowanie zdalne (obs-websocket 5). Składa wybrany obszar ekranu i kamerę w kadr **2560×1440 przy 30 kl./s** z kamerą w pasie na dole (układ „pas”, domyślny) albo w obraz o rozmiarze obszaru z kamerą w jego rogu (układ „obszar”), zaczyna i kończy transmisję na YouTube oraz nagranie lokalne.

- Uruchamianie: `C:\dev\budujemyai-live\bin\live <polecenie>` (Git Bash) albo `bin\live.cmd <polecenie>` (cmd, PowerShell).
- Opis polecenia: `live <polecenie> --pomoc`. Lista poleceń: `live`.
- Wynik dla programu: dopisz `--json` (jeden obiekt JSON: `ok`, `kod`, `komunikat`, `wskazowka`, `linie`, `ostrzezenia`, `dane`).
- Kody wyjścia: `0` — dobrze, `1` — błąd wykonania (np. OBS nie działa), `2` — złe wywołanie (w tym `live start` bez `--potwierdzam`).
- Narzędzie niczego nie pyta w trakcie i nie potrzebuje paczek npm (Node 24, sam JavaScript). Paczka `electron` jest potrzebna tylko aplikacji na pulpicie (rozdział „Aplikacja na pulpicie”).

## Pierwsze uruchomienie

1. **Daniel**: rozpakuj OBS Studio 33 (zip dla Windows x64 z obsproject.com) do `C:\OBS-BudujemyAI\` — tak, żeby istniał plik `C:\OBS-BudujemyAI\bin\64bit\obs64.exe`. OBS ma być zamknięty.
2. `live instaluj` — zapisuje ustawienia startowe OBS (szczegóły niżej) i plik `C:\OBS-BudujemyAI\Uruchom OBS BudujemyAI.cmd`.
3. **Daniel**: uruchom OBS tym plikiem. Gdy zapora Windows zapyta o dostęp z sieci — **odmów** (sterowanie ma działać tylko na tym komputerze).
4. **Daniel**: ustaw koder w OBS (Ustawienia → Wyjście: NVENC HEVC, stały bitrate 15 Mb/s, klatka kluczowa co 2 s; nagrywanie tym samym koderem). Zamknij OBS z menu **Plik → Zakończ**.
5. `live instaluj --odczytaj-koder` — pokazuje, co OBS zapisał w profilu. Z tego powstanie później zapis kodera przez `live instaluj` (patrz „Koder”).
6. Uruchom OBS ponownie, potem `live stan`, `live obszar --z-localcam`, `live przygotuj`, `live zrzut <plik.png>`, `live probka`.

## Polecenia

### `live instaluj`

Przy **zamkniętym** OBS zapisuje jego pliki startowe w `C:\OBS-BudujemyAI\config\obs-studio\`. Gdy OBS działa, odmawia (OBS nadpisałby pliki przy wyjściu). Gdy OBS nie jest rozpakowany, odmawia i mówi, co zrobić. Istniejące pliki uzupełnia — zmienia tylko swoje klucze, resztę zostawia.

| Plik | Co ustawia |
|---|---|
| `portable_mode.txt`, `disable_updater.txt` (w folderze OBS) | tryb przenośny; OBS nie uruchamia aktualizatora |
| `plugin_config\obs-websocket\config.json` | sterowanie włączone, port 4455, wymagane hasło, bez okienek powiadomień |
| `global.ini` | `EnableAutoUpdates=false` |
| `user.ini` | `FirstRun=true` (bez kreatora), `HideOBSWindowsFromCapture=true` (okna OBS niewidoczne w przechwytywaniu), ikona w zasobniku, pytanie przy zamykaniu w trakcie transmisji, bieżący profil i kolekcja „Szkolenie” |
| `basic\profiles\Szkolenie\basic.ini` | kadr 2560×1440 bez przeskalowania na wyjściu, 30 kl./s, kolor NV12 / Rec. 709 / zakres ograniczony |
| `basic\scenes\Szkolenie.json` | pusta scena „Szkolenie”, bez globalnych urządzeń dźwięku — tylko gdy pliku jeszcze nie ma |
| `Uruchom OBS BudujemyAI.cmd` (w folderze OBS) | start z katalogu `bin\64bit` z `--portable --profile "Szkolenie" --collection "Szkolenie" --disable-updater` |

- Hasło do sterowania jest losowane raz i leży w `runtime\obs-haslo.txt` (folder poza gitem) oraz w `config.json` OBS. Nie trafia do wyników poleceń.
- `--nowe-haslo` — wylosuj nowe hasło (zapisane po obu stronach).
- `--odczytaj-koder` — pokazuje sekcje `[Output]`, `[SimpleOutput]`, `[AdvOut]` z `basic.ini` oraz `streamEncoder.json` i `recordEncoder.json`. Niczego nie zmienia. Pliku `service.json` nie czyta nigdy.
- Gdy OBS był ostatnio zamknięty nieprawidłowo, ostrzega: przy starcie OBS zapyta o tryb awaryjny — wybierz „Uruchom normalnie” (tryb awaryjny wyłącza sterowanie).

**Koder.** Nazw pól NVENC w plikach profilu OBS 33 narzędzie nie zgaduje i dziś ich nie zapisuje. Kolejny krok: ustawić koder raz w oknie OBS, odczytać go `live instaluj --odczytaj-koder` i dopisać te dokładne nazwy do `live instaluj`.

### `live stan`

Czy OBS działa i odpowiada. Rozróżnia:

| Sytuacja | Kod | Co mówi |
|---|---|---|
| OBS nie jest rozpakowany | `OBS_NIEZAINSTALOWANY` | rozpakuj zip do `C:\OBS-BudujemyAI\`, potem `live instaluj` |
| OBS nie działa | `OBS_NIE_DZIALA` | uruchom go plikiem startowym (albo najpierw `live instaluj`) |
| proces OBS działa, sterowanie milczy | `OBS_MILCZY` | co kliknąć: okno z pytaniem → „Uruchom normalnie”; Narzędzia → Ustawienia serwera WebSocket → włącz; albo odczekaj start |
| inne hasło w OBS | `ZLE_HASLO` | zamknij OBS i uruchom `live instaluj` |
| na porcie 4455 słucha inny program | `OBCY_SERWER` | zamknij ten program |

Gdy OBS odpowiada: wersja, profil, kolekcja, scena na wizji, obraz; transmisja (czas, bitrate w kb/s z dwóch odczytów co 1 s, zgubione klatki sieci, przeciążenie łącza); nagranie (czas, rozmiar); klatki opóźnione w renderowaniu i pominięte przez koder; procesor, pamięć, wolne miejsce; czy czuwa strażnik; zapisany obszar.

### `live przygotuj`

Tworzy albo poprawia scenę „Szkolenie”. Można uruchamiać wielokrotnie — zmienia tylko to, co odbiega, i wypisuje zmiany. W trakcie transmisji lub nagrania odmawia (wtedy używaj `live obszar`).

- obraz OBS (baza = wyjście, bez przeskalowania, 30 kl./s): 2560×1440 w układzie „pas”, rozmiar obszaru w układzie „obszar”;
- źródła od spodu: **Tło** (jednolity kolor, cały kadr), **Ekran** (przechwytywanie monitora metodą WGC, z kursorem; monitor główny z listy OBS), **Kamera** (urządzenie z „NVIDIA Broadcast” w nazwie, zmniejszane filtrem Lanczos do rozmiaru kamery w kadrze), **Mikrofon** (urządzenie z „BRIO” w nazwie, nigdy „NVIDIA Broadcast”);
- kadr według zapisanego obszaru i ustawień kamery; elementy zablokowane przed przypadkowym przesunięciem w podglądzie;
- dźwięk: tylko mikrofon. Dźwięk pulpitu i inne wejścia globalne oraz dźwięk z kamery — wyciszone;
- folder nagrań: `C:\OBS-BudujemyAI\nagrania\`;
- kontrola: kolor obrazu w profilu ma być Rec. 709.

### `live obszar`

Dwa układy (`--uklad pas|obszar`, zapisywany w ustawieniach). W obu obszar jest zawsze **piksel w piksel** (1:1) na całkowitych współrzędnych — nigdy ucięty i nigdy powiększony.

- **`pas` — pas na dole** (domyślny, decyzja Daniela przy STOP 0, 2026-11-25). Obszar ekranu leży u góry kadru 2560×1440, wyśrodkowany w poziomie. Obszar wychodzący poza monitor albo większy niż kadr jest odrzucany z wyjaśnieniem. Kamera leży w pasie pod obszarem i niczego nie zasłania.
- **`obszar` — kamera w obszarze** (decyzja Daniela 2026-11-28). Obszar jest **całym obrazem** transmisji i nagrania: obraz OBS bazowy i wyjściowy = rozmiar obszaru (np. 1920×1080), 30 kl./s, bez skalowania; ekran od (0, 0). Kamera nakładana w **prawym dolnym rogu** obszaru: S/M/L = 1/5, 1/4, 1/3 wysokości obszaru (domyślnie M), szerokość = parzysta(wysokość × 16/9), margines od dołu i prawej = parzysta(0,03 × wysokość obszaru), promień rogu jak w układzie „pas”. Obszar musi leżeć na monitorze, mieć parzyste boki (koder) i co najmniej 320×180, a kamera co najmniej 90 px wysokości (inaczej `OBSZAR_ZA_MALY` / `KAMERA_ZA_MALA`); obszar mniejszy niż 1280×720 albo nie 16:9 daje **ostrzeżenie** (YouTube doda czarne pasy), nie blokadę. Przykład: 1920×1080, M → kamera 480×270 od (1408, 778).
- Rozmiar kamery każdy układ pamięta osobno (`kamera` i `kameraObszar` w `runtime\ustawienia.json`): `--kamera` zmienia rozmiar w układzie, który obowiązuje po poleceniu. `--pozycja` i `--kamera pas` są tylko w układzie „pas”.
- Zmiana układu albo (w układzie „obszar”) rozmiaru obszaru zmienia rozmiar obrazu OBS (`SetVideoSettings`). OBS na to nie pozwala, gdy działa transmisja, nagranie, wirtualna kamera albo bufor powtórek, więc polecenie wtedy **odmawia** (`WYJSCIE_TRWA`) i niczego nie zmienia. W trakcie wolno przesunąć obszar tego samego rozmiaru i zmienić kamerę. Gdy obraz OBS nie zgadzał się z układem już przed poleceniem (np. układ zmieniony przy wyłączonym OBS), przesunięcie i kamera przechodzą z ostrzeżeniem — obraz poprawi `live przygotuj` po zakończeniu. Wszystko, co da się policzyć, jest sprawdzane przed zmianą obrazu; gdy późniejszy krok się nie uda, obraz OBS wraca do poprzedniego.
- Skala tekstu u kursanta w układzie „obszar” liczy się względem rozdzielczości transmisji: obszar 1920×1080 → 100% na laptopie 1920×1080, 133% na monitorze 2560×1440 (odtwarzacz powiększa obraz); cały monitor 2560×1080 → 75% / 100%.

Obszar:
- `live obszar` — pokazuje zapisany kadr.
- `live obszar --x 0 --y 32 --szer 2552 --wys 1000` — obszar liczbami (piksele ekranu).
- `live obszar --z-localcam` — ostatni obszar zaznaczony w LocalCam (plik `C:\dev\budujemyai-localcam\runtime\ustawienia.json`, klucz `obszar.ostatni`; plik jest tylko czytany).
- `live obszar --caly-ekran` — cały monitor.

Kamera (można łączyć z wyborem obszaru albo podać samą):
- `--kamera pas|S|M|L` — wysokość: `pas` (domyślnie) = wysokość pasa − 2 × margines; S/M/L = 1/5, 1/4, 1/3 wysokości obszaru (najwyżej tyle, ile mieści pas).
- `--pozycja prawo|srodek|lewo` — położenie w pasie (domyślnie prawo).
- `--bez-kamery` / `--z-kamera`.
- `--na-sucho` — tylko policz i pokaż, nic nie zapisuj.

Reguły kamery: margines = parzysta(0,03 × wysokość obszaru); szerokość = parzysta(wysokość × 16/9); w pionie wyśrodkowana w pasie; prawo/lewo trzymają margines od krawędzi kadru; promień rogu = round(0,06 × krótszy bok).

Gdy OBS nie działa, kadr zostaje zapisany i trafi do OBS przy `live przygotuj`. Każdy wynik pokazuje skalę tekstu u kursanta.

Przykłady kadrów (monitor 2560×1080):

| Obszar | Kamera | Obszar w kadrze | Pas | Kamera w kadrze | Promień rogu |
|---|---|---|---|---|---|
| cały ekran 2560×1080 | pas, prawo | od (0, 0) | 360 px | 526×296 od (2002, 1112) | 18 px |
| 2552×1000 od (0, 32) (LocalCam) | pas, prawo | od (4, 0) | 440 px | 676×380 od (1854, 1030) | 23 px |
| 2552×1000 od (0, 32) | S, środek | od (4, 0) | 440 px | 356×200 od (1102, 1120) | 12 px |

Skala tekstu u kursanta (pełny ekran, jakość 1440p): 75% na laptopie 1920×1080, 100% na monitorze 2560×1440.

**Zaokrąglone rogi kamery** są dziś tylko policzone (`promien` w wyniku). OBS nie ma wbudowanego filtra zaokrąglania; do nałożenia ich w OBS potrzebny jest filtr maski obrazem (osobny krok, do sprawdzenia na żywym OBS).

### `live zrzut <plik.png>`

Zapisuje obraz sceny „Szkolenie” z OBS do pliku PNG (2560×1440). Bez transmisji — tylko do kontroli układu. Nie nadpisuje istniejącego pliku bez `--nadpisz`.

### `live probka`

Nagrywa lokalnie krótką próbkę (domyślnie 30 s, `--sekundy 2–600`) koderem transmisji, bez YouTube, i podaje ścieżkę pliku. Ostrzega, gdy nagranie w OBS ma własny koder albo jakość (wtedy próbka nie pokazuje jakości transmisji). Ustawienia kodera, które naprawdę zadziałały, są w dzienniku OBS (Pomoc → Pliki dziennika).

### `live start --potwierdzam [--nagrywaj]`

Zaczyna transmisję na YouTube.

- **Bez `--potwierdzam` odmawia** (kod 2), zanim połączy się z OBS. Powód: transmisja z YouTube rusza sama, gdy OBS zacznie nadawać, i może być publiczna. Flaga znaczy: „w YouTube Studio jest zaplanowana transmisja z dedykowanym kluczem i właściwą widocznością (próby: Prywatna)”.
- Przed startem kontrola. Start odmawia, gdy: obraz OBS nie zgadza się z układem i zapisanym obszarem (2560×1440@30 w układzie „pas”, rozmiar obszaru @30 w układzie „obszar”), na wizji nie ma sceny „Szkolenie”, kadr w OBS różni się od zapisanego obszaru, ekran nie daje obrazu, mikrofon to nie BRIO albo jest wyciszony albo przez 1,5 s nie daje sygnału, któreś wejście globalne (np. dźwięk pulpitu) nie jest wyciszone. Brak obrazu z kamery to tylko ostrzeżenie.
- Przed transmisją uruchamia **strażnika** (osobny proces). `--limit-godzin` zmienia jego limit (domyślnie 4 h).
- `--nagrywaj` — jednocześnie nagranie lokalne. Nagranie trwa dalej, gdy sieć zerwie transmisję.

### `live stop`

Kończy transmisję i nagranie zaczęte razem z nią (`--nagrywaj`). Nagranie zaczęte osobno (`live nagraj`) trwa dalej; `--zostaw-nagranie` zostawia też to z `--nagrywaj`. Gdy nic nie trwa — kończy się powodzeniem.

### `live nagraj` / `live nagraj-stop`

Nagranie lokalne w OBS, bez YouTube, do folderu nagrań. `live nagraj` (i `live probka`) najpierw sprawdza, czy obraz OBS zgadza się z zapisanym układem i obszarem — inaczej odmawia (`ZLY_OBRAZ`, wskazówka: `live przygotuj`). `live nagraj` też uruchamia strażnika (`--limit-godzin`). `live nagraj-stop` kończy nagranie i podaje ścieżkę pliku; transmisji nie rusza.

## Strażnik

`src\straznik.js` — osobny proces w tle, uruchamiany przez `live start` i `live nagraj`. Zatrzymuje wyjścia **wyłącznie poleceniami OBS** (koniec transmisji, koniec nagrania). OBS nigdy nie jest zamykany siłą.

| Kiedy | Co zatrzymuje |
|---|---|
| po limicie czasu (domyślnie 4 h od startu) | transmisję i nagranie |
| po utracie kontaktu z plakietką aplikacji na pulpicie (plik `runtime\plakietka.puls` nieodświeżany 20 s; tylko strażnik uruchomiony przez aplikację, `--plakietka-plik`) | transmisję **i** nagranie |
| po utracie sygnału życia (plik pulsu nieodświeżany 30 s; opcja `--puls-plik`, dziś nieużywana) | transmisję |
| po 120 s, przez które transmisja nie ma połączenia z serwerem | transmisję |

Sam się kończy, gdy nic już nie trwa, gdy OBS został zamknięty albo gdy przez minutę od startu nic nie ruszyło. Gdy przez 120 s nie może połączyć się ze sterowaniem przy żywym procesie OBS, zapisuje alarm w dzienniku i próbuje dalej. Stan: `runtime\straznik.json` (`live stan` pokazuje, czy czuwa; pole `plakietka` mówi, czy pilnuje plakietki), dziennik: `runtime\straznik.log`.

Strażnik uruchomiony z wiersza poleceń (`live start`, `live nagraj`) nie dostaje pliku plakietki i działa jak dotąd.

`live start` i `live nagraj` (także z aplikacji) czekają do 5 s, aż nowy strażnik zapisze w `runtime\straznik.json` stan „czuwa” ze swoim numerem procesu (z aplikacji — także `plakietka: true`). Dopiero wtedy ruszają transmisja albo nagranie. Inaczej odmawiają:
- `STRAZNIK_NIE_RUSZYL` — proces strażnika nie wstał, zakończył się albo nie zgłosił się w czasie (szczegóły w `runtime\straznik.log`);
- `STRAZNIK_BEZ_PLAKIETKI` — tylko aplikacja: czuwa strażnik z wiersza poleceń, który nie pilnuje plakietki. Zakończ to, co trwa, odczekaj, aż strażnik sam się zakończy, i zacznij ponownie.

## Aplikacja na pulpicie „Transmisja na żywo”

Mała aplikacja (Electron 45.3.2) w folderze `aplikacja\`. Każdy przycisk woła **to samo polecenie co `live`** (te same kontrole, odmowy i komunikaty), więc to, co Daniel klika, Claude może zrobić poleceniem i odwrotnie.

- Uruchamianie: skrót „Transmisja na żywo” na Pulpicie albo `Transmisja na zywo.cmd` w folderze repo (albo `npm start`). Druga kopia nie wstaje — pokazuje się okno już działającej.
- Skrót na Pulpicie tworzy: `powershell -NoProfile -ExecutionPolicy Bypass -File narzedzia\skrot-na-pulpicie.ps1` (opcja `-Sprawdz` tylko pokazuje, co zrobi). Cel: `node_modules\electron\dist\electron.exe "<repo>"`, ikona `aplikacja\zasoby\transmisja.ico` (własna: czerwona kropka w pierścieniu; generator `aplikacja\zasoby\generuj-ikone.mjs`).
- Instalacja Electrona (raz): `npm install`, potem `npm run instaluj-electron` (Electron 45 nie pobiera już programu sam przy `npm install`).

### Okno główne

| Element | Co robi | Polecenie pod spodem |
|---|---|---|
| stan OBS na górze | odpowiada / nie działa / milczy / nie wpuszcza, z opisem i wskazówką, odświeżany co 2 s (co 1 s, gdy coś trwa) | to samo rozpoznanie co `live stan` |
| **Uruchom OBS** (tylko przy „OBS nie działa”) | otwiera `C:\OBS-BudujemyAI\Uruchom OBS BudujemyAI.cmd` przez `explorer.exe` (jak dwuklik) | — |
| **Wybierz obszar** | okno na cały ekran (niżej) | `live obszar --x --y --szer --wys` |
| **Podgląd kadru** | okno z obrazem kadru z OBS; „Odśwież” (F5) pobiera nowy, „Piksel w piksel” pokazuje 2560×1440 bez zmniejszania | `live zrzut runtime\podglad-kadru.png --nadpisz` |
| Przełączniki „Kamera w kadrze” i „Kamera w obszarze” | wykluczają się — włączenie jednego wybiera układ („pas” albo „obszar”) i włącza kamerę; wyłączenie włączonego wyłącza kamerę (układ zostaje) | `live obszar --uklad pas\|obszar --z-kamera`, `--bez-kamery` |
| Kamera: Pozycja, Rozmiar | lewo/środek/prawo (tylko układ „pas”); cały pas/S/M/L, w układzie „obszar” tylko S/M/L | `live obszar --pozycja …`, `--kamera …` |
| **Transmituj na YouTube** | okno potwierdzenia: „Transmisja na YouTube ruszy od razu. Czy w YouTube Studio jest zaplanowana transmisja z Twoim dedykowanym kluczem i właściwą widocznością (próby: Prywatna)?”, pole „Nagrywaj jednocześnie” (zaznaczone), „Tak, zaczynam” / „Anuluj” (domyślnie zaznaczone jest Anuluj) | `live start --potwierdzam [--nagrywaj]`; odmowy kontroli przed startem pokazuje pod przyciskami |
| **Nagraj (bez YouTube)** | nagranie lokalne | `live nagraj` |
| **Stop** (dwa kliknięcia) | kończy wszystko, co trwa: transmisję i nagranie, także nagranie zaczęte osobno | `live stop`, potem `live nagraj-stop` |

Czynności idą jedna po drugiej (Stop kliknięty w trakcie startu czeka na jego koniec). Gdy transmisja albo nagranie ruszy, okno główne się chowa; przy odmowie zostaje z komunikatem. Gdy wszystko skończy się bez Stop w aplikacji (limit strażnika, Stop w OBS), plakietka znika, a okno główne wraca. Zamknięcie okna w trakcie tylko je chowa. Gdy nic nie trwa, zamknięcie okna kończy aplikację (OBS zostaje otwarty).

### Wybór obszaru

Wzorowany na oknie LocalCam: gotowe obszary (zapisany, **ostatni z LocalCam**, cały ekran, bez paska zadań, lewa i prawa 1920×1080), przeciąganie myszą w **dowolnych proporcjach** (obszar trafia do kadru piksel w piksel, więc 16:9 nie jest potrzebne; **Shift** trzyma 16:9), boki parzyste, przesuwanie zaznaczenia i narożniki, strzałki (z Shift co 20 px), **Enter** albo dwuklik — przyjmij, **Esc** — anuluj. Na żywo pokazuje wymiary, proporcje, skalę tekstu u kursanta (75% laptop 1920×1080, 100% monitor 2560×1440) i kadr z rachunku `src\kadr.js`: położenie obszaru, pas, kamerę. Obszar, który nie zmieści się w 2560×1440 piksel w piksel razem z pasem na kamerę, jest czerwony i nie da się go przyjąć — z tym samym wyjaśnieniem co w `live obszar`. Gdy polecenie odmówi (np. OBS zna inny rozmiar ekranu), okno pokazuje powód i zostaje otwarte. W układzie „obszar” etykieta pokazuje rozdzielczość transmisji (= obszar) i skalę tekstu dla niej, a ostrzeżenia (mniej niż 1280×720, nie 16:9) są żółte i nie blokują.

### Plakietka

Małe okno w prawym górnym rogu, zawsze na wierzchu, widoczne przez cały czas transmisji albo nagrania (także zaczętych z wiersza poleceń): „NA ŻYWO” (czerwona) albo „NAGRYWANIE” (żółta), czas, bitrate (przy nagraniu: rozmiar pliku), zgubione klatki, stan połączenia („Połączenie z YouTube: dobre”, „YouTube: łączy ponownie…”, „Brak kontaktu z OBS — łączę ponownie…”), przycisk **Panel** (okno główne) i **Stop** (dwa kliknięcia). Da się ją przeciągnąć. Co 2 s odświeża `runtime\plakietka.puls`; strażnik uruchomiony przez aplikację kończy transmisję i nagranie po 20 s bez tego znaku (np. aplikacja padła albo została zamknięta siłą).

### Bezpieczeństwo aplikacji

- Wszystkie okna aplikacji (główne, plakietka, wybór obszaru, podgląd) są **wykluczone z przechwytywania ekranu** (`setContentProtection` przed pierwszym pokazaniem) — OBS ich nie widzi i nie trafiają do transmisji. Zrzuty ekranu innymi programami też pokażą je jako czarne.
- Okna: izolacja kontekstu, piaskownica, bez Node; jedyny most to `aplikacja\preload\most.cjs` z listą kanałów, a proces główny sprawdza, które okno może wywołać który kanał (np. plakietka nie zacznie transmisji). Strony tylko z `app://live` (biała lista plików), ścisła CSP, bez sieci, bez uprawnień do kamery, mikrofonu i ekranu.
- Hasło obs-websocket czyta wyłącznie proces główny (moduły z `src\`); do okien i do dziennika `runtime\aplikacja.log` trafiają tylko wyniki poleceń i napisy stanu.
- Transmisja tylko z okna głównego, tylko po oknie potwierdzenia, a i tak przez `live start --potwierdzam` z jego kontrolą przed startem.

### Pliki

- `aplikacja\glowny\` — proces główny (`index.js`), okna (`okna.js`), kanały (`kanaly.js`), protokół `app://live` (`protokol.js`).
- `aplikacja\wspolne\` — logika bez okien, testowana na atrapie OBS: `sterowanie.js` (przyciski → polecenia `live`), `monitor.js` (stan OBS, bitrate), `opis.js` (napisy), `geometria-obszaru.js` (okno wyboru obszaru, ocena rachunkiem kadru).
- `aplikacja\okna\` — strony: `glowne`, `plakietka`, `obszar`, `podglad`.
- `runtime\plakietka.puls`, `runtime\podglad-kadru.png`, `runtime\aplikacja.log` — poza gitem.

## Bezpieczeństwo

- Narzędzie **nie czyta** pliku `service.json` w profilach OBS i **nie wysyła** żądań `GetStreamServiceSettings` ani `SetStreamServiceSettings` — tam jest klucz transmisji. Klient obs-websocket blokuje te żądania, a testy pilnują, że nie trafiają do OBS.
- Klucz transmisji wpisuje w OBS wyłącznie Daniel.
- Hasło do sterowania: `runtime\obs-haslo.txt` (poza gitem), nigdy w argumentach poleceń ani w wynikach.
- Sterowanie OBS słucha na wszystkich interfejsach sieciowych (OBS nie pozwala tego zawęzić) — dlatego hasło i odmowa w zaporze Windows przy pierwszym starcie. Narzędzie łączy się tylko z `127.0.0.1`.
- OBS zamyka się wyłącznie z menu Plik → Zakończ.

## Pliki i ustawienia

- `runtime\ustawienia.json` — obszar, kamera (wysokość, pozycja, włączona), rozmiar monitora z OBS, fragmenty nazw urządzeń (`urzadzenia.kamera`, `urzadzenia.mikrofon`, `urzadzenia.mikrofonNie`), kolor tła, folder nagrań, limit strażnika.
- `runtime\sesja.json` — czy nagranie ruszyło razem z transmisją (dla `live stop`).
- Zmienne środowiskowe (testy, nietypowa instalacja): `LIVE_OBS` (folder OBS), `LIVE_RUNTIME`, `LIVE_ADRES` (domyślnie `ws://127.0.0.1:4455`), `LIVE_LOCALCAM_USTAWIENIA`.
- Testy: `npm test` w folderze repo (atrapa serwera obs-websocket w `testy\pomoc\atrapa-obs.js`; bez ekranu, kamery i mikrofonu; aplikacja testowana bez otwierania okien).

## Do sprawdzenia na prawdziwym OBS

Nazwy poniżej pochodzą ze źródeł OBS 33.0.3 i obs-websocket 5.7.6 (sprawdzone 2026-11-25). Wszystkie użyte w kodzie nazwy rodzajów źródeł, pól, żądań i kluczy plików występują też w plikach rozpakowanego OBS w `C:\OBS-BudujemyAI\` (`core\*\*.dll`, `bin\64bit\obs64.exe`; sprawdzone odczytem 2026-11-25). To potwierdza pisownię, nie działanie — atrapa w testach powtarza tylko moje rozumienie protokołu. Na działającym OBS trzeba sprawdzić:

**Żądania i odpowiedzi obs-websocket**
- [ ] `Hello` podaje `obsWebSocketVersion` 5.7.x i `rpcVersion` 1; uwierzytelnienie przechodzi.
- [ ] `GetSceneItemTransform`: `sourceWidth`/`sourceHeight` źródła „Ekran” = 2560×1080 (świeże źródło może przez chwilę dawać 0×0 — narzędzie próbuje 10 razy co 200 ms).
- [ ] `SetSceneItemTransform` z `cropLeft/Top/Right/Bottom`, `alignment: 5`, `boundsType: OBS_BOUNDS_NONE` daje obszar dokładnie w miejscu z rachunku (zrzut).
- [ ] Kamera z `OBS_BOUNDS_SCALE_INNER` i filtrem `scale_filter` o rozdzielczości równej prostokątowi kamery: OBS nie skaluje drugi raz.
- [ ] `sceneItemIndex` 0 = najniższy element (kolejność Tło → Ekran → Kamera).
- [ ] `GetInputPropertiesListPropertyItems` dla `monitor_id`, `video_device_id`, `device_id`: postać `itemName` i `itemValue`, oznaczenie monitora głównego w `itemName` (szukam „Primary”/„główny”).
- [ ] `GetSpecialInputs` i wyciszanie „Dźwięk pulpitu” / „Mikrofon/AUX”: w kolekcji z `live instaluj` tych wejść nie powinno być wcale.
- [ ] `InputVolumeMeters`: trzecia liczba kanału (szczyt przed suwakiem) rośnie przy mówieniu; próg ciszy 0,0001 (−80 dB).
- [ ] `GetSourceScreenshot` sceny bez `imageWidth` daje PNG 2560×1440 (w układzie „obszar” — rozmiar obszaru).
- [ ] Układ „obszar”: `SetVideoSettings` z `baseWidth/baseHeight/outputWidth/outputHeight` = obszar zmienia w OBS 33 obie rozdzielczości (Ustawienia → Obraz); koder NVENC HEVC i nagrywanie przyjmują rozmiary nie 16:9 (np. 2552×1000, 2560×1080); YouTube przyjmuje taki obraz (czarne pasy u widza).
- [ ] `SetVideoSettings` przy pierwszym `live przygotuj` (OBS odmawia, gdy wideo jest aktywne).
- [ ] `GetStreamStatus.outputReconnecting` przy zerwanej sieci (strażnik, 120 s).
- [ ] `StopRecord` zwraca `outputPath`; `GetRecordDirectory`/`SetRecordDirectory` w trybie prostym.
- [ ] `GetProfileParameter` dla `Output/Mode`, `SimpleOutput/RecQuality` (`Stream` = jak transmisja), `AdvOut/RecEncoder` (`none` = koder transmisji), `Video/ColorSpace`.

**Rodzaje źródeł i ich pola**
- [ ] `monitor_capture`: `method` 2 = WGC, `monitor_id`, `capture_cursor`.
- [ ] `dshow_input`: `video_device_id` dla „Camera (NVIDIA Broadcast)”; rozdzielczość i liczba klatek kamery (dziś domyślne urządzenia — `res_type`, `resolution`, `frame_interval` nieustawiane).
- [ ] `wasapi_input_capture`: `device_id` dla mikrofonu BRIO; nazwa urządzenia zawiera „BRIO”.
- [ ] `color_source_v3`: `color` jako 0xAABBGGRR, `width`/`height`.
- [ ] `scale_filter`: `sampling: "lanczos"`, `resolution: "WxH"`.
- [ ] Zaokrąglone rogi kamery: filtr maski obrazem (`mask_filter`) — nazwy pól i plik maski do ustalenia; dziś narzędzie rogów w OBS nie nakłada.

**Pliki konfiguracji**
- [ ] OBS czyta `portable_mode.txt` i `disable_updater.txt` z folderu głównego przy starcie z `bin\64bit`.
- [ ] `config.json` obs-websocket: serwer włączony z hasłem od pierwszego startu, bez okienka z hasłem.
- [ ] `user.ini`: `FirstRun=true` pomija kreator; `HideOBSWindowsFromCapture` działa (okna OBS niewidoczne w zrzucie); `SceneCollectionFile=Szkolenie.json` (z rozszerzeniem, jak zapisuje OBS 33).
- [ ] Okno „Co nowego” (`InfoIncrement`, `InfoLastVersion` w `global.ini`) — czy pojawia się przy pierwszym starcie; narzędzie go nie wyłącza.
- [ ] `basic.ini` profilu: czy OBS zostawia `FPSType=0`/`FPSCommon=30`, `ColorSpace=709`, `ColorRange=Partial`.
- [ ] Kolekcja `Szkolenie.json` z `version: 2` i pustą sceną wczytuje się bez okien; OBS nie dodaje „Dźwięk pulpitu”.
- [ ] **Koder**: pola NVENC HEVC (`[AdvOut] Encoder` / `[SimpleOutput] StreamEncoder`, zawartość `streamEncoder.json`: tryb CBR, bitrate, klatka kluczowa, preset) — odczytać `live instaluj --odczytaj-koder` po ustawieniu kodera w oknie OBS.
