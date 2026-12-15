import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { SecretsCipher } from '../../config/secrets.cipher';
import { IntegrationsConfigService } from '../integrations/integrations-config.service';
import {
  SETTINGS_CATALOG,
  SettingDefinition,
  findSettingDefinition,
  validateSettingValue,
  settingConditions,
} from './settings.catalog';

export interface ResolvedSetting {
  key: string;
  type: SettingDefinition['type'];
  group: SettingDefinition['group'];
  label: string;
  description: string;
  defaultValue: string;
  allowedValues?: string[];
  min?: number;
  max?: number;
  multiline?: boolean;
  lines?: SettingDefinition['lines'];
  secret?: boolean;
  provider?: string;
  placeholder?: string;
  envNames?: SettingDefinition['envNames'];
  reconnects?: boolean;
  restartsStt?: boolean;
  enabledBy?: string;
  visibleWhen?: SettingDefinition['visibleWhen'];
  options?: SettingDefinition['options'];
  requiredWhen?: SettingDefinition['requiredWhen'];
  /**
   * Valor efectivo. En claves `secret` esto es un enmascarado (`sk-•••••abcd`),
   * nunca el valor real: los secrets son de solo escritura.
   */
  value: string;
  /** Solo para secrets: si hay un valor cargado (en BD o env). */
  isSet?: boolean;
  /** De dónde salió el valor efectivo. */
  source: 'db' | 'env' | 'default';
  updatedAt: Date | null;
}

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly cipher: SecretsCipher,
    private readonly integrationsConfig: IntegrationsConfigService,
  ) {}

  async findAll(): Promise<ResolvedSetting[]> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: SETTINGS_CATALOG.map((d) => d.key) } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));

    return SETTINGS_CATALOG.map((def) => this.resolve(def, byKey.get(def.key)));
  }

  async findOne(key: string): Promise<ResolvedSetting> {
    const def = this.requireDefinition(key);
    const row = await this.prisma.setting.findUnique({ where: { key: def.key } });
    return this.resolve(def, row);
  }

  /**
   * `notify: false` guarda sin avisarle al voicebot/stt: lo usa la importación de los `.env`,
   * que avisa una sola vez al final (`IntegrationsConfigService.notifyChanged`).
   */
  async upsert(key: string, value: string, opts: { notify?: boolean } = {}): Promise<ResolvedSetting> {
    const def = this.requireDefinition(key);

    const error = validateSettingValue(def, value);
    if (error) throw new BadRequestException(error);
    await this.assertRequiredWhen(def, value);

    let stored = def.type === 'enum' ? value.toLowerCase() : value;

    if (def.secret) {
      if (!value) {
        throw new BadRequestException(
          `${def.key} está vacío. Para borrar el valor usá DELETE /settings/${def.key}`,
        );
      }
      if (!this.cipher.isConfigured) {
        throw new BadRequestException(
          'No se puede guardar un secret sin SETTINGS_ENCRYPTION_KEY configurada en el backend. ' +
            'Generá una con: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
        );
      }
      stored = this.cipher.encrypt(value);
    }

    const row = await this.prisma.setting.upsert({
      where: { key: def.key },
      update: { value: stored },
      create: { key: def.key, value: stored },
    });

    // Nunca loguear el valor de un secret.
    this.logger.log(
      def.secret
        ? `Secret actualizado: ${def.key} (cifrado)`
        : `Setting actualizado: ${def.key} = ${this.truncate(stored)}`,
    );
    if (opts.notify !== false) await this.integrationsConfig.onSettingChanged(def);

    return this.resolve(def, row);
  }

  async remove(key: string): Promise<ResolvedSetting> {
    const def = this.requireDefinition(key);

    const existing = await this.prisma.setting.findUnique({ where: { key: def.key } });
    if (!existing) {
      throw new NotFoundException(`${def.key} no tiene valor en BD (usa env var o default)`);
    }

    // Al borrar, la clave vuelve a env/default: ese es el valor que tiene que cumplir `requiredWhen`.
    await this.assertRequiredWhen(def, this.fallbackValue(def));

    await this.prisma.setting.delete({ where: { key: def.key } });
    this.logger.log(`Setting eliminado de BD: ${def.key} (vuelve a env/default)`);
    await this.integrationsConfig.onSettingChanged(def);

    return this.resolve(def, null);
  }

  /**
   * Estado de configuración de cada proveedor de LLM, para que el backoffice pueda
   * avisar "elegiste opencodego pero le falta el host" antes de que falle un mensaje real.
   */
  async providerStatus() {
    const all = await this.findAll();
    const active = all.find((s) => s.key === 'LLM_PROVIDER')?.value ?? 'openai';

    const required: Record<string, string[]> = {
      openai: ['OPENAI_API_KEY'],
      gemini: ['GEMINI_API_KEY'],
      claude: ['ANTHROPIC_API_KEY'],
      openrouter: ['OPENROUTER_API_KEY'],
      // opencode corre como servidor propio, normalmente local y sin auth:
      // lo indispensable es el host.
      opencodego: ['OPENCODEGO_API_URL'],
      minimax: ['MINIMAX_API_KEY'],
    };

    const byKey = new Map(all.map((s) => [s.key, s]));

    const providers = Object.entries(required).map(([name, keys]) => {
      const missing = keys.filter((k) => {
        const s = byKey.get(k);
        return !(s?.isSet ?? !!s?.value);
      });
      return { provider: name, active: name === active, ready: missing.length === 0, missing };
    });

    return {
      active,
      encryptionConfigured: this.cipher.isConfigured,
      providers,
    };
  }

  /**
   * `requiredWhen` [C66] en las dos direcciones: (1) `def` no puede quedar vacía si su clave
   * condicionante vale uno de los valores que la exigen; (2) si `def` es la condicionante de otra,
   * no puede pasar a uno de esos valores mientras la otra esté vacía. Mira valores efectivos
   * (BD → env → default), así una URL que viene del .env también cuenta.
   */
  private async assertRequiredWhen(def: SettingDefinition, value: string): Promise<void> {
    const effective = async (key: string) => (await this.findOne(key)).value?.trim() ?? '';
    const normalized = def.type === 'enum' ? value.toLowerCase() : value;

    if (normalized.trim() === '') {
      for (const cond of settingConditions(def.requiredWhen)) {
        const current = await effective(cond.key);
        if (cond.values.includes(current)) {
          throw new BadRequestException(`${def.key} no puede quedar vacía mientras ${cond.key} sea '${current}'`);
        }
      }
    }

    for (const dep of SETTINGS_CATALOG) {
      const needs = settingConditions(dep.requiredWhen).some(
        (cond) => cond.key === def.key && cond.values.includes(normalized),
      );
      if (!needs) continue;
      if ((await effective(dep.key)) === '') {
        throw new BadRequestException(
          `Para poner ${def.key} en '${normalized}' primero cargá y guardá ${dep.key}`,
        );
      }
    }
  }

  /** Valor que toma la clave sin fila en BD: env var o default del catálogo. */
  private fallbackValue(def: SettingDefinition): string {
    const envValue = this.config.get<string>(def.key);
    if (envValue !== undefined && envValue !== '') return envValue;
    return def.resolveDefault ? def.resolveDefault() : def.defaultValue;
  }

  private requireDefinition(key: string): SettingDefinition {
    const def = findSettingDefinition(key);
    if (!def) {
      throw new BadRequestException(
        `'${key}' no es una clave configurable. Claves válidas: ${SETTINGS_CATALOG.map((d) => d.key).join(', ')}`,
      );
    }
    return def;
  }

  private resolve(
    def: SettingDefinition,
    row: { value: string; updatedAt: Date } | null | undefined,
  ): ResolvedSetting {
    const envValue = this.config.get<string>(def.key);

    let raw = def.resolveDefault ? def.resolveDefault() : def.defaultValue;
    let source: ResolvedSetting['source'] = 'default';

    if (row) {
      raw = row.value;
      source = 'db';
    } else if (envValue !== undefined && envValue !== '') {
      raw = envValue;
      source = 'env';
    }

    const base = {
      key: def.key,
      type: def.type,
      group: def.group,
      label: def.label,
      description: def.description,
      defaultValue: def.defaultValue,
      allowedValues: def.allowedValues,
      options: def.options,
      min: def.min,
      max: def.max,
      multiline: def.multiline,
      lines: def.lines,
      secret: def.secret,
      provider: def.provider,
      placeholder: def.placeholder,
      fallbackText: def.fallbackText,
      envNames: def.envNames,
      reconnects: def.reconnects,
      restartsStt: def.restartsStt,
      enabledBy: def.enabledBy,
      visibleWhen: def.visibleWhen,
      requiredWhen: def.requiredWhen,
      source,
      updatedAt: row?.updatedAt ?? null,
    };

    if (!def.secret) {
      return { ...base, value: raw };
    }

    // Secrets: el valor real nunca sale del backend.
    let plain = '';
    if (raw) {
      try {
        plain = this.cipher.decrypt(raw);
      } catch {
        // Clave maestra ausente o rotada: reportamos que hay algo cargado
        // pero ilegible, en vez de tirar toda la pantalla abajo.
        return {
          ...base,
          value: '(no se pudo descifrar)',
          isSet: true,
          source,
        };
      }
    }

    return {
      ...base,
      value: this.cipher.mask(plain),
      isSet: !!plain,
    };
  }

  private truncate(value: string): string {
    return value.length > 80 ? `${value.slice(0, 77)}...` : value;
  }
}
