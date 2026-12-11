// Rejestr poleceń narzędzia `live`. Każde polecenie: { opis, wykonaj(argumenty, kontekst) → wynik }.

import * as instaluj from './instaluj.js';
import * as stan from './stan.js';
import * as przygotuj from './przygotuj.js';
import * as obszar from './obszar.js';
import * as zrzut from './zrzut.js';
import * as probka from './probka.js';
import * as start from './start.js';
import * as stop from './stop.js';
import * as nagraj from './nagraj.js';
import * as nagrajStop from './nagraj-stop.js';
import * as sparuj from './sparuj.js';

/** Polecenia w kolejności, w jakiej używa się ich pierwszy raz. */
export const POLECENIA = Object.freeze({
  instaluj, stan, przygotuj, obszar, zrzut, probka, start, stop, nagraj, 'nagraj-stop': nagrajStop, sparuj,
});
