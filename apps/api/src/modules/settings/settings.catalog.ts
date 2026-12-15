/**
 * Catálogo de parámetros configurables desde el backoffice.
 *
 * Cada entrada declara tipo, valor por defecto y descripción. El catálogo es la
 * única fuente de verdad de qué claves son editables: `SettingsService` rechaza
 * cualquier key que no esté acá, para que nadie inyecte configuración arbitraria
 * en la tabla `Setting`.
 *
 * Los secrets marcados `secret: true` (API keys de LLM, WhatsApp/Twilio e InvGate) SÍ
 * pueden vivir acá — se guardan cifrados (`SecretsCipher`, AES-256-GCM) y son de solo
 * escritura, nunca en texto plano ni devueltos por la API. Decisión explícita del
 * usuario (LLM: 2026-08-03; InvGate: 2026-08-14, reemplaza la constraint original de
 * spec §5 de "solo env var" — administrar credenciales editando `.env` a mano era
 * engorroso). `.env` sigue funcionando como fallback de la cascada BD→env→default.
 */

import {
  VOICEBOT_SETTINGS,
  VOICEBOT_SETTING_GROUPS,
  type VoicebotSettingGroup,
} from './voicebot-settings.catalog';

export type SettingType = 'number' | 'string' | 'boolean' | 'enum';

/** Proveedores de LLM soportados por LlmProviderFactory. */
export const LLM_PROVIDERS = [
  'openai',
  'gemini',
  'claude',
  'openrouter',
  'opencodego',
  'minimax',
] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

/** Agrupación para la UI de /settings. */
export type SettingGroup =
  | 'Autenticación y 2FA'
  | 'Dispositivos'
  | 'LLM'
  | 'LLM: OpenAI'
  | 'LLM: Gemini'
  | 'LLM: Claude'
  | 'LLM: OpenRouter'
  | 'LLM: OpenCode Go'
  | 'LLM: MiniMax'
  | 'Mensajería: WhatsApp'
  | 'Mensajería: WhatsApp (Twilio)'
  | 'Mensajería: WhatsApp (Gupshup)'
  | 'Mensajería: SMS'
  | 'Mensajería: SMS (Twilio)'
  | 'Mensajería: SMS (Gupshup)'
  | 'Mensajería: Email'
  | VoicebotSettingGroup
  | 'Integración: InvGate'
  | 'Simulación'
  | 'Otros';

export interface SettingDefinition {
  key: string;
  type: SettingType;
  group: SettingGroup;
  /** Etiqueta legible para el backoffice. */
  label: string;
  /** Valor usado si no hay fila en `Setting` ni env var. */
  defaultValue: string;
  description: string;
  /** Solo para type 'enum'. */
  allowedValues?: string[];
  /**
   * Solo para type 'string': lista cerrada de valores con rótulo, para un dropdown. A diferencia
   * de `enum`, el valor se guarda tal cual (sin pasar a minúsculas): sirve para ids como
   * `es_AR-daniela-high` (C66). `suggests`: valores de otras claves que la UI carga en el borrador
   * al elegir esta opción (el admin los revisa y guarda).
   */
  options?: Array<{ value: string; label: string; suggests?: Record<string, string> }>;
  /** Solo para type 'number'. */
  min?: number;
  max?: number;
  /** Solo para type 'number': rechaza decimales. */
  integer?: boolean;
  /** Solo para type 'string': formato que tiene que cumplir el valor, y cómo explicarlo si no. */
  pattern?: { regex: RegExp; message: string };
  /** Render como textarea en la UI. */
  multiline?: boolean;
  /**
   * Solo para type 'string': lista de textos, uno por línea (avisos de espera, C65). Se valida
   * cuántas líneas y de qué largo; `label` permite `{label}` en las líneas. La UI ofrece
   * "Proponer variantes" (las propone el LLM de pci y el admin las revisa antes de guardar).
   */
  lines?: { max: number; maxLength: number; label?: boolean };
  /**
   * Valor sensible (API key). Se guarda cifrado en BD y la API **nunca** lo devuelve:
   * el GET expone solo un enmascarado y el flag `isSet`. Es de solo escritura.
   */
  secret?: boolean;
  /** Si la clave pertenece a un proveedor de LLM, cuál. Sirve para resaltar el activo. */
  provider?: LlmProviderName;
  /** Texto de ayuda extra para la UI (ej. formato esperado de una URL). */
  placeholder?: string;
  /**
   * Lo que usa el consumidor cuando la clave queda vacía, para mostrarlo en la UI. Es solo
   * informativo: no entra en la cascada BD → env → default (el default sigue siendo `defaultValue`).
   */
  fallbackText?: string;
  /**
   * Default calculado en runtime, para claves cuyo valor por defecto depende del
   * entorno. Si está, le gana a `defaultValue` al resolver el valor efectivo.
   */
  resolveDefault?: () => string;
  /**
   * Integración voicebot/stt (contrato de integración §3.4): nombre con el que cada consumidor
   * recibe esta clave en `GET /integrations/{voicebot,stt}/config`. La clave de pci lleva
   * prefijo `VOICEBOT_`/`STT_` para no chocar con las propias (`MINIMAX_API_KEY` del chat,
   * `RABBITMQ_URL` del broker de pci) ni heredar sus valores por la cascada BD→env; el
   * consumidor la sigue viendo con su nombre de siempre. Sin entrada para un consumidor = no
   * se le manda.
   */
  envNames?: Partial<Record<IntegrationConsumer, string>>;
  /** Cambiarla hace que el voicebot reabra la conexión afectada (puede cortar llamadas). */
  reconnects?: boolean;
  /** Cambiarla requiere reiniciar el stt (`restart.stt` en `config.changed`). */
  restartsStt?: boolean;
  /**
   * Clave `boolean` del catálogo que habilita a esta: con esa en `false`, el backoffice muestra
   * esta clave deshabilitada. Es solo de presentación: el backend la guarda igual.
   */
  enabledBy?: string;
  /**
   * Solo se muestra cuando otra clave vale uno de `values` (p. ej. los campos de Piper con
   * `VOICEBOT_TTS_PROVIDER=piper`, C66). La UI mira el borrador de esa clave, así los campos
   * aparecen apenas se elige la opción y se pueden cargar antes de guardarla. Es solo de
   * presentación: el backend guarda y sirve la clave igual. Una lista = basta que se cumpla una
   * (C75: la key de ElevenLabs se ve si el TTS **o** el stt usan elevenlabs).
   */
  visibleWhen?: SettingCondition | SettingCondition[];
  /**
   * No puede quedar vacía mientras otra clave valga uno de `values` (`VOICEBOT_PIPER_URL` con
   * `VOICEBOT_TTS_PROVIDER=piper`, C66). `SettingsService` lo valida en las dos direcciones:
   * al vaciar esta clave y al cambiar la otra a uno de esos valores. Una lista = obligatoria si
   * se cumple cualquiera (C75).
   */
  requiredWhen?: SettingCondition | SettingCondition[];
}

