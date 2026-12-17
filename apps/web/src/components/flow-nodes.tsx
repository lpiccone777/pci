'use client';

import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';

const nodeColors: Record<string, string> = {
  start: '#10b981',
  message: '#3b82f6',
  menu: '#8b5cf6',
  input: '#f59e0b',
  condition: '#ef4444',
  ticket_create: '#ec4899',
  ticket_query: '#ec4899',
  transfer_agent: '#6366f1',
  llm_query: '#14b8a6',
  delay: '#6b7280',
  variable: '#84cc16',
  webhook: '#f97316',
  end: '#991b1b',
  device_validation: '#0ea5e9',
  sms: '#22c55e',
  notification: '#eab308',
  voice_identify: '#0d9488',
  transfer_extension: '#7c3aed',
};

const nodeLabels: Record<string, string> = {
  start: 'Inicio',
  message: 'Mensaje',
  menu: 'Menú',
  input: 'Input',
  condition: 'Condición',
  ticket_create: 'Crear Ticket',
  ticket_query: 'Consultar Ticket',
  transfer_agent: 'Transferir',
  llm_query: 'Consultar LLM',
  delay: 'Delay',
  variable: 'Variable',
  webhook: 'Webhook',
  end: 'Fin',
  device_validation: 'Validar Dispositivo',
  sms: 'SMS',
  notification: 'Notificación',
};

function BaseNode({ id, data, type, children }: any) {
  const color = nodeColors[type] || '#6b7280';
  const label = nodeLabels[type] || type;
  const text = data?.text || '';

  return (
    <div
      className="rounded-lg shadow-md border-2 bg-white"
      style={{ borderColor: color, minWidth: 180, maxWidth: 240 }}
    >
      {/* Header */}
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        {label}
      </div>

      {/* Content */}
      <div className="p-2 text-sm text-gray-700">
        {text ? (
          <p className="line-clamp-3 text-xs">{text}</p>
        ) : (
          <p className="text-gray-400 text-xs italic">Sin texto</p>
        )}
        {children}
      </div>

      {/* Handles */}
      <Handle type="target" position={Position.Top} style={{ background: color }} />
      <Handle type="source" position={Position.Bottom} style={{ background: color }} />
    </div>
  );
}

export const StartNode = memo(({ id, data }: any) => (
  <div
    className="rounded-lg shadow-md border-2 bg-white"
    style={{ borderColor: '#10b981', minWidth: 200, maxWidth: 260 }}
  >
    {/* Header */}
    <div
      className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
      style={{ backgroundColor: '#10b981' }}
    >
      <div className="w-2 h-2 rounded-full bg-white/80" />
      Inicio / Identificación
    </div>

    {/* Content */}
    <div className="p-2 text-sm text-gray-700">
      <div className="text-xs text-gray-500 mb-1">Identifica usuario por teléfono</div>
      {data?.noGreeting ? (
        <p className="text-xs text-gray-400 italic">Sin saludo</p>
      ) : data?.text ? (
        <p className="text-xs line-clamp-2 text-gray-700">{data.text}</p>
      ) : (
        <p className="text-xs line-clamp-2 text-gray-400 italic">
          ¡Hola [nombre]! Bienvenido de nuevo.
        </p>
      )}
      <div className="mt-1 text-[10px] text-gray-400">
        Guarda: isKnownUser, userName, userPhone
      </div>
      {/* Show targets if configured */}
      <div className="mt-1 space-y-0.5">
        {data?.knownTargetNodeId && (
          <div className="text-[10px] text-green-600 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
            Conocido → {data.knownTargetNodeId.substring(0, 12)}...
          </div>
        )}
        {data?.unknownTargetNodeId && (
          <div className="text-[10px] text-orange-600 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
            Desconocido → {data.unknownTargetNodeId.substring(0, 12)}...
          </div>
        )}
      </div>
    </div>

    {/* Target handle (top) */}
    <Handle type="target" position={Position.Top} style={{ background: '#10b981' }} />

    {/* Source handles (bottom) - two exits */}
    <div className="relative h-3">
      <Handle
        type="source"
        id="known"
        position={Position.Bottom}
        style={{ background: '#22c55e', left: '25%' }}
      />
      <div
        className="absolute text-[9px] text-green-600 font-semibold"
        style={{ bottom: 4, left: '25%', transform: 'translateX(-50%)' }}
      >
        conocido
      </div>

      <Handle
        type="source"
        id="unknown"
        position={Position.Bottom}
        style={{ background: '#f97316', left: '75%' }}
      />
      <div
        className="absolute text-[9px] text-orange-600 font-semibold"
        style={{ bottom: 4, left: '75%', transform: 'translateX(-50%)' }}
      >
        desconocido
      </div>
    </div>
  </div>
));

