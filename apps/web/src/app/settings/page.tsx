'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { VoicebotExtensions } from './voicebot-extensions';
import { VoicebotCommands } from './voicebot-commands';

/** "La clave `key` vale uno de `values`" (`visibleWhen`). */
interface VisibleCondition {
  key: string;
  values: string[];
}

interface Setting {
  key: string;
  type: 'number' | 'string' | 'boolean' | 'enum';
  group: string;
  label: string;
  description: string;
  defaultValue: string;
  allowedValues?: string[];
  /** Dropdown de valores con rótulo, guardados tal cual (C66: voces de Piper). */
  options?: Array<{ value: string; label: string; suggests?: Record<string, string> }>;
  min?: number;
  max?: number;
  multiline?: boolean;
  /** Lista de textos, uno por línea (avisos de espera, C65): habilita "Proponer variantes". */
  lines?: { max: number; maxLength: number; label?: boolean };
  secret?: boolean;
  provider?: string;
  placeholder?: string;
  /** Lo que usa el consumidor si la clave queda vacía (solo para mostrar). */
  fallbackText?: string;
  /** Integración voicebot/stt: nombre con el que cada servicio recibe la clave. */
  envNames?: { voicebot?: string; stt?: string };
  /** Cambiarla hace que el voicebot reconecte (puede cortar llamadas). */
  reconnects?: boolean;
  /** Cambiarla requiere reiniciar el STT. */
  restartsStt?: boolean;
  /** Clave boolean que habilita esta: con esa en false, la clave se muestra deshabilitada. */
  enabledBy?: string;
  /**
   * Solo se muestra si otra clave vale uno de estos valores (C66: campos de Piper o de MiniMax).
   * Una lista = alcanza con que se cumpla una (C75: key de ElevenLabs con el TTS o el stt).
   */
  visibleWhen?: VisibleCondition | VisibleCondition[];
  value: string;
  isSet?: boolean;
  source: 'db' | 'env' | 'default';
  updatedAt: string | null;
}

interface ProviderStatus {
  active: string;
  encryptionConfigured: boolean;
  providers: Array<{
    provider: string;
    active: boolean;
    ready: boolean;
    missing: string[];
  }>;
}

interface ModelList {
  models: string[];
  source: 'api' | 'fallback';
  message?: string;
  loading?: boolean;
}

/** Resultado de POST /settings/invgate/categories/refresh. */
interface InvgateCategoryRefresh {
  configured: boolean;
  /** El GUARDADO en BD, no el que pueda haber tipeado sin guardar en el input. */
  parentId: number | null;
  categories: Array<{ id: number; name: string }>;
}

/**
 * La tarjeta de la categoría padre es la única con botón de recarga: el backend cachea las
 * subcategorías en memoria sin TTL, así que una categoría nueva en InvGate no aparecía en el
 * selector del nodo "Generar ticket" hasta reiniciar la API.
 */
const INVGATE_CATEGORY_PARENT_KEY = 'INVGATE_CATEGORY_PARENT_ID';

/**
 * Modelo del LLM de voz [C53]: su proveedor no es fijo, es el que esté GUARDADO en
 * `VOICEBOT_LLM_PROVIDER` (los nombres coinciden con los de `/settings/providers/:p/models`).
 */
const VOICE_LLM_MODEL_KEY = 'VOICEBOT_LLM_MODEL';
const VOICE_LLM_PROVIDER_KEY = 'VOICEBOT_LLM_PROVIDER';

/** Proveedor cuya lista de modelos alimenta el dropdown de `s` (o `undefined` si no es una clave de modelo). */
function modelProviderOf(s: Setting, settings: Setting[]): string | undefined {
  if (s.key === VOICE_LLM_MODEL_KEY) return settings.find((x) => x.key === VOICE_LLM_PROVIDER_KEY)?.value || undefined;
  return s.provider && s.key.endsWith('_MODEL') ? s.provider : undefined;
}

/** Las claves de modelo son las únicas que se renderizan como dropdown. */
function isModelKey(s: Setting, settings: Setting[]): boolean {
  return !!modelProviderOf(s, settings);
}

const CUSTOM_OPTION = '__custom__';

const SOURCE_BADGE: Record<Setting['source'], { text: string; className: string }> = {
  db: { text: 'guardado en BD', className: 'bg-blue-100 text-blue-700' },
  env: { text: 'desde .env', className: 'bg-amber-100 text-amber-700' },
  default: { text: 'valor por defecto', className: 'bg-gray-100 text-gray-600' },
};

/**
 * Agrupa las ~17 pestañas planas del catálogo (`Setting.group`) en pestañas
 * por tema con sub-pestañas — sin tocar el catálogo del backend ni el
 * contenido de cada grupo. Un nodo hoja tiene `group` (el string real que
 * devuelve el API); un nodo rama tiene `children` y agrupa hojas u otras ramas.
 */
interface HierarchyNode {
  key: string;
  label: string;
  group?: string;
  children?: HierarchyNode[];
  /** Solo hojas: aviso visible arriba del panel del grupo. */
  notice?: string;
}

/**
 * Hoja de los internos del voicebot. No es un grupo del catálogo (los internos son una entidad
 * propia, `/voicebot/extensions`): se agrega a mano junto al voicebot y se habilita con
 * `VOICEBOT_ENABLED`, como el resto de sus hojas.
 */
const VOICEBOT_EXTENSIONS_GROUP = 'Mensajería: Voicebot (Internos)';
const VOICEBOT_GENERAL_GROUP = 'Mensajería: Voicebot';

/** Contrato de integración 1.1 §6.0: estos grupos los usan las salientes reales desde n8n. */
const OUTBOUND_IN_USE_NOTICE =
  'En uso por las llamadas salientes (Anura / n8n): un cambio acá afecta llamadas reales';