/** "La clave `key` vale uno de `values`" (`visibleWhen`/`requiredWhen`). */
export interface SettingCondition {
  key: string;
  values: string[];
}

/** Las condiciones de un `visibleWhen`/`requiredWhen` como lista (vacía si no hay). */
export function settingConditions(c: SettingCondition | SettingCondition[] | undefined): SettingCondition[] {
  return c === undefined ? [] : Array.isArray(c) ? c : [c];
}

/** Servicios externos que leen su configuración de pci (contrato de integración §3.1/§3.2). */
export type IntegrationConsumer = 'voicebot' | 'stt';

/**
 * ¿La clave forma parte de la configuración que pci le sirve al voicebot/stt? Son las que
 * suben la versión de configuración y publican `config.changed` al cambiar. Incluye las
 * claves internas que no viajan con su nombre pero de las que se deriva otra
 * (`STT_SINK_CONSOLE` → `STT_SINK`).
 */
export function isIntegrationConfigKey(def: SettingDefinition): boolean {
  return !!def.envNames || !!def.restartsStt;
}

/**
 * Default de `OTP_ENABLED` cuando no hay valor en BD ni en env: desactivado en
 * desarrollo. Preserva el bypass que antes estaba hardcodeado en `AuthService`.
 *
 * Lo usan tanto `AppConfigService.otpEnabled()` (comportamiento real del login)
 * como el catálogo (lo que muestra la pantalla /settings), para que no puedan
 * divergir.
 */
export function defaultOtpEnabled(): string {
  return String(process.env.NODE_ENV !== 'development');
}

/**
 * Default de `CONVERSATIONS_SIMULATE_ENABLED` cuando no hay valor en BD ni en env: habilitado
 * fuera de `NODE_ENV=production` (dev y test — Jest fija `NODE_ENV=test` si no hay uno explícito,
 * así que los e2e siguen viendo el endpoint habilitado sin tocar nada). `/conversations/simulate`
 * es una herramienta de desarrollo (scripts, e2e): en producción, sin fijar nada a mano, queda
 * cerrado — mismo criterio (y mismo mecanismo) que `defaultOtpEnabled`.
 */
export function defaultSimulateEnabled(): string {
  return String(process.env.NODE_ENV !== 'production');
}