/** Una salida del nodo *Identificar por voz* (espejo de `voice-identify-exits.ts` del backend). */
export type IdentifyExit = { kind: 'role' | 'pci_user' | 'external' | 'unknown'; roleId?: string; label?: string };

const FIXED_IDENTIFY_EXITS: IdentifyExit['kind'][] = ['pci_user', 'external', 'unknown'];

/** Nombre y color de las salidas fijas. */
export const IDENTIFY_EXIT_INFO: Record<Exclude<IdentifyExit['kind'], 'role'>, { label: string; color: string }> = {
  pci_user: { label: 'Usuarios de pci', color: '#22c55e' },
  external: { label: 'No están en pci', color: '#f59e0b' },
  unknown: { label: 'Desconocidos', color: '#f97316' },
};

/**
 * La lista de salidas del nodo, en orden: sin roles repetidos y con las tres fijas siempre (las
 * que falten, al final). Sin `data.exits` (nodos de antes): el orden de antes.
 */
export function identifyExits(raw: unknown): IdentifyExit[] {
  const out: IdentifyExit[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? (raw as any[]) : []) {
    if (item?.kind === 'role' && typeof item.roleId === 'string' && item.roleId && !seen.has(`role:${item.roleId}`)) {
      seen.add(`role:${item.roleId}`);
      out.push({ kind: 'role', roleId: item.roleId, label: item.label });
    } else if (FIXED_IDENTIFY_EXITS.includes(item?.kind) && !seen.has(item.kind)) {
      seen.add(item.kind);
      out.push({ kind: item.kind });
    }
  }
  for (const kind of FIXED_IDENTIFY_EXITS) if (!seen.has(kind)) out.push({ kind });
  return out;
}

/** Handle de cada salida: las fijas conservan los de antes (`recognized` / `unrecognized`). */
export function identifyExitHandle(exit: IdentifyExit): string {
  if (exit.kind === 'pci_user') return 'recognized';
  if (exit.kind === 'unknown') return 'unrecognized';
  if (exit.kind === 'external') return 'external';
  return `role:${exit.roleId}`;
}

/**
 * Identificar por voz (solo flujos de voz, contrato C52): pide documento o legajo y nombre y
 * apellido, los busca en InvGate y sale por la primera salida de su lista que aplica (un rol,
 * usuarios de pci, no están en pci, desconocidos), de arriba hacia abajo, como un menú.
 */
