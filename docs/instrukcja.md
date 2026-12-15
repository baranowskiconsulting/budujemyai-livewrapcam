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

Gdy OBS odpowiada: wersja, profil, kolekcja, scena na wizji, obraz; transmisja (czas, bitrate w kb/s z dwóch odczytów co 1 s, zgubione klatki sieci, przeciążenie łącza); nagranie (czas, rozmiar); plik kamery (gotowy / nagrywa / wyłączony / brak wtyczki albo źródła — rozdział „Plik kamery”); klatki opóźnione w renderowaniu i pominięte przez koder; procesor, pamięć, wolne miejsce; czy czuwa strażnik; zapisany obszar.

### `live przygotuj`

Tworzy albo poprawia scenę „Szkolenie”. Można uruchamiać wielokrotnie — zmienia tylko to, co odbiega, i wypisuje zmiany. W trakcie transmisji lub nagrania odmawia (wtedy używaj `live obszar`).

- obraz OBS (baza = wyjście, bez przeskalowania, 30 kl./s): 2560×1440 w układzie „pas”, rozmiar obszaru w układzie „obszar”;
- źródła od spodu: **Tło** (jednolity kolor, cały kadr), **Ekran** (przechwytywanie monitora metodą WGC, z kursorem; monitor główny z listy OBS), **Kamera – okienko** (okienko kamery — patrz niżej), **Mikrofon** (urządzenie z „BRIO” w nazwie, nigdy „NVIDIA Broadcast”);
- kamera: źródło **Kamera** (urządzenie z „NVIDIA Broadcast” w nazwie) jest jedno i nie ma żadnego filtra — daje pełny obraz. Leży w osobnej scenie pośredniej **„Kamera – okienko”**, rozciągnięte na cały obraz OBS. W scenie „Szkolenie” leży element tej sceny pośredniej, a filtr „Skalowanie kamery” (Lanczos, rozmiar kamery w kadrze) siedzi na scenie pośredniej. Wygląd okienka jest taki sam jak wcześniej, a pełny obraz „Kamery” może nagrywać wtyczka (rozdział „Plik kamery”). **Sceny „Kamera – okienko” nigdy nie wybieraj jako sceny na wizji** — na wizji ma być „Szkolenie” (kontrola przed startem tego pilnuje);
- starsza budowa sceny (kamera wprost w scenie „Szkolenie” z filtrem skali na sobie, ukryte źródło „Kamera do pliku”) jest przerabiana na obecną samoczynnie; wyłączona kamera zostaje wyłączona;
- kadr według zapisanego obszaru i ustawień kamery; elementy zablokowane przed przypadkowym przesunięciem w podglądzie;
- dźwięk: tylko mikrofon. Dźwięk pulpitu i inne wejścia globalne oraz dźwięk z kamery — wyciszone;
- folder nagrań: `C:\OBS-BudujemyAI\nagrania\`;
- kontrola: kolor obrazu w profilu ma być Rec. 709.

### `live obszar`

Dwa układy (`--uklad pas|obszar`, zapisywany w ustawieniach). W obu obszar jest zawsze **piksel w piksel** (1:1) na całkowitych współrzędnych — nigdy ucięty i nigdy powiększony.

- **`pas` — pas na dole** (domyślny, decyzja Daniela przy STOP 0, 2026-11-25). Obszar ekranu leży u góry kadru 2560×1440, wyśrodkowany w poziomie. Obszar wychodzący poza monitor albo większy niż kadr jest odrzucany z wyjaśnieniem. Kamera leży w pasie pod obszarem i niczego nie zasłania.
- **`obszar` — kamera w obszarze** (decyzja Daniela 2026-11-28). Obszar jest **całym obrazem** transmisji i nagrania: obraz OBS bazowy i wyjściowy = rozmiar obszaru (np. 1920×1080), 30 kl./s, bez skalowania; ekran od (0, 0). Kamera nakładana w **prawym dolnym rogu** obszaru: S/M/L = 1/5, 1/4, 1/3 wysokości obszaru (domyślnie M), szerokość = parzysta(wysokość × 16/9), margines od dołu i prawej = parzysta(0,03 × wysokość obszaru), promień rogu jak w układzie „pas”. Obszar musi leżeć na monitorze, mieć parzyste boki (koder) i co najmniej 320×180, a kamera co najmniej 90 px wysokości (inaczej `OBSZAR_ZA_MALY` / `KAMERA_ZA_MALA`); obszar mniejszy niż 1280×720 albo nie 16:9 daje **ostrzeżenie** (YouTube doda czarne pasy), nie blokadę. Przykład: 1920×1080, M → kamera 480×270 od (1408, 778).
- Rozmiar kamery każdy układ pamięta osobno (`kamera` i `kameraObszar` w `runtime\ustawienia.json`): `--kamera` zmienia rozmiar w układzie, który obowiązuje po poleceniu. `--pozycja` i `--kamera pas` są tylko w układzie „pas”.
- Zmiana układu albo (w układzie „obszar”) rozmiaru obszaru zmienia rozmiar obrazu OBS (`SetVideoSettings`). OBS na to nie pozwala, gdy działa transmisja, nagranie, wirtualna kamera albo bufor powtórek (albo wtyczka jeszcze zamyka plik kamery), więc polecenie wtedy **odmawia** (`WYJSCIE_TRWA`) i niczego nie zmienia. Przed każdą zmianą obrazu narzędzie zdejmuje filtr „Zapis kamery”, jeśli został w OBS; gdy OBS na to nie pozwoli, obraz zostaje bez zmian (`FILTR_ZAPISU_ZOSTAL`). W trakcie wolno przesunąć obszar tego samego rozmiaru i zmienić kamerę. Gdy obraz OBS nie zgadzał się z układem już przed poleceniem (np. układ zmieniony przy wyłączonym OBS), przesunięcie i kamera przechodzą z ostrzeżeniem — obraz poprawi `live przygotuj` po zakończeniu. Wszystko, co da się policzyć, jest sprawdzane przed zmianą obrazu; gdy późniejszy krok się nie uda, obraz OBS wraca do poprzedniego.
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

Nagrywa lokalnie krótką próbkę (domyślnie 30 s, `--sekundy 2–600`) koderem transmisji, bez YouTube, i podaje ścieżkę pliku. Ostrzega, gdy nagranie w OBS ma własny koder albo jakość (wtedy próbka nie pokazuje jakości transmisji). Ustawienia kodera, które naprawdę zadziałały, są w dzienniku OBS (Pomoc → Pliki dziennika). Tak jak każde nagranie zapisuje też plik kamery (rozdział „Plik kamery”).

### `live start --potwierdzam [--nagrywaj]`

Zaczyna transmisję na YouTube.

- **Bez `--potwierdzam` odmawia** (kod 2), zanim połączy się z OBS. Powód: transmisja z YouTube rusza sama, gdy OBS zacznie nadawać, i może być publiczna. Flaga znaczy: „w YouTube Studio jest zaplanowana transmisja z dedykowanym kluczem i właściwą widocznością (próby: Prywatna)”.
- Przed startem kontrola. Start odmawia, gdy: obraz OBS nie zgadza się z układem i zapisanym obszarem (2560×1440@30 w układzie „pas”, rozmiar obszaru @30 w układzie „obszar”), na wizji nie ma sceny „Szkolenie”, kadr w OBS różni się od zapisanego obszaru, ekran nie daje obrazu, mikrofon to nie BRIO albo jest wyciszony albo przez 1,5 s nie daje sygnału, któreś wejście globalne (np. dźwięk pulpitu) nie jest wyciszone. Brak obrazu z kamery to tylko ostrzeżenie.
- Przed transmisją uruchamia **strażnika** (osobny proces). `--limit-godzin` zmienia jego limit (domyślnie 4 h).
- `--nagrywaj` — jednocześnie nagranie lokalne. Nagranie trwa dalej, gdy sieć zerwie transmisję.
- Przed transmisją (także bez `--nagrywaj`) zakłada filtr zapisu kamery, bo w trakcie transmisji narzędzie filtra nie zakłada ani nie zdejmuje (rozdział „Plik kamery”). Skutek: nagranie włączone w trakcie transmisji, która ruszyła bez filtra (np. z przycisku w OBS), nie dostanie pliku kamery — będzie ostrzeżenie.

### `live stop`

Kończy transmisję i nagranie zaczęte razem z nią (`--nagrywaj`). Nagranie zaczęte osobno (`live nagraj`) trwa dalej; `--zostaw-nagranie` zostawia też to z `--nagrywaj`. Gdy nic nie trwa — kończy się powodzeniem. Razem z nagraniem domyka plik kamery, a gdy nic już nie trwa, zdejmuje filtr zapisu kamery i dopasowuje zaległe pary plików.

### `live nagraj` / `live nagraj-stop`

Nagranie lokalne w OBS, bez YouTube, do folderu nagrań. `live nagraj` (i `live probka`) najpierw sprawdza, czy obraz OBS zgadza się z zapisanym układem i obszarem — inaczej odmawia (`ZLY_OBRAZ`, wskazówka: `live przygotuj`). `live nagraj` sprawdza też mikrofon tak jak `live start` (źródło, urządzenie, wyciszenie, sygnał przez 1,5 s — trzeba wtedy mówić) i przy martwym mikrofonie odmawia (`KONTROLA_NIE_PRZESZLA`), bo OBS nagrałby ciszę bez słowa (2026-12-15: urządzenie BRIO niewidoczne przy starcie OBS). `live probka` mikrofonu nie sprawdza. `live nagraj` uruchamia też strażnika (`--limit-godzin`). `live nagraj-stop` kończy nagranie i podaje ścieżkę pliku; transmisji nie rusza. Obok nagrania powstaje plik kamery; `live nagraj-stop` podaje też jego ścieżkę (`dane.plikKamery`).

### `live sparuj [plik]`

Dopasowuje pliki kamery do nagrań; **działa bez OBS**. Zwykle robi to samo `live nagraj-stop` / `live stop`; to polecenie jest na zaległe pary: nagranie zatrzymane przez strażnika albo przyciskiem w OBS, pomiar odłożony na czas transmisji, pomiar nieudany (np. bez ffmpeg).

Gdy OBS akurat działa, polecenie krótko pyta go, co trwa (same odczyty): **w trakcie nagrania nic nie robi** (plik kamery jest jeszcze zapisywany), a **w trakcie transmisji tylko nadaje nazwy i zapisuje opis bez pomiaru** — ffprobe i ffmpeg ruszą dopiero po jej końcu. Pliki kamery, do których nie ma nagrania o znaczniku czasu do 5 s wcześniej, są wymieniane jako „bez pary”.

- `live sparuj` — przegląda folder nagrań: plikom kamery bez opisu nadaje nazwę nagrania i zapisuje opis `.kamera.json`; kończy odłożone i nieudane pomiary. Plików zmienionych w ostatnich 10 s nie rusza (mogą się jeszcze zapisywać).
- `live sparuj "<ścieżka głównego nagrania>"` — tylko ta para; gdy opis już jest, mierzy przesunięcie od nowa.

## Plik kamery (wtyczka Source Record)

Obok każdego nagrania zaczętego przez `live` albo aplikację powstaje drugi plik: **sama kamera w pełnej rozdzielczości** (2560×1440, 30 kl./s, z tym samym dźwiękiem mikrofonu). Służy Klipero do pokazywania prowadzącego na cały kadr.

| Plik | Co to |
|---|---|
| `2026-12-11 10-00-00.mp4` | główne nagranie (ekran z małą kamerą), jak dotąd |
| `2026-12-11 10-00-00.kamera.mp4` | sama kamera |
| `2026-12-11 10-00-00.kamera.json` | opis pary: nazwy plików, rozdzielczość, długości, przesunięcie |

Opis pary (`format: "budujemyai-live.para/1"`): `glowny` i `kamera` (`plik`, `czasS`, `szer`, `wys`, `kls`; kamera także `nazwaZObs` i `kodek`), `przesuniecieMs`, `metoda`, `pewnosc`, `wspolczynnik`, `dryfMs`, `ostrzezenia`. **Znak: czas w głównym pliku = czas w pliku kamery + `przesuniecieMs`** (plik kamery rusza ułamek sekundy po głównym, więc liczba jest zwykle dodatnia). `metoda`: `dzwiek` (zmierzone korelacją dźwięku obu plików: zgrubnie przy 1 kHz, dokładnie przy 16 kHz, na początku i przy końcu pliku — różnica to `dryfMs`), `dlugosc` (tylko przybliżenie z różnicy długości: cisza albo powtarzalny dźwięk), `odlozone` (nagranie skończone w trakcie transmisji — pomiar po jej końcu), `brak` (nie udało się: brak ffmpeg, błąd; powtórz `live sparuj`).

Zasady:
- Kłopot z plikiem kamery **nigdy nie blokuje ani nie przerywa** transmisji i nagrania — jest tylko ostrzeżenie.
- Plik kamery nagrywa się także wtedy, gdy kamera w kadrze jest wyłączona (`--bez-kamery`). To plik lokalny, nie idzie na YouTube.
- Transmisja bez nagrania nie tworzy pliku kamery. Nagranie zaczęte przyciskiem w samym oknie OBS — też nie (filtr istnieje tylko na czas nagrań z `live`).
- Wyłącznik: `"zapisKamery": false` w `runtime\ustawienia.json` (działa od następnego nagrania; zaległy filtr zdejmuje następny start albo `live przygotuj`).
- Pomiar przesunięcia potrzebuje `ffprobe` i `ffmpeg` (z PATH; inne ścieżki: `LIVE_FFPROBE`, `LIVE_FFMPEG`). Bez nich para i opis powstają, tylko bez przesunięcia.

### Jak to działa w OBS

- Kamera w OBS jest jedna. Próba z 2026-12-11 pokazała, że drugie źródło tej samej kamery w OBS dostaje od NVIDIA Broadcast planszę „brak kamery” zamiast obrazu, więc osobnego źródła „do pliku” nie ma (`live przygotuj` usuwa je, jeśli zostało po wcześniejszej wersji).
- Wtyczka nagrywa źródło po wszystkich jego filtrach. Dlatego filtr zmniejszający kamerę do okienka nie siedzi na źródle „Kamera”, tylko na scenie pośredniej „Kamera – okienko” (opis przy `live przygotuj`). Źródło „Kamera” zostaje pełne (2560×1440).
- Na czas nagrania `live` zakłada na źródle „Kamera” filtr **„Zapis kamery”** (`source_record_filter`, tryb „razem z nagraniem OBS”, folder nagrań, nazwa `%CCYY-%MM-%DD %hh-%mm-%ss.kamera`, hybrid MP4, własny koder NVENC H.264 o stałej jakości, klatka kluczowa co 1 s, dźwięk ze ścieżki 1). Wtyczka sama zaczyna i kończy swój plik razem z nagraniem OBS — także gdy nagranie zatrzyma strażnik.
- Po nagraniu `live` czeka, aż wtyczka zamknie plik, nadaje mu nazwę głównego nagrania (znacznik czasu wtyczki bywa o sekundę późniejszy; niczego nie nadpisuje — w razie kolizji `…kamera-2.mp4`), mierzy przesunięcie i zapisuje opis. Gdy nie trwa też transmisja, filtr jest zdejmowany — jeszcze przed pomiarem.
- Koniec nagrania nie czeka na plik kamery: dwa odczyty o nim przed `StopRecord` mają limit 1 s każdy i żaden ich błąd nie wstrzymuje zatrzymania.

### Zasady bezpieczeństwa wtyczki (z przeglądu jej kodu, wersja 0.5.0)

- Filtr istnieje **tylko na czas nagrania**: `live` zakłada go, zanim ruszy transmisja albo nagranie, i zdejmuje, gdy nic już nie trwa. Zaległy filtr (awaria, zatrzymanie przez strażnika) zdejmuje następne polecenie: `przygotuj`, `nagraj`, `start`, `stop`, `nagraj-stop`.
- **W trakcie transmisji albo nagrania narzędzie nie zakłada i nie zdejmuje filtra.** Stan „nic nie trwa” jest czytany z OBS tuż przed każdym zdjęciem filtra, nie wcześniej. Gdy OBS nie zacznie nagrywać w 10 s, filtr zostaje nietknięty (zdejmie go następne polecenie).
- **Przed każdą zmianą rozmiaru obrazu OBS filtr jest zdejmowany.** Wtyczka nie obsługuje zmiany obrazu: trzymałaby nieważny widok źródła i mogłaby wyłożyć OBS przy następnym nagraniu. Dlatego nie zmieniaj rozdzielczości w Ustawieniach OBS ręcznie, gdy filtr „Zapis kamery” jest założony.
- Filtra nie rusza się, gdy plik kamery się nagrywa albo zamyka, ani tuż po starcie albo stopie (narzędzie czeka ok. 1 s).
- Narzędzie nie używa poleceń startu samej wtyczki (zapisują w OBS tryb „nagrywaj zawsze”, który przeżyłby restart OBS).
- Po każdym starcie narzędzie sprawdza, czy plik kamery ruszył; jeśli nie — ostrzeżenie, nagranie trwa.

### Instalacja wtyczki (raz, robi Daniel)

Wtyczka: **Source Record 0.5.0** (autor Exeldro, licencja GPL-2.0; nie jest częścią tego repo). Wersja dla OBS 33 w trybie przenośnym:

1. Zamknij OBS (Plik → Zakończ).
2. Pobierz `source-record-0.5.0-windows-OBS33.zip` (198 KB) ze strony wydania: https://github.com/exeldro/obs-source-record/releases/tag/0.5.0. Suma SHA-256 paczki według GitHuba: `76dace28442d8cbcd41635b2f9833ae26d16ee4886e49875728ae364f8436443`.
3. Utwórz folder `C:\OBS-BudujemyAI\plugins\source-record\` i rozpakuj do niego zawartość paczki, tak żeby istniały `C:\OBS-BudujemyAI\plugins\source-record\source-record.dll` i folder `C:\OBS-BudujemyAI\plugins\source-record\data\`.
4. Uruchom OBS plikiem startowym, potem `live stan` (linia „Plik kamery”) i `live przygotuj`.

Usunięcie: zamknij OBS i usuń folder `plugins\source-record`. `live` zauważy brak wtyczki i będzie nagrywać po staremu (scena z okienkiem kamery zostaje i działa bez wtyczki).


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
| **Nagraj (bez YouTube)** | nagranie lokalne; przed startem ta sama kontrola mikrofonu co przy transmisji (trzeba mówić w chwili kliknięcia) | `live nagraj` |
| **Stop** (dwa kliknięcia) | kończy wszystko, co trwa: transmisję i nagranie, także nagranie zaczęte osobno | `live stop`, potem `live nagraj-stop` |

Plik kamery (rozdział „Plik kamery”) nie ma własnych przycisków: w trakcie nagrania lista pod stanem OBS pokazuje linię „Plik kamery: nagrywa się obok”, po Stop wynik podaje ścieżkę pliku kamery, a kłopoty z nim przychodzą jako ostrzeżenia. Plakietka jest bez zmian.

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

- `runtime\ustawienia.json` — obszar, kamera (wysokość, pozycja, włączona), rozmiar monitora z OBS, fragmenty nazw urządzeń (`urzadzenia.kamera`, `urzadzenia.mikrofon`, `urzadzenia.mikrofonNie`), kolor tła, folder nagrań, limit strażnika, `zapisKamery` (osobny plik kamery; domyślnie `true`).
- `runtime\sesja.json` — czy nagranie ruszyło razem z transmisją (dla `live stop`).
- Folder nagrań: obok każdego nagrania `<nazwa>.kamera.mp4` i `<nazwa>.kamera.json` (rozdział „Plik kamery”).
- Kod pliku kamery: `src\zapis-kamery.js` (strona OBS: filtr na źródle „Kamera”, wyjście wtyczki), `src\nagranie.js` (wspólne kroki startu i końca nagrania), `src\para.js` (nazwa i opis pary, zaległe pary), `src\synchronizacja.js` (ffprobe, ffmpeg, korelacja dźwięku).
- Zmienne środowiskowe (testy, nietypowa instalacja): `LIVE_OBS` (folder OBS), `LIVE_RUNTIME`, `LIVE_ADRES` (domyślnie `ws://127.0.0.1:4455`), `LIVE_LOCALCAM_USTAWIENIA`, `LIVE_FFMPEG` i `LIVE_FFPROBE` (domyślnie `ffmpeg` i `ffprobe` z PATH).
- Testy: `npm test` w folderze repo (atrapa serwera obs-websocket w `testy\pomoc\atrapa-obs.js`, z udawaną wtyczką Source Record; ffprobe i ffmpeg udawane w `testy\pomoc\kontekst.js`; bez ekranu, kamery i mikrofonu; aplikacja testowana bez otwierania okien).

