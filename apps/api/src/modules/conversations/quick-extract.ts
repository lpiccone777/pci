/**
 * Atajo del extractor de `llm_query` para respuestas obvias, sin llamar al LLM.
 *
 * El extractor (MiniMax por la interfaz OpenAI, que razona) tardaba entre 2,6 y 10 s en decidir
 * `correcto` ante un "Sí, sí, puedo" (ensayo del 2026-12-09). Acá se resuelve solo lo que no
 * tiene vuelta, y todo lo demás sigue yendo al LLM:
 *
 * - Una respuesta corta (hasta `MAX_WORDS` palabras) que nombra uno solo de los `allowedValues`
 *   tal cual, sin negación ("correcto", "Norte").
 * - Variables cuyos `allowedValues` son un par sí/no (uno afirmativo y uno negativo, ej.
 *   `correcto`/`incorrecto`, `si`/`no`, `afirmativo`/`negativo`): una respuesta corta claramente
 *   afirmativa ("sí, ya pude", "listo, funcionó") o claramente negativa ("no", "no pude", "sigue
 *   igual"). Una mezcla ("sí, pero no anda") o algo largo, al LLM.
 *
 * Solo vale para la respuesta a lo que el nodo preguntó (`resuming`): en la pasada de entrada,
 * "no puedo entrar a la VPN" no es la respuesta a nada.
 */

const MAX_WORDS = 6;

const AFFIRMATIVE_VALUES = new Set(['si', 'correcto', 'afirmativo', 'resuelto', 'ok', 'conforme', 'funciona', 'yes', 'true']);
const NEGATIVE_VALUES = new Set(['no', 'incorrecto', 'negativo', 'no resuelto', 'disconforme', 'no funciona', 'false']);

/** Palabras que hacen afirmativa una respuesta corta. */
const AFFIRMATIVE_WORDS = new Set([
  'si', 'sip', 'dale', 'ok', 'okay', 'listo', 'perfecto', 'joya', 'genial', 'bien', 'correcto', 'exacto',
  'claro', 'pude', 'puedo', 'funciono', 'funciona', 'anda', 'anduvo', 'resuelto', 'resolvi', 'ya', 'afirmativo',
]);
/** Palabras que niegan o ponen en duda: con una, la respuesta no es afirmativa. */
const NEGATIVE_WORDS = new Set(['no', 'nada', 'tampoco', 'nunca', 'todavia', 'aun', 'sigue', 'pero', 'mal', 'error', 'ni', 'negativo', 'incorrecto']);
/** Cómo empieza una respuesta claramente negativa. */
const NEGATIVE_STARTS = new Set(['no', 'nada', 'tampoco', 'sigue', 'todavia', 'negativo', 'incorrecto']);

export function normalizeAnswer(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\[tecla [^\]]*\]/g, ' ')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** El valor que corresponde a `answer`, o `null` si hay que preguntarle al LLM. */
export function quickExtractValue(answer: string, allowedValues: string[] | undefined): string | null {
  if (!allowedValues?.length) return null;
  const text = normalizeAnswer(answer);
  const words = text ? text.split(' ') : [];
  if (!words.length || words.length > MAX_WORDS) return null;
  const hasNegative = words.some((w) => NEGATIVE_WORDS.has(w));

  // El valor dicho tal cual (palabra o frase entera), uno solo y sin negación.
  const named = allowedValues.filter((value) => {
    const v = normalizeAnswer(value);
    return v && ` ${text} `.includes(` ${v} `);
  });
  if (named.length === 1 && !(hasNegative && !NEGATIVE_VALUES.has(normalizeAnswer(named[0])))) return named[0];

  // Par sí/no.
  const affirmative = allowedValues.filter((v) => AFFIRMATIVE_VALUES.has(normalizeAnswer(v)));
  const negative = allowedValues.filter((v) => NEGATIVE_VALUES.has(normalizeAnswer(v)));
  if (affirmative.length !== 1 || negative.length !== 1) return null;
  const hasAffirmative = words.some((w) => AFFIRMATIVE_WORDS.has(w));
  if (hasNegative) {
    // "no pude", "sigue igual": negativa. "sí, pero no", mezcla: al LLM.
    return NEGATIVE_STARTS.has(words[0]) && !words.includes('si') ? negative[0] : null;
  }
  return hasAffirmative ? affirmative[0] : null;
}
