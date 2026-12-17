import { normalizeExits, pickExit, resolveIdentifyHandle } from './voice-identify-exits';

describe('voice-identify-exits', () => {
  const ADMIN = 'rol-admin';
  const IT = 'rol-it';
  const all = () => true;

  it('sin lista (nodos de antes): las tres fijas en el orden de antes', () => {
    expect(normalizeExits(undefined)).toEqual([{ kind: 'pci_user' }, { kind: 'external' }, { kind: 'unknown' }]);
  });

  it('sanea: descarta lo inválido y los roles repetidos, y agrega al final las fijas que falten', () => {
    expect(
      normalizeExits([
        { kind: 'role', roleId: ADMIN, label: 'Admin' },
        { kind: 'role', roleId: ADMIN },
        { kind: 'role' },
        { kind: 'cualquiera' },
        { kind: 'unknown' },
      ]),
    ).toEqual([
      { kind: 'role', roleId: ADMIN, label: 'Admin' },
      { kind: 'unknown' },
      { kind: 'pci_user' },
      { kind: 'external' },
    ]);
  });

  it('gana la primera de arriba hacia abajo: el rol arriba de "usuarios de pci" se evalúa', () => {
    const exits = normalizeExits([{ kind: 'role', roleId: ADMIN }, { kind: 'pci_user' }, { kind: 'external' }, { kind: 'unknown' }]);
    expect(resolveIdentifyHandle(exits, { kind: 'pci_user', roleId: ADMIN }, all)).toBe(`role:${ADMIN}`);
    // Otro rol sin salida propia cae en "usuarios de pci".
    expect(resolveIdentifyHandle(exits, { kind: 'pci_user', roleId: IT }, all)).toBe('recognized');
  });

  it('"usuarios de pci" arriba de un rol: el rol no se evalúa nunca', () => {
    const exits = normalizeExits([{ kind: 'pci_user' }, { kind: 'role', roleId: ADMIN }, { kind: 'external' }, { kind: 'unknown' }]);
    expect(pickExit(exits, { kind: 'pci_user', roleId: ADMIN })).toEqual({ kind: 'pci_user' });
  });

  it('un rol no aplica a quien no es usuario de pci', () => {
    const exits = normalizeExits([{ kind: 'role', roleId: ADMIN }]);
    expect(resolveIdentifyHandle(exits, { kind: 'external' }, all)).toBe('external');
    expect(resolveIdentifyHandle(exits, { kind: 'unknown' }, all)).toBe('unrecognized');
  });

  it('compatibilidad: "no están en pci" sin arista propia sale por la de "desconocidos"', () => {
    const exits = normalizeExits(undefined);
    expect(resolveIdentifyHandle(exits, { kind: 'external' }, (h) => h !== 'external')).toBe('unrecognized');
    expect(resolveIdentifyHandle(exits, { kind: 'external' }, all)).toBe('external');
  });

  it('un rol ganador sin arista no busca otra salida: el handle es el del rol (el flujo termina ahí)', () => {
    const exits = normalizeExits([{ kind: 'role', roleId: ADMIN }]);
    expect(resolveIdentifyHandle(exits, { kind: 'pci_user', roleId: ADMIN }, () => false)).toBe(`role:${ADMIN}`);
  });
});
