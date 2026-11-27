// Wspólne dla stron okien: dostęp do mostu (window.live z preloadu) i wyświetlanie wyniku polecenia.
// Wynik ma kształt wyniku `live`: { ok, kod?, komunikat, wskazowka?, linie?, ostrzezenia? }. Tylko textContent.

/** Most z preloadu; bez niego (strona otwarta poza aplikacją) każde wywołanie kończy się błędem. */
export const most = window.live ?? {
  okno: null,
  wywolaj: async () => ({ ok: false, kod: 'BRAK_MOSTU', komunikat: 'Strona działa tylko w aplikacji.' }),
  nasluchuj: () => () => {},
};

/** Wywołanie kanału; wyjątek zamienia na wynik z błędem. */
export async function wywolaj(kanal, dane = {}) {
  try {
    return (await most.wywolaj(kanal, dane)) ?? { ok: false, komunikat: 'Brak odpowiedzi.' };
  } catch (e) {
    return { ok: false, kod: 'BLAD_MOSTU', komunikat: `Błąd połączenia z aplikacją: ${e?.message ?? e}` };
  }
}

const el = (tag, klasa, tekst) => {
  const e = document.createElement(tag);
  if (klasa) e.className = klasa;
  if (tekst !== undefined) e.textContent = tekst;
  return e;
};

/**
 * Wynik polecenia w kontenerze (zastępuje zawartość). Pusty wynik chowa kontener.
 * @param {HTMLElement} kontener
 * @param {any} w
 */
export function pokazWynik(kontener, w) {
  kontener.replaceChildren();
  if (!w) { kontener.hidden = true; return; }
  kontener.hidden = false;
  kontener.classList.add('wynik');
  kontener.classList.toggle('wynik--blad', !w.ok);
  kontener.append(el('p', 'wynik__komunikat', w.ok ? w.komunikat : `Nie udało się: ${w.komunikat ?? 'nieznany błąd'}`));
  if (w.linie?.length) {
    const ul = el('ul', 'wynik__linie');
    for (const l of w.linie) ul.append(el('li', '', l));
    kontener.append(ul);
  }
  for (const o of w.ostrzezenia ?? []) kontener.append(el('p', 'wynik__uwaga', `Uwaga: ${o}`));
  if (w.wskazowka) kontener.append(el('p', 'wynik__wskazowka', `Co zrobić: ${w.wskazowka}`));
}

/**
 * Przycisk dwuetapowy: pierwsze kliknięcie „uzbraja” (inny napis na kilka sekund), drugie wykonuje.
 * Chroni Stop przed przypadkowym kliknięciem w trakcie szkolenia.
 * @param {HTMLButtonElement} przycisk
 * @param {string} napisUzbrojony
 * @param {() => Promise<void>} fn
 * @param {number} [ms]
 */
export function dwuetapowy(przycisk, napisUzbrojony, fn, ms = 4000) {
  const napis = przycisk.textContent;
  let zegar = null;
  const rozbroj = () => { clearTimeout(zegar); zegar = null; przycisk.textContent = napis; przycisk.classList.remove('przycisk--uzbrojony'); };
  przycisk.addEventListener('click', async () => {
    if (!zegar) {
      przycisk.textContent = napisUzbrojony;
      przycisk.classList.add('przycisk--uzbrojony');
      zegar = setTimeout(rozbroj, ms);
      return;
    }
    rozbroj();
    await fn();
  });
  return rozbroj;
}
