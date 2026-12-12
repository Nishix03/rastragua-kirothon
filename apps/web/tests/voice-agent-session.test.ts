import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestVoiceSession, voiceAgentConfig, VoiceAgentError } from '../src/features/assistant/voice-agent';

// Pedido de la Sesión de voz (contrato provisional) con fetch simulado.
const BASE = 'https://api.ejemplo.test/';
const SESSION = '6f1c2d3e-0000-4000-8000-000000000001';

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const spy = vi.fn(impl);
  vi.stubGlobal('fetch', spy);
  return spy;
}

async function caught(p: Promise<unknown>): Promise<VoiceAgentError> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(VoiceAgentError); return e as VoiceAgentError; }
  throw new Error('se esperaba un error');
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('requestVoiceSession', () => {
  it('200 con conversationToken devuelve una sesión WebRTC y envía el sessionId', async () => {
    const spy = stubFetch(async () => json(200, { conversationToken: 'tok-1', expiresAt: '2026-12-11T10:00:00Z' }));
    const s = await requestVoiceSession(SESSION, { baseUrl: BASE });
    expect(s).toEqual({ kind: 'token', conversationToken: 'tok-1', expiresAt: '2026-12-11T10:00:00Z' });
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('https://api.ejemplo.test/v1/surco/voice-session');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ sessionId: SESSION });
  });

  it('200 con signedUrl devuelve una sesión WebSocket', async () => {
    stubFetch(async () => json(200, { signedUrl: 'wss://agente.ejemplo.test/x?t=1' }));
    expect(await requestVoiceSession(SESSION, { baseUrl: BASE }))
      .toEqual({ kind: 'signed-url', signedUrl: 'wss://agente.ejemplo.test/x?t=1', expiresAt: undefined });
  });

  it('200 con una respuesta inválida es un fallo del servidor', async () => {
    stubFetch(async () => json(200, { signedUrl: 'http://no-ws', other: 1 }, { 'X-Request-Id': 'req-inv' }));
    const e = await caught(requestVoiceSession(SESSION, { baseUrl: BASE }));
    expect(e.code).toBe('server');
    expect(e.requestId).toBe('req-inv');
  });

  it('401 indica que la sesión de voz caducó', async () => {
    stubFetch(async () => json(401, { code: 'UNAUTHORIZED', message: 'x', requestId: 'req-401' }));
    const e = await caught(requestVoiceSession(SESSION, { baseUrl: BASE }));
    expect(e.code).toBe('expired');
    expect(e.requestId).toBe('req-401');
    expect(e.message).toMatch(/caducó/);
  });

  it('429 conserva el requestId del cuerpo api-v1', async () => {
    stubFetch(async () => json(429, { code: 'RATE_LIMITED', message: 'x', requestId: 'req-429' }, { 'X-Request-Id': 'cab' }));
    const e = await caught(requestVoiceSession(SESSION, { baseUrl: BASE }));
    expect(e.code).toBe('rate');
    expect(e.requestId).toBe('req-429');
    expect(e.message).toMatch(/Espera unos segundos/);
  });

  it('500 sin cuerpo usa la cabecera X-Request-Id', async () => {
    stubFetch(async () => new Response('fallo', { status: 500, headers: { 'X-Request-Id': 'req-500' } }));
    const e = await caught(requestVoiceSession(SESSION, { baseUrl: BASE }));
    expect(e.code).toBe('server');
    expect(e.requestId).toBe('req-500');
  });

  it('sin red es un error de conexión', async () => {
    stubFetch(async () => { throw new TypeError('Failed to fetch'); });
    expect((await caught(requestVoiceSession(SESSION, { baseUrl: BASE }))).code).toBe('network');
  });

  it('abortar la señal cancela el pedido', async () => {
    stubFetch((_url, init) => new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')));
    }));
    const ctrl = new AbortController();
    const p = requestVoiceSession(SESSION, { baseUrl: BASE, signal: ctrl.signal });
    ctrl.abort();
    expect((await caught(p)).code).toBe('aborted');
  });

  it('a los 10 s sin respuesta es un tiempo agotado', async () => {
    vi.useFakeTimers();
    stubFetch((_url, init) => new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')));
    }));
    const p = caught(requestVoiceSession(SESSION, { baseUrl: BASE }));
    await vi.advanceTimersByTimeAsync(10000);
    expect((await p).code).toBe('timeout');
  });
});

describe('voiceAgentConfig', () => {
  it('sin la ruta de sesión publicada (D2) el tiempo real queda desactivado aunque se pida', () => {
    expect(voiceAgentConfig({ agent: 'elevenlabs', apiBaseUrl: 'https://api' })).toEqual({ agent: 'local', baseUrl: 'https://api' });
  });

  it('solo `elevenlabs` con base y ruta publicada activa el agente real', () => {
    const ready = { routeReady: true };
    expect(voiceAgentConfig({ ...ready, agent: 'elevenlabs', apiBaseUrl: 'https://api' })).toEqual({ agent: 'elevenlabs', baseUrl: 'https://api' });
    expect(voiceAgentConfig({ ...ready, agent: 'elevenlabs', voiceBaseUrl: 'https://voz', apiBaseUrl: 'https://api' }).baseUrl).toBe('https://voz');
    expect(voiceAgentConfig({ ...ready, agent: 'otro', apiBaseUrl: 'https://api' }).agent).toBe('local');
    expect(voiceAgentConfig({ ...ready, agent: 'elevenlabs' }).agent).toBe('local');
  });
});
