// Okno główne: stan OBS, kadr, kamera, Transmituj (z oknem potwierdzenia), Nagraj, Stop. Każdy przycisk to jeden
// kanał do procesu głównego, a ten woła to samo polecenie co `live`. Napisy stanu przychodzą gotowe (zdarzenie „stan”).
import { dwuetapowy, most, pokazWynik, wywolaj } from '../wspolne.js';

const $ = (id) => document.getElementById(id);
const wynik = $('wynik');

/** @type {any} ostatni stan z procesu głównego */
let stan = null;
/** Czynność w toku — przyciski czekają. */
let zajety = false;

// ---------- stan OBS i tego, co trwa ----------

function pokazStan(st) {
  stan = st;
  if (!st) return;
  $('stan-kropka').className = `kropka kropka--${st.obs.poziom}`;
  $('stan-tytul').textContent = st.obs.tytul;
  $('stan-opis').textContent = st.obs.opis ?? '';
  $('stan-wskazowka').hidden = !st.obs.wskazowka;
  $('stan-wskazowka').textContent = st.obs.wskazowka ? `Co zrobić: ${st.obs.wskazowka}` : '';
  $('uruchom-obs').hidden = !st.obs.moznaUruchomic;
  const trwa = $('trwa');
  trwa.replaceChildren(...st.linie.map((l) => Object.assign(document.createElement('li'), { textContent: l })));
  trwa.hidden = st.linie.length === 0;
  odswiezPrzyciski();
}

function odswiezPrzyciski() {
  const odpowiada = Boolean(stan?.obs.odpowiada);
  const trwa = stan?.trwa ?? { transmisja: false, nagranie: false, cokolwiek: false };
  $('transmituj').disabled = zajety || !odpowiada || trwa.transmisja;
  $('nagraj').disabled = zajety || !odpowiada || trwa.cokolwiek;
  $('stop').disabled = zajety || !trwa.cokolwiek;
  $('podglad').disabled = !odpowiada;
  $('wybierz-obszar').disabled = zajety;
  $('uruchom-obs').disabled = zajety;
  for (const b of document.querySelectorAll('.gl-segment button')) b.disabled = zajety;
  $('kamera-wlaczona').disabled = zajety;
  $('transmituj').textContent = trwa.transmisja ? 'Transmisja trwa' : 'Transmituj na YouTube';
}

// ---------- kadr i kamera ----------

function pokazKadr(w) {
  if (!w?.ok) {
    $('kadr-obszar').textContent = 'Kadr: nie mogę go policzyć.';
    $('kadr-tekst').textContent = w?.komunikat ?? '';
    return;
  }
  const o = w.dane?.obszar;
  $('kadr-obszar').textContent = o ? `${o.w} × ${o.h} od (${o.x}, ${o.y})` : '—';
  const linie = w.linie ?? [];
  $('kadr-tekst').textContent = linie.find((l) => l.startsWith('Tekst u kursanta')) ?? '';
  $('kadr-kamera').textContent = linie.find((l) => l.startsWith('Kamera')) ?? '';
  const kam = w.kamera ?? {};
  for (const b of $('pozycja').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.wartosc === kam.pozycja));
  for (const b of $('rozmiar').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.wartosc === kam.rozmiar));
  $('kamera-wlaczona').checked = kam.wlaczona !== false;
}

async function odswiezKadr() {
  pokazKadr(await wywolaj('kadr:pobierz'));
}

/** Czynność z blokadą przycisków i wynikiem pod spodem. */
async function wykonaj(opis, fn) {
  if (zajety) return null;
  zajety = true;
  odswiezPrzyciski();
  pokazWynik(wynik, { ok: true, komunikat: `${opis}…` });
  try {
    const w = await fn();
    if (w && !w.anulowano) pokazWynik(wynik, w);
    else pokazWynik(wynik, null);
    return w;
  } finally {
    zajety = false;
    odswiezPrzyciski();
  }
}

// ---------- przyciski ----------

$('uruchom-obs').addEventListener('click', () => wykonaj('Uruchamiam OBS', () => wywolaj('obs:uruchom')));

$('wybierz-obszar').addEventListener('click', async () => {
  await wykonaj('Wybierz obszar na ekranie (Enter — przyjmij, Esc — anuluj)', () => wywolaj('obszar:wybierz'));
  await odswiezKadr();
});

$('podglad').addEventListener('click', () => wywolaj('podglad:otworz'));

for (const [id, klucz] of [['pozycja', 'pozycja'], ['rozmiar', 'rozmiar']]) {
  $(id).addEventListener('click', async (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b || b.getAttribute('aria-pressed') === 'true') return;
    await wykonaj('Ustawiam kamerę', () => wywolaj('kamera:ustaw', { [klucz]: b.dataset.wartosc }));
    await odswiezKadr();
  });
}
$('kamera-wlaczona').addEventListener('change', async (e) => {
  const wlaczona = /** @type {HTMLInputElement} */ (e.target).checked;
  await wykonaj(wlaczona ? 'Włączam kamerę' : 'Wyłączam kamerę', () => wywolaj('kamera:ustaw', { wlaczona }));
  await odswiezKadr();
});

const dialog = /** @type {HTMLDialogElement} */ ($('potwierdzenie'));
$('transmituj').addEventListener('click', () => {
  $('nagrywaj-jednoczesnie').checked = true;
  dialog.showModal();
  $('anuluj-start').focus(); // Enter bez namysłu nie zaczyna transmisji
});
$('anuluj-start').addEventListener('click', () => dialog.close());
$('tak-zaczynam').addEventListener('click', async () => {
  const nagrywaj = $('nagrywaj-jednoczesnie').checked;
  dialog.close();
  await wykonaj('Kontrola przed startem i start transmisji', () => wywolaj('transmisja:start', { potwierdzam: true, nagrywaj }));
});

$('nagraj').addEventListener('click', () => wykonaj('Zaczynam nagranie lokalne', () => wywolaj('nagranie:start')));

dwuetapowy($('stop'), 'Kliknij jeszcze raz — Stop', async () => {
  await wykonaj('Zatrzymuję', () => wywolaj('stop'));
});

// ---------- start ----------

most.nasluchuj('stan', pokazStan);
most.nasluchuj('wynik', (w) => { pokazWynik(wynik, w); odswiezKadr(); });
const poczatek = await wywolaj('stan:pobierz');
pokazStan(poczatek.stan);
odswiezPrzyciski();
await odswiezKadr();