export const VoiceIdentifyNode = memo(({ data }: any) => {
  const color = nodeColors.voice_identify;
  const label = data?.idLabel === 'legajo' ? 'legajo' : 'documento';
  const exits = identifyExits(data?.exits);
  return (
    <div className="rounded-lg shadow-md border-2 bg-white" style={{ borderColor: color, minWidth: 200, maxWidth: 260 }}>
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        Identificar por voz
      </div>
      <div className="p-2 text-sm text-gray-700">
        <div className="text-xs text-gray-500">
          {data?.idLabel === 'nombre'
            ? 'Pide nombre y apellido · usuarios de la empresa'
            : `Pide ${label} + nombre y apellido · InvGate (${data?.idField || 'employee_number'})`}
        </div>
        <div className="mt-1 text-[10px] text-gray-400">
          {Number(data?.maxAttempts) > 0 ? data.maxAttempts : 2} intentos · Guarda: userName, userRole, userId
        </div>
        {/* Una fila por salida, con su handle a la derecha: gana la primera que aplica. */}
        <div className="mt-1 space-y-0.5">
          {exits.map((exit, i) => {
            const info = exit.kind === 'role' ? { label: `Rol: ${exit.label || exit.roleId}`, color } : IDENTIFY_EXIT_INFO[exit.kind];
            return (
              <div key={identifyExitHandle(exit)} className="relative text-xs text-gray-600 flex items-center gap-1 pr-1">
                <span className="w-4 h-4 rounded bg-gray-100 flex items-center justify-center text-[10px]">{i + 1}</span>
                <span className="truncate" style={{ color: info.color }}>
                  {info.label}
                </span>
                <Handle
                  type="source"
                  id={identifyExitHandle(exit)}
                  position={Position.Right}
                  style={{ background: info.color, top: '50%', right: -12, transform: 'translateY(-50%)' }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <Handle type="target" position={Position.Top} style={{ background: color }} />
    </div>
  );
});

/** Transferir a interno (solo voz): el voicebot transfiere la llamada y termina para el bot. */
export const TransferExtensionNode = memo(({ data }: any) => {
  const color = nodeColors.transfer_extension;
  return (
    <div className="rounded-lg shadow-md border-2 bg-white" style={{ borderColor: color, minWidth: 180, maxWidth: 240 }}>
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        Transferir a interno
      </div>
      <div className="p-2 text-xs text-gray-600">
        {data?.extension
          ? `${data.external ? 'Número externo' : 'Interno'} ${data.extension}`
          : data?.targetUserId
            ? 'Interno de una persona'
            : 'Sin interno elegido'}
        {data?.announce ? <div className="mt-1 text-[10px] text-gray-500">Aviso al agente: pendiente</div> : null}
        <div className="mt-1 text-[10px] text-gray-400">La salida solo se usa si no hay interno válido</div>
      </div>
      <Handle type="target" position={Position.Top} style={{ background: color }} />
      <Handle type="source" position={Position.Bottom} style={{ background: color }} />
    </div>
  );
});

export const MessageNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="message" />
));

export const MenuNode = memo(({ id, data }: any) => {
  const options = data?.options || [];
  const color = nodeColors.menu;

  return (
    <div
      className="rounded-lg shadow-md border-2 bg-white"
      style={{ borderColor: color, minWidth: 200, maxWidth: 280 }}
    >
      {/* Header */}
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        {nodeLabels.menu}
      </div>

      {/* Content */}
      <div className="p-2 text-sm text-gray-700">
        {data?.text && <p className="text-xs line-clamp-2">{data.text}</p>}
        {options.length > 0 && (
          <div className="mt-1 space-y-0.5">
            {/* Cada fila lleva su propio handle de salida, alineado a la derecha
                de esa fila — reemplaza el reparto por `left%` en Position.Bottom,
                que con muchas opciones dibujaba una escalera diagonal en vez de
                una lista prolija. */}
            {options.map((opt: any, i: number) => (
              <div
                key={opt.value ?? i}
                className="relative text-xs text-gray-500 flex items-center gap-1 pr-1"
              >
                <span className="w-4 h-4 rounded bg-gray-100 flex items-center justify-center text-[10px]">
                  {i + 1}
                </span>
                {opt.label}
                <Handle
                  type="source"
                  id={String(opt.value)}
                  position={Position.Right}
                  style={{
                    background: color,
                    top: '50%',
                    right: -12,
                    transform: 'translateY(-50%)',
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Target handle (top) */}
      <Handle type="target" position={Position.Top} style={{ background: color }} />

      {/* Sin opciones configuradas: una única salida abajo, como cualquier otro nodo. */}
      {options.length === 0 && (
        <Handle type="source" position={Position.Bottom} style={{ background: color }} />
      )}
    </div>
  );
});

export const InputNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="input">
    {data?.variableName && (
      <div className="mt-1 text-xs text-gray-500">
        Var: <span className="font-mono bg-gray-100 px-1 rounded">{data.variableName}</span>
      </div>
    )}
  </BaseNode>
));

const CONDITION_OPERATOR_LABELS: Record<string, string> = {
  equals: 'es igual a',
  not_equals: 'es distinto de',
  contains: 'contiene',
  exists: 'tiene valor',
  not_exists: 'no tiene valor',
};

export const ConditionNode = memo(({ id, data }: any) => {
  const color = nodeColors.condition;

  return (
    <div
      className="rounded-lg shadow-md border-2 bg-white"
      style={{ borderColor: color, minWidth: 200, maxWidth: 260 }}
    >
      {/* Header */}
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        {nodeLabels.condition}
      </div>

      {/* Content */}
      <div className="p-2 text-sm text-gray-700">
        {data?.compareVariable ? (
          <p className="text-xs font-mono">
            {data.compareVariable} {CONDITION_OPERATOR_LABELS[data.compareOperator] || 'es igual a'}
            {!['exists', 'not_exists'].includes(data.compareOperator) && data.compareValue
              ? ` "${data.compareValue}"`
              : ''}
          </p>
        ) : (
          <p className="text-gray-400 text-xs italic">Sin variable configurada</p>
        )}
      </div>

      {/* Target handle (top) */}
      <Handle type="target" position={Position.Top} style={{ background: color }} />

      {/* Source handles (bottom) - dos salidas fijas: afirmativo / negativo */}
      <div className="relative h-3">
        <Handle
          type="source"
          id="true"
          position={Position.Bottom}
          style={{ background: '#22c55e', left: '25%' }}
        />
        <div
          className="absolute text-[9px] text-green-600 font-semibold"
          style={{ bottom: 4, left: '25%', transform: 'translateX(-50%)' }}
        >
          afirmativo
        </div>

        <Handle
          type="source"
          id="false"
          position={Position.Bottom}
          style={{ background: '#ef4444', left: '75%' }}
        />
        <div
          className="absolute text-[9px] text-red-600 font-semibold"
          style={{ bottom: 4, left: '75%', transform: 'translateX(-50%)' }}
        >
          negativo
        </div>
      </div>
    </div>
  );
});

export const TicketCreateNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="ticket_create">
    {data?.subject && (
      <div className="mt-1 text-xs text-gray-500">Asunto: {data.subject}</div>
    )}
    {data?.category && (
      <div className="text-xs text-gray-500">Categoría: {data.category}</div>
    )}
    {data?.priority && (
      <div className="text-xs text-gray-500">Prioridad: {data.priority}</div>
    )}
    {data?.ticketType && (
      <div className="text-xs text-gray-500">Tipo: {data.ticketType}</div>
    )}
    {data?.text && (
      <div className="text-xs text-gray-500">Mensaje: {data.text}</div>
    )}
  </BaseNode>
));

export const TicketQueryNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="ticket_query">
    <div className="mt-1 text-xs text-gray-500">Lista los tickets abiertos del usuario</div>
  </BaseNode>
));

export const TransferAgentNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="transfer_agent" />
));

export const SmsNode = memo(({ id, data }: any) => {
  const recipients = data?.recipients || [];
  return (
    <BaseNode id={id} data={data} type="sms">
      {recipients.length > 0 && (
        <div className="mt-1 text-xs text-gray-500">
          {recipients.length} destinatario{recipients.length === 1 ? '' : 's'}
        </div>
      )}
    </BaseNode>
  );
});

export const LlmQueryNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="llm_query">
    {data?.systemPrompt && (
      <div className="mt-1 text-xs text-gray-500 line-clamp-1">Prompt configurado</div>
    )}
    {data?.extractVariables?.length > 0 && (
      <div className="mt-1 text-xs text-gray-500">
        {data.extractVariables.length} variable(s) a extraer
      </div>
    )}
  </BaseNode>
));

