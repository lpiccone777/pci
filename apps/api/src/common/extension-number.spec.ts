import { normalizeExtension } from './extension-number';

describe('normalizeExtension', () => {
  it('compacta un número: sin espacios, puntos, guiones, barras ni paréntesis', () => {
    expect(normalizeExtension(' 950 ')).toBe('950');
    expect(normalizeExtension('11 4567-8900')).toBe('1145678900');
    expect(normalizeExtension('(011) 4567.8900')).toBe('01145678900');
    expect(normalizeExtension('+54 11 4567 8900')).toBe('+541145678900');
    expect(normalizeExtension('*72#')).toBe('*72#');
  });

  it('deja tal cual una URI sip:/tel:', () => {
    expect(normalizeExtension('sip:950@pbx.local')).toBe('sip:950@pbx.local');
    expect(normalizeExtension('tel:950')).toBe('tel:950');
  });

  it('rechaza lo que no se puede marcar', () => {
    for (const bad of ['', '   ', 'int. 305', '{{interno}}', '9+50', 'sip:', 'sip:950 x', 'a'.repeat(5), '1'.repeat(33), null, 305]) {
      expect(normalizeExtension(bad)).toBeNull();
    }
  });
});