const GROUP_HIERARCHY: HierarchyNode[] = [
  {
    key: 'seguridad',
    label: 'Seguridad',
    children: [
      { key: 'auth2fa', label: 'Autenticación y 2FA', group: 'Autenticación y 2FA' },
      { key: 'dispositivos', label: 'Dispositivos', group: 'Dispositivos' },
    ],
  },
  {
    key: 'llm',
    label: 'LLM',
    children: [
      { key: 'general', label: 'General', group: 'LLM' },
      { key: 'openai', label: 'OpenAI', group: 'LLM: OpenAI' },
      { key: 'gemini', label: 'Gemini', group: 'LLM: Gemini' },
      { key: 'claude', label: 'Claude', group: 'LLM: Claude' },
      { key: 'openrouter', label: 'OpenRouter', group: 'LLM: OpenRouter' },
      { key: 'opencode', label: 'OpenCode Go', group: 'LLM: OpenCode Go' },
      { key: 'minimax', label: 'MiniMax', group: 'LLM: MiniMax' },
    ],
  },
  {
    key: 'mensajeria',
    label: 'Mensajería',
    children: [
      {
        key: 'whatsapp',
        label: 'WhatsApp',
        children: [
          { key: 'general', label: 'General', group: 'Mensajería: WhatsApp' },
          { key: 'twilio', label: 'Twilio', group: 'Mensajería: WhatsApp (Twilio)' },
          { key: 'gupshup', label: 'Gupshup', group: 'Mensajería: WhatsApp (Gupshup)' },
        ],
      },
      {
        key: 'sms',
        label: 'SMS',
        children: [
          { key: 'general', label: 'General', group: 'Mensajería: SMS' },
          { key: 'twilio', label: 'Twilio', group: 'Mensajería: SMS (Twilio)' },
          { key: 'gupshup', label: 'Gupshup', group: 'Mensajería: SMS (Gupshup)' },
        ],
      },
      { key: 'email', label: 'Email', group: 'Mensajería: Email' },
      {
        key: 'voicebot',
        label: 'Voicebot',
        children: [
          { key: 'general', label: 'General', group: 'Mensajería: Voicebot' },
          { key: 'livekit', label: 'LiveKit', group: 'Mensajería: Voicebot (LiveKit)' },
          { key: 'rabbitmq', label: 'RabbitMQ', group: 'Mensajería: Voicebot (RabbitMQ)' },
          { key: 'entrada-stt', label: 'Entrada STT', group: 'Mensajería: Voicebot (Entrada STT)' },
          { key: 'stt', label: 'STT', group: 'Mensajería: Voicebot (STT)' },
          { key: 'tts', label: 'TTS', group: 'Mensajería: Voicebot (TTS)' },
          { key: 'llm', label: 'LLM de voz', group: 'Mensajería: Voicebot (LLM de voz)' },
          { key: 'conversacion', label: 'Conversación', group: 'Mensajería: Voicebot (Conversación)' },
          { key: 'capacidad', label: 'Capacidad', group: 'Mensajería: Voicebot (Capacidad)' },
          { key: 'pci-no-disponible', label: 'pci no disponible', group: 'Mensajería: Voicebot (pci no disponible)' },
          { key: 'sip-entrante', label: 'SIP entrante', group: 'Mensajería: Voicebot (SIP entrante)' },
          {
            key: 'sip-saliente',
            label: 'SIP saliente',
            group: 'Mensajería: Voicebot (SIP saliente)',
            notice: OUTBOUND_IN_USE_NOTICE,
          },
          {
            key: 'llamadas-salientes',
            label: 'Llamadas salientes',
            group: 'Mensajería: Voicebot (Llamadas salientes)',
            notice: OUTBOUND_IN_USE_NOTICE,
          },
          { key: 'internos', label: 'Internos', group: VOICEBOT_EXTENSIONS_GROUP },
          { key: 'monitoreo', label: 'Monitoreo', group: 'Mensajería: Voicebot (Monitoreo)' },
        ],
      },
    ],
  },
  {
    key: 'integraciones',
    label: 'Integraciones',
    children: [{ key: 'invgate', label: 'InvGate', group: 'Integración: InvGate' }],
  },
];

function firstLeafGroup(node: HierarchyNode): string | undefined {
  if (node.group) return node.group;
  for (const child of node.children ?? []) {
    const found = firstLeafGroup(child);
    if (found) return found;
  }
  return undefined;
}

function collectLeafGroups(node: HierarchyNode): string[] {
  if (node.group) return [node.group];
  return (node.children ?? []).flatMap(collectLeafGroups);
}

/** Deja solo los grupos que trae el catálogo: si el backend agrega o saca un
 *  grupo, la pestaña aparece o desaparece sola en vez de romper el render. */
function filterHierarchy(nodes: HierarchyNode[], availableGroups: string[]): HierarchyNode[] {
  const out: HierarchyNode[] = [];
  for (const node of nodes) {
    if (node.group) {
      if (availableGroups.includes(node.group)) out.push(node);
    } else if (node.children) {
      const children = filterHierarchy(node.children, availableGroups);
      if (children.length) out.push({ ...node, children });
    }
  }
  return out;
}

function findLeafPath(nodes: HierarchyNode[], targetGroup: string, path: string[] = []): string[] | null {
  for (const node of nodes) {
    if (node.group === targetGroup) return [...path, node.key];
    if (node.children) {
      const found = findLeafPath(node.children, targetGroup, [...path, node.key]);
      if (found) return found;
    }
  }
  return null;
}

function findLeafNode(nodes: HierarchyNode[], targetGroup: string): HierarchyNode | null {
  for (const node of nodes) {
    if (node.group === targetGroup) return node;
    if (node.children) {
      const found = findLeafNode(node.children, targetGroup);
      if (found) return found;
    }
  }
  return null;
}

