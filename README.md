# BudujemyAI Live

Nakładka na **OBS Studio** do prowadzenia szkoleń na żywo na YouTube: ostry ekran piksel w piksel, Twoja kamera w kadrze, transmisja i nagranie jednym przyciskiem.

Projekt ma dwie części, które robią to samo:

- **aplikacja na pulpit „Transmisja na żywo”** (Electron) — dla prowadzącego szkolenie,
- **narzędzie `live`** (wiersz poleceń) — dla asystenta AI, który instaluje, ustawia i sprawdza OBS.

Instrukcja wdrożenia krok po kroku, z makietami i listą kontrolną: **https://localcam.pl**

## Co daje

- **Tekst bez rozmycia.** Wybrany obszar ekranu trafia do transmisji bez skalowania.
- **Ty w kadrze.** Kamera jest wtopiona w obraz, w pasie pod ekranem albo w rogu obszaru. Widz nie musi niczego ustawiać.
- **Nagranie przy okazji.** Razem z transmisją nagrywa się plik na dysku, w tej samej jakości. Działa dalej, gdy internet na chwilę padnie.
- **Bez transmisji publicznej przez pomyłkę.** Start wymaga potwierdzenia zaplanowanej transmisji, a strażnik sam kończy nadawanie po 4 godzinach albo gdy aplikacja zniknie.
- **Lekko.** Obraz koduje karta graficzna (NVENC HEVC). W teście procesor był zajęty w ok. 1%, bez zgubionych klatek.

## Dwa układy kadru

| Układ | Obraz transmisji | Kamera |
|---|---|---|
| **Kamera w kadrze** (pas na dole) | 2560×1440, 30 kl./s; obszar u góry piksel w piksel | w pasie pod obszarem: po prawej, pośrodku albo po lewej; od S do całego pasa |
| **Kamera w obszarze** | dokładnie rozmiar obszaru, np. 1920×1080 | w prawym dolnym rogu obszaru; S, M albo L (1/5, 1/4, 1/3 wysokości) |

Kamerę można włączać, wyłączać i zmieniać jej rozmiar w trakcie transmisji. Układu i obszaru w trakcie zmienić się nie da, bo zmieniają rozdzielczość obrazu.

## Wymagania

- Windows 10 lub 11, Node.js 24
- karta graficzna NVIDIA (koder NVENC)
- OBS Studio 33 w wersji ZIP rozpakowany do `C:\OBS-BudujemyAI`
- kamera i mikrofon (testowane: NVIDIA Broadcast + mikrofon BRIO; nazwy urządzeń ustawia się w narzędziu)
- łącze ok. 20 Mb/s wysyłania
- kanał YouTube z włączonymi transmisjami na żywo (weryfikacja telefonem, do 24 h)

## Szybki start

Najprościej oddać instalację asystentowi AI (np. Claude Code). Gotowa wiadomość do skopiowania jest na https://localcam.pl w kroku 3. W skrócie:

```powershell
git clone https://github.com/baranowskiconsulting/budujemyai-livewrapcam C:\dev\budujemyai-live
cd C:\dev\budujemyai-live
node --test "testy/**/*.test.js"
bin\live.cmd instaluj                 # przy zamkniętym OBS: ustawienia startowe
npm install
npm run instaluj-electron
powershell -ExecutionPolicy Bypass -File narzedzia\skrot-na-pulpicie.ps1
```

Potem: pierwsze uruchomienie OBS (`C:\OBS-BudujemyAI\Uruchom OBS BudujemyAI.cmd`, na pytanie zapory kliknij **Anuluj**), koder i scena (`live przygotuj`), zaplanowana transmisja w YouTube Studio z osobnym kluczem wpisanym w OBS. Szczegóły: [docs/instrukcja.md](docs/instrukcja.md).

## Polecenia `live`

| Polecenie | Co robi |
|---|---|
| `live stan` | czy OBS odpowiada, co trwa, przepływność, zgubione klatki, strażnik |
| `live instaluj` | pliki startowe OBS (tylko przy zamkniętym OBS) |
| `live przygotuj` | tworzy lub poprawia scenę „Szkolenie” |
| `live obszar …` | obszar ekranu, układ (`--uklad pas\|obszar`) i kamera |
| `live zrzut <plik.png>` | obraz kadru z OBS |
| `live probka` | krótkie nagranie lokalne koderem transmisji |
| `live nagraj` / `live nagraj-stop` | nagranie lokalne bez YouTube |
| `live start --potwierdzam [--nagrywaj]` | transmisja na YouTube (bez flagi odmawia) |
| `live stop` | koniec transmisji |

Wywołanie: `bin\live.cmd <polecenie>` w PowerShell albo `bin/live <polecenie>` w Git Bash. `--pomoc` opisuje każde polecenie, `--json` daje wynik dla programu.

## Bezpieczeństwo

- Klucz transmisji wpisuje w OBS wyłącznie użytkownik. Narzędzie nie czyta `service.json` i blokuje żądania obs-websocket, które go zwracają.
- Sterowanie OBS jest chronione losowym hasłem w `runtime\` (poza gitem). Na pytanie zapory Windows o dostęp z sieci odpowiedz „Anuluj”.
- OBS zamykaj przez **Plik → Zakończ**. Narzędzie nigdy nie zabija jego procesu.
- Okna aplikacji są wykluczone z przechwytywania ekranu, więc nie trafiają do transmisji.

## Struktura

```
aplikacja/   aplikacja na pulpit (Electron 45): okna, proces główny, preload
src/         narzędzie live: klient obs-websocket, rachunek kadru, polecenia, strażnik
testy/       node --test z atrapą obs-websocket
bin/         live (Git Bash) i live.cmd (Windows)
narzedzia/   skrót „Transmisja na żywo” na pulpicie
docs/        instrukcja.md — pełny opis poleceń, ustawień i rzeczy do sprawdzenia na OBS
strona/      strona https://localcam.pl (jeden plik HTML, hosting Vercel)
```

## Strona localcam.pl

Folder `strona/` to strona z instrukcją wdrożenia. Hosting: Vercel (projekt `localcam-pl`). Po zmianie `strona/index.html`:

```powershell
cd strona
npx vercel deploy --prod
```

## Testy

```powershell
node --test "testy/**/*.test.js"
```

## Licencja

Copyright 2026 Daniel Baranowski, BudujemyAI.

Projekt jest udostępniony na licencji **Apache 2.0**: pełny tekst w pliku [LICENSE](LICENSE), informacja o prawach autorskich w pliku [NOTICE](NOTICE). Możesz go używać, zmieniać i rozpowszechniać, także komercyjnie, pod warunkiem zachowania licencji i informacji o autorze oraz oznaczenia zmienionych plików.

OBS Studio to osobny program na licencji GPL-2.0. To repozytorium go nie zawiera, tylko steruje nim przez obs-websocket.

---

Autor: Daniel Baranowski, [BudujemyAI](https://budujemyai.pl). Zbudowane z Claude, listopad 2026.
