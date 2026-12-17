/**
 * Salidas del nodo *Identificar por voz* (`voice_identify`, pedido del usuario 2026-12-17).
 *
 * El nodo tiene una lista ordenada de salidas (`data.exits`), como las opciones de un menú: roles
 * que se agregan a gusto y tres fijas que siempre están (se pueden mover, no quitar):
 * - `pci_user`: reconocido, con usuario de pci en la empresa (handle `recognized`, el de antes);
 * - `external`: está en InvGate y dijo bien su nombre, pero no es usuario de pci de la empresa;
 * - `unknown`: no se lo pudo identificar (handle `unrecognized`, el de antes).
 *
 * Gana la primera regla de arriba hacia abajo que aplica: un rol aplica a un usuario de pci con
 * ese rol en la empresa de la llamada; "usuarios de pci" aplica a cualquiera reconocido. Si
 * "usuarios de pci" está arriba de un rol, ese rol nunca se evalúa. La salida ganadora sin arista
 * conectada termina el flujo ahí (no se busca otra), salvo la compatibilidad de `external`: un
 * nodo de antes no tiene esa arista y su "no reconocido" juntaba los dos casos.
 */

export type IdentifyExitKind = 'role' | 'pci_user' | 'external' | 'unknown';

export interface IdentifyExit {
  kind: IdentifyExitKind;
  /** Solo `role`: el rol (de una empresa puntual) al que aplica. */
  roleId?: string;
  /** Solo `role`: nombre para mostrar ("Admin (Diagnostico Maipu)"), lo guarda el editor. */
  label?: string;
}

/** Cómo terminó la identificación. */
export type IdentifyOutcome = { kind: 'pci_user'; roleId: string | null } | { kind: 'external' } | { kind: 'unknown' };

/** Orden por defecto: el de las salidas de antes (reconocido, no reconocido). */
export const FIXED_EXITS: IdentifyExitKind[] = ['pci_user', 'external', 'unknown'];

/** Handle de la arista de cada salida. Los fijos conservan los de antes: las aristas no se migran. */
export function exitHandle(exit: IdentifyExit): string {
  switch (exit.kind) {
    case 'pci_user':
      return 'recognized';
    case 'unknown':
      return 'unrecognized';
    case 'external':
      return 'external';
    case 'role':
      return `role:${exit.roleId}`;
  }
}

/**
 * La lista del nodo, saneada: sin entradas inválidas ni roles repetidos, y con las tres fijas
 * siempre presentes (las que falten van al final, en el orden por defecto). Sin `data.exits`
 * (nodos de antes), el orden por defecto.
 */
export function normalizeExits(raw: unknown): IdentifyExit[] {
  const out: IdentifyExit[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const kind = item?.kind;
    if (kind === 'role') {
      const roleId = typeof item.roleId === 'string' ? item.roleId.trim() : '';
      if (!roleId || seen.has(`role:${roleId}`)) continue;
      seen.add(`role:${roleId}`);
      out.push({ kind, roleId, ...(typeof item.label === 'string' ? { label: item.label } : {}) });
    } else if (FIXED_EXITS.includes(kind) && !seen.has(kind)) {
      seen.add(kind);
      out.push({ kind });
    }
  }
  for (const kind of FIXED_EXITS) if (!seen.has(kind)) out.push({ kind });
  return out;
}

/** La primera salida de la lista que aplica a este resultado. Siempre hay una: las fijas están. */
export function pickExit(exits: IdentifyExit[], outcome: IdentifyOutcome): IdentifyExit {
  const match = exits.find((e) => {
    if (outcome.kind === 'pci_user') {
      return e.kind === 'pci_user' || (e.kind === 'role' && !!outcome.roleId && e.roleId === outcome.roleId);
    }
    return e.kind === outcome.kind;
  });
  return match ?? { kind: outcome.kind };
}

/**
 * Handle por el que sale el nodo. Compatibilidad: `external` sin arista propia sale por la de
 * "desconocidos" (`unrecognized`), como hacía el nodo antes de separar los dos casos.
 */
export function resolveIdentifyHandle(
  exits: IdentifyExit[],
  outcome: IdentifyOutcome,
  hasEdge: (handle: string) => boolean,
): string {
  const handle = exitHandle(pickExit(exits, outcome));
  if (handle === 'external' && !hasEdge('external')) return 'unrecognized';
  return handle;
}
