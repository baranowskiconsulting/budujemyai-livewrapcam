# Polityka bezpieczeństwa — BudujemyAI Live

*English summary below.*

## Wspierane wersje

Poprawki bezpieczeństwa trafiają do najnowszej wersji z gałęzi `master`. Starszych wersji nie łatam osobno — po poprawce zamknij aplikację, zaktualizuj repozytorium (`git pull`), potem uruchom `npm install` i `npm run instaluj-electron`.

| Wersja | Wsparcie |
|---|---|
| 0.1.x (gałąź `master`) | tak |
| starsze | nie |

## Jak zgłosić lukę

**Nie zgłaszaj luk publicznie w Issues** — zanim pojawi się poprawka, każdy mógłby ją wykorzystać.

1. **Preferowane:** prywatne zgłoszenie na GitHubie — zakładka **Security** → **Report a vulnerability** w tym repozytorium. Zgłoszenie widzisz tylko Ty i autor.
2. **Albo e-mail:** ai@baranowski.consulting, w temacie „BudujemyAI Live — bezpieczeństwo”.

W zgłoszeniu napisz:
- czego dotyczy luka i jaki może mieć skutek,
- jak ją odtworzyć (kroki, wersja Windows, wersja OBS, numer commitu),
- czy luka jest już gdzieś opisana publicznie.

Nie dołączaj klucza transmisji, hasła sterowania OBS z folderu `runtime\` ani nagrań z prawdziwych szkoleń.

## Co dalej

- Potwierdzę otrzymanie zgłoszenia zwykle w ciągu 14 dni.
- Po potwierdzeniu luki przygotuję poprawkę i opiszę ją w historii zmian repozytorium. Jeśli chcesz, podziękuję Ci w opisie poprawki.
- Proszę, nie publikuj szczegółów, dopóki poprawka nie trafi do gałęzi `master`.

## Co szczególnie interesuje

BudujemyAI Live steruje OBS-em, który nadaje na YouTube, więc najważniejsze są zgłoszenia, w których:
- klucz transmisji trafia do logu, pliku, repozytorium albo odpowiedzi obs-websocket, mimo blokady w narzędziu,
- inne urządzenie w sieci albo obca strona internetowa może sterować OBS-em lub aplikacją,
- transmisja rusza bez potwierdzenia albo strażnik nie kończy nadawania (po 4 godzinach albo gdy aplikacja zniknie),
- okno aplikacji albo inne prywatne treści trafiają do obrazu transmisji,
- aplikacja (Electron) ładuje obce treści albo daje stronie dostęp do komputera,
- instalator albo skrypty uruchamiają coś spoza opisanych źródeł.

Pytania o działanie programu i zwykłe błędy zgłaszaj w Issues.

---

## English summary

Security fixes go to the latest version on the `master` branch (0.1.x). Please **do not open public issues** for vulnerabilities. Report them privately via GitHub (**Security → Report a vulnerability**) or by e-mail to ai@baranowski.consulting (subject: "BudujemyAI Live — security"). Include what is affected, steps to reproduce and your Windows and OBS version. Never include your stream key or the OBS control password. I usually acknowledge reports within 14 days. Please don't publish details before a fix lands on `master`.
