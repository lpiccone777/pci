/**
 * Normalización y comparación del nodo *Identificar por voz* (`voice_identify`, contrato C52).
 * Todo determinístico, sin LLM: el texto viene del STT, que se equivoca en letras y escribe los
 * números a veces con puntos o espacios ("32.456.789", "32 456 789").
 */

/** Umbral de similitud por palabra (1 = idénticas). 0,75 tolera ~1 letra mal cada 4. */
export const NAME_TOKEN_THRESHOLD = 0.75;

/** Partículas de apellidos compuestos ("de la Fuente"): el STT a veces las come; no se exigen. */
const NAME_PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y']);

const stripAccents = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Documento o legajo dicho por la persona (o cargado en InvGate), listo para comparar. Se aplica
 * igual de los dos lados:
 * - 6 dígitos o más: solo los dígitos (un DNI dictado con puntos o espacios, aunque venga en una
 *   frase: "mi documento es 32.456.789");
 * - si no, las palabras que tienen algún dígito, pegadas, alfanuméricas en mayúsculas: un legajo
 *   corto dicho en una frase ("mi legajo es 4521" → `4521`) o con letras ("AB-12" → `AB12`);
 * - sin dígitos: todo el texto alfanumérico en mayúsculas.
 * `null` si no queda nada usable.
 */
export function normalizeDocument(spoken: string): string | null {
  const digits = spoken.replace(/\D/g, '');
  if (digits.length >= 6) return digits;
  const alnum = (text: string) => stripAccents(text).replace(/[^0-9a-z]/gi, '').toUpperCase();
  const withDigits = spoken.split(/\s+/).filter((w) => /\d/.test(w));
  const value = withDigits.length ? alnum(withDigits.join('')) : alnum(spoken);
  return value.length >= 2 ? value : null;
}

/** Palabras en minúscula, sin tildes ni signos. */
export function nameTokens(text: string): string[] {
  return stripAccents(text)
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

/** Similitud por distancia de Levenshtein, normalizada al largo mayor. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const max = Math.max(a.length, b.length);
  if (max === 0) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[b.length] / max;
}

/**
 * Clave fonética de una palabra (español rioplatense): dos grafías que suenan igual dan la misma
 * clave, porque el STT escribe lo que oye. "Christian" / "Cristian" / "Kristian" → `kristian`;
 * "Ximena" / "Gimena" / "Jimena" → `jimena`; "Guillermo" / "Guiyermo"; "Cecilia" / "Sesilia";
 * "Jhonatan" / "Jonathan"; "Vanesa" / "Banesa"; "Yohanna" / "Yohana". Se aplica igual de los dos
 * lados, y después se compara con Levenshtein como siempre.
 */
export function phoneticKey(token: string): string {
  return token
    .replace(/^x/, 'j') // Ximena, Xavier
    .replace(/ch(?=[^aeiou]|$)/g, 'c') // Christian, Chloe: la h no suena
    .replace(/ph/g, 'f')
    .replace(/ch/g, '§') // ch que suena: se aparta antes de borrar las h
    .replace(/h/g, '') // Hernán, Jhonatan, Matheo, Ruth
    .replace(/gu(?=[ei])/g, 'G') // Guillermo: g dura, no j
    .replace(/g(?=[ei])/g, 'j') // Gimena = Jimena
    .replace(/qu(?=[ei])/g, 'k')
    .replace(/c(?=[eiy])/g, 's') // Cecilia = Sesilia, Nancy = Nansi
    .replace(/c/g, 'k') // Cristian = Kristian
    .replace(/z/g, 's')
    .replace(/v/g, 'b')
    .replace(/ll/g, 'y')
    .replace(/y(?=[^aeiou]|$)/g, 'i') // Nancy, Fanny
    .replace(/(.)\1+/g, '$1') // Yohanna, Giovanna
    .replace(/G/g, 'g')
    .replace(/§/g, 'ch');
}

const bestMatch = (token: string, spoken: string[]) => Math.max(0, ...spoken.map((s) => similarity(token, s)));
const matched = (token: string, spoken: string[]) => bestMatch(token, spoken) >= NAME_TOKEN_THRESHOLD;

/**
 * ¿Qué tan bien coincide lo que dijo la persona con este nombre y apellido? Se compara por clave
 * fonética (`phoneticKey`). `null` si no coincide: cada palabra del apellido tiene que aparecer (salvo partículas como "de la"), y del
 * nombre alcanza con una, porque mucha gente dice solo uno de sus nombres.
 *
 * Si coincide, el puntaje suma qué parte del nombre completo se dijo y qué parte de lo dicho
 * explica este nombre: entre "Juan Pérez" y "Juan Carlos Pérez", decir "Juan Pérez" puntúa más
 * para el primero y "Juan Carlos Pérez" para el segundo.
 */
export function nameScore(spoken: string, firstName: string | null | undefined, lastName: string | null | undefined): number | null {
  const said = nameTokens(spoken).map(phoneticKey);
  const rawLast = nameTokens(lastName ?? '');
  const last = rawLast.map(phoneticKey);
  const first = nameTokens(firstName ?? '').map(phoneticKey);
  if (!said.length || (!last.length && !first.length)) return null;
  const required = rawLast.filter((t) => !NAME_PARTICLES.has(t)).map(phoneticKey);
  if (!(required.length ? required : last).every((t) => matched(t, said))) return null;
  if (first.length && !first.some((t) => matched(t, said))) return null;

  const own = [...first, ...last];
  const ownSaid = own.filter((t) => matched(t, said)).length / own.length;
  const saidOwn = said.filter((s) => matched(s, own)).length / said.length;
  return ownSaid + saidOwn;
}

/** ¿Lo que dijo la persona coincide, aproximadamente, con nombre y apellido? */
export function nameMatches(spoken: string, firstName: string | null | undefined, lastName: string | null | undefined): boolean {
  return nameScore(spoken, firstName, lastName) !== null;
}

/**
 * La única persona que mejor coincide con lo dicho, o `null` si ninguna coincide o si hay empate
 * en el mejor puntaje (dos "Ana Pérez" no identifican a nadie).
 */
export function pickByName<T>(
  spoken: string,
  candidates: T[],
  nameOf: (c: T) => { firstName: string | null | undefined; lastName: string | null | undefined },
): T | null {
  let best: T | null = null;
  let bestScore = -1;
  let tied = false;
  for (const c of candidates) {
    const { firstName, lastName } = nameOf(c);
    const score = nameScore(spoken, firstName, lastName);
    if (score === null) continue;
    if (score > bestScore + 1e-9) {
      best = c;
      bestScore = score;
      tied = false;
    } else if (Math.abs(score - bestScore) <= 1e-9) {
      tied = true;
    }
  }
  return tied ? null : best;
}
