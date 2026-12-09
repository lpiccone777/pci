import { matchAllowedValue } from './allowed-values';

describe('matchAllowedValue', () => {
  const conformidad = ['correcto', 'incorrecto'];

  it('igualdad normalizada', () => {
    expect(matchAllowedValue('Incorrecto.', conformidad)).toBe('incorrecto');
    expect(matchAllowedValue('**correcto**', conformidad)).toBe('correcto');
  });

  it('"incorrecto" con algo más no se toma como "correcto"', () => {
    expect(matchAllowedValue('incorrecto (no se resolvió)', conformidad)).toBe('incorrecto');
    expect(matchAllowedValue('incorrecto, sigue sin encender', conformidad)).toBe('incorrecto');
  });

  it('contención por palabras en los dos sentidos', () => {
    expect(matchAllowedValue('Alta prioridad', ['Alta', 'Baja'])).toBe('Alta');
    expect(matchAllowedValue('Martinez', ['DM - Martinez', 'DM - Bazterrica'])).toBe('DM - Martinez');
  });

  it('ambiguo o sin coincidencia: ninguno', () => {
    expect(matchAllowedValue('correcto o incorrecto', conformidad)).toBeUndefined();
    expect(matchAllowedValue('Bazterrica', ['DM - Bazterrica', 'LM - Bazterrica'])).toBeUndefined();
    expect(matchAllowedValue('quizás', conformidad)).toBeUndefined();
  });

  it('el más largo gana cuando contiene al otro', () => {
    expect(matchAllowedValue('fue no correcto según el usuario', ['correcto', 'no correcto'])).toBe('no correcto');
  });
});
