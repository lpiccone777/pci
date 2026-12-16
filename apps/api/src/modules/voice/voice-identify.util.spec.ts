import { nameMatches, normalizeDocument, phoneticKey, pickByName, similarity } from './voice-identify.util';

describe('voice-identify.util', () => {
  it('normaliza un DNI dictado con puntos o espacios a solo dígitos', () => {
    expect(normalizeDocument('Mi documento es 32.456.789')).toBe('32456789');
    expect(normalizeDocument('32 456 789')).toBe('32456789');
  });

  it('un legajo con letras queda alfanumérico en mayúsculas; sin nada usable, null', () => {
    expect(normalizeDocument('ab-12')).toBe('AB12');
    expect(normalizeDocument('no sé')).toBe('NOSE');
    expect(normalizeDocument('¿?')).toBeNull();
  });

  it('un legajo corto dicho en una frase se queda con las palabras que tienen dígitos', () => {
    expect(normalizeDocument('mi legajo es 4521')).toBe('4521');
    expect(normalizeDocument('legajo 45 21')).toBe('4521');
    expect(normalizeDocument('es el AB-12')).toBe('AB12');
  });

  it('similarity: idénticas 1, una letra de diferencia en 6 ≈ 0,83', () => {
    expect(similarity('perez', 'perez')).toBe(1);
    expect(similarity('gomezz', 'gomesz')).toBeCloseTo(5 / 6);
  });

  it('nombre y apellido aproximados: tolera tildes, mayúsculas y una letra mal', () => {
    expect(nameMatches('Ana María Pérez', 'Ana María', 'Pérez')).toBe(true);
    expect(nameMatches('ana peres', 'Ana María', 'Pérez')).toBe(true);
    expect(nameMatches('soy Ana Gonsalez', 'Ana', 'González')).toBe(true);
  });

  it('el apellido es obligatorio; del nombre alcanza con uno', () => {
    expect(nameMatches('Ana', 'Ana', 'Pérez')).toBe(false);
    expect(nameMatches('María Pérez', 'Ana María', 'Pérez')).toBe(true);
    expect(nameMatches('Juan Pérez', 'Ana María', 'Pérez')).toBe(false);
    expect(nameMatches('Ana Rodríguez', 'Ana', 'Pérez')).toBe(false);
  });

  it('sin texto o sin datos para comparar, no coincide', () => {
    expect(nameMatches('', 'Ana', 'Pérez')).toBe(false);
    expect(nameMatches('Ana Pérez', null, null)).toBe(false);
  });

  it('las partículas del apellido ("de la") no se exigen', () => {
    expect(nameMatches('Laura Fuente', 'Laura', 'de la Fuente')).toBe(true);
    expect(nameMatches('Laura de la Fuente', 'Laura', 'de la Fuente')).toBe(true);
  });

  it('clave fonética: grafías que suenan igual dan la misma clave', () => {
    const same = (...words: string[]) => expect(new Set(words.map((w) => phoneticKey(w.toLowerCase()))).size).toBe(1);
    same('Christian', 'Cristian', 'Kristian');
    same('Ximena', 'Gimena', 'Jimena');
    same('Guillermo', 'Guiyermo');
    same('Cecilia', 'Sesilia');
    same('Jhonatan', 'Jonathan', 'Jonatan');
    same('Vanesa', 'Banesa');
    same('Yohanna', 'Yohana');
    same('Nancy', 'Nanci');
    same('Quiroga', 'Kiroga');
    // La ch que suena y la g dura no se tocan.
    expect(phoneticKey('chavez')).toBe('chabes');
    expect(phoneticKey('gonzalez')).toBe('gonsales');
  });

  it('el nombre dicho como suena coincide con el cargado', () => {
    expect(nameMatches('Cristian Gómez', 'Christian', 'Gómez')).toBe(true);
    expect(nameMatches('Gimena Ruiz', 'Ximena', 'Ruiz')).toBe(true);
    expect(nameMatches('Jimena Sánchez', 'Ximena', 'Sanchez')).toBe(true);
    expect(nameMatches('Cristina Gómez', 'Christian', 'Gómez')).toBe(true); // mismo umbral de siempre: 1 letra cada 4
    expect(nameMatches('Marcela Gómez', 'Christian', 'Gómez')).toBe(false);
  });

  describe('pickByName', () => {
    const people = [
      { id: 'a', firstName: 'Juan', lastName: 'Pérez' },
      { id: 'b', firstName: 'Juan Carlos', lastName: 'Pérez' },
      { id: 'c', firstName: 'Ana', lastName: 'Gómez' },
    ];
    const pick = (spoken: string, list = people) => pickByName(spoken, list, (p) => p)?.id ?? null;

    it('un nombre contenido en otro no queda tapado: gana la mejor coincidencia', () => {
      expect(pick('Juan Pérez')).toBe('a');
      expect(pick('Juan Carlos Pérez')).toBe('b');
      expect(pick('Carlos Pérez')).toBe('b');
    });

    it('sin coincidencias o con empate, nadie', () => {
      expect(pick('Pedro Ruiz')).toBeNull();
      expect(pick('Ana Gómez', [...people, { id: 'd', firstName: 'Ana', lastName: 'Gómez' }])).toBeNull();
    });
  });
});