## Do sprawdzenia na prawdziwym OBS

Nazwy poniżej pochodzą ze źródeł OBS 33.0.3 i obs-websocket 5.7.6 (sprawdzone 2026-11-25). Wszystkie użyte w kodzie nazwy rodzajów źródeł, pól, żądań i kluczy plików występują też w plikach rozpakowanego OBS w `C:\OBS-BudujemyAI\` (`core\*\*.dll`, `bin\64bit\obs64.exe`; sprawdzone odczytem 2026-11-25). To potwierdza pisownię, nie działanie — atrapa w testach powtarza tylko moje rozumienie protokołu. Na działającym OBS trzeba sprawdzić:

**Żądania i odpowiedzi obs-websocket**
- [ ] `Hello` podaje `obsWebSocketVersion` 5.7.x i `rpcVersion` 1; uwierzytelnienie przechodzi.
- [ ] `GetSceneItemTransform`: `sourceWidth`/`sourceHeight` źródła „Ekran” = 2560×1080 (świeże źródło może przez chwilę dawać 0×0 — narzędzie próbuje 10 razy co 200 ms).
- [ ] `SetSceneItemTransform` z `cropLeft/Top/Right/Bottom`, `alignment: 5`, `boundsType: OBS_BOUNDS_NONE` daje obszar dokładnie w miejscu z rachunku (zrzut).
- [ ] Kamera z `OBS_BOUNDS_SCALE_INNER` i filtrem `scale_filter` o rozdzielczości równej prostokątowi kamery: OBS nie skaluje drugi raz.
- [x] `sceneItemIndex` 0 = najniższy element (kolejność Tło → Ekran → okienko kamery) — potwierdzone na OBS 2026-12-11.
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

**Plik kamery (wtyczka Source Record 0.5.0)** — kod powstał z lektury źródeł wtyczki i obs-websocket. Próba na OBS z 2026-12-11 potwierdziła tylko punkty oznaczone [x]:
- [x] Paczka `source-record-0.5.0-windows-OBS33.zip` (w środku `plugins\source-record\source-record.dll` i `data\`) rozpakowana do `C:\OBS-BudujemyAI\` wczytuje się w OBS 33.0.3 w trybie przenośnym bez włączania ręcznie (dziennik: `[Source Record] loaded version 0.5.0`).
- [x] Windows nie blokuje niepodpisanej biblioteki wtyczki (Smart App Control wyłączony).
- [x] Drugie źródło tej samej kamery w OBS NIE działa: dostaje planszę NVIDIA Broadcast (rozmiar 2560×1440 zachowany, pierwsza „Kamera” działa dalej). FFmpeg jako osobny program dostaje prawdziwy obraz. Stąd budowa z jedną kamerą i sceną pośrednią.
- [x] Scena pośrednia z filtrem `scale_filter` (lanczos) podaje `sourceWidth`×`sourceHeight` = rozmiar filtra (480×270) i wygląda jak okienko z filtrem na samej kamerze (zbliżenia przyjęte przez Daniela 2026-12-11, obraz OBS 1920×1080).
- [ ] Przeróbka starej budowy przez `live przygotuj` na prawdziwej scenie: `RemoveSceneItem`, zdjęcie filtra ze źródła, `CreateScene`/`CreateSceneItem` ze sceną jako źródłem, kolejność i blokada — kadr na `live zrzut` jak przed przeróbką (przy włączonej kamerze).
- [ ] Źródło „Kamera” w scenie pośredniej z `OBS_BOUNDS_STRETCH` na cały obraz OBS: przy obrazie innym niż 16:9 (układ „obszar”, np. 2552×1000) filtr skali sceny przywraca proporcje kamery — okienko nie jest spłaszczone ani rozciągnięte (`live zrzut`).
- [ ] Po zmianie układu (`SetVideoSettings`) scena pośrednia ma nowy rozmiar obrazu OBS, a okienko wygląda poprawnie od razu, bez restartu OBS.
- [ ] Źródło „Kamera” ma obraz także wtedy, gdy okienko w scenie „Szkolenie” jest wyłączone (kamera wyłączona w kadrze) — plik kamery nagrywa prawdziwe klatki; `sourceWidth`/`sourceHeight` elementu w scenie pośredniej > 0.
- [ ] Filtr „Zapis kamery” na źródle „Kamera” nie zmienia wyglądu okienka (zgłoszenie autora o ciemniejszym obrazie dotyczyło macOS) — porównać `live zrzut` w trakcie nagrania i bez.
- [ ] `CreateSourceFilter` z `source_record_filter` przyjmuje ustawienia z `ustawieniaFiltra` (`src\zapis-kamery.js`); 1 s między założeniem filtra a startem nagrania wystarcza wtyczce.
- [ ] `record_mode: 3`: plik kamery rusza i kończy się razem z nagraniem OBS — także po `StopRecord` od strażnika i przy nagraniu w trakcie transmisji (filtr założony przed transmisją).
- [ ] Dźwięk w plikach OBS zaczyna się w czasie 0 pliku czy kilkanaście ms później (`start_time` w ffprobe) — pomiar uwzględnia oba przypadki.
- [ ] Wyjście wtyczki nazywa się jak filtr: `GetOutputStatus` i `GetOutputSettings` z `outputName: "Zapis kamery"` działają (`outputSettings.path` = ścieżka pliku), a po końcu nagrania wyjście znika (ile to trwa; narzędzie czeka do 15 s).
- [ ] Nazwa pliku: `RRRR-MM-DD GG-MM-SS.kamera.mp4` w folderze nagrań; jak często znacznik jest o sekundę późniejszy niż w głównym pliku; zmiana nazwy zaraz po zniknięciu wyjścia się udaje (plik zamknięty).
- [ ] Koder: w dzienniku OBS blok `[obs-nvenc: 'Zapis kamery'] settings:` z CQP, 2560×1440, klatką kluczową co 30 klatek, bez „falling back” (koder na teksturze działa na własnym widoku wtyczki); nazwy pól `rate_control`, `cqp`, `keyint_sec`, `preset`, `tuning`, `multipass`, `profile`, `bf`, `lookahead`, `adaptive_quantization` przyjęte. Rozmiar pliku na godzinę → `cqp` 27 po próbie 2026-12-11 (ok. 19–20 Mb/s, ok. 9 GB na godzinę; przy 21 było 35 Mb/s).
- [ ] Dźwięk: `different_audio: true`, `audio_track: 1` daje w pliku kamery ten sam dźwięk co ścieżka 1 głównego nagrania (AAC 48 kHz).
- [ ] Pomiar: przesunięcie startu (spodziewane 0,1–0,5 s), współczynnik korelacji na prawdziwym dźwięku ≥ 0,8 (pewność „wysoka”), dryf ≈ 0, długość kamery ≈ długość głównego − przesunięcie; mniej niż 5% powtórzonych klatek w pliku kamery.
- [ ] Obraz: klatki pliku kamery zgadzają się w czasie z okienkiem kamery w głównym nagraniu (to samo źródło, więc powinny) — różnica do 34 ms.
- [ ] Obciążenie: klatki opóźnione i pominięte (`GetStats`, dziennik OBS) oraz koder karty (`nvidia-smi`, 2 sesje) z plikiem kamery i bez (punkt odniesienia bez pliku kamery z 2026-12-11: koder 9–16%, 0 klatek pominiętych); koszt sceny pośredniej, gdy nic się nie nagrywa.
- [ ] `RemoveSourceFilter` po zamknięciu pliku nie zawiesza OBS; zmiana układu (`SetVideoSettings`) po zdjęciu filtra przechodzi i następne nagranie ma plik kamery; w dzienniku nie ma „Number of remaining views”.
- [ ] `ffprobe` i `ffmpeg` z PATH są widoczne dla aplikacji uruchomionej skrótem z Pulpitu (pomiar po Stop trwa kilka sekund).
- [ ] OBS z wtyczką zamyka się czysto (Plik → Zakończ; pusty folder `.sentinel`, bez pytania o tryb awaryjny przy następnym starcie); w trybie awaryjnym OBS nie wczytuje wtyczek — `live` wtedy ostrzega „OBS nie ma wtyczki”.

**Pliki konfiguracji**
- [ ] OBS czyta `portable_mode.txt` i `disable_updater.txt` z folderu głównego przy starcie z `bin\64bit`.
- [ ] `config.json` obs-websocket: serwer włączony z hasłem od pierwszego startu, bez okienka z hasłem.
- [ ] `user.ini`: `FirstRun=true` pomija kreator; `HideOBSWindowsFromCapture` działa (okna OBS niewidoczne w zrzucie); `SceneCollectionFile=Szkolenie.json` (z rozszerzeniem, jak zapisuje OBS 33).
- [ ] Okno „Co nowego” (`InfoIncrement`, `InfoLastVersion` w `global.ini`) — czy pojawia się przy pierwszym starcie; narzędzie go nie wyłącza.
- [ ] `basic.ini` profilu: czy OBS zostawia `FPSType=0`/`FPSCommon=30`, `ColorSpace=709`, `ColorRange=Partial`.
- [ ] Kolekcja `Szkolenie.json` z `version: 2` i pustą sceną wczytuje się bez okien; OBS nie dodaje „Dźwięk pulpitu”.
- [ ] **Koder**: pola NVENC HEVC (`[AdvOut] Encoder` / `[SimpleOutput] StreamEncoder`, zawartość `streamEncoder.json`: tryb CBR, bitrate, klatka kluczowa, preset) — odczytać `live instaluj --odczytaj-koder` po ustawieniu kodera w oknie OBS.
