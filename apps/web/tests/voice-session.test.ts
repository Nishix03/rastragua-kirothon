// Voz de Surco v1 sobre el cliente de Álvaro: WAV, corte de 25 s, errores del contrato con Retry-After,
// campos propuestos (D3), herramientas de cliente y elección de la sesión del Modo voz.
import scenario from '@contracts/scenario.example.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurcoApi, parseRetryAfter, SurcoNetworkError, SurcoRequestError } from '../src/features/assistant/surco-api';
import { encodeWav } from '../src/features/assistant/surco-voice';
import { describeSurcoError, whenBack } from '../src/features/assistant/voice-errors';
import { liveVoiceNotice } from '../src/features/assistant/live-voice';
import { voiceModeKind } from '../src/features/assistant/voice-mode';
import { createVoiceTools, explicitAnswer, type ProposalOutcome } from '../src/features/assistant/voice-tools';
import type { ConsoleActions, ConsoleSnapshot } from '../src/features/assistant/types';
import type { Parcel } from '../src/lib/types';

const BASE = 'https://api.ejemplo.test/';
const parcels = scenario.parcels as Parcel[];
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('WAV de la demo de transcripción (surco-voice.ts)', () => {
  it('cabecera PCM de 16 bits, mono, 16 kHz y como máximo 15 s', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() { return { length: 20 * 16_000, numberOfChannels: 2, getChannelData: () => new Float32Array(20 * 16_000).fill(0.5) }; }
    });
    const wav = Uint8Array.from(atob(await encodeWav(new Blob(['x']))), c => c.charCodeAt(0));
    const view = new DataView(wav.buffer);
    const text = (o: number) => String.fromCharCode(...wav.subarray(o, o + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint16(20, true)).toBe(1);        // PCM
    expect(view.getUint16(22, true)).toBe(1);        // mono
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(15 * 16_000 * 2);
    expect(wav.length).toBe(480_044);
    expect(view.getInt16(44, true)).toBe(Math.round(0.5 * 32767));
  });
});

describe('Cliente de Surco v1 (surco-api.ts)', () => {
  it('corta a los 25 s (D6) con un error de tiempo, no a los 31', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')));
    })));
    const p = createSurcoApi(BASE).chat('a', new AbortController().signal).catch(x => x);
    await vi.advanceTimersByTimeAsync(25_000);
    const e = await p;
    expect(e).toBeInstanceOf(SurcoNetworkError);
    expect(e.reason).toBe('timeout');
  });

  it('cancelar desde fuera no es un corte', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')));
    })));
    const c = new AbortController();
    const p = createSurcoApi(BASE).chat('a', c.signal).catch(x => x);
    c.abort();
    expect((await p).reason).toBe('aborted');
  });

  it('errores con code, requestId y Retry-After; el gateway sin cuerpo', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(429, { code: 'DEMO_QUOTA_EXCEEDED', message: 'x', requestId: 'SrCo4' }, { 'Retry-After': '32400', 'X-Request-Id': 'SrCo4' }))
      .mockResolvedValueOnce(new Response('', { status: 504, headers: { 'X-Request-Id': 'gw-1' } })));
    const api = createSurcoApi(BASE);
    expect(await api.chat('a', new AbortController().signal).catch(x => x)).toMatchObject({ status: 429, code: 'DEMO_QUOTA_EXCEEDED', requestId: 'SrCo4', retryAfter: 32400 });
    const gw = await api.chat('a', new AbortController().signal).catch(x => x);
    expect(gw).toBeInstanceOf(SurcoRequestError);
    expect(gw).toMatchObject({ status: 504, code: undefined, requestId: 'gw-1' });
  });

  it('Retry-After admite segundos y fecha HTTP', () => {
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter(new Date(Date.UTC(2026, 11, 12, 0, 0, 0)).toUTCString(), Date.UTC(2026, 11, 11, 23, 0, 0))).toBe(3600);
    expect(parseRetryAfter(null)).toBeUndefined();
  });

  it('lee citations y suggestedAction (D3) solo con la forma del contrato', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(200, { text: 'P01 primero', speechToken: 't', grounded: true, citations: ['p01', 7, 'p01'], suggestedAction: { type: 'SCHEDULE_INSPECTION', parcelId: 'p01', requiresConfirmation: true } }))
      .mockResolvedValueOnce(json(200, { text: 'x', suggestedAction: { type: 'SCHEDULE_INSPECTION', parcelId: 'p01', requiresConfirmation: false } })));
    const api = createSurcoApi(BASE);
    expect(await api.chat('a', new AbortController().signal)).toEqual({
      text: 'P01 primero', speechToken: 't', grounded: true, citations: ['p01'],
      suggestedAction: { type: 'SCHEDULE_INSPECTION', parcelId: 'p01', requiresConfirmation: true },
    });
    expect(await api.chat('b', new AbortController().signal)).toEqual({ text: 'x', speechToken: undefined });
  });
});

