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
  const cipher = {
    isConfigured: true,
    isEncrypted: () => false,
    encrypt: (v: string) => v,
    decrypt: (v: string) => v,
    mask: (v: string) => (v ? '••••••••' : ''),
  };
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

describe('SettingsService requiredWhen con varias condiciones (C75, key de ElevenLabs)', () => {
  it('rechaza pasar el stt a elevenlabs sin la key de ElevenLabs', async () => {
    const svc = makeService({});
    await expect(svc.upsert('STT_ENGINE', 'elevenlabs')).rejects.toThrow(/VOICEBOT_ELEVENLABS_API_KEY/);
  });

  it('acepta elevenlabs en el stt con la key del TTS ya cargada', async () => {
    const svc = makeService({ VOICEBOT_ELEVENLABS_API_KEY: 'xi-key' });
    await expect(svc.upsert('STT_ENGINE', 'elevenlabs')).resolves.toMatchObject({ value: 'elevenlabs' });
  });

  it('la key no puede vaciarse si la usa el stt aunque el TTS sea minimax, ni si la usa el TTS', async () => {
    const stt = makeService({ STT_ENGINE: 'elevenlabs', VOICEBOT_ELEVENLABS_API_KEY: 'xi-key' });
    await expect(stt.remove('VOICEBOT_ELEVENLABS_API_KEY')).rejects.toThrow(/STT_ENGINE/);
    const tts = makeService({ VOICEBOT_TTS_PROVIDER: 'elevenlabs', VOICEBOT_ELEVENLABS_API_KEY: 'xi-key' });
    await expect(tts.remove('VOICEBOT_ELEVENLABS_API_KEY')).rejects.toThrow(/VOICEBOT_TTS_PROVIDER/);
  });

  it('sin ElevenLabs en ningún lado, la key se puede vaciar', async () => {
    const svc = makeService({ VOICEBOT_ELEVENLABS_API_KEY: 'xi-key' });
    await expect(svc.remove('VOICEBOT_ELEVENLABS_API_KEY')).resolves.toBeDefined();
  });
});
