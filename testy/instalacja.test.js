// Testy „live instaluj”: pliki startowe przenośnego OBS w folderze tymczasowym (nigdy w C:\OBS-BudujemyAI).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ustawWIni, czytajZIni, kolekcjaStartowa, trescPlikuStartowego, plikiObs, odczytajKoder } from '../src/instalacja.js';
import { uruchom } from '../src/live.js';
import { kontekstTestowy } from './pomoc/kontekst.js';

const BOM = '\uFEFF';

/** Kontekst z „rozpakowanym OBS” (pusty obs64.exe) i zamkniętym OBS. */
function zObs(t, proces = false) {
  const k = kontekstTestowy(t, { proces });
  fs.mkdirSync(path.dirname(k.s.obsExe), { recursive: true });
  fs.writeFileSync(k.s.obsExe, '');
  return k;
}

const live = async (k, ...argv) => (await uruchom(argv, k)).wynik;
const tekst = (plik) => fs.readFileSync(plik, 'utf8');

// ---------- pliki ini ----------

test('ustawWIni: nowy plik, nowa sekcja, zmiana klucza, zachowanie BOM, CRLF i innych kluczy', () => {
  assert.equal(ustawWIni('', 'General', 'FirstRun', 'true'), '[General]\nFirstRun=true\n');
  assert.equal(ustawWIni(`${BOM}`, 'General', 'FirstRun', 'true'), `${BOM}[General]\nFirstRun=true\n`);

  const obs = `${BOM}[General]\nPre19Defaults=false\nFirstRun=false\n\n[BasicWindow]\nGeometry=AdnQyw\n`;
  const po = ustawWIni(ustawWIni(obs, 'General', 'FirstRun', 'true'), 'BasicWindow', 'HideOBSWindowsFromCapture', 'true');
  assert.equal(po, `${BOM}[General]\nPre19Defaults=false\nFirstRun=true\n\n[BasicWindow]\nGeometry=AdnQyw\nHideOBSWindowsFromCapture=true\n`);

  // nowy klucz trafia przed puste wiersze na końcu sekcji
  assert.equal(ustawWIni('[A]\nx=1\n\n[B]\ny=2\n', 'A', 'z', '3'), '[A]\nx=1\nz=3\n\n[B]\ny=2\n');
  // nowa sekcja na końcu, z pustym wierszem odstępu
  assert.equal(ustawWIni('[A]\nx=1\n', 'Basic', 'Profile', 'Szkolenie'), '[A]\nx=1\n\n[Basic]\nProfile=Szkolenie\n');
  // CRLF zostaje CRLF
  assert.equal(ustawWIni('[A]\r\nx=1\r\n', 'A', 'x', '2'), '[A]\r\nx=2\r\n');
  // klucz o podobnej nazwie w innej sekcji nie jest ruszany
  assert.equal(ustawWIni('[B]\nx=1\n[A]\ny=1\n', 'A', 'x', '5'), '[B]\nx=1\n[A]\ny=1\nx=5\n');
  assert.equal(czytajZIni(`${BOM}[A]\nx=1\n[B]\nx=2\n`, 'B', 'x'), '2');
  assert.equal(czytajZIni('[A]\nx=1\n', 'A', 'brak'), null);
});

test('kolekcja startowa: jedna pusta scena „Szkolenie”, bez globalnych urządzeń dźwięku', () => {
  const k = kolekcjaStartowa();
  assert.equal(k.name, 'Szkolenie');
  assert.equal(k.version, 2);
  assert.deepEqual(k.scene_order, [{ name: 'Szkolenie' }]);
  assert.equal(k.sources.length, 1);
  assert.equal(k.sources[0].id, 'scene');
  assert.deepEqual(k.sources[0].settings.items, []);
  assert.ok(!('DesktopAudioDevice1' in k) && !('AuxAudioDevice1' in k));
});

test('plik startowy OBS: ASCII, CRLF, katalog roboczy bin\\64bit, tryb przenośny, profil i kolekcja, bez aktualizatora', () => {
  const t = trescPlikuStartowego();
  assert.ok(/^[\x00-\x7f]*$/.test(t), 'tylko ASCII');
  assert.ok(!/[^\r]\n/.test(t) && t.endsWith('\r\n'), 'każdy wiersz kończy CRLF');
  assert.match(t, /cd \/d "%~dp0bin\\64bit"/);
  assert.match(t, /obs64\.exe --portable --profile "Szkolenie" --collection "Szkolenie" --disable-updater/);
});

// ---------- live instaluj ----------

test('instaluj bez rozpakowanego OBS odmawia i nic nie zapisuje', async (t) => {
  const k = kontekstTestowy(t, { proces: false });
  const w = await live(k, 'instaluj');
  assert.equal(w.kod, 'OBS_NIEZAINSTALOWANY');
  assert.ok(!fs.existsSync(k.s.konfiguracja));
  assert.ok(!fs.existsSync(k.s.haslo));
});