export const DelayNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="delay">
    {data?.seconds && (
      <div className="mt-1 text-xs text-gray-500">{data.seconds}s</div>
    )}
  </BaseNode>
));

export const VariableNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="variable">
    {data?.name && (
      <div className="mt-1 text-xs text-gray-500">
        {data.action === 'set' ? 'Set' : 'Get'} {data.name}
      </div>
    )}
  </BaseNode>
));

export const DeviceValidationNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="device_validation">
    <div className="mt-1 text-[10px] text-gray-400">
      Fingerprint teléfono+email. Transparente si ya está validado.
    </div>
  </BaseNode>
));

export const WebhookNode = memo(({ id, data }: any) => (
  <BaseNode id={id} data={data} type="webhook">
    {data?.url && (
      <div className="mt-1 text-xs text-gray-500 line-clamp-1">{data.url}</div>
    )}
    {data?.method && (
      <div className="text-xs text-gray-500">{data.method}</div>
    )}
  </BaseNode>
));

export const NotificationNode = memo(({ id, data }: any) => {
  const isLink = data?.buttonMode === 'link';
  return (
    <BaseNode id={id} data={data} type="notification">
      <div className="mt-1 inline-block bg-gray-100 text-gray-700 text-xs px-2 py-0.5 rounded">
        {isLink ? '🔗 ' : ''}
        {data?.buttonLabel || 'Continuar'}
      </div>
      {isLink && data?.buttonUrl && (
        <div className="mt-1 text-xs text-gray-500 line-clamp-1">{data.buttonUrl}</div>
      )}
      {!isLink && data?.expectsPhoto && (
        <div className="mt-1 text-xs text-gray-500">📷 una foto también avanza</div>
      )}
    </BaseNode>
  );
});