describe('Errores accionables (voice-errors.ts)', () => {
  const now = new Date('2026-12-11T10:00:00-05:00');
  const err = (status: number, code?: string, retryAfter?: number) => new SurcoRequestError(status, code, 'req-1', retryAfter);

  it('la conversación distingue el límite diario de una pausa breve sin cambiar de voz', () => {
    const quota = liveVoiceNotice(err(429, 'DEMO_QUOTA_EXCEEDED', 3600), now);
    expect(quota).toContain(whenBack(3600, now));
    expect(quota).toContain('seguir por escrito');
    expect(liveVoiceNotice(err(429, undefined, 12))).toContain('Espera 12 s');
    expect(liveVoiceNotice(err(429))).toContain('Espera unos segundos');
  });

  it('cuota de la demo: dice cuándo vuelve y sigue por escrito', () => {
    const f = describeSurcoError(err(429, 'DEMO_QUOTA_EXCEEDED', 9 * 3600), 'chat', now);
    expect(f).toMatchObject({ fatal: true, retry: false, requestId: 'req-1' });
    expect(f.message).toContain(`Vuelve a estar disponible ${whenBack(9 * 3600, now)}`);
    expect(f.message).toMatch(/en unas 9 h/);
  });

  it.each([
    [err(429), 'transcribe', /Espera unos segundos/],
    [err(504), 'chat', /pasajero/],
    [err(503, 'DEMO_QUOTA_UNAVAILABLE', 5), 'chat', /en 5 s/],
    [err(503, 'SURCO_UNAVAILABLE'), 'transcribe', /no está disponible/],
    [new SurcoNetworkError('timeout'), 'chat', /más de 25 segundos/],
    [new SurcoNetworkError('network'), 'transcribe', /conexión/],
  ] as const)('transitorio con Reintentar (%#)', (error, stage, message) => {
    const f = describeSurcoError(error, stage, now);
    expect(f.message).toMatch(message);
    expect(f.retry).toBe(true);
    expect(f.fatal).toBe(false);
  });

  it.each([
    ['INVALID_AUDIO_FORMAT', 415, /formato/],
    ['INVALID_AUDIO_TYPE', 415, /formato/],
    ['PAYLOAD_TOO_LARGE', 413, /15 segundos/],
    ['SURCO_PROVIDER_ERROR', 502, /transcribir/],
    ['TRANSCRIPTION_FAILED', 502, /transcribir/],
  ])('audio %s: ofrece escribir la pregunta', (code, status, message) => {
    const f = describeSurcoError(err(status, code), 'transcribe', now);
    expect(f.message).toMatch(message);
    expect(f.write).toBe(true);
    expect(f.requestId).toBe('req-1');
  });

  it('micrófono denegado o ausente', () => {
    expect(describeSurcoError(new DOMException('x', 'NotAllowedError'), 'microphone')).toMatchObject({ code: 'microphone', fatal: true });
    expect(describeSurcoError(new DOMException('x', 'NotFoundError'), 'microphone')).toMatchObject({ code: 'no-microphone', fatal: true });
  });
});

describe('Herramientas de cliente (21.3)', () => {
  function host(snapshot: ConsoleSnapshot) {
    const actions = { selectParcel: vi.fn(), setLayer: vi.fn(), reveal: vi.fn(), scheduleInspection: vi.fn(async (_id: string) => ({ ok: true as const })) } satisfies ConsoleActions;
    let decide: (o: ProposalOutcome) => void = () => { };
    const propose = vi.fn((_ids: string[]) => new Promise<ProposalOutcome>(r => { decide = r; }));
    const tools = createVoiceTools({ getSnapshot: () => snapshot, actions: () => actions, propose, awaiting: () => false, answer: () => false });
    return { tools, actions, propose, decide: (o: ProposalOutcome) => decide(o) };
  }
  const snapshot: ConsoleSnapshot = { mode: 'live', scenarioName: scenario.name, parcels, selectedId: null, scheduledIds: ['p02'], layers: { water: true, rain: true, drainage: true }, pending: false };

  it('validan los parámetros y proposeSchedule nunca programa por su cuenta', async () => {
    const { tools, actions, propose, decide } = host(snapshot);
    expect(tools.selectParcel({ parcelId: 'p03' })).toMatch(/P03/);
    expect(actions.selectParcel).toHaveBeenCalledWith('p03');
    expect(tools.selectParcel({ parcelId: 'zz' })).toMatch(/^ERROR/);
    expect(tools.reveal({ target: 'queue' })).toMatch(/cola/);
    expect(tools.reveal({ target: 'x' })).toMatch(/^ERROR/);
    expect(tools.setLayer({ layer: 'rain', visible: false })).toMatch(/oculta/);
    expect(actions.setLayer).toHaveBeenCalledWith('rain', false);
    expect(JSON.parse(tools.getConsoleState())).toMatchObject({ ready: true, scheduled: ['p02'], awaitingConfirmation: false });
    expect(await tools.proposeSchedule({ parcelIds: ['p02'] })).toMatch(/^ERROR/);
    const p = tools.proposeSchedule({ parcelIds: ['p01', 'p02', 'zz'] });
    expect(propose).toHaveBeenCalledWith(['p01']);
    expect(actions.scheduleInspection).not.toHaveBeenCalled();
    decide({ outcome: 'cancelled' });
    expect(await p).toMatch(/canceló/);
  });

  it('solo un «sí» o un «no» explícitos y cortos responden a la tarjeta', () => {
    expect(explicitAnswer('Sí')).toBe(true);
    expect(explicitAnswer('sí, confirmo')).toBe(true);
    expect(explicitAnswer('No, todavía no')).toBe(false);
    expect(explicitAnswer('¿Por qué la parcela uno tiene prioridad alta si no hay lluvia?')).toBeNull();
  });
});

describe('Sesión del Modo voz', () => {
  it('por turnos con API, simulada sin ella y nunca en tiempo real sin la ruta (D2)', () => {
    expect(voiceModeKind({ hasSurcoApi: true })).toBe('turns');
    expect(voiceModeKind({ hasSurcoApi: false })).toBe('local');
    expect(voiceModeKind({ hasSurcoApi: true, agent: 'elevenlabs', baseUrl: BASE, sessionId: 's' })).toBe('turns');
    expect(voiceModeKind({ hasSurcoApi: true, agent: 'elevenlabs', baseUrl: BASE, sessionId: 's', routeReady: true })).toBe('realtime');
  });
});
