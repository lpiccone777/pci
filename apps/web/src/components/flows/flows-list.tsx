'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { ALL_TENANTS, SYSTEM_TENANT_ID_KEY } from '@/lib/system-tenant';
import { FLOW_CHANNELS, FlowChannel } from '@/lib/flow-channel';

interface Flow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
  tenantFlows: Array<{
    tenant: { id: string; name: string; slug: string };
    isStart: boolean;
    roles: Array<{ roleId: string; role?: { id: string; name: string } }>;
  }>;
  /**
   * Solo voz: internos que derivan sus llamadas a este flujo (el propio del interno o, si no
   * tiene, el de inicio de su empresa → `viaStart`). Lo arma `FlowService.attachVoiceExtensions`.
   */
  voiceExtensions?: Array<{
    id: string;
    number: string;
    name: string;
    tenantId: string;
    enabled: boolean;
    viaStart: boolean;
  }>;
}

function extensionLabel(e: { number: string; name: string }) {
  return e.name ? `${e.number} · ${e.name}` : e.number;
}

type StartFilter = 'all' | 'start' | 'not-start';

/** Sin acentos ni mayúsculas, para que "atencion" encuentre "Atención". */
function normalize(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Listado de flujos de un canal: *Flujos IVR* (`text`) o *Flujos de voz* (`voice`). Misma pantalla,
 * con la API, el permiso y las rutas del canal (`FLOW_CHANNELS`).
 */
export default function FlowsList({ channel }: { channel: FlowChannel }) {
  const cfg = FLOW_CHANNELS[channel];
  const { hasPermission, activeTenant, isSuperAdmin } = useAuth();
  const router = useRouter();
  const [flows, setFlows] = useState<Flow[]>([]);
  const [loading, setLoading] = useState(true);
  // Error de carga (típicamente el 403 "Permiso denegado: flows:read"): sin esto la
  // pantalla se tragaba el error y mostraba "No hay flujos configurados", indistinguible
  // de una empresa sin flujos. Mismo criterio que Áreas/Roles/Usuarios, que muestran el
  // mensaje del backend.
  const [error, setError] = useState<string | null>(null);

  // "Todas las empresas": vista consolidada de todos los flujos. En una empresa concreta el
  // listado se filtra por ella, igual que el listado de usuarios.
  const isAllTenants = activeTenant === ALL_TENANTS;
  // El id de la empresa de sistema, para pedir /flows/all con el header que exige
  // SystemTenantGuard cuando el superadmin mira "Todas las empresas".
  const systemTenantId =
    typeof window !== 'undefined' ? localStorage.getItem(SYSTEM_TENANT_ID_KEY) : null;

  const loadFlows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let data: Flow[];
      if (isSuperAdmin) {
        // El superadmin administra los flujos de forma global: trae todos con el header de
        // sistema. En "Todas las empresas" se muestran tal cual; parado en una empresa
        // concreta se filtran a los asignados a esa empresa MÁS los que no tienen ninguna
        // empresa asignada (globales pendientes: no pertenecen a nadie, así que si no
        // quedarían escondidos en toda vista por-empresa).
        const all: Flow[] = await apiFetch(
          `${cfg.api}/all`,
          systemTenantId ? { headers: { 'X-Tenant-Id': systemTenantId } } : undefined,
        );
        data = isAllTenants
          ? all
          : all.filter(
              (f) =>
                f.tenantFlows.length === 0 ||
                f.tenantFlows.some((tf) => tf.tenant.id === activeTenant),
            );
      } else if (isAllTenants) {
        // Usuario común en "Todas mis empresas": vista consolidada de los flujos de todas sus
        // empresas (una fila por flujo, con sus chips de empresa). `/flows` scopearía a una sola
        // empresa —la de respaldo a la que `apiFetch` traduce el centinela—, así que se usa el
        // endpoint dedicado, que junta las empresas donde el usuario tiene `flows:read`.
        data = await apiFetch(`${cfg.api}/mine`);
      } else {
        // Usuario común en una empresa concreta: listado scopeado a esa empresa (contrato de
        // /flows sin cambios).
        data = await apiFetch(cfg.api);
      }
      setFlows(data);
    } catch (err: any) {
      // Distinguir "sin permiso" de "sin flujos": guardamos el mensaje del backend
      // (`Permiso denegado: flows:read` en un 403) para mostrarlo, en vez de dejar la
      // lista vacía en silencio.
      setError(err?.message || 'No se pudieron cargar los flujos.');
      setFlows([]);
    } finally {
      setLoading(false);
    }
  }, [isAllTenants, isSuperAdmin, systemTenantId, activeTenant, cfg.api]);

  useEffect(() => {
    loadFlows();
  }, [loadFlows]);

  // --- Filtros (en cliente: el listado ya viene entero) ---
  const [search, setSearch] = useState('');
  const [startFilter, setStartFilter] = useState<StartFilter>('all');
  // Segundo filtro según el canal. Texto: por NOMBRE de rol, no por id — los roles son por
  // empresa, y en "Todas las empresas" "Operador" de dos empresas tiene que ser una sola opción.
  // Voz: por interno desde donde se derivan las llamadas (id; el número es único global).
  const isVoice = channel === 'voice';
  const [targetFilter, setTargetFilter] = useState('');

  /** Asignaciones que cuentan en la vista actual: las de la empresa activa, o todas. */
  const relevantTenantFlows = useCallback(
    (flow: Flow) =>
      isAllTenants ? flow.tenantFlows : flow.tenantFlows.filter((tf) => tf.tenant.id === activeTenant),
    [isAllTenants, activeTenant],
  );

  /** Internos del flujo que cuentan en la vista actual (los de la empresa activa, o todos). */
  const relevantExtensions = useCallback(
    (flow: Flow) =>
      (flow.voiceExtensions ?? []).filter((e) => isAllTenants || e.tenantId === activeTenant),
    [isAllTenants, activeTenant],
  );

  const targetOptions = useMemo(() => {
    const opts = new Map<string, string>();
    for (const f of flows) {
      if (isVoice) {
        for (const e of relevantExtensions(f)) opts.set(e.id, extensionLabel(e));
      } else {
        for (const tf of relevantTenantFlows(f))
          for (const r of tf.roles ?? []) if (r.role?.name) opts.set(r.role.name, r.role.name);
      }
    }
    return [...opts]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true }));
  }, [flows, isVoice, relevantTenantFlows, relevantExtensions]);

  // Si la opción elegida deja de existir (cambio de empresa), se suelta el filtro.
  useEffect(() => {
    if (targetFilter && !targetOptions.some((o) => o.value === targetFilter)) setTargetFilter('');
  }, [targetOptions, targetFilter]);

  const filteredFlows = useMemo(() => {
    const q = normalize(search.trim());
    return flows.filter((flow) => {
      if (q && !normalize(flow.name).includes(q)) return false;
      if (startFilter === 'all' && !targetFilter) return true;
      // Inicio y rol/interno se evalúan sobre la MISMA asignación (empresa): "de inicio para el
      // rol X" significa una empresa donde el flujo es de inicio y lo recibe el rol X, no que lo
      // sea en una empresa y tenga el rol en otra. Un interno es de una sola empresa.
      const tfs = relevantTenantFlows(flow);
      if (tfs.length === 0) return startFilter === 'not-start' && !targetFilter;
      return tfs.some(
        (tf) =>
          (startFilter === 'all' || (startFilter === 'start' ? tf.isStart : !tf.isStart)) &&
          (!targetFilter ||
            (isVoice
              ? (flow.voiceExtensions ?? []).some((e) => e.id === targetFilter && e.tenantId === tf.tenant.id)
              : (tf.roles ?? []).some((r) => r.role?.name === targetFilter))),
      );
    });
  }, [flows, search, startFilter, targetFilter, isVoice, relevantTenantFlows]);

  const hasFilters = search.trim() !== '' || startFilter !== 'all' || targetFilter !== '';

  async function deleteFlow(id: string) {
    if (!confirm('¿Eliminar este flujo?')) return;
    try {
      await apiFetch(`${cfg.api}/${id}`, { method: 'DELETE' });
      setFlows(flows.filter((f) => f.id !== id));
    } catch (err) {
      alert('Error al eliminar');
    }
  }

  async function setDefault(id: string) {
    try {
      await apiFetch(`${cfg.api}/${id}/default`, { method: 'POST' });
      loadFlows();
    } catch (err) {
      alert('Error al establecer como default');
    }
  }

  /**
   * Duplicar/exportar/importar quedan acotados a la misma empresa (mismo ambiente/BD):
   * `nodes`/`edges` pueden traer ids reales que solo tienen sentido acá (contextSourceId,
   * skillId, userId de assignees/recipients, flowId de un nodo `subflow`) — llevarlos a
   * otro ambiente los dejaría apuntando a nada. Dentro del mismo ambiente son válidos tal
   * cual, así que ni duplicar ni exportar/importar necesitan tocarlos.
   */
  async function duplicateFlow(flow: Flow) {
    try {
      const full = await apiFetch(`${cfg.api}/${flow.id}`);
      const created = await apiFetch(cfg.api, {
        method: 'POST',
        body: JSON.stringify({
          name: `${full.name} (copia)`,
          description: full.description,
          nodes: full.nodes,
          edges: full.edges,
          contextSourceId: full.contextSourceId,
          skillId: full.skillId,
        }),
      });
      router.push(`${cfg.base}/edit/?id=${created.id}`);
    } catch (err) {
      alert('Error al duplicar el flujo');
    }
  }

  async function exportFlow(flow: Flow) {
    try {
      const full = await apiFetch(`${cfg.api}/${flow.id}`);
      const payload = {
        name: full.name,
        description: full.description,
        nodes: full.nodes,
        edges: full.edges,
        contextSourceId: full.contextSourceId,
        skillId: full.skillId,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${full.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}.flow.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('Error al exportar el flujo');
    }
  }

  const importInputRef = useRef<HTMLInputElement>(null);

  async function importFlow(file: File) {
    let parsed: any;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      alert('El archivo no es un JSON válido.');
      return;
    }
    if (!parsed?.name || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
      alert('El archivo no tiene el formato esperado (falta name, nodes o edges).');
      return;
    }
    try {
      const created = await apiFetch(cfg.api, {
        method: 'POST',
        body: JSON.stringify({
          name: parsed.name,
          description: parsed.description,
          nodes: parsed.nodes,
          edges: parsed.edges,
          contextSourceId: parsed.contextSourceId ?? null,
          skillId: parsed.skillId ?? null,
        }),
      });
      router.push(`${cfg.base}/edit/?id=${created.id}`);
    } catch (err) {
      alert('Error al importar el flujo — revisá que el JSON sea válido.');
    }
  }

  if (loading) return <div className="p-6">Cargando...</div>;

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">{cfg.title}</h1>
        {hasPermission(cfg.resource, 'create') && (
          <div className="flex gap-2">
            <input
              ref={importInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) importFlow(file);
              }}
            />
            <button
              onClick={() => importInputRef.current?.click()}
              title="Importar un flujo exportado antes desde esta misma empresa/ambiente"
              className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded hover:bg-gray-50"
            >
              Importar
            </button>
            <button
              onClick={() => router.push(`${cfg.base}/edit/?id=new`)}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
            >
              Nuevo Flujo
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {flows.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre..."
            className="w-64 rounded border border-gray-300 px-3 py-2 text-sm"
          />
          <select
            value={startFilter}
            onChange={(e) => setStartFilter(e.target.value as StartFilter)}
            className="rounded border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="all">Inicio: todos</option>
            <option value="start">Solo de inicio</option>
            <option value="not-start">Que no son de inicio</option>
          </select>
          <select
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value)}
            className="rounded border border-gray-300 px-3 py-2 text-sm"
            disabled={targetOptions.length === 0}
          >
            <option value="">{isVoice ? 'Interno: todos' : 'Rol: todos'}</option>
            {targetOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {hasFilters && (
            <button
              onClick={() => {
                setSearch('');
                setStartFilter('all');
                setTargetFilter('');
              }}
              className="text-sm text-blue-600 hover:underline"
            >
              Limpiar filtros
            </button>
          )}
          <span className="text-sm text-gray-500">
            {filteredFlows.length} de {flows.length}
          </span>
        </div>
      )}

      <div className="grid gap-4">
        {filteredFlows.map((flow) => (
          <div
            key={flow.id}
            className="bg-white p-4 rounded-lg shadow border hover:shadow-md transition"
          >
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-lg">{flow.name}</h3>
                  {flow.isDefault && (
                    <span className="bg-green-100 text-green-800 text-xs px-2 py-1 rounded">
                      Default
                    </span>
                  )}
                  {!flow.isActive && (
                    <span className="bg-gray-100 text-gray-600 text-xs px-2 py-1 rounded">
                      Inactivo
                    </span>
                  )}
                </div>
                {flow.description && (
                  <p className="text-gray-600 text-sm mt-1">{flow.description}</p>
                )}
                <div className="flex flex-wrap gap-2 mt-2">
                  {flow.tenantFlows.map((tf) => {
                    // Voz: internos de esta empresa que derivan a este flujo (los que caen acá por
                    // ser el de inicio van marcados). Texto: roles que reciben el flujo.
                    const exts = (flow.voiceExtensions ?? []).filter((e) => e.tenantId === tf.tenant.id);
                    const detail = isVoice
                      ? exts.map((e) => `${extensionLabel(e)}${e.enabled ? '' : ' (deshabilitado)'}`).join(', ')
                      : (tf.roles ?? [])
                          .map((r) => r.role?.name)
                          .filter(Boolean)
                          .join(', ');
                    const tooltip = isVoice
                      ? exts.length
                        ? exts
                            .map(
                              (e) =>
                                `${extensionLabel(e)}${e.viaStart ? ' — sin flujo propio, cae al de inicio' : ''}${e.enabled ? '' : ' (deshabilitado)'}`,
                            )
                            .join('\n')
                        : 'Ningún interno deriva a este flujo'
                      : detail
                        ? `Roles: ${detail}`
                        : 'Sin roles habilitados';
                    return (
                      <span
                        key={tf.tenant.id}
                        title={tooltip}
                        className="bg-blue-50 text-blue-700 text-xs px-2 py-1 rounded"
                      >
                        {tf.tenant.name}
                        {tf.isStart && (
                          <span className="ml-1 rounded bg-green-100 px-1 text-green-800">Inicio</span>
                        )}
                        {detail && (
                          <span className="ml-1 text-blue-500">
                            · {isVoice ? `Int. ${detail}` : detail}
                          </span>
                        )}
                      </span>
                    );
                  })}
                  {flow.tenantFlows.length === 0 && (
                    <span className="bg-amber-50 text-amber-700 text-xs px-2 py-1 rounded">
                      Sin empresas
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                {hasPermission(cfg.resource, 'update') && (
                  <>
                    <button
                      onClick={() => router.push(`${cfg.base}/edit/?id=${flow.id}`)}
                      className="text-blue-600 hover:text-blue-800 text-sm"
                    >
                      Editar
                    </button>
                    {/* `isDefault` es el fallback global de texto: un flujo de voz nunca lo es (DA8). */}
                    {channel === 'text' && !flow.isDefault && (
                      <button
                        onClick={() => setDefault(flow.id)}
                        className="text-green-600 hover:text-green-800 text-sm"
                      >
                        Default
                      </button>
                    )}
                  </>
                )}
                {hasPermission(cfg.resource, 'read') && (
                  <button
                    onClick={() => exportFlow(flow)}
                    className="text-gray-600 hover:text-gray-800 text-sm"
                  >
                    Exportar
                  </button>
                )}
                {hasPermission(cfg.resource, 'create') && (
                  <button
                    onClick={() => duplicateFlow(flow)}
                    title="Copia nodos/edges, categoría y skill tal cual — revisá asignaciones de usuario y empresas después"
                    className="text-gray-600 hover:text-gray-800 text-sm"
                  >
                    Duplicar
                  </button>
                )}
                {hasPermission(cfg.resource, 'delete') && (
                  <button
                    onClick={() => deleteFlow(flow.id)}
                    className="text-red-600 hover:text-red-800 text-sm"
                  >
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}

        {flows.length > 0 && filteredFlows.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            Ningún flujo coincide con los filtros.
          </div>
        )}

        {flows.length === 0 && !error && (
          <div className="text-center py-12 text-gray-500">
            No hay flujos configurados.{' '}
            {hasPermission(cfg.resource, 'create') && (
              <button
                onClick={() => router.push(`${cfg.base}/edit/?id=new`)}
                className="text-blue-600 hover:underline"
              >
                Crear el primero
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
