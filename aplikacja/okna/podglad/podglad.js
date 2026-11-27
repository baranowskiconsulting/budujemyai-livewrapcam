// Podgląd kadru: obraz z OBS (`live zrzut`) na żądanie — przycisk Odśwież albo F5. „Piksel w piksel” pokazuje kadr
// 2560 × 1440 bez zmniejszania (przewijanie), żeby ocenić ostrość tekstu.
import { pokazWynik, wywolaj } from '../wspolne.js';

const $ = (id) => document.getElementById(id);
let trwa = false;

async function odswiez() {
  if (trwa) return;
  trwa = true;
  $('odswiez').disabled = true;
  pokazWynik($('wynik'), { ok: true, komunikat: 'Pobieram obraz kadru z OBS…' });
  try {
    const w = await wywolaj('podglad:zrzut');
    if (w.ok) {
      $('obraz').src = w.dane.obraz;
      $('obraz').hidden = false;
      $('opis').textContent = `Kadr z OBS, ${new Date(w.dane.czas).toLocaleTimeString('pl-PL')}. Bez transmisji.`;
      pokazWynik($('wynik'), null);
    } else {
      pokazWynik($('wynik'), w);
    }
  } finally {
    trwa = false;
    $('odswiez').disabled = false;
  }
}

$('odswiez').addEventListener('click', odswiez);
$('skala').addEventListener('click', () => {
  const pelny = $('ramka').classList.toggle('pg-obraz--pelny');
  $('skala').setAttribute('aria-pressed', String(pelny));
});
document.addEventListener('keydown', (e) => { if (e.key === 'F5') { e.preventDefault(); odswiez(); } });
odswiez();