export const SETTINGS_CATALOG: SettingDefinition[] = [
  // --- Autenticación y 2FA ---
  {
    key: 'OTP_ENABLED',
    type: 'boolean',
    group: 'Autenticación y 2FA',
    label: 'Exigir 2FA por OTP',
    defaultValue: 'true',
    resolveDefault: defaultOtpEnabled,
    description:
      'Si está desactivado, el login emite el JWT sin pedir código OTP. ' +
      'Mientras no se fije un valor explícito, en NODE_ENV=development queda desactivado.',
  },
  {
    key: 'OTP_TTL_SECONDS',
    type: 'number',
    group: 'Autenticación y 2FA',
    label: 'Validez del código OTP (segundos)',
    defaultValue: '300',
    description: 'Cuánto tiempo sigue siendo válido el código enviado por email.',
    min: 60,
    max: 3600,
  },
  {
    key: 'OTP_CODE_LENGTH',
    type: 'number',
    group: 'Autenticación y 2FA',
    label: 'Longitud del código OTP',
    defaultValue: '6',
    description: 'Cantidad de dígitos del código numérico generado.',
    min: 4,
    max: 8,
  },

  // --- Dispositivos ---
  {
    key: 'DEVICE_FINGERPRINT_TTL_DAYS',
    type: 'number',
    group: 'Dispositivos',
    label: 'Vigencia del fingerprint (días)',
    defaultValue: '90',
    description:
      'Días que un dispositivo queda reconocido antes de volver a pedir 2FA.',
    min: 1,
    max: 365,
  },

  // --- LLM ---
  {
    key: 'LLM_PROVIDER',
    type: 'enum',
    group: 'LLM',
    label: 'Proveedor activo',
    defaultValue: 'openai',
    description: 'Lo lee LlmProviderFactory en cada request, sin reiniciar el backend.',
    allowedValues: ['openai', 'gemini', 'claude', 'openrouter', 'opencodego', 'minimax'],
  },
  {
    key: 'LLM_TEMPERATURE',
    type: 'number',
    group: 'LLM',
    label: 'Temperature',
    defaultValue: '0.7',
    description: 'Temperature por defecto de las completions.',
    min: 0,
    max: 2,
  },
  {
    key: 'LLM_MAX_TOKENS',
    type: 'number',
    group: 'LLM',
    label: 'Máximo de tokens',
    defaultValue: '1024',
    description: 'Tope de tokens de respuesta por completion.',
    min: 1,
    max: 32000,
  },
  {
    key: 'LLM_SYSTEM_PROMPT',
    type: 'string',
    group: 'LLM',
    label: 'System prompt por defecto',
    defaultValue: '',
    description:
      'Prompt base para toda charla. Cada flujo puede sumarle un Skill (ver Fuentes de ' +
      'verdad → Skills) que se concatena a continuación, y el nodo `llm_query` puede a su vez ' +
      'reemplazarlo o agregarle su propio texto (ver systemPromptMode en el editor de flujos).',
    multiline: true,
  },

  // --- OpenAI ---
  {
    key: 'OPENAI_API_KEY',
    type: 'string',
    group: 'LLM: OpenAI',
    label: 'API key',
    defaultValue: '',
    secret: true,
    provider: 'openai',
    placeholder: 'sk-...',
    description: 'Se guarda cifrada. Una vez cargada no se puede volver a ver, solo reemplazar.',
  },
  {
    key: 'OPENAI_MODEL',
    type: 'string',
    group: 'LLM: OpenAI',
    label: 'Modelo',
    defaultValue: 'gpt-4o-mini',
    provider: 'openai',
    placeholder: 'gpt-4o-mini',
    description: 'Identificador del modelo de OpenAI.',
  },
  {
    key: 'OPENAI_BASE_URL',
    type: 'string',
    group: 'LLM: OpenAI',
    label: 'Base URL (opcional)',
    defaultValue: '',
    provider: 'openai',
    placeholder: 'https://api.openai.com/v1',
    description: 'Solo si usás un proxy o endpoint compatible. Vacío = API oficial.',
  },

  // --- Gemini ---
  {
    key: 'GEMINI_API_KEY',
    type: 'string',
    group: 'LLM: Gemini',
    label: 'API key',
    defaultValue: '',
    secret: true,
    provider: 'gemini',
    description: 'Se guarda cifrada. Una vez cargada no se puede volver a ver, solo reemplazar.',
  },
  {
    key: 'GEMINI_MODEL',
    type: 'string',
    group: 'LLM: Gemini',
    label: 'Modelo',
    defaultValue: 'gemini-1.5-flash',
    provider: 'gemini',
    placeholder: 'gemini-1.5-flash',
    description: 'Identificador del modelo de Google Gemini.',
  },

  // --- Claude ---
  {
    key: 'ANTHROPIC_API_KEY',
    type: 'string',
    group: 'LLM: Claude',
    label: 'API key',
    defaultValue: '',
    secret: true,
    provider: 'claude',
    placeholder: 'sk-ant-...',
    description: 'Se guarda cifrada. Una vez cargada no se puede volver a ver, solo reemplazar.',
  },
  {
    key: 'ANTHROPIC_MODEL',
    type: 'string',
    group: 'LLM: Claude',
    label: 'Modelo',
    defaultValue: 'claude-3-5-sonnet-20241022',
    provider: 'claude',
    description: 'Identificador del modelo de Anthropic.',
  },

  // --- OpenRouter ---
  {
    key: 'OPENROUTER_API_KEY',
    type: 'string',
    group: 'LLM: OpenRouter',
    label: 'API key',
    defaultValue: '',
    secret: true,
    provider: 'openrouter',
    placeholder: 'sk-or-...',
    description: 'Se guarda cifrada. Una vez cargada no se puede volver a ver, solo reemplazar.',
  },
  {
    key: 'OPENROUTER_MODEL',
    type: 'string',
    group: 'LLM: OpenRouter',
    label: 'Modelo',
    defaultValue: 'openai/gpt-4o-mini',
    provider: 'openrouter',
    placeholder: 'openai/gpt-4o-mini',
    description: 'Modelo en formato OpenRouter (proveedor/modelo).',
  },
  {
    key: 'OPENROUTER_BASE_URL',
    type: 'string',
    group: 'LLM: OpenRouter',
    label: 'Base URL',
    defaultValue: 'https://openrouter.ai/api/v1',
    provider: 'openrouter',
    description: 'Endpoint de OpenRouter. Rara vez hay que cambiarlo.',
  },

  // --- OpenCode Go ---
  {
    key: 'OPENCODEGO_API_URL',
    type: 'string',
    group: 'LLM: OpenCode Go',
    label: 'Host / Base URL',
    defaultValue: '',
    provider: 'opencodego',
    placeholder: 'http://192.168.0.50:8080/v1',
    description:
      'Host del servicio OpenCode Go, con esquema y puerto. Se le agrega /chat/completions.',
  },
  {
    key: 'OPENCODEGO_API_KEY',
    type: 'string',
    group: 'LLM: OpenCode Go',
    label: 'API key (opcional)',
    defaultValue: '',
    secret: true,
    provider: 'opencodego',
    description:
      'Solo si tu servidor de opencode exige autenticación. Un `opencode serve` local ' +
      'normalmente no la necesita. Se guarda cifrada.',
  },
  {
    key: 'OPENCODEGO_MODEL',
    type: 'string',
    group: 'LLM: OpenCode Go',
    label: 'Modelo',
    defaultValue: '',
    provider: 'opencodego',
    placeholder: 'opencode-go/kimi-k2.6',
    description:
      'Formato `providerID/modelID`: opencode direcciona los modelos por ese par. ' +
      'Usá el desplegable, que los lee del propio servidor.',
  },
  {
    key: 'OPENCODEGO_AGENT',
    type: 'string',
    group: 'LLM: OpenCode Go',
    label: 'Agent de opencode',
    defaultValue: 'plan',
    provider: 'opencodego',
    placeholder: 'plan',
    description:
      'Cada agent trae su propio prompt y su propio set de herramientas. El default de ' +
      'opencode es `build`, que EJECUTA herramientas sobre la máquina donde corre el ' +
      'servidor: peligroso para un bot que atiende usuarios finales. Por eso acá el ' +
      'default es `plan`, que no permite edición. Ver GET /agent en tu servidor.',
  },

  // --- MiniMax ---
  {
    key: 'MINIMAX_API_KEY',
    type: 'string',
    group: 'LLM: MiniMax',
    label: 'API key',
    defaultValue: '',
    secret: true,
    provider: 'minimax',
    description:
      'Se guarda cifrada. Misma key para el chat (OpenAI-compatible, /v1/chat/completions) y ' +
      'para T2A (texto a voz) cuando se implemente esa parte — MiniMax usa un único Bearer ' +
      'token para ambas APIs.',
  },
  {
    key: 'MINIMAX_MODEL',
    type: 'string',
    group: 'LLM: MiniMax',
    label: 'Modelo',
    defaultValue: 'MiniMax-M2.5',
    provider: 'minimax',
    placeholder: 'MiniMax-M2.5',
    description:
      'Identificador del modelo de chat de MiniMax (ej. MiniMax-M3, MiniMax-M2.5). No es el ' +
      'modelo de voz (T2A) — ese es un namespace de modelos distinto (speech-*).',
  },
  {
    key: 'MINIMAX_BASE_URL',
    type: 'string',
    group: 'LLM: MiniMax',
    label: 'Base URL (opcional)',
    defaultValue: '',
    provider: 'minimax',
    placeholder: 'https://api.minimax.io/v1',
    description: 'Vacío = endpoint global oficial. Cambiar solo para un proxy o la región de China.',
  },

  // --- Mensajería: WhatsApp ---
  {
    key: 'WHATSAPP_PROVIDER',
    type: 'enum',
    group: 'Mensajería: WhatsApp',
    label: 'Proveedor activo',
    defaultValue: 'meta',
    description:
      'Qué conector se suscribe a la cola de envío saliente: "meta" (Cloud API de Meta, ' +
      'grupo de abajo), "twilio" (grupo "Mensajería: WhatsApp (Twilio)") o "gupshup" (grupo ' +
      '"Mensajería: WhatsApp (Gupshup)"). Solo uno puede estar activo a la vez — se lee una ' +
      'sola vez al arrancar el backend, así que un cambio acá requiere reiniciarlo para tomar ' +
      'efecto (a diferencia de LLM_PROVIDER, que se relee en cada request).',
    allowedValues: ['meta', 'twilio', 'gupshup'],
  },
  {
    key: 'WHATSAPP_API_TOKEN',
    type: 'string',
    group: 'Mensajería: WhatsApp',
    label: 'Access Token',
    defaultValue: '',
    secret: true,
    placeholder: 'EAAO...',
    description:
      'Token de acceso de la API de WhatsApp Business (Meta for Developers > WhatsApp > ' +
      'API Setup). Se guarda cifrado.',
  },
  {
    key: 'WHATSAPP_PHONE_NUMBER_ID',
    type: 'string',
    group: 'Mensajería: WhatsApp',
    label: 'Phone Number ID',
    defaultValue: '',
    placeholder: '1162819126925337',
    description: 'ID numérico del número de WhatsApp Business emisor (no el número en sí).',
  },
  {
    key: 'WHATSAPP_API_VERSION',
    type: 'string',
    group: 'Mensajería: WhatsApp',
    label: 'Versión de la Graph API',
    defaultValue: 'v26.0',
    placeholder: 'v26.0',
    description:
      'Versión de la Graph API de Meta usada para el endpoint /messages. Actualizar cuando ' +
      'Meta deprecia versiones viejas.',
  },
  {
    key: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
    type: 'string',
    group: 'Mensajería: WhatsApp',
    label: 'Verify Token del webhook',
    defaultValue: '',
    secret: true,
    description:
      'Token propio (lo elegís vos, cualquier string) que Meta reenvía al verificar la ' +
      'suscripción del webhook (GET /webhooks/whatsapp). Tiene que coincidir con el que ' +
      'configures en Meta for Developers > WhatsApp > Configuration.',
  },
  // --- Mensajería: WhatsApp (Twilio) ---
  {
    key: 'TWILIO_ACCOUNT_SID',
    type: 'string',
    group: 'Mensajería: WhatsApp (Twilio)',
    label: 'Account SID',
    defaultValue: '',
    placeholder: 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    description: 'SID de la cuenta de Twilio (Console > Account Info). No es secreto, pero es solo escritura por consistencia con el resto de las credenciales.',
  },
  {
    key: 'TWILIO_AUTH_TOKEN',
    type: 'string',
    group: 'Mensajería: WhatsApp (Twilio)',
    label: 'Auth Token',
    defaultValue: '',
    secret: true,
    placeholder: '32 caracteres',
    description: 'Auth Token de la cuenta de Twilio (Console > Account Info). Se guarda cifrado.',
  },
  {
    key: 'TWILIO_WEBHOOK_PUBLIC_URL',
    type: 'string',
    group: 'Mensajería: WhatsApp (Twilio)',
    label: 'URL pública para verificar la firma de los webhooks',
    defaultValue: '',
    placeholder: 'https://miapp.com',
    description:
      'SOLO protocolo + host (ej. "https://miapp.com"), SIN el path del webhook y sin barra ' +
      'final — el path (/webhooks/twilio o /webhooks/twilio-sms) lo agrega la API sola, no lo ' +
      'incluyas acá aunque sea lo que está pegado en la consola de Twilio: si cargás la URL ' +
      'completa del webhook, el path queda duplicado y la firma nunca va a matchear, cortando ' +
      'TODOS los mensajes entrantes por Twilio con un simple "firma inválida" en el log. Se usa ' +
      'para validar `X-Twilio-Signature` en cada POST entrante. Sin configurar, la verificación ' +
      'queda desactivada y cualquiera que conozca la URL puede publicar mensajes falsos (deuda ' +
      'conocida).',
  },
  {
    key: 'TWILIO_WHATSAPP_FROM',
    type: 'string',
    group: 'Mensajería: WhatsApp (Twilio)',
    label: 'Número emisor de WhatsApp',
    defaultValue: '',
    placeholder: '+14155238886',
    description:
      'Número habilitado para WhatsApp en Twilio, en formato E.164 con "+" (el sandbox de ' +
      'pruebas usa +14155238886). El prefijo "whatsapp:" que exige la API de Twilio se agrega ' +
      'automáticamente, no incluirlo acá.',
  },
  // --- Mensajería: WhatsApp (Gupshup) ---
  // API de Gupshup (api.gupshup.io/wa/api/v1/msg), auth por header `apikey`. Solo WhatsApp:
  // el SMS de Gupshup va por otro endpoint y con otro header (ver "Mensajería: SMS (Gupshup)").
  // `GUPSHUP_API_KEY` sí lo comparten los dos — la API key es de la cuenta, no del canal.
  {
    key: 'GUPSHUP_API_KEY',
    type: 'string',
    group: 'Mensajería: WhatsApp (Gupshup)',
    label: 'API Key',
    defaultValue: '',
    secret: true,
    placeholder: '092707e8296649xxxx94c0fxxx818ad',
    description: 'API key de la app de WhatsApp en Gupshup (pestaña "Cuenta" del panel). Se guarda cifrada.',
  },
  {
    key: 'GUPSHUP_WHATSAPP_SOURCE',
    type: 'string',
    group: 'Mensajería: WhatsApp (Gupshup)',
    label: 'Número emisor (source)',
    defaultValue: '',
    placeholder: '15553788248',
    description:
      'Número de WhatsApp Business registrado en Gupshup ("ID del número de teléfono" en la ' +
      'pestaña "Cuenta"), sin "+" ni separadores.',
  },
  {
    key: 'GUPSHUP_APP_NAME',
    type: 'string',
    group: 'Mensajería: WhatsApp (Gupshup)',
    label: 'Nombre de la app (src.name)',
    defaultValue: '',
    placeholder: 'dasyBot',
    description: 'Nombre de la app registrada en Gupshup contra ese número (breadcrumb del panel, ej. "dasyBot").',
  },
  // --- Mensajería: SMS ---
  {
    key: 'SMS_PROVIDER',
    type: 'enum',
    group: 'Mensajería: SMS',
    label: 'Proveedor activo',
    defaultValue: 'twilio',
    description:
      'Qué conector se suscribe a la cola de envío saliente de SMS: "twilio" (grupo ' +
      '"Mensajería: SMS (Twilio)") o "gupshup" (grupo "Mensajería: SMS (Gupshup)"). ' +
      'Solo uno puede estar activo a la vez — se lee una sola vez al arrancar el backend, igual ' +
      'que WHATSAPP_PROVIDER.',
    allowedValues: ['twilio', 'gupshup'],
  },

  // --- Mensajería: SMS (Gupshup) ---
  // API de SMS de Gupshup (`api.gupshup.io/sms/v1/message/{appId}`), auth por header
  // `Authorization`. OJO: es un endpoint DISTINTO al de WhatsApp (`/wa/api/v1/msg`, header
  // `apikey`) — hasta 2026-08-31 este conector pegaba al de WhatsApp con `channel: 'sms'`, que
  // Gupshup acepta con 202 pero entrega como mensaje de WhatsApp, no como SMS (confirmado con
  // tráfico real). Reusa `GUPSHUP_API_KEY` porque la API key es de la cuenta, no del canal.
  {
    key: 'GUPSHUP_SMS_APP_ID',
    type: 'string',
    group: 'Mensajería: SMS (Gupshup)',
    label: 'App ID (UUID)',
    defaultValue: '',
    placeholder: 'd7233f89-bf13-27e4-70d1-a981b1427249',
    description:
      'ID de la app de Gupshup, en formato UUID — NO el nombre (GUPSHUP_APP_NAME, que usa ' +
      'WhatsApp): va en la URL del endpoint de SMS. Sale del panel de Gupshup.',
  },
  {
    key: 'GUPSHUP_SMS_SOURCE',
    type: 'string',
    group: 'Mensajería: SMS (Gupshup)',
    label: 'Sender ID (opcional)',
    defaultValue: '',
    placeholder: 'GSDSMS',
    description:
      'Identificador del emisor. Según la documentación de Gupshup solo aplica a India — en el ' +
      'resto de los países lo asigna Gupshup automáticamente, así que normalmente va vacío.',
  },

  // --- Mensajería: SMS (Twilio) ---
  // Reusa TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN del grupo de WhatsApp (Twilio) — es la misma
  // cuenta de Twilio, solo cambia el número emisor. SMS es 100% saliente (avisos, ver el nodo
  // `sms` del editor) — no hay tenant de entrada que configurar, no hay webhook de entrada.
  {
    key: 'TWILIO_SMS_FROM',
    type: 'string',
    group: 'Mensajería: SMS (Twilio)',
    label: 'Número emisor de SMS',
    defaultValue: '',
    placeholder: '+15551234567',
    description:
      'Número de Twilio habilitado para SMS, en formato E.164 con "+". A diferencia del ' +
      'número de WhatsApp, va SIN el prefijo "whatsapp:" (Twilio lo distingue por el canal, ' +
      'no por el número) — tiene que ser un número propio comprado en Twilio, el sandbox de ' +
      'WhatsApp no sirve para esto.',
  },
  // --- Mensajería: Email ---
  {
    key: 'EMAIL_SMTP_HOST',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Host SMTP',
    defaultValue: '',
    placeholder: 'smtp.sendgrid.net',
    description: 'Sin configurar, los emails (ej. códigos OTP) quedan solo logueados en consola.',
  },
  {
    key: 'EMAIL_SMTP_PORT',
    type: 'number',
    group: 'Mensajería: Email',
    label: 'Puerto SMTP',
    defaultValue: '587',
    min: 1,
    max: 65535,
    description: '587 (STARTTLS) o 465 (TLS implícito, requiere "Conexión segura" activada).',
  },
  {
    key: 'EMAIL_SMTP_SECURE',
    type: 'boolean',
    group: 'Mensajería: Email',
    label: 'Conexión segura (TLS implícito)',
    defaultValue: 'false',
    description: 'Activar solo si el puerto es 465. Con 587/STARTTLS dejar desactivado.',
  },
  {
    key: 'EMAIL_SMTP_USER',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Usuario SMTP',
    defaultValue: '',
    description: 'Suele ser el email de la cuenta o un API user (ej. "apikey" en SendGrid).',
  },
  {
    key: 'EMAIL_SMTP_PASS',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Contraseña / API key SMTP',
    defaultValue: '',
    secret: true,
    description: 'Se guarda cifrada.',
  },
  {
    key: 'EMAIL_FROM',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Remitente',
    defaultValue: '',
    placeholder: '"Plataforma Conversacional Inteligente Soporte" <soporte@tuempresa.com>',
    description: 'Se usa como remitente en los emails salientes (ej. el código OTP).',
  },
  {
    key: 'OTP_EMAIL_SUBJECT',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Asunto del email de verificación (login web)',
    defaultValue: 'Código de verificación - Plataforma Conversacional Inteligente Chatbot',
    description:
      'Asunto del email con el código OTP del login del backoffice (2FA al entrar desde un ' +
      'dispositivo nuevo). No es el mismo email que "validación de dispositivo" del chat de ' +
      'WhatsApp — ver DEVICE_VALIDATION_EMAIL_SUBJECT.',
  },
  {
    key: 'DEVICE_VALIDATION_EMAIL_SUBJECT',
    type: 'string',
    group: 'Mensajería: Email',
    label: 'Asunto del email de validación de dispositivo (nodo de flujo)',
    defaultValue: 'Código de validación de dispositivo - Plataforma Conversacional Inteligente',
    description:
      'Asunto del email con el código que manda el nodo de flujo de validación de dispositivo, ' +
      'cuando alguien escribe por WhatsApp desde un dispositivo nuevo. No es el mismo email que ' +
      'el login del backoffice — ver OTP_EMAIL_SUBJECT.',
  },

  // --- Integración: InvGate ---
  // Antes solo por env var (constraint original de spec §5) — movido a /settings a
  // pedido explícito del usuario (2026-08-14): editar `.env` a mano para administrar
  // el vínculo con InvGate era engorroso. Mismo patrón cifrado/solo-escritura que el
  // resto de las credenciales de proveedor.
  {
    key: 'INVGATE_API_URL',
    type: 'string',
    group: 'Integración: InvGate',
    label: 'URL base de la instancia',
    defaultValue: '',
    placeholder: 'https://tuempresa.sd.cloud.invgate.net',
    description: 'Sin el sufijo /api/v1 — se agrega solo. Es la URL de tu instancia de InvGate Service Desk.',
  },
  {
    key: 'INVGATE_API_USER',
    type: 'string',
    group: 'Integración: InvGate',
    label: 'Usuario técnico de API',
    defaultValue: '',
    placeholder: 'chatbot_test',
    description:
      'Usuario técnico dedicado para la API (AGENTS.md: nunca con credenciales del usuario final). ' +
      'No es secreto, pero es solo escritura por consistencia con el resto de las credenciales.',
  },
  {
    key: 'INVGATE_API_KEY',
    type: 'string',
    group: 'Integración: InvGate',
    label: 'Token de API',
    defaultValue: '',
    secret: true,
    placeholder: 'Token del usuario técnico, no su contraseña de portal',
    description:
      'Token de API del usuario técnico (Settings > Integraciones > API en InvGate, o pedírselo al ' +
      'admin). Ojo: no es la contraseña de login al portal, son cosas distintas — cargar la ' +
      'contraseña por error da 401. Se guarda cifrado.',
  },
  {
    key: 'INVGATE_DEFAULT_CATEGORY_ID',
    type: 'number',
    group: 'Integración: InvGate',
    label: 'Categoría por defecto',
    defaultValue: '',
    placeholder: '1653',
    description:
      'Id de categoría a usar cuando la charla no recolectó una (flowState.category, sin match, o ' +
      'sin setear) — obligatoria para InvGate, no hay un default universal. Correr ' +
      '`node scripts/invgate-check.mjs` para ver las categorías reales de esta instancia.',
  },
  {
    key: 'INVGATE_DEFAULT_PRIORITY_ID',
    type: 'number',
    group: 'Integración: InvGate',
    label: 'Prioridad por defecto',
    defaultValue: '',
    placeholder: '2',
    description: 'Id de prioridad por defecto (fallback de flowState.priority). Ej. 2 = Media, según el catálogo de esta instancia.',
  },
  {
    key: 'INVGATE_DEFAULT_TYPE_ID',
    type: 'number',
    group: 'Integración: InvGate',
    label: 'Tipo por defecto',
    defaultValue: '',
    placeholder: '1',
    description: 'Id de tipo de incidente por defecto (fallback de flowState.ticketType). Ej. 1 = Incidente, según el catálogo de esta instancia.',
  },
  {
    key: 'INVGATE_DEFAULT_SOURCE_ID',
    type: 'number',
    group: 'Integración: InvGate',
    label: 'Fuente por defecto (opcional)',
    defaultValue: '',
    placeholder: '8',
    description: 'Id de fuente del ticket — opcional, InvGate lo acepta sin definir. Ej. 8 = API.',
  },
  {
    key: 'INVGATE_CATEGORY_PARENT_ID',
    type: 'number',
    group: 'Integración: InvGate',
    label: 'Categoría padre para el selector de tickets',
    defaultValue: '',
    placeholder: '1601',
    description:
      'Id de la categoría cuyas SUBCATEGORÍAS aparecen como opciones al armar un ticket en el ' +
      'editor de flujos (nodo "Generar ticket"). Acota el selector a una rama puntual del árbol ' +
      'en vez de mostrar el catálogo entero de la organización (puede tener cientos de ' +
      'categorías que no aplican a tickets del chatbot). Ej.: 1601 = "Chatbot", bajo ' +
      '"DEPTO. SISTEMAS > Soporte".',
  },
  // --- Simulación ---
  {
    key: 'CONVERSATIONS_SIMULATE_ENABLED',
    type: 'boolean',
    group: 'Simulación',
    label: 'Habilitar POST /conversations/simulate',
    defaultValue: 'true',
    resolveDefault: defaultSimulateEnabled,
    description:
      'Endpoint de desarrollo para probar flujos sin un canal real (scripts, e2e) — exige login ' +
      '(JwtAuthGuard) pero cualquier usuario autenticado puede simular cualquier tenant/teléfono. ' +
      'Mientras no se fije un valor explícito, en NODE_ENV=production queda desactivado (404).',
  },

  // --- Otros ---
  // Vida de una charla. Son dos ventanas distintas y encadenadas, no lo mismo: primero la
  // charla activa se cierra sola por inactividad, y después queda un rato "retomable" antes
  // de que el próximo mensaje arranque una charla nueva.
  {
    key: 'CONVERSATION_INACTIVITY_MINUTES',
    type: 'number',
    group: 'Otros',
    label: 'Cierre por inactividad (minutos)',
    defaultValue: '60',
    min: 1,
    max: 10080,
    description:
      'Una charla activa sin mensajes por más de este tiempo se cierra sola. El chequeo corre ' +
      'cada 10 minutos, así que el cierre real cae entre el valor configurado y 10 minutos más. ' +
      'Cerrar NO borra nada: si la persona vuelve a escribir dentro de la ventana de retomado, ' +
      'sigue la misma charla pero con el flujo empezado de nuevo.',
  },
  {
    key: 'CONVERSATION_RESUME_WINDOW_HOURS',
    type: 'number',
    group: 'Otros',
    label: 'Ventana para retomar una charla cerrada (horas)',
    defaultValue: '12',
    min: 1,
    max: 720,
    description:
      'Después de cerrarse (por inactividad, por el nodo "Fin" o porque la persona canceló), ' +
      'la charla sigue siendo retomable por este tiempo: el próximo mensaje continúa la MISMA ' +
      'conversación, conservando el historial. Pasada la ventana, arranca una conversación nueva.',
  },

  // --- Mensajería: Voicebot --- (ver voicebot-settings.catalog.ts)
  ...VOICEBOT_SETTINGS,
];

