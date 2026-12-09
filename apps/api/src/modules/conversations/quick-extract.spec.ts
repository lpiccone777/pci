import { quickExtractValue } from './quick-extract';

describe('quickExtractValue (respuestas obvias sin LLM)', () => {
  const conformidad = ['correcto', 'incorrecto'];

  it('par sí/no: respuestas cortas claramente afirmativas', () => {
    for (const answer of ['Sí, sí, puedo.', 'sí', 'Listo, funcionó', 'ya pude, gracias', 'Dale, perfecto', 'correcto'])
      expect([answer, quickExtractValue(answer, conformidad)]).toEqual([answer, 'correcto']);
  });

  it('par sí/no: respuestas cortas claramente negativas', () => {
    for (const answer of ['No.', 'no pude', 'No, no funciona', 'sigue igual', 'todavía no', 'incorrecto'])
      expect([answer, quickExtractValue(answer, conformidad)]).toEqual([answer, 'incorrecto']);
  });

  it('mezclas, dudas o respuestas largas van al LLM', () => {
    for (const answer of [
      'sí, pero no anda',
      'No, me parece que no me entendiste, quiero blanquear la VPN',
      'quiero blanquear la contraseña de mi VPN',
      'mmm',
      '',
      'no es correcto',
    ])
      expect([answer, quickExtractValue(answer, conformidad)]).toEqual([answer, answer === 'no es correcto' ? 'incorrecto' : null]);
  });

  it('valores que no son un par sí/no: solo si nombra uno tal cual y sin negación', () => {
    const sedes = ['Centro', 'Norte', 'Vicente López'];
    expect(quickExtractValue('en Norte', sedes)).toBe('Norte');
    expect(quickExtractValue('Vicente Lopez', sedes)).toBe('Vicente López');
    expect(quickExtractValue('no, Norte no', sedes)).toBeNull();
    expect(quickExtractValue('sí', sedes)).toBeNull();
    expect(quickExtractValue('Centro o Norte', sedes)).toBeNull();
  });

  it('un sí con otras palabras no es la conformidad: al LLM', () => {
    expect(quickExtractValue('si me refiero a Baste Rica', conformidad)).toBeNull();
    expect(quickExtractValue('sí, en Bazterrica', conformidad)).toBeNull();
  });

  it('por voz, solo si lo último que preguntó el bot fue si se resolvió, sin opciones', () => {
    const resolved = { question: 'Entrá al portal de autogestión. ¿Pudiste resolverlo?' };
    expect(quickExtractValue('sí, ya pude', conformidad, resolved)).toBe('correcto');
    expect(quickExtractValue('no, sigue igual', conformidad, { question: '¿Te funcionó?' })).toBe('incorrecto');
    expect(quickExtractValue('sí', conformidad, { question: '¿Te referís a DM Bazterrica o a LM Bazterrica?' })).toBeNull();
    expect(quickExtractValue('sí', conformidad, { question: '¿Estás conectado desde la red de la empresa?' })).toBeNull();
    expect(quickExtractValue('sí', conformidad, { question: 'Entrá al portal.' })).toBeNull();
    expect(quickExtractValue('sí', conformidad, { question: '' })).toBeNull();
  });

  it('sin allowedValues, nunca', () => {
    expect(quickExtractValue('sí', undefined)).toBeNull();
    expect(quickExtractValue('sí', [])).toBeNull();
  });

  it('la tecla marcada no cuenta como palabra', () => {
    expect(quickExtractValue('[tecla 1]', conformidad)).toBeNull();
  });
});