test('instaluj przy działającym OBS odmawia (OBS nadpisałby pliki przy wyjściu)', async (t) => {
  const k = zObs(t, true);
  const w = await live(k, 'instaluj');
  assert.equal(w.kod, 'OBS_DZIALA');
  assert.match(w.wskazowka, /Plik → Zakończ/);
  assert.ok(!fs.existsSync(k.s.konfiguracja));
});

test('instaluj zapisuje pliki startowe; hasło tylko w plikach, nigdy w wyniku', async (t) => {
  const k = zObs(t);
  const w = await live(k, 'instaluj');
  assert.equal(w.ok, true, JSON.stringify(w));
  const p = plikiObs(k.s);

  const haslo = tekst(k.s.haslo).trim();
  assert.match(haslo, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(!JSON.stringify(w).includes(haslo), 'hasło nie trafia do wyniku polecenia');

  assert.ok(fs.existsSync(p.tryb));
  assert.ok(fs.existsSync(p.bezAktualizacji));

  const ws = JSON.parse(tekst(p.websocket));
  assert.deepEqual(ws, { first_load: false, server_enabled: true, server_port: 4455, auth_required: true, server_password: haslo, alerts_enabled: false });

  const glob = tekst(p.globalny);
  assert.ok(glob.startsWith(BOM));
  assert.equal(czytajZIni(glob, 'General', 'EnableAutoUpdates'), 'false');

  const user = tekst(p.uzytkownika);
  assert.equal(czytajZIni(user, 'General', 'FirstRun'), 'true');
  assert.equal(czytajZIni(user, 'BasicWindow', 'HideOBSWindowsFromCapture'), 'true');
  assert.equal(czytajZIni(user, 'Basic', 'Profile'), 'Szkolenie');
  assert.equal(czytajZIni(user, 'Basic', 'SceneCollection'), 'Szkolenie');
  assert.equal(czytajZIni(user, 'Basic', 'SceneCollectionFile'), 'Szkolenie.json');

  const profil = tekst(p.profilIni);
  for (const [klucz, wartosc] of [['BaseCX', '2560'], ['BaseCY', '1440'], ['OutputCX', '2560'], ['OutputCY', '1440'], ['FPSType', '0'], ['FPSCommon', '30'], ['ColorSpace', '709'], ['ColorRange', 'Partial']]) {
    assert.equal(czytajZIni(profil, 'Video', klucz), wartosc, klucz);
  }
  assert.equal(czytajZIni(profil, 'General', 'Name'), 'Szkolenie');
  assert.equal(czytajZIni(profil, 'Output', 'Mode'), null, 'kodera i trybu wyjścia instalacja nie zgaduje');
  assert.ok(!fs.existsSync(path.join(p.profil, 'service.json')));
  assert.ok(!fs.existsSync(path.join(p.profil, 'streamEncoder.json')));

  assert.equal(JSON.parse(tekst(p.kolekcja)).name, 'Szkolenie');
  assert.equal(tekst(p.startowy), trescPlikuStartowego());
  assert.ok(w.linie.some((l) => /Kodera \(NVENC, bitrate\) ten krok nie ustawia/.test(l)));
});

test('instaluj drugi raz: to samo hasło, nic się nie zmienia; --nowe-haslo zmienia je po obu stronach', async (t) => {
  const k = zObs(t);
  await live(k, 'instaluj');
  const p = plikiObs(k.s);
  const haslo = tekst(k.s.haslo);
  const przed = Object.fromEntries([p.websocket, p.globalny, p.uzytkownika, p.profilIni, p.kolekcja, p.startowy].map((f) => [f, tekst(f)]));

  const drugi = await live(k, 'instaluj');
  assert.equal(drugi.ok, true);
  assert.ok(drugi.dane.pliki.every((x) => x.stan === 'bez zmian'), JSON.stringify(drugi.dane.pliki));
  assert.equal(tekst(k.s.haslo), haslo);
  for (const [f, t0] of Object.entries(przed)) assert.equal(tekst(f), t0, f);

  const nowe = await live(k, 'instaluj', '--nowe-haslo');
  assert.equal(nowe.ok, true);
  const haslo2 = tekst(k.s.haslo).trim();
  assert.notEqual(haslo2, haslo.trim());
  assert.equal(JSON.parse(tekst(p.websocket)).server_password, haslo2);
});

test('instaluj uzupełnia pliki zapisane wcześniej przez OBS, nie ruszając ich innych kluczy ani kolekcji scen', async (t) => {
  const k = zObs(t);
  const p = plikiObs(k.s);
  fs.mkdirSync(path.dirname(p.uzytkownika), { recursive: true });
  fs.writeFileSync(p.uzytkownika, `${BOM}[General]\nFirstRun=false\nLastVersion=553648131\n\n[BasicWindow]\nGeometry=AdnQyw\n`);
  fs.mkdirSync(path.dirname(p.websocket), { recursive: true });
  fs.writeFileSync(p.websocket, JSON.stringify({ first_load: false, server_enabled: false, server_port: 4455, server_password: 'stare', auth_required: true, alerts_enabled: true, inny_klucz: 7 }));
  fs.mkdirSync(path.dirname(p.kolekcja), { recursive: true });
  const kolekcja = JSON.stringify({ name: 'Szkolenie', sources: [{ id: 'scene', name: 'Szkolenie', settings: { items: [{ id: 1 }] } }] });
  fs.writeFileSync(p.kolekcja, kolekcja);
  fs.mkdirSync(p.profil, { recursive: true });
  fs.writeFileSync(path.join(p.profil, 'service.json'), '{"type":"rtmp_common","settings":{"key":"NIE-CZYTAC"}}');
  const serwisPrzed = fs.statSync(path.join(p.profil, 'service.json'));

  const w = await live(k, 'instaluj');
  assert.equal(w.ok, true);
  const user = tekst(p.uzytkownika);
  assert.ok(user.startsWith(`${BOM}[General]\nFirstRun=true\nLastVersion=553648131\n`), user);
  assert.equal(czytajZIni(user, 'BasicWindow', 'Geometry'), 'AdnQyw');
  const ws = JSON.parse(tekst(p.websocket));
  assert.equal(ws.server_enabled, true);
  assert.equal(ws.alerts_enabled, false);
  assert.equal(ws.inny_klucz, 7);
  assert.notEqual(ws.server_password, 'stare');
  assert.equal(tekst(p.kolekcja), kolekcja);
  const serwisPo = fs.statSync(path.join(p.profil, 'service.json'));
  assert.equal(serwisPo.mtimeMs, serwisPrzed.mtimeMs);
  assert.equal(tekst(path.join(p.profil, 'service.json')), '{"type":"rtmp_common","settings":{"key":"NIE-CZYTAC"}}');
  assert.ok(!JSON.stringify(w).includes('NIE-CZYTAC'));
});

test('instaluj ostrzega, gdy OBS był zamknięty nieprawidłowo (plik w .sentinel), i nie usuwa tego pliku', async (t) => {
  const k = zObs(t);
  const p = plikiObs(k.s);
  fs.mkdirSync(p.znaczniki, { recursive: true });
  fs.writeFileSync(path.join(p.znaczniki, 'run_abc'), '');
  const w = await live(k, 'instaluj');
  assert.equal(w.ok, true);
  assert.ok(w.ostrzezenia.some((o) => /Uruchom normalnie/.test(o)));
  assert.ok(fs.existsSync(path.join(p.znaczniki, 'run_abc')));
});

test('instaluj --odczytaj-koder czyta basic.ini i streamEncoder.json, nigdy service.json', async (t) => {
  const k = zObs(t);
  await live(k, 'instaluj');
  const p = plikiObs(k.s);
  fs.appendFileSync(p.profilIni, '\n[Output]\nMode=Advanced\n\n[AdvOut]\nEncoder=obs_nvenc_hevc_tex\nRecEncoder=none\n');
  fs.writeFileSync(path.join(p.profil, 'streamEncoder.json'), JSON.stringify({ rate_control: 'CBR', bitrate: 15000 }));
  fs.writeFileSync(path.join(p.profil, 'service.json'), '{"settings":{"key":"NIE-CZYTAC"}}');

  const czytane = [];
  const oryginal = fs.readFileSync;
  const szpieg = mock.method(fs, 'readFileSync', function (plik, ...reszta) {
    czytane.push(String(plik));
    return oryginal.call(fs, plik, ...reszta);
  });
  t.after(() => szpieg.mock.restore());

  const w = await live(k, 'instaluj', '--odczytaj-koder');
  szpieg.mock.restore();
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.dane.tryb, 'Advanced');
  assert.equal(w.dane.zaawansowane.Encoder, 'obs_nvenc_hevc_tex');
  assert.deepEqual(w.dane.koderTransmisji, { rate_control: 'CBR', bitrate: 15000 });
  assert.deepEqual(w.dane.brak, ['recordEncoder.json']);
  assert.ok(czytane.length > 0);
  assert.ok(czytane.every((f) => !/service\.json$/i.test(f)), czytane.join('\n'));
  assert.ok(!JSON.stringify(w).includes('NIE-CZYTAC'));
});

test('odczytajKoder bez profilu: BRAK_PROFILU', (t) => {
  const k = zObs(t);
  assert.throws(() => odczytajKoder(k.s), (e) => e.kod === 'BRAK_PROFILU');
});
