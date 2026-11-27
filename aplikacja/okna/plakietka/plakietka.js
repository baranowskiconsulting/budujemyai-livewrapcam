// Plakietka stanu: „NA ŻYWO” albo „NAGRYWANIE”, czas, bitrate, zgubione klatki, połączenie, Stop (dwa kliknięcia).
// Co 2 s wysyła znak życia — proces główny odświeża wtedy plik, który czyta strażnik (po 20 s bez niego strażnik
// kończy transmisję i nagranie).
import { dwuetapowy, most, wywolaj } from '../wspolne.js';

const $ = (id) => document.getElementById(id);
const OKRES_ZNAKU_ZYCIA_MS = 2000;

function pokaz(st) {
  if (!st) return;
  const p = st.plakietka;
  document.body.dataset.rodzaj = p.rodzaj;
  $('etykieta').textContent = p.etykieta;
  $('czas').textContent = p.czas;
  $('dodatek').hidden = !p.dodatek;
  $('dodatek').textContent = p.dodatek;
  $('bitrate').textContent = p.bitrate;
  $('zgubione').textContent = p.zgubione ? `zgubione: ${p.zgubione}` : '';
  $('polaczenie').textContent = p.polaczenie.tekst;
  $('polaczenie').dataset.poziom = p.polaczenie.poziom;
}

most.nasluchuj('stan', pokaz);
$('panel').addEventListener('click', () => wywolaj('okno:glowne'));
dwuetapowy($('stop'), 'Na pewno?', async () => {
  $('stop').disabled = true;
  try { await wywolaj('stop'); } finally { $('stop').disabled = false; }
});

const znakZycia = () => { wywolaj('plakietka:zyje'); };
znakZycia();
setInterval(znakZycia, OKRES_ZNAKU_ZYCIA_MS);
pokaz((await wywolaj('stan:pobierz')).stan);