export const EndNode = memo(({ id, data }: any) => {
  const color = nodeColors.end;
  const text = data?.text || '';

  return (
    <div
      className="rounded-lg shadow-md border-2 bg-white"
      style={{ borderColor: color, minWidth: 180, maxWidth: 240 }}
    >
      <div
        className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
        style={{ backgroundColor: color }}
      >
        <div className="w-2 h-2 rounded-full bg-white/80" />
        {nodeLabels.end}
      </div>
      <div className="p-2 text-sm text-gray-700">
        {text ? (
          <p className="line-clamp-3 text-xs">{text}</p>
        ) : (
          <p className="text-gray-400 text-xs italic">Sin mensaje de cierre</p>
        )}
        <p className="mt-1 text-[10px] text-gray-400">Cierra la charla (retomable)</p>
      </div>
      {/* Sin handle de salida: es un nodo terminal. */}
      <Handle type="target" position={Position.Top} style={{ background: color }} />
    </div>
  );
});

export const SubflowNode = memo(({ id, data }: any) => (
  <div
    className="rounded-lg shadow-md border-2 bg-white"
    style={{ borderColor: '#06b6d4', minWidth: 180, maxWidth: 240 }}
  >
    <div
      className="text-white text-xs font-semibold px-2 py-1 rounded-t-md flex items-center gap-1"
      style={{ backgroundColor: '#06b6d4' }}
    >
      <div className="w-2 h-2 rounded-full bg-white/80" />
      Sub-flujo
    </div>
    <div className="p-2 text-sm text-gray-700">
      {data?.flowName ? (
        <p className="text-xs font-medium text-cyan-700">{data.flowName}</p>
      ) : data?.flowId ? (
        <p className="text-xs font-mono text-gray-500">{data.flowId.substring(0, 12)}...</p>
      ) : (
        <p className="text-xs text-gray-400 italic">Sin flujo asignado</p>
      )}
      {data?.entryNodeId && (
        <p className="text-[10px] text-gray-400 mt-1">Entrada: {data.entryNodeId.substring(0, 12)}...</p>
      )}
    </div>
    <Handle type="target" position={Position.Top} style={{ background: '#06b6d4' }} />
    <Handle type="source" position={Position.Bottom} style={{ background: '#06b6d4' }} />
  </div>
));
