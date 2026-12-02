import { startVoiceHeartbeat, VOICE_HEARTBEAT_EXPECTED_MS } from './voice-heartbeat';

describe('startVoiceHeartbeat (C69)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('sin avisos, manda working cada intervalo hasta que se para', () => {
    const emit = jest.fn();
    const hb = startVoiceHeartbeat(emit, 3000);
    jest.advanceTimersByTime(2999);
    expect(emit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(emit).toHaveBeenLastCalledWith({ reason: 'working', expectedMs: VOICE_HEARTBEAT_EXPECTED_MS });
    jest.advanceTimersByTime(3000);
    expect(emit).toHaveBeenCalledTimes(2);
    hb.stop();
    jest.advanceTimersByTime(10_000);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('un aviso propio sale tal cual, reinicia la cuenta y el heartbeat repite su motivo', () => {
    const emit = jest.fn();
    const hb = startVoiceHeartbeat(emit, 3000);
    jest.advanceTimersByTime(2000);
    hb.progress({ reason: 'source', label: 'la base de soporte', expectedMs: 12000 });
    expect(emit).toHaveBeenLastCalledWith({ reason: 'source', label: 'la base de soporte', expectedMs: 12000 });
    jest.advanceTimersByTime(2999);
    expect(emit).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(emit).toHaveBeenLastCalledWith({ reason: 'source', label: 'la base de soporte', expectedMs: VOICE_HEARTBEAT_EXPECTED_MS });
    hb.stop();
  });

  it('parado, ni los avisos propios salen', () => {
    const emit = jest.fn();
    const hb = startVoiceHeartbeat(emit, 3000);
    hb.stop();
    hb.progress({ reason: 'ticket', expectedMs: 5000 });
    jest.advanceTimersByTime(10_000);
    expect(emit).not.toHaveBeenCalled();
  });
});
