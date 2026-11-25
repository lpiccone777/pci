import { BadRequestException } from '@nestjs/common';
import { SettingsService } from './settings.service';

/**
 * `requiredWhen` [C66]: `VOICEBOT_PIPER_URL` es obligatoria con `VOICEBOT_TTS_PROVIDER=piper`, en
 * las dos direcciones (cambiar el proveedor y vaciar/borrar la URL). BD en memoria, sin Nest.
 */
function makeService(db: Record<string, string>, env: Record<string, string> = {}) {
  const prisma = {
    setting: {
      findUnique: jest.fn(async ({ where: { key } }) =>
        key in db ? { key, value: db[key], updatedAt: new Date() } : null,
      ),
      upsert: jest.fn(async ({ where: { key }, update: { value } }) => {
        db[key] = value;
        return { key, value, updatedAt: new Date() };
      }),
      delete: jest.fn(async ({ where: { key } }) => {
        delete db[key];
      }),
    },
  };
  const config = { get: (k: string) => env[k] };
  const cipher = { isConfigured: true, isEncrypted: () => false };
  const integrations = { onSettingChanged: jest.fn() };
  return new SettingsService(prisma as any, config as any, cipher as any, integrations as any);
}

describe('SettingsService requiredWhen (C66, Piper)', () => {
  it('rechaza pasar el TTS a piper sin URL de Piper', async () => {
    const svc = makeService({});
    await expect(svc.upsert('VOICEBOT_TTS_PROVIDER', 'piper')).rejects.toThrow(BadRequestException);
  });

  it('acepta piper con la URL guardada antes, o venida del .env', async () => {
    const db: Record<string, string> = {};
    const svc = makeService(db);
    await svc.upsert('VOICEBOT_PIPER_URL', 'http://127.0.0.1:5000');
    await expect(svc.upsert('VOICEBOT_TTS_PROVIDER', 'PIPER')).resolves.toMatchObject({ value: 'piper' });

    const fromEnv = makeService({}, { VOICEBOT_PIPER_URL: 'http://127.0.0.1:5000' });
    await expect(fromEnv.upsert('VOICEBOT_TTS_PROVIDER', 'piper')).resolves.toBeDefined();
  });

  it('rechaza vaciar o borrar la URL con piper activo', async () => {
    const svc = makeService({ VOICEBOT_TTS_PROVIDER: 'piper', VOICEBOT_PIPER_URL: 'http://127.0.0.1:5000' });
    await expect(svc.upsert('VOICEBOT_PIPER_URL', '  ')).rejects.toThrow(/no puede quedar vacía/);
    await expect(svc.remove('VOICEBOT_PIPER_URL')).rejects.toThrow(/no puede quedar vacía/);
  });

  it('con minimax la URL se puede vaciar y el proveedor cambiar sin restricciones', async () => {
    const svc = makeService({ VOICEBOT_PIPER_URL: 'http://127.0.0.1:5000' });
    await expect(svc.upsert('VOICEBOT_PIPER_URL', '')).resolves.toBeDefined();
    await expect(svc.upsert('VOICEBOT_TTS_PROVIDER', 'minimax')).resolves.toBeDefined();
  });

  it('valida formato y rangos de las claves de Piper', async () => {
    const svc = makeService({});
    await expect(svc.upsert('VOICEBOT_PIPER_URL', '127.0.0.1:5000')).rejects.toThrow(/http/);
    await expect(svc.upsert('VOICEBOT_PIPER_LENGTH_SCALE', '2.5')).rejects.toThrow(/<= 2/);
    await expect(svc.upsert('VOICEBOT_PIPER_NOISE_SCALE', '')).rejects.toThrow(/numérico/);
    await expect(svc.upsert('VOICEBOT_PIPER_NOISE_W_SCALE', '1.5')).resolves.toBeDefined();
  });

  it('la voz de Piper sale de la lista y se guarda con sus mayúsculas', async () => {
    const svc = makeService({});
    await expect(svc.upsert('VOICEBOT_PIPER_VOICE', 'es_MX-ald-medium')).resolves.toMatchObject({
      value: 'es_MX-ald-medium',
    });
    await expect(svc.upsert('VOICEBOT_PIPER_VOICE', 'es_mx-ald-medium')).rejects.toThrow(/uno de/);
  });
});
