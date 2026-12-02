import type { VoiceProgress, VoiceProgressFn } from '../conversations/conversations.service';

/** Cada cuánto, sin otro aviso, pci repite un `progress` mientras arma la respuesta (C69). */
export const VOICE_HEARTBEAT_MS = 3000;
/** `expectedMs` del heartbeat: un poco más que el intervalo, así el voicebot no vence entre dos. */
export const VOICE_HEARTBEAT_EXPECTED_MS = 4000;

export interface VoiceHeartbeat {
  /** Para enhebrar hasta los nodos en lugar del emisor: avisa y reinicia la cuenta del heartbeat. */
  progress: VoiceProgressFn;
  stop(): void;
}

/**
 * Heartbeat de un turno de voz (contrato §5.5, C69): si pasan `everyMs` sin ningún `progress`,
 * repite el último motivo (o `working` si no hubo) con `expectedMs` 4000. Cubre los pasos de pci
 * que no avisan solos (clasificador de menú, extractor, confirmaciones) y la espera en la cola de
 * la llamada. El tope sigue siendo el del voicebot (`VOICEBOT_TURN_TIMEOUT_MAX_MS`).
 */
export function startVoiceHeartbeat(emit: VoiceProgressFn, everyMs = VOICE_HEARTBEAT_MS): VoiceHeartbeat {
  let last: Pick<VoiceProgress, 'reason' | 'label'> = { reason: 'working' };
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(beat, everyMs);
    timer.unref?.();
  };
  const beat = () => {
    if (stopped) return;
    emit({ reason: last.reason, ...(last.label ? { label: last.label } : {}), expectedMs: VOICE_HEARTBEAT_EXPECTED_MS });
    arm();
  };
  arm();
  return {
    progress: (progress) => {
      if (stopped) return;
      last = { reason: progress.reason, ...(progress.label ? { label: progress.label } : {}) };
      emit(progress);
      arm();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
