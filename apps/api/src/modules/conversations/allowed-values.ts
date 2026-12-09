/**
 * Lleva lo que devolvió el extractor de `llm_query` a uno de los `allowedValues` del dato.
 *
 * Primero igualdad normalizada (sin tildes, mayúsculas ni puntuación). Si no hay, contención
 * por palabras enteras, en cualquier sentido ("alta" dentro de "alta prioridad" y al revés).
 * Por palabras y no por subcadena: con subcadena, "incorrecto (no se resolvió)" contenía
 * "correcto" y se guardaba lo contrario de lo que dijo el modelo (llamada del 2026-12-09).
 * Si calzan varios, gana el más largo cuando contiene a los demás ("no correcto" frente a
 * "correcto"); si son distintos de verdad ("correcto o incorrecto"), no se elige ninguno.
 */
export function matchAllowedValue(value: string, allowedValues: string[]): string | undefined {
  const normalized = normalizeValue(value);
  if (!normalized) return undefined;
  const exact = allowedValues.find((v) => normalizeValue(v) === normalized);
  if (exact) return exact;

  const words = normalized.split(' ');
  const candidates = allowedValues.filter((v) => {
    const allowed = normalizeValue(v);
    return !!allowed && (containsWords(words, allowed.split(' ')) || containsWords(allowed.split(' '), words));
  });
  if (candidates.length <= 1) return candidates[0];
  const longest = [...candidates].sort((a, b) => normalizeValue(b).length - normalizeValue(a).length)[0];
  const longestWords = normalizeValue(longest).split(' ');
  return candidates.every((c) => containsWords(longestWords, normalizeValue(c).split(' '))) ? longest : undefined;
}

export function normalizeValue(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** `needle` aparece en `haystack` como palabras seguidas. */
function containsWords(haystack: string[], needle: string[]): boolean {
  if (!needle.length || needle.length > haystack.length) return false;
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((w, j) => haystack[i + j] === w)) return true;
  }
  return false;
}
