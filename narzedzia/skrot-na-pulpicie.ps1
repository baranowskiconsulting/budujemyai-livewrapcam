# Transmisja na zywo - skrot "Transmisja na zywo" (z polska litera) na Pulpicie. Tylko ASCII i CRLF.
# Wzorzec: LocalCam narzedzia\skrot-na-pulpicie.ps1 + aplikacja\glowny\skrot.js (WScript.Shell).
# Skrot: electron.exe "<repo>" (bez okna konsoli), katalog roboczy = repo, ikona aplikacja\zasoby\transmisja.ico.
# Uruchamia koordynator albo Daniel (poza kontenerem aplikacji Claude):
#   powershell -NoProfile -ExecutionPolicy Bypass -File narzedzia\skrot-na-pulpicie.ps1
# Opcje:
#   -Folder <folder>    inny folder niz Pulpit (testy)
#   -Nazwa <plik.lnk>   inna nazwa skrotu (domyslnie "Transmisja na zywo.lnk" z litera z-kropka)
#   -Sprawdz            tylko pokazuje, co zrobi (niczego nie zapisuje)
# Wynik: jeden obiekt JSON (ASCII, \uXXXX) na stdout; kod 0 (ok), 1 (blad wykonania), 2 (zle argumenty).
[CmdletBinding()]
param(
  [string]$Folder = '',
  [string]$Nazwa = '',
  [switch]$Sprawdz
)
$ErrorActionPreference = 'Stop'

function Wynik($obiekt, [int]$kod) {
  $json = ConvertTo-Json -Compress -InputObject $obiekt
  $json = [regex]::Replace($json, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  [Console]::Out.WriteLine($json)
  exit $kod
}

$repo = Split-Path -Parent $PSScriptRoot
if (-not $Nazwa) { $Nazwa = 'Transmisja na ' + [char]0x017C + 'ywo.lnk' }
if ($Nazwa -notmatch '\.lnk$') { $Nazwa = $Nazwa + '.lnk' }
if ($Nazwa -match '[\\/:*?"<>|]') { Wynik ([ordered]@{ ok = $false; kod = 'ZLE_ARGUMENTY'; blad = 'Niedozwolony znak w nazwie skrotu'; nazwa = $Nazwa }) 2 }
if (-not $Folder) { $Folder = [Environment]::GetFolderPath('Desktop') }
if (-not $Folder) { Wynik ([ordered]@{ ok = $false; kod = 'NIE_ZNALEZIONO'; blad = 'Nie znaleziono folderu Pulpitu' }) 1 }
$Folder = [IO.Path]::GetFullPath($Folder)
if (($Folder + '\') -match '\\AppData\\') { Wynik ([ordered]@{ ok = $false; kod = 'ZLE_ARGUMENTY'; blad = 'Folder w AppData jest niedozwolony (kontener aplikacji Claude)'; folder = $Folder }) 2 }

$lnk = Join-Path $Folder $Nazwa
$electron = Join-Path $repo 'node_modules\electron\dist\electron.exe'
$ikona = Join-Path $repo 'aplikacja\zasoby\transmisja.ico'
$opis = 'Transmisja na ' + [char]0x017C + 'ywo - OBS, kadr 2560x1440, YouTube (BudujemyAI)'
if (-not (Test-Path -LiteralPath $electron)) {
  Wynik ([ordered]@{ ok = $false; kod = 'NIE_ZNALEZIONO'; blad = 'Brak electron.exe'; electron = $electron; wskazowka = 'W folderze repo: npm install, potem node node_modules\electron\install.js' }) 1
}
$argumenty = '"' + $repo + '"'

if ($Sprawdz) {
  Wynik ([ordered]@{ ok = $true; sprawdz = $true; lnk = $lnk; cel = $electron; argumenty = $argumenty; katalog = $repo; ikona = $ikona; istnieje = (Test-Path -LiteralPath $lnk) }) 0
}

try {
  New-Item -ItemType Directory -Force -Path $Folder | Out-Null
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $s.TargetPath = $electron
  $s.Arguments = $argumenty
  $s.WorkingDirectory = $repo
  $s.WindowStyle = 1
  if (Test-Path -LiteralPath $ikona) { $s.IconLocation = $ikona + ',0' }
  $s.Description = $opis
  $s.Save()
} catch {
  Wynik ([ordered]@{ ok = $false; kod = 'BLAD_WYKONANIA'; blad = $_.Exception.Message; lnk = $lnk }) 1
}
if (-not (Test-Path -LiteralPath $lnk)) { Wynik ([ordered]@{ ok = $false; kod = 'BLAD_WYKONANIA'; blad = 'Skrot nie powstal'; lnk = $lnk }) 1 }
Wynik ([ordered]@{ ok = $true; lnk = $lnk; cel = $electron; argumenty = $argumenty; katalog = $repo; ikona = $ikona }) 0
