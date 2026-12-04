import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ValidateBy, ValidationOptions } from 'class-validator';

/**
 * Número al que el voicebot puede transferir (contrato §5.3, `transfer.extension` [C5]): un interno
 * de la central o una URI `sip:`/`tel:`. Se usa para `User.internalPhone` y para el interno fijo
 * del nodo *Transferir a interno*.
 *
 * - Un número se guarda compacto: sin espacios, puntos, guiones, barras ni paréntesis
 *   (`11 4567-8900` → `1145678900`). Admite dígitos, `*`, `#` y un `+` inicial.
 * - Una URI `sip:`/`tel:` se guarda tal cual (sin espacios), y el voicebot la usa sin tocarla.
 *
 * Devuelve `null` si el valor no sirve para transferir.
 */
export function normalizeExtension(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (/^(sip|tel):/i.test(value)) return /^(sip|tel):\S{1,120}$/i.test(value) ? value : null;
  const compact = value.replace(/[\s.\-()/]/g, '');
  return /^\+?[0-9*#]{1,32}$/.test(compact) ? compact : null;
}

export const EXTENSION_FORMAT_MESSAGE =
  'El interno solo admite números (con *, # o un + inicial; los espacios, puntos y guiones se quitan) o una dirección sip:/tel:';

/**
 * Campo de DTO con un interno: lo normaliza (`normalizeExtension`) y rechaza lo que no sirve
 * para transferir. La cadena vacía pasa tal cual: en los DTOs de usuario significa "sin interno".
 */
export function ExtensionNumber(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => (typeof value === 'string' && value.trim() ? (normalizeExtension(value) ?? value) : value)),
    ValidateBy(
      {
        name: 'isExtensionNumber',
        validator: {
          validate: (value: unknown) => value === '' || normalizeExtension(value) === value,
          defaultMessage: () => EXTENSION_FORMAT_MESSAGE,
        },
      },
      options,
    ),
  );
}
