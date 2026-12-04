/**
 * Flujos de voz en la administración (H4a) — BE-VFLW-*
 *
 * Contrato de integración C52 y DA6: los flujos de voz (`Flow.channel = "voice"`) tienen su API
 * (`/voice-flows`) y su permiso (`voice_flows`), separados de los de texto (`/flows`, `flows`).
 * Toda la sección responde 404 con el voicebot apagado; el menú se arma con `GET /features`.
 */
import {
  createTestApp,
  TestApp,
  tokenFor,
  withAuth,
  http,
  createTenant,
  createRole,
  createUser,
  createFlow,
  uniqueSlug,
  uniqueEmail,
  setSetting,
  deleteSetting,
  startNode,
  messageNode,
  delayNode,
  subflowNode,
  edge,
} from './support';

describe('Flujos de voz: /voice-flows y permiso voice_flows (BE-VFLW-*)', () => {
  let t: TestApp;

  /** Una empresa nueva con un usuario cuyo rol tiene exactamente `permissions`. */
  async function scenario(permissions: string[]) {
    const tenant = await createTenant(t.prisma, { slug: uniqueSlug('vflw') });
    const role = await createRole(t.prisma, { tenantId: tenant.id, name: 'Rol voz', permissions });
    const user = await createUser(t.prisma, {
      email: uniqueEmail('vflw'),
      memberships: [{ tenantId: tenant.id, roleId: role.id }],
    });
    return { tenant, role, user, token: tokenFor(t, user) };
  }
  const voiceNodes = () => [startNode('start', { text: 'Hola.' }), messageNode('m', 'Te escucho.')];
  const body = (name: string, nodes: unknown[] = voiceNodes()) => ({ name, nodes, edges: [edge('start', 'm')] });

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await deleteSetting(t.prisma, 'VOICEBOT_ENABLED');
    await t.close();
  });
  beforeEach(() => setSetting(t.prisma, 'VOICEBOT_ENABLED', 'true'));

  it('BE-VFLW-07: al guardar avisa, sin bloquear, de nodos sin salida e opciones de menú sin destino [C64]', async () => {
    const { tenant, token } = await scenario(['voice_flows:create', 'voice_flows:update', 'voice_flows:read']);
    const nodes = [
      startNode('start', { text: 'Hola.' }),
      { id: 'menu', type: 'menu', data: { text: 'Elegí:', options: [{ value: '1', label: 'Consulta' }, { value: '2', label: 'Reclamo' }] }, position: { x: 0, y: 0 } },
      { id: 'q', type: 'input', data: { text: 'Decime:', variableName: 'q' }, position: { x: 0, y: 0 } },
      { id: 'fin', type: 'end', data: { text: 'Chau.' }, position: { x: 0, y: 0 } },
    ];
    const created = await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send({ name: 'con huecos', nodes, edges: [edge('start', 'menu'), { id: 'e2', source: 'menu', target: 'q', sourceHandle: '1' }] })
      .expect(201);
    expect(created.body.warnings.map((w: { nodeId: string }) => w.nodeId).sort()).toEqual(['menu', 'q']);
    expect(created.body.warnings.find((w: { nodeId: string }) => w.nodeId === 'menu').message).toContain('"Reclamo"');

    const fixed = await withAuth(http(t).patch(`/voice-flows/${created.body.id}`), token, tenant.id)
      .send({
        nodes,
        edges: [
          edge('start', 'menu'),
          { id: 'e2', source: 'menu', target: 'q', sourceHandle: '1' },
          { id: 'e3', source: 'menu', target: 'fin', sourceHandle: '2' },
          edge('q', 'fin'),
        ],
      })
      .expect(200);
    expect(fixed.body.warnings).toEqual([]);
  });

  it('BE-VFLW-01: con el voicebot apagado /voice-flows no existe (404) y /features lo dice; prendido, responde', async () => {
    const { tenant, token } = await scenario(['voice_flows:read']);
    await setSetting(t.prisma, 'VOICEBOT_ENABLED', 'false');
    await withAuth(http(t).get('/voice-flows'), token, tenant.id).expect(404);
    expect((await withAuth(http(t).get('/features'), token, tenant.id).expect(200)).body).toMatchObject({ voicebot: false });

    await setSetting(t.prisma, 'VOICEBOT_ENABLED', 'true');
    await withAuth(http(t).get('/voice-flows'), token, tenant.id).expect(200);
    expect((await withAuth(http(t).get('/features'), token, tenant.id).expect(200)).body).toMatchObject({ voicebot: true });
  });

  it('BE-VFLW-02: cada canal con su permiso: flows:* no abre /voice-flows y voice_flows:* no abre /flows [DA6]', async () => {
    const text = await scenario(['flows:read', 'flows:create']);
    await withAuth(http(t).get('/voice-flows'), text.token, text.tenant.id).expect(403);
    await withAuth(http(t).post('/voice-flows'), text.token, text.tenant.id).send(body('x')).expect(403);

    const voice = await scenario(['voice_flows:read', 'voice_flows:create']);
    await withAuth(http(t).get('/flows'), voice.token, voice.tenant.id).expect(403);
    const created = await withAuth(http(t).post('/voice-flows'), voice.token, voice.tenant.id).send(body('voz')).expect(201);
    expect(created.body.channel).toBe('voice');
  });

  it('BE-VFLW-03: aislamiento por canal: listados separados y un :id del otro canal da 404, aun para el SuperAdmin', async () => {
    const { tenant, token } = await scenario(['flows:read', 'flows:update', 'voice_flows:read', 'voice_flows:update']);
    const voice = await createFlow(t.prisma, { name: 'voz', channel: 'voice', nodes: voiceNodes(), assign: [{ tenantId: tenant.id }] });
    const text = await createFlow(t.prisma, { name: 'texto', nodes: voiceNodes(), assign: [{ tenantId: tenant.id }] });

    const voiceList = (await withAuth(http(t).get('/voice-flows'), token, tenant.id).expect(200)).body as { id: string }[];
    const textList = (await withAuth(http(t).get('/flows'), token, tenant.id).expect(200)).body as { id: string }[];
    expect(voiceList.map((f) => f.id)).toEqual([voice.id]);
    expect(textList.map((f) => f.id)).toEqual([text.id]);

    await withAuth(http(t).get(`/flows/${voice.id}`), token, tenant.id).expect(404);
    await withAuth(http(t).patch(`/voice-flows/${text.id}`), token, tenant.id).send({ name: 'x' }).expect(404);
    await withAuth(http(t).get(`/voice-flows/${voice.id}`), token, tenant.id).expect(200);
    // isDefault es el fallback global de texto: un flujo de voz no puede serlo.
    const admin = await t.prisma.user.findUniqueOrThrow({ where: { email: 'admin@pci.local' } });
    const system = await t.prisma.tenant.findUniqueOrThrow({ where: { slug: 'system' } });
    await withAuth(http(t).post(`/flows/${voice.id}/default`), tokenFor(t, admin), system.id).expect(404);
    await withAuth(http(t).get(`/flows/${voice.id}`), tokenFor(t, admin), system.id).expect(404);
  });

  it('BE-VFLW-04: cada canal admite solo sus nodos (por voz no hay delay; por texto no hay voice_identify) y subflujos del mismo canal', async () => {
    const { tenant, token } = await scenario(['flows:create', 'voice_flows:create', 'voice_flows:update']);
    const bad = await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send(body('con delay', [startNode('start'), delayNode('d', 1)]))
      .expect(400);
    expect(bad.body.message).toMatch(/delay/);

    const textFlow = await createFlow(t.prisma, { name: 'sub de texto', nodes: [startNode()], assign: [{ tenantId: tenant.id }] });
    await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send(body('salta a texto', [startNode('start'), subflowNode('s', { flowId: textFlow.id })]))
      .expect(400);

    const voiceFlow = await createFlow(t.prisma, { name: 'sub de voz', channel: 'voice', nodes: [startNode()], assign: [{ tenantId: tenant.id }] });
    await withAuth(http(t).post('/flows'), token, tenant.id)
      .send(body('salta a voz', [startNode('start'), subflowNode('s', { flowId: voiceFlow.id })]))
      .expect(400);
    await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send(body('salta a voz', [startNode('start'), subflowNode('s', { flowId: voiceFlow.id })]))
      .expect(201);
    // Y al revés: el nodo de identificación por voz no existe en un flujo de texto.
    await withAuth(http(t).post('/flows'), token, tenant.id)
      .send(body('texto con identificación', [startNode('start'), { id: 'i', type: 'voice_identify', data: {}, position: { x: 0, y: 0 } }]))
      .expect(400);
  });

  it('BE-VFLW-08: Transferir a interno: el interno es fijo (sin variables), se valida y se guarda normalizado', async () => {
    const { tenant, token } = await scenario(['voice_flows:create']);
    const transfer = (extension: string) => ({ id: 'tr', type: 'transfer_extension', data: { extension }, position: { x: 0, y: 0 } });

    for (const extension of ['{{interno}}', 'int. 305', '9+50']) {
      const bad = await withAuth(http(t).post('/voice-flows'), token, tenant.id)
        .send({ name: 'interno malo', nodes: [startNode('start'), transfer(extension)], edges: [edge('start', 'tr')] })
        .expect(400);
      expect(bad.body.message).toContain('no es un interno válido');
    }

    const ok = await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send({ name: 'interno ok', nodes: [startNode('start'), transfer(' 9-50 ')], edges: [edge('start', 'tr')] })
      .expect(201);
    expect(ok.body.nodes.find((n: { id: string }) => n.id === 'tr').data.extension).toBe('950');
    await withAuth(http(t).post('/voice-flows'), token, tenant.id)
      .send({ name: 'interno sip', nodes: [startNode('start'), transfer('sip:950@pbx.local')], edges: [edge('start', 'tr')] })
      .expect(201);
  });

  it('BE-VFLW-05: asignar empresas a un flujo de voz no guarda roles; el de inicio es uno por empresa', async () => {
    const { tenant, role, token } = await scenario(['voice_flows:create', 'voice_flows:update']);
    const first = (await withAuth(http(t).post('/voice-flows'), token, tenant.id).send(body('voz 1')).expect(201)).body;
    const second = (await withAuth(http(t).post('/voice-flows'), token, tenant.id).send(body('voz 2')).expect(201)).body;
    for (const id of [first.id, second.id]) {
      await withAuth(http(t).post(`/voice-flows/${id}/assign-tenants`), token, tenant.id)
        .send({ assignments: [{ tenantId: tenant.id, roleIds: [role.id] }], isStart: true })
        .expect(201);
    }
    const rows = await t.prisma.tenantFlow.findMany({ where: { tenantId: tenant.id }, include: { roles: true } });
    expect(rows.every((r) => r.roles.length === 0)).toBe(true);
    expect(rows.filter((r) => r.isStart).map((r) => r.flowId)).toEqual([second.id]);
  });

  it('BE-VFLW-06: las variantes heredan el canal; el origen tiene que ser del mismo canal', async () => {
    const { tenant, token } = await scenario(['voice_flows:read', 'voice_flows:create', 'flows:read']);
    const base = (await withAuth(http(t).post('/voice-flows'), token, tenant.id).send(body('voz base')).expect(201)).body;
    await t.prisma.tenantFlow.create({ data: { flowId: base.id, tenantId: tenant.id } });

    const variant = (
      await withAuth(http(t).post(`/voice-flows/${base.id}/variants`), token, tenant.id).send({ type: 'feriado' }).expect(201)
    ).body;
    expect(variant.channel).toBe('voice');

    const text = await createFlow(t.prisma, { name: 'texto origen', nodes: [startNode()], assign: [{ tenantId: tenant.id }] });
    await withAuth(http(t).post(`/voice-flows/${base.id}/variants`), token, tenant.id)
      .send({ type: 'guardia', sourceFlowId: text.id })
      .expect(404);
  });
});