export default function SettingsPage() {
  const { hasPermission } = useAuth();
  const [settings, setSettings] = useState<Setting[]>([]);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [models, setModels] = useState<Record<string, ModelList>>({});
  const [customModel, setCustomModel] = useState<Record<string, boolean>>({});
  // "Proponer variantes" [C65]: qué clave está pidiendo y cuáles tienen propuestas sin guardar.
  const [proposingKey, setProposingKey] = useState<string | null>(null);
  const [proposed, setProposed] = useState<Record<string, boolean>>({});
  const [catRefresh, setCatRefresh] = useState<{
    loading: boolean;
    result?: InvgateCategoryRefresh;
    error?: string;
  }>({ loading: false });
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const topTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const midTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const leafTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const canUpdate = hasPermission('settings', 'update');
  const canDelete = hasPermission('settings', 'delete');

  async function load() {
    try {
      const [data, st]: [Setting[], ProviderStatus] = await Promise.all([
        apiFetch('/settings'),
        apiFetch('/settings/providers/status'),
      ]);
      setSettings(data);
      setStatus(st);
      // Los secrets arrancan vacíos: el backend solo devuelve un enmascarado,
      // así que el input es de escritura y "vacío" significa "no lo cambies".
      setDrafts(Object.fromEntries(data.map((s) => [s.key, s.secret ? '' : s.value])));
      setError('');
      return st;
    } catch (err: any) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }

  /** Solo el estado de proveedores (activo/listo), sin tocar `settings`/`drafts`. */
  async function refreshStatus() {
    const st: ProviderStatus = await apiFetch('/settings/providers/status');
    setStatus(st);
    return st;
  }

  /** Consulta al backend los modelos de un proveedor. */
  async function loadModels(provider: string, refresh = false) {
    setModels((m) => ({ ...m, [provider]: { ...(m[provider] ?? { models: [], source: 'fallback' }), loading: true } }));
    try {
      const res: ModelList = await apiFetch(
        `/settings/providers/${provider}/models${refresh ? '?refresh=true' : ''}`,
      );
      setModels((m) => ({ ...m, [provider]: { ...res, loading: false } }));
    } catch (err: any) {
      setModels((m) => ({
        ...m,
        [provider]: { models: [], source: 'fallback', message: err.message, loading: false },
      }));
    }
  }

  /**
   * Tira el cache de categorías del backend y lo vuelve a llenar contra InvGate.
   *
   * No manda el `parentId` del input: usa el que está GUARDADO en BD (es el que lee el
   * editor de flujos). Por eso el backend devuelve cuál usó y acá se muestra — si el
   * usuario tipeó un id nuevo y no lo guardó, el número del cartel lo delata.
   */
  async function refreshInvgateCategories() {
    setCatRefresh({ loading: true });
    try {
      const res: InvgateCategoryRefresh = await apiFetch('/settings/invgate/categories/refresh', {
        method: 'POST',
      });
      setCatRefresh({ loading: false, result: res });
    } catch (err: any) {
      setCatRefresh({ loading: false, error: err.message });
    }
  }

  useEffect(() => {
    // Al entrar, precargamos solo los del proveedor activo: consultar los cinco
    // sería una ráfaga de llamadas externas para configurar uno solo.
    load().then((st) => {
      if (st?.active) loadModels(st.active);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Al entrar a una pestaña de proveedor, consultamos sus modelos en el momento
    // en vez de esperar a que el usuario toque "Buscar modelos" a mano. Antes solo
    // pasaba esto con el proveedor activo (precargado arriba): el resto mostraba
    // un campo de texto plano hasta el click manual, y de un vistazo parecía que
    // el dropdown "solo funcionaba" en el proveedor activo.
    if (!activeGroup) return;
    const groupSettings = settings.filter((s) => s.group === activeGroup);
    const provider =
      groupSettings.find((s) => s.provider)?.provider ??
      groupSettings.map((s) => modelProviderOf(s, settings)).find(Boolean);
    if (provider && !models[provider]) {
      loadModels(provider);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup]);

  /**
   * Aplica el resultado de guardar/borrar UNA key: mergea solo esa fila en
   * `settings` y resetea solo su draft. Antes esto hacía un `load()` completo,
   * que traía `settings` fresco de vuelta y pisaba `drafts` entero — cualquier
   * campo que tuvieras tipeado sin guardar en OTRA fila desaparecía. Guardar
   * ya no tiene ese efecto secundario sobre el resto del formulario.
   */
  function applyUpdatedSetting(updated: Setting) {
    setSettings((prev) => prev.map((x) => (x.key === updated.key ? updated : x)));
    setDrafts((prev) => ({ ...prev, [updated.key]: updated.secret ? '' : updated.value }));
  }

  /**
   * El LLM de pci propone avisos nuevos y se suman al borrador de la lista. No se guarda nada:
   * el admin los revisa (edita o borra los que no sirven) y recién quedan al guardar [C65].
   */
  async function proposeVariants(s: Setting) {
    setProposingKey(s.key);
    setNotice('');
    try {
      const current = drafts[s.key] ?? '';
      const { lines } = (await apiFetch(`/settings/${s.key}/propose-variants`, {
        method: 'POST',
        body: JSON.stringify({ current }),
      })) as { lines: string[] };
      setDrafts((prev) => ({ ...prev, [s.key]: [current.trim(), ...lines].filter(Boolean).join('\n') }));
      setProposed((prev) => ({ ...prev, [s.key]: true }));
      setError('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setProposingKey(null);
    }
  }

  async function save(s: Setting) {
    setBusyKey(s.key);
    setNotice('');
    try {
      const updated: Setting = await apiFetch(`/settings/${s.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ value: drafts[s.key] }),
      });
      setNotice(
        `${s.key} actualizado.` +
          (s.restartsStt
            ? ' Requiere reiniciar el STT: deja de aceptar llamadas nuevas, espera que terminen las activas y se reinicia.'
            : '') +
          (s.reconnects ? ' El voicebot reconecta: puede cortar llamadas en curso.' : ''),
      );
      setError('');
      applyUpdatedSetting(updated);
      const st = await refreshStatus();

      // Al cargar la key o el host recién se puede consultar el catálogo:
      // refrescamos para que el dropdown deje de mostrar la lista de fallback.
      if (s.provider && (s.secret || s.key.endsWith('_URL'))) {
        await loadModels(s.provider, true);
      }
      // Si cambió el proveedor activo, traemos sus modelos.
      if (s.key === 'LLM_PROVIDER' && st?.active) {
        await loadModels(updated.value || st.active);
      }
      // Proveedor del LLM de voz: el dropdown de su modelo pasa a la lista del nuevo.
      if (s.key === VOICE_LLM_PROVIDER_KEY && updated.value) {
        await loadModels(updated.value);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyKey(null);
    }
  }

  async function restoreDefault(key: string) {
    setBusyKey(key);
    setNotice('');
    try {
      const updated: Setting = await apiFetch(`/settings/${key}`, { method: 'DELETE' });
      setNotice(`${key} volvió al valor de .env o al default.`);
      setError('');
      applyUpdatedSetting(updated);
      await refreshStatus();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyKey(null);
    }
  }

  // El API devuelve las claves en orden de catálogo, ya agrupadas.
  const groups = useMemo(() => {
    const gs: string[] = [];
    for (const s of settings) if (!gs.includes(s.group)) gs.push(s.group);
    if (gs.includes(VOICEBOT_GENERAL_GROUP)) gs.push(VOICEBOT_EXTENSIONS_GROUP);
    return gs;
  }, [settings]);

  // Pestaña por defecto: la primera del catálogo, y si la que estaba activa
  // desaparece (ej. filtro/permiso distinto tras un reload) cae a la primera.
  useEffect(() => {
    if (groups.length && (!activeGroup || !groups.includes(activeGroup))) {
      setActiveGroup(groups[0]);
    }
  }, [groups, activeGroup]);

  // Agrupa los `groups` planos del catálogo en la jerarquía por tema. Si algún
  // grupo del backend no está mapeado arriba, cae en una pestaña "Otros" en vez
  // de desaparecer.
  const categories = useMemo(() => {
    const filtered = filterHierarchy(GROUP_HIERARCHY, groups);
    const mapped = new Set(filtered.flatMap(collectLeafGroups));
    const unmapped = groups.filter((g) => !mapped.has(g));
    if (unmapped.length) {
      filtered.push({
        key: 'otros',
        label: 'Otros',
        children: unmapped.map((g) => ({ key: g, label: g, group: g })),
      });
    }
    return filtered;
  }, [groups]);

  const activePath = activeGroup ? findLeafPath(categories, activeGroup) : null;
  const activeCategory = activePath ? categories.find((c) => c.key === activePath[0]) ?? null : null;
  const activeMid =
    activePath && activePath.length === 3
      ? activeCategory?.children?.find((c) => c.key === activePath[1]) ?? null
      : null;

  const activeLeafNode = activeGroup ? findLeafNode(categories, activeGroup) : null;
  const activeLeafLabel = activeLeafNode?.label ?? activeGroup ?? '';

  /**
   * Habilitación condicional (`enabledBy`): una clave cuya clave habilitante está guardada en
   * `false` se muestra deshabilitada. Mira el valor GUARDADO, no el draft: "habilitar" recién
   * cuenta cuando se guardó.
   */
  function isSettingEnabled(s: Setting): boolean {
    if (!s.enabledBy) return true;
    return settings.find((x) => x.key === s.enabledBy)?.value === 'true';
  }

  /**
   * Visibilidad condicional (`visibleWhen`, C66). A diferencia de `enabledBy`, mira el BORRADOR de
   * la clave condicionante: al elegir "piper" en el selector aparecen los campos de Piper, para
   * cargar y guardar la URL antes de guardar el proveedor (el backend exige ese orden).
   */
  function isSettingVisible(s: Setting): boolean {
    if (!s.visibleWhen) return true;
    const conds = Array.isArray(s.visibleWhen) ? s.visibleWhen : [s.visibleWhen];
    return conds.some((c) => {
      const current = drafts[c.key] ?? settings.find((x) => x.key === c.key)?.value ?? '';
      return c.values.includes(current.toLowerCase());
    });
  }

  /** Una hoja está deshabilitada si todas sus claves lo están; una rama, si todas sus hojas. */
  function isNodeDisabled(node: HierarchyNode): boolean {
    return collectLeafGroups(node).every((g) => {
      if (g === VOICEBOT_EXTENSIONS_GROUP) {
        return settings.find((s) => s.key === 'VOICEBOT_ENABLED')?.value !== 'true';
      }
      const groupSettings = settings.filter((s) => s.group === g);
      return groupSettings.length > 0 && groupSettings.every((s) => !isSettingEnabled(s));
    });
  }

  /** Selecciona un nodo de la jerarquía: si es una hoja, activa su grupo
   *  directamente; si es una rama (categoría o sub-tema), activa la primera
   *  hoja habilitada debajo — así clickear "LLM" o "WhatsApp" abre algo sensato. */
  function selectNode(node: HierarchyNode) {
    if (isNodeDisabled(node)) return;
    const firstEnabled = (n: HierarchyNode): string | undefined => {
      if (n.group) return isNodeDisabled(n) ? undefined : n.group;
      for (const child of n.children ?? []) {
        const found = firstEnabled(child);
        if (found) return found;
      }
      return undefined;
    };
    const leaf = firstEnabled(node) ?? firstLeafGroup(node);
    if (leaf) setActiveGroup(leaf);
  }

  /** ¿Alguna hoja bajo este nodo tiene un proveedor activo / incompleto? Sirve
   *  para mostrar el mismo puntito de estado en pestañas agrupadas. */
  function nodeProviderStatus(node: HierarchyNode): { active: boolean; incomplete: boolean } {
    let active = false;
    let incomplete = false;
    for (const g of collectLeafGroups(node)) {
      const provider = settings.find((s) => s.group === g && s.provider)?.provider;
      const ps = provider ? status?.providers.find((p) => p.provider === provider) : undefined;
      if (ps?.active) active = true;
      else if (ps && !ps.ready) incomplete = true;
    }
    return { active, incomplete };
  }

  /**
   * Navegación por teclado de un tablist (WAI-ARIA APG, "automatic
   * activation"): flechas mueven el foco Y activan el panel al toque, Home/End
   * van a los extremos. Genérica para los tres niveles (tema / sub-tema /
   * proveedor) — cada uno pasa su propia lista de nodos y sus refs.
   */
  function handleTabKeyDown(
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
    items: HierarchyNode[],
    refs: Record<string, HTMLButtonElement | null>,
  ) {
    // Las pestañas deshabilitadas (`enabledBy`) se saltean.
    const enabled = items.filter((n) => !isNodeDisabled(n));
    if (!enabled.length) return;
    const pos = Math.max(0, enabled.indexOf(items[index]));
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (pos + 1) % enabled.length;
    else if (e.key === 'ArrowLeft') nextIndex = (pos - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = enabled.length - 1;
    else return;

    e.preventDefault();
    const nextNode = enabled[nextIndex];
    selectNode(nextNode);
    refs[nextNode.key]?.focus();
  }

  if (loading) return <p className="text-gray-500">Cargando configuración...</p>;

  if (error && settings.length === 0) {
    // 404 = el backend no conoce la ruta (proceso desactualizado o API caído).
    // Es un problema distinto de 403 y confundirlos manda a depurar permisos al pedo.
    const routeMissing = /cannot get|not found|404|failed to fetch|networkerror/i.test(error);

    return (
      <div>
        <h1 className="text-2xl font-bold mb-4 text-gray-800">Configuración</h1>
        <div className="bg-white p-6 rounded shadow max-w-2xl">
          <p className="text-red-600 font-medium mb-2">No se pudo cargar la configuración</p>
          <p className="text-sm text-gray-600 mb-3 font-mono">{error}</p>

          {routeMissing ? (
            <div className="text-sm text-gray-600 space-y-2">
              <p>
                El backend no reconoce la ruta <code className="bg-gray-100 px-1 rounded">/settings</code>.
                Esto <strong>no</strong> es un problema de permisos.
              </p>
              <p>
                Casi siempre significa que el API está corriendo una versión anterior al módulo de
                settings. Reiniciá el backend:
              </p>
              <pre className="bg-gray-900 text-gray-100 px-3 py-2 rounded text-xs overflow-x-auto">
                pnpm dev:api
              </pre>
              <p className="text-gray-500">
                Si sigue fallando, verificá que{' '}
                <code className="bg-gray-100 px-1 rounded">NEXT_PUBLIC_API_URL</code> apunte al puerto
                del backend.
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              La configuración del sistema solo es accesible desde el tenant de sistema y con
              permisos <code className="bg-gray-100 px-1 rounded">settings:read</code>.
            </p>
          )}
        </div>
      </div>
    );
  }

  const activeProvider = status?.providers.find((p) => p.active);

  const activeGroupSettings = activeGroup ? settings.filter((s) => s.group === activeGroup) : [];
  const activeGroupProvider = activeGroupSettings.find((s) => s.provider)?.provider;
  const activePanelStatus = status?.providers.find((p) => p.provider === activeGroupProvider);

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1 text-gray-800">Configuración del sistema</h1>
      <p className="text-sm text-gray-500 mb-6">
        Estos parámetros aplican sin reiniciar el backend. El valor efectivo se resuelve en
        cascada: <strong>base de datos → variable de entorno → valor por defecto</strong>.
      </p>

      {error && <p className="text-red-500 mb-4">{error}</p>}
      {notice && <p className="text-green-600 mb-4">{notice}</p>}

      {status && !status.encryptionConfigured && (
        <div className="bg-red-50 border border-red-200 rounded p-4 mb-4 text-sm">
          <p className="font-medium text-red-800 mb-1">
            Falta <code className="bg-white px-1 rounded">SETTINGS_ENCRYPTION_KEY</code> en el backend
          </p>
          <p className="text-red-700 mb-2">
            Sin esa variable no se pueden guardar API keys: se rechaza la escritura antes que
            dejar un secret en texto plano en la base.
          </p>
          <pre className="bg-gray-900 text-gray-100 px-3 py-2 rounded text-xs overflow-x-auto">
            node -e &quot;console.log(require(&apos;crypto&apos;).randomBytes(32).toString(&apos;hex&apos;))&quot;
          </pre>
          <p className="text-red-700 mt-2">
            Pegá el resultado en <code className="bg-white px-1 rounded">apps/api/.env</code> y
            reiniciá el backend.
          </p>
        </div>
      )}

      {activeProvider && !activeProvider.ready && (
        <div className="bg-amber-50 border border-amber-200 rounded px-4 py-3 mb-4 text-sm text-amber-800">
          El proveedor activo es <strong>{activeProvider.provider}</strong> pero le falta
          configuración: <code className="bg-white px-1 rounded">{activeProvider.missing.join(', ')}</code>.
          Los mensajes van a fallar hasta que lo completes.
        </div>
      )}
      {!canUpdate && (
        <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2 mb-4 text-sm">
          Tenés acceso de solo lectura: falta el permiso{' '}
          <code className="bg-white px-1 rounded">settings:update</code>.
        </p>
      )}

      {/* Tabs por tema, con sub-pestañas por proveedor adentro. Mismo patrón
          WAI-ARIA APG (tablist con activación automática por flecha) que
          antes, ahora en hasta 3 niveles — ver handleTabKeyDown más arriba. */}
      <div
        role="tablist"
        aria-label="Secciones de configuración"
        className="flex flex-wrap gap-1 border-b border-gray-200 mb-6"
      >
        {categories.map((cat, index) => {
          const selected = cat.key === activeCategory?.key;
          const { active, incomplete } = nodeProviderStatus(cat);

          return (
            <button
              key={cat.key}
              ref={(el) => {
                topTabRefs.current[cat.key] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${cat.key}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectNode(cat)}
              onKeyDown={(e) => handleTabKeyDown(e, index, categories, topTabRefs.current)}
              className={`flex items-center gap-1.5 px-3 py-2 -mb-px text-sm font-medium rounded-t border-b-2 whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                selected
                  ? 'border-blue-600 text-blue-700 bg-blue-50'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
              }`}
            >
              {cat.label}
              {active && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                  title="Proveedor activo"
                  aria-hidden="true"
                />
              )}
              {!active && incomplete && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                  title="Configuración incompleta"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {activeCategory && (activeCategory.children?.length ?? 0) > 1 && (
        <div
          role="tablist"
          aria-label={`Sub-secciones de ${activeCategory.label}`}
          className="flex flex-wrap gap-1 border-b border-gray-200 mb-4 pl-1"
        >
          {activeCategory.children!.map((mid, index) => {
            const selected = mid.key === (activeMid?.key ?? activePath?.[1]);
            const { active, incomplete } = nodeProviderStatus(mid);

            return (
              <button
                key={mid.key}
                ref={(el) => {
                  midTabRefs.current[mid.key] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${activeCategory.key}-${mid.key}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectNode(mid)}
                onKeyDown={(e) =>
                  handleTabKeyDown(e, index, activeCategory.children!, midTabRefs.current)
                }
                className={`flex items-center gap-1.5 px-2.5 py-1.5 -mb-px text-xs font-medium rounded-t border-b-2 whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  selected
                    ? 'border-blue-600 text-blue-700 bg-blue-50'
                    : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                }`}
              >
                {mid.label}
                {active && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                    title="Proveedor activo"
                    aria-hidden="true"
                  />
                )}
                {!active && incomplete && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                    title="Configuración incompleta"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {activeMid && (activeMid.children?.length ?? 0) > 1 && (
        <div
          role="tablist"
          aria-label={`Proveedores de ${activeMid.label}`}
          className="flex flex-wrap gap-1.5 mb-4"
        >
          {activeMid.children!.map((leaf, index) => {
            const selected = leaf.group === activeGroup;
            const disabled = isNodeDisabled(leaf);
            const pStatus = status?.providers.find(
              (p) => p.provider === settings.find((s) => s.group === leaf.group && s.provider)?.provider,
            );

            return (
              <button
                key={leaf.key}
                ref={(el) => {
                  leafTabRefs.current[leaf.key] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${leaf.group}`}
                aria-selected={selected}
                aria-controls={`panel-${leaf.group}`}
                aria-disabled={disabled || undefined}
                disabled={disabled}
                title={disabled ? 'Se habilita desde la pestaña General' : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectNode(leaf)}
                onKeyDown={(e) =>
                  handleTabKeyDown(e, index, activeMid.children!, leafTabRefs.current)
                }
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  selected
                    ? 'bg-blue-600 text-white'
                    : disabled
                      ? 'bg-gray-50 text-gray-300 cursor-not-allowed'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {leaf.label}
                {pStatus?.active && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-blue-300 shrink-0"
                    title="Proveedor activo"
                    aria-hidden="true"
                  />
                )}
                {pStatus && !pStatus.ready && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                    title="Configuración incompleta"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {activeGroup && (
        <section
          key={activeGroup}
          role="tabpanel"
          id={`panel-${activeGroup}`}
          aria-labelledby={`tab-${activeGroup}`}
          tabIndex={0}
        >
          <div className="flex items-center gap-2 mb-3">
            <h2 className="text-lg font-semibold text-gray-700">{activeLeafLabel}</h2>
            {activePanelStatus?.active && (
              <span className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700">activo</span>
            )}
            {activePanelStatus && (
              <span
                className={`text-xs px-2 py-0.5 rounded ${
                  activePanelStatus.ready ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                }`}
              >
                {activePanelStatus.ready ? 'configurado' : 'incompleto'}
              </span>
            )}
          </div>
          {activeLeafNode?.notice && (
            <p
              role="note"
              className="text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 mb-4 text-sm"
            >
              {activeLeafNode.notice}
            </p>
          )}
          {activeGroup === VOICEBOT_EXTENSIONS_GROUP && (
            <VoicebotExtensions canUpdate={canUpdate} canDelete={canDelete} />
          )}
          {activeGroup === VOICEBOT_GENERAL_GROUP && <VoicebotCommands kind="health" canUpdate={canUpdate} />}
          {(activeGroup === 'Mensajería: Voicebot (SIP entrante)' || activeGroup === 'Mensajería: Voicebot (SIP saliente)') && (
            <VoicebotCommands kind="sip" canUpdate={canUpdate} />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeGroupSettings
              .filter(isSettingVisible)
              .map((s) => {
                const draft = drafts[s.key] ?? '';
                // En secrets el input arranca vacío y "vacío" = no cambiar nada.
                const dirty = s.secret ? draft.length > 0 : draft !== s.value;
                const badge = SOURCE_BADGE[s.source];
                // La habilitación condicional deshabilita inputs y botones igual que un guardado en curso.
                const gatedOff = !isSettingEnabled(s);
                const busy = busyKey === s.key || gatedOff;
                const modelProvider = modelProviderOf(s, settings);
                const modelList = modelProvider ? models[modelProvider] : undefined;

                return (
                  <div key={s.key} className="bg-white p-4 rounded shadow">
                    <div className="flex items-start justify-between gap-4 mb-1">
                      <label htmlFor={s.key} className="font-medium text-gray-800">
                        {s.label}
                        {s.secret && <span className="ml-2 text-xs text-gray-400">🔒 secret</span>}
                      </label>
                      <div className="flex gap-1 shrink-0">
                        {s.secret && (
                          <span
                            className={`text-xs px-2 py-0.5 rounded ${
                              s.isSet
                                ? 'bg-green-100 text-green-700'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {s.isSet ? `cargada: ${s.value}` : 'sin configurar'}
                          </span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded ${badge.className}`}>
                          {badge.text}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-gray-500 mb-1">{s.description}</p>
                    {(s.reconnects || s.restartsStt) && (
                      <div className="flex flex-wrap gap-1 mb-1">
                        {s.reconnects && (
                          <span
                            className="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800"
                            title="Al guardarla, el voicebot reabre la conexión afectada"
                          >
                            reconecta: puede cortar llamadas
                          </span>
                        )}
                        {s.restartsStt && (
                          <span
                            className="text-xs px-2 py-0.5 rounded bg-red-100 text-red-700"
                            title="El STT la toma solo al arrancar: se reinicia cuando terminan las llamadas activas"
                          >
                            reinicia el STT
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-gray-400 mb-3 font-mono">
                      {s.key}
                      {!s.secret && ` · default: ${s.defaultValue || '(vacío)'}`}
                      {s.envNames?.voicebot && s.envNames.voicebot !== s.key && ` · voicebot: ${s.envNames.voicebot}`}
                      {s.envNames?.stt && s.envNames.stt !== s.key && ` · stt: ${s.envNames.stt}`}
                    </p>
                    {gatedOff && (
                      <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded px-2 py-1 mb-2">
                        Deshabilitada: se activa con <code>{s.enabledBy}</code> en la pestaña General.
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2 items-center">
                      {s.type === 'boolean' ? (
                        <select
                          id={s.key}
                          value={draft}
                          disabled={!canUpdate || busy}
                          onChange={(e) => setDrafts({ ...drafts, [s.key]: e.target.value })}
                          className="border px-3 py-2 rounded disabled:bg-gray-100"
                        >
                          <option value="true">Activado</option>
                          <option value="false">Desactivado</option>
                        </select>
                      ) : s.options ? (
                        <div className="w-full">
                          <select
                            id={s.key}
                            value={draft}
                            disabled={!canUpdate || busy}
                            onChange={(e) => {
                              // Carga en el borrador los valores recomendados para esta opción.
                              const opt = s.options!.find((o) => o.value === e.target.value);
                              setDrafts({ ...drafts, [s.key]: e.target.value, ...(opt?.suggests ?? {}) });
                            }}
                            className="border px-3 py-2 rounded disabled:bg-gray-100"
                          >
                            {!s.options.some((o) => o.value === draft) && (
                              <option value={draft}>{draft || '(sin valor)'}</option>
                            )}
                            {s.options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <SuggestedValuesNote
                            option={s.options.find((o) => o.value === draft)}
                            settings={settings}
                          />
                        </div>
                      ) : s.type === 'enum' ? (
                        <select
                          id={s.key}
                          value={draft}
                          disabled={!canUpdate || busy}
                          onChange={(e) => setDrafts({ ...drafts, [s.key]: e.target.value })}
                          className="border px-3 py-2 rounded disabled:bg-gray-100"
                        >
                          {s.allowedValues?.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      ) : s.multiline ? (
                        <div className="w-full">
                          <textarea
                            id={s.key}
                            value={draft}
                            rows={s.lines ? 6 : 3}
                            placeholder={s.fallbackText}
                            disabled={!canUpdate || busy}
                            onChange={(e) => setDrafts({ ...drafts, [s.key]: e.target.value })}
                            className="border px-3 py-2 rounded w-full disabled:bg-gray-100"
                          />
                          {s.fallbackText && !draft.trim() && (
                            <div
                              role="note"
                              aria-label={`Texto por defecto de ${s.key}`}
                              className="mt-1 text-xs text-gray-600 bg-gray-50 border rounded px-3 py-2"
                            >
                              <p className="font-medium text-gray-700 mb-1">Vacío: se usa este por defecto</p>
                              <p className="whitespace-pre-wrap">{s.fallbackText}</p>
                            </div>
                          )}
                          {s.lines && (
                            <WaitTextsTools
                              setting={s}
                              draft={draft}
                              proposing={proposingKey === s.key}
                              pendingReview={!!proposed[s.key] && draft !== s.value}
                              disabled={!canUpdate || busy || proposingKey !== null}
                              onPropose={() => proposeVariants(s)}
                            />
                          )}
                        </div>
                      ) : isModelKey(s, settings) && modelList?.models.length && !customModel[s.key] ? (
                        <select
                          id={s.key}
                          value={draft}
                          disabled={!canUpdate || busy || modelList.loading}
                          onChange={(e) => {
                            if (e.target.value === CUSTOM_OPTION) {
                              setCustomModel({ ...customModel, [s.key]: true });
                              return;
                            }
                            setDrafts({ ...drafts, [s.key]: e.target.value });
                          }}
                          className="border px-3 py-2 rounded w-96 max-w-full disabled:bg-gray-100"
                        >
                          {/* El valor actual puede no estar en la lista (modelo viejo
                              o escrito a mano): lo agregamos para no perderlo. */}
                          {draft && !modelList.models.includes(draft) && (
                            <option value={draft}>{draft} (actual)</option>
                          )}
                          {modelList.models.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                          <option value={CUSTOM_OPTION}>Otro — escribir a mano…</option>
                        </select>
                      ) : (
                        <input
                          id={s.key}
                          type={s.secret ? 'password' : s.type === 'number' ? 'number' : 'text'}
                          value={draft}
                          min={s.min}
                          max={s.max}
                          step={s.key === 'LLM_TEMPERATURE' ? '0.1' : undefined}
                          autoComplete={s.secret ? 'new-password' : undefined}
                          placeholder={
                            s.secret
                              ? s.isSet
                                ? 'Escribí una nueva para reemplazarla'
                                : s.placeholder || 'Pegá la API key'
                              : s.placeholder
                          }
                          disabled={!canUpdate || busy}
                          onChange={(e) => setDrafts({ ...drafts, [s.key]: e.target.value })}
                          className={`border px-3 py-2 rounded disabled:bg-gray-100 ${
                            s.secret || s.key.includes('URL') ? 'w-96 max-w-full' : 'w-48'
                          }`}
                        />
                      )}

                      <button
                        onClick={() => save(s)}
                        disabled={!canUpdate || !dirty || busy}
                        className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
                      >
                        {busyKey === s.key ? 'Guardando...' : 'Guardar'}
                      </button>

                      {dirty && (
                        <button
                          onClick={() =>
                            setDrafts({ ...drafts, [s.key]: s.secret ? '' : s.value })
                          }
                          disabled={busy}
                          className="text-sm text-gray-500 hover:text-gray-700 px-2"
                        >
                          Cancelar
                        </button>
                      )}

                      {modelProvider && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomModel({ ...customModel, [s.key]: false });
                            loadModels(modelProvider, !!modelList);
                          }}
                          disabled={modelList?.loading}
                          className="text-sm text-blue-600 hover:text-blue-800 px-2"
                        >
                          {modelList?.loading
                            ? 'Consultando...'
                            : modelList
                              ? 'Actualizar lista'
                              : 'Buscar modelos'}
                        </button>
                      )}

                      {s.key === INVGATE_CATEGORY_PARENT_KEY && (
                        <button
                          type="button"
                          onClick={refreshInvgateCategories}
                          disabled={!canUpdate || catRefresh.loading}
                          title={
                            'Vuelve a leer las subcategorías desde InvGate. El backend las cachea ' +
                            'en memoria: sin esto, una categoría nueva no aparece en el nodo ' +
                            '"Generar ticket" hasta reiniciar la API.'
                          }
                          className="text-sm text-blue-600 hover:text-blue-800 px-2 disabled:text-gray-400"
                        >
                          {catRefresh.loading ? 'Recargando...' : 'Recargar categorías'}
                        </button>
                      )}

                      {s.source === 'db' && canDelete && (
                        <button
                          onClick={() => restoreDefault(s.key)}
                          disabled={busy}
                          className="text-sm text-red-500 hover:text-red-700 px-2 ml-auto"
                          title={
                            s.secret
                              ? 'Borra la API key guardada. La clave vuelve a leerse de .env si existe'
                              : 'Borra el valor de BD: la clave vuelve a resolverse por .env o por su default'
                          }
                        >
                          {s.secret ? 'Borrar key' : 'Restaurar'}
                        </button>
                      )}
                    </div>

                    {isModelKey(s, settings) && modelList && !modelList.loading && (
                      <p className="text-xs mt-2">
                        {modelList.source === 'api' ? (
                          <span className="text-green-600">
                            {modelList.models.length} modelos consultados al proveedor
                          </span>
                        ) : (
                          <span className="text-amber-600">
                            Lista conocida (no se pudo consultar al proveedor)
                            {modelList.message ? ` — ${modelList.message}` : ''}
                          </span>
                        )}
                      </p>
                    )}

                    {s.key === INVGATE_CATEGORY_PARENT_KEY && !catRefresh.loading && (
                      <>
                        {catRefresh.error && (
                          <p className="text-xs mt-2 text-red-600">
                            No se pudo recargar: {catRefresh.error}
                          </p>
                        )}
                        {catRefresh.result && !catRefresh.result.configured && (
                          <p className="text-xs mt-2 text-amber-600">
                            InvGate no está configurado (faltan URL, usuario o API key): no hay
                            catálogo que recargar.
                          </p>
                        )}
                        {catRefresh.result?.configured && catRefresh.result.parentId === null && (
                          <p className="text-xs mt-2 text-amber-600">
                            Sin categoría padre guardada: el selector de tickets queda vacío.
                            Cargá un id acá arriba y guardalo.
                          </p>
                        )}
                        {catRefresh.result?.configured && catRefresh.result.parentId !== null && (
                          <p className="text-xs mt-2 text-green-600">
                            {catRefresh.result.categories.length} subcategorías leídas de InvGate
                            bajo el id {catRefresh.result.parentId}
                            {String(catRefresh.result.parentId) !== draft && (
                              <span className="text-amber-600">
                                {' '}
                                — ojo: es el valor guardado, no el {draft || '(vacío)'} que tenés en
                                el campo sin guardar
                              </span>
                            )}
                            {catRefresh.result.categories.length > 0 && (
                              <span className="text-gray-500">
                                {': '}
                                {catRefresh.result.categories.map((c) => c.name).join(', ')}
                              </span>
                            )}
                          </p>
                        )}
                      </>
                    )}

                    {s.min !== undefined && s.max !== undefined && (
                      <p className="text-xs text-gray-400 mt-2">
                        Rango permitido: {s.min} – {s.max}
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Valores recomendados para la opción elegida (`options[].suggests`, C66: la variación de cada voz
 * de Piper). Al elegirla ya se cargaron en el borrador; esta nota avisa cuáles faltan guardar.
 */
function SuggestedValuesNote({
  option,
  settings,
}: {
  option?: { label: string; suggests?: Record<string, string> };
  settings: Setting[];
}) {
  // "1" y "1.0" son el mismo número: se comparan como números cuando los dos lo son.
  const same = (a: string, b: string) =>
    a === b || (a.trim() !== '' && b.trim() !== '' && !isNaN(Number(a)) && Number(a) === Number(b));
  const pending = Object.entries(option?.suggests ?? {}).filter(
    ([key, value]) => !same(settings.find((x) => x.key === key)?.value ?? '', value),
  );
  if (!option || pending.length === 0) return null;
  return (
    <p role="note" className="mt-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
      Para {option.label} se recomienda {pending.map(([k, v]) => `${k} = ${v}`).join(' y ')}. Ya están
      cargados en esos campos, sin guardar: guardalos también.
    </p>
  );
}

/**
 * Debajo de una lista de avisos de espera [C65]: cuántos textos hay contra el tope, el botón
 * "Proponer variantes" y el aviso de que lo propuesto todavía no está guardado.
 */
function WaitTextsTools({
  setting,
  draft,
  proposing,
  pendingReview,
  disabled,
  onPropose,
}: {
  setting: Setting;
  draft: string;
  proposing: boolean;
  pendingReview: boolean;
  disabled: boolean;
  onPropose: () => void;
}) {
  const rule = setting.lines!;
  const lines = draft.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tooMany = lines.length > rule.max;
  const tooLong = lines.filter((l) => l.length > rule.maxLength).length;
  return (
    <div className="mt-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onPropose}
          disabled={disabled}
          className="text-xs px-3 py-1 rounded border border-blue-300 text-blue-700 hover:bg-blue-50 disabled:opacity-50"
        >
          {proposing ? 'Proponiendo…' : 'Proponer variantes'}
        </button>
        <span className={`text-xs ${tooMany ? 'text-red-600' : 'text-gray-500'}`}>
          {lines.length}/{rule.max} textos
        </span>
        {tooLong > 0 && (
          <span className="text-xs text-red-600">
            {tooLong} con más de {rule.maxLength} caracteres
          </span>
        )}
        {rule.label && <span className="text-xs text-gray-500">{'{label}'} = nombre para voz de la fuente</span>}
      </div>
      {pendingReview && (
        <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          Hay variantes propuestas sin guardar. Revisalas, editá o borrá las que no sirvan
          {tooMany ? ` (quedan como máximo ${rule.max})` : ''} y guardá.
        </p>
      )}
    </div>
  );
}
