/**
 * Fuente `broker` en modo fragmentos (C69): por voz se pide `mode: "retrieve"` y los
 * `sources[].text` pasan a ser la respuesta. Frontera mockeada: `BrokerService.request`.
 */
import { ContextSourceConnectorService, retrievedFragments } from './context-source-connector.service';

describe('ContextSourceConnectorService — broker en modo fragmentos (C69)', () => {
  const config = { queueName: 'rag.topTen.in', responseMode: 'rpc' };

  function connectorReplying(reply: Record<string, unknown>) {
    const request = jest.fn().mockResolvedValue(reply);
    const connector = new ContextSourceConnectorService({ request } as never) as any;
    return { connector, request };
  }

  it('con retrieve pide mode "retrieve" y responde con los fragmentos', async () => {
    const { connector, request } = connectorReplying({
      rag_id: 'x',
      answer: '',
      error: null,
      sources: [
        { filename: '1019-Portal.pdf', score: 0.58, text: ' Procedimiento: registrarse en el portal. ' },
        { filename: '1045-VPN.pdf', score: 0.54, text: 'Reiniciar el equipo y volver a intentar.' },
      ],
    });
    const res = await connector.query('broker', config, 'Necesito cambiar la contraseña de mi VPN', true);
    expect(request.mock.calls[0][1]).toMatchObject({ text: 'Necesito cambiar la contraseña de mi VPN', mode: 'retrieve' });
    expect(res.ok).toBe(true);
    expect(res.answer).toBe(
      '[1019-Portal.pdf]\nProcedimiento: registrarse en el portal.\n\n[1045-VPN.pdf]\nReiniciar el equipo y volver a intentar.',
    );
  });

  it('un consumidor que no entiende el modo: vale su answer', async () => {
    const { connector } = connectorReplying({ answer: 'Entrá al portal de autogestión.', sources: [{ filename: 'a.pdf', score: 0.5 }], error: null });
    const res = await connector.query('broker', config, 'VPN', true);
    expect(res).toMatchObject({ ok: true, answer: 'Entrá al portal de autogestión.' });
  });

  it('sin fragmentos ni answer: falla con un mensaje claro', async () => {
    const { connector } = connectorReplying({ answer: '', sources: [], error: null });
    const res = await connector.query('broker', config, 'VPN', true);
    expect(res.ok).toBe(false);
    expect(res.message).toBe('La fuente no encontró fragmentos para la consulta');
  });

  it('sin retrieve, el pedido y la respuesta son los de siempre', async () => {
    const { connector, request } = connectorReplying({ answer: 'Respuesta generada', sources: [{ filename: 'a.pdf', text: 'frag' }], error: null });
    const res = await connector.query('broker', config, 'VPN');
    expect(request.mock.calls[0][1]).not.toHaveProperty('mode');
    expect(res).toMatchObject({ ok: true, answer: 'Respuesta generada' });
  });

  it('retrievedFragments ignora lo que no tiene texto', () => {
    expect(retrievedFragments([{ filename: 'a.pdf' }, null, 'x', { text: '  ' }, { text: 'solo texto' }])).toBe('solo texto');
    expect(retrievedFragments(undefined)).toBe('');
  });
});