/** Orden en que se muestran los grupos en la UI. */
export const SETTINGS_GROUP_ORDER: SettingGroup[] = [
  'Autenticación y 2FA',
  'Dispositivos',
  'LLM',
  'LLM: OpenAI',
  'LLM: Gemini',
  'LLM: Claude',
  'LLM: OpenRouter',
  'LLM: OpenCode Go',
  'LLM: MiniMax',
  'Mensajería: WhatsApp',
  'Mensajería: WhatsApp (Twilio)',
  'Mensajería: WhatsApp (Gupshup)',
  'Mensajería: SMS',
  'Mensajería: SMS (Twilio)',
  'Mensajería: SMS (Gupshup)',
  'Mensajería: Email',
  ...VOICEBOT_SETTING_GROUPS,
  'Integración: InvGate',
  'Simulación',
  'Otros',
];

const BY_KEY = new Map(SETTINGS_CATALOG.map((d) => [d.key, d]));

export function findSettingDefinition(key: string): SettingDefinition | undefined {
  return BY_KEY.get(key);
}

/**
 * Valida un valor contra su definición.
 * Devuelve null si es válido, o el mensaje de error si no lo es.
 */
export function validateSettingValue(
  def: SettingDefinition,
  value: string,
): string | null {
  switch (def.type) {
    case 'number': {
      const parsed = Number(value);
      if (value.trim() === '' || Number.isNaN(parsed)) {
        return `${def.key} debe ser numérico`;
      }
      if (def.integer && !Number.isInteger(parsed)) {
        return `${def.key} debe ser un número entero`;
      }
      if (def.min !== undefined && parsed < def.min) {
        return `${def.key} debe ser >= ${def.min}`;
      }
      if (def.max !== undefined && parsed > def.max) {
        return `${def.key} debe ser <= ${def.max}`;
      }
      return null;
    }
    case 'boolean': {
      return ['true', 'false'].includes(value.toLowerCase())
        ? null
        : `${def.key} debe ser 'true' o 'false'`;
    }
    case 'enum': {
      return def.allowedValues?.includes(value.toLowerCase())
        ? null
        : `${def.key} debe ser uno de: ${def.allowedValues?.join(', ')}`;
    }
    case 'string':
      if (def.options && !def.options.some((o) => o.value === value)) {
        return `${def.key} debe ser uno de: ${def.options.map((o) => o.value).join(', ')}`;
      }
      if (def.pattern && !def.pattern.regex.test(value)) return `${def.key}: ${def.pattern.message}`;
      if (def.lines) return validateLines(def.key, def.lines, value);
      return null;
    default:
      return null;
  }
}

/** Las líneas no vacías de una clave `lines`, recortadas (así las lee también el voicebot). */
export function settingLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function validateLines(key: string, rule: NonNullable<SettingDefinition['lines']>, value: string): string | null {
  const lines = settingLines(value);
  if (lines.length > rule.max) return `${key}: hasta ${rule.max} textos, uno por línea (hay ${lines.length})`;
  const long = lines.find((l) => l.length > rule.maxLength);
  if (long) return `${key}: cada texto puede tener hasta ${rule.maxLength} caracteres ("${long.slice(0, 40)}…")`;
  if (!rule.label && lines.some((l) => l.includes('{label}'))) return `${key}: {label} solo vale en los avisos de fuente`;
  return null;
}
