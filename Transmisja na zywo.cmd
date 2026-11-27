@ECHO off
REM Transmisja na zywo - uruchamia aplikacje na pulpicie (Electron z tego repo). Tylko ASCII i CRLF.
REM Druga kopia aplikacji nie wstaje: istniejaca pokazuje swoje okno glowne.
REM Brak Electrona: w folderze repo "npm install", potem "node node_modules\electron\install.js".
SETLOCAL
SET "REPO=%~dp0"
SET "ELECTRON=%REPO%node_modules\electron\dist\electron.exe"
IF NOT EXIST "%ELECTRON%" (
  ECHO Brak programu Electron: %ELECTRON%
  ECHO W folderze %REPO% uruchom: npm install  a potem: node node_modules\electron\install.js
  PAUSE
  EXIT /b 1
)
REM Zmienna z powloki rodzica zrobilaby z electron.exe zwykly Node (bez okien).
SET "ELECTRON_RUN_AS_NODE="
START "" "%ELECTRON%" "%REPO%."
EXIT /b 0
