/*
  Modo voz de Surco: interfaz común de la Sesión de voz.

  La vista (`VoiceModeView`) solo conoce `VoiceSessionHandle`. Detrás hay tres implementaciones posibles,
  que llegan en las tareas 21.3 a 21.5:
    - 'realtime': ElevenLabs Agents en tiempo real, si Álvaro publica la ruta voice-session (voice-agent.ts).
    - 'turns':    voz por turnos sobre /v1/surco/transcribe, /v1/surco/chat y /v1/surco/speech.
    - 'local':    reconocimiento y síntesis del navegador con el motor local. Siempre `simulated: true`.

  Reglas para quien implemente una sesión:
    - `getSnapshot()` devuelve un objeto inmutable que cambia de identidad en cada cambio de estado, para
      usarlo con `useSyncExternalStore`. Las propiedades `status`, `muted`, `transcript` y `error` del
      propio handle reflejan el último snapshot.
    - Los volúmenes NO forman parte del snapshot: la vista los lee en cada fotograma y no deben provocar
      renders. Devuelven 0 a 1 y 0 si no hay audio.
    - `transcript` se actualiza por `id`: una línea parcial (`final: false`) se sustituye por su versión
      final con el mismo `id`.
    - `end()` es idempotente, cierra la conversación, libera el micrófono y deja `status: 'ended'`.
      Un fallo deja `status: 'error'` con `error` y también libera el micrófono.
    - `interrupt()` solo tiene efecto mientras `status === 'speaking'`: corta la voz de Surco y vuelve a escuchar.
*/
import type { VoiceAgentErrorCode } from './voice-agent';

export type VoiceSessionStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';
export type VoiceSessionKind = 'realtime' | 'turns' | 'local';

export interface VoiceTranscriptLine {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** false mientras la frase está en curso (transcripción parcial). */
  final: boolean;
}

/** Códigos de voice-agent.ts más los propios del navegador. */
export type VoiceSessionErrorCode = VoiceAgentErrorCode | 'microphone' | 'unsupported' | 'disconnected';

export interface VoiceSessionError {
  code: VoiceSessionErrorCode;
  message: string;
  requestId?: string;
}

export interface VoiceSessionState {
  readonly status: VoiceSessionStatus;
  readonly muted: boolean;
  readonly transcript: readonly VoiceTranscriptLine[];
  readonly error?: VoiceSessionError;
}

export interface VoiceSessionHandle extends VoiceSessionState {
  readonly kind: VoiceSessionKind;
  /** true en el Modo voz simulado: la vista lo rotula como tal. */
  readonly simulated: boolean;
  getSnapshot(): VoiceSessionState;
  /** Avisa de cualquier cambio del snapshot. Devuelve la función para darse de baja. */
  subscribe(listener: () => void): () => void;
  /** Volumen del micrófono, 0 a 1. */
  getInputVolume(): number;
  /** Volumen de la voz de Surco, 0 a 1. */
  getOutputVolume(): number;
  setMuted(muted: boolean): void;
  interrupt(): void;
  end(): void;
}

/** Base reutilizable por las implementaciones: guarda el snapshot y avisa a los suscriptores. */
export class VoiceSessionStore {
  private state: VoiceSessionState;
  private readonly listeners = new Set<() => void>();

  constructor(initial: Partial<VoiceSessionState> = {}) {
    this.state = { status: 'connecting', muted: false, transcript: [], ...initial };
  }

  get = (): VoiceSessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  set(patch: Partial<VoiceSessionState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(fn => fn());
  }

  /** Añade una línea o sustituye la que tenga el mismo id. */
  upsertLine(line: VoiceTranscriptLine): void {
    const list = this.state.transcript;
    const i = list.findIndex(l => l.id === line.id);
    const next = i === -1 ? [...list, line] : list.map((l, k) => (k === i ? line : l));
    this.set({ transcript: next });
  }
}

export interface FakeVoiceSessionOptions {
  kind?: VoiceSessionKind;
  simulated?: boolean;
  status?: VoiceSessionStatus;
  muted?: boolean;
  transcript?: VoiceTranscriptLine[];
}

/** Sesión controlable para pruebas y para ver la vista sin audio. */
export interface FakeVoiceSession extends VoiceSessionHandle {
  setStatus(status: VoiceSessionStatus): void;
  /** Añade o sustituye (mismo id) una línea. Devuelve el id usado. */
  say(role: VoiceTranscriptLine['role'], text: string, options?: { id?: string; final?: boolean }): string;
  setVolumes(input: number, output: number): void;
  fail(error: VoiceSessionError): void;
  /** Llamadas recibidas, para comprobarlas en las pruebas. */
  readonly calls: { setMuted: boolean[]; interrupt: number; end: number };
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function createFakeVoiceSession(options: FakeVoiceSessionOptions = {}): FakeVoiceSession {
  const store = new VoiceSessionStore({
    status: options.status ?? 'connecting',
    muted: options.muted ?? false,
    transcript: options.transcript ?? [],
  });
  let input = 0;
  let output = 0;
  let seq = 0;
  const calls = { setMuted: [] as boolean[], interrupt: 0, end: 0 };
  const closed = () => store.get().status === 'ended' || store.get().status === 'error';

  return {
    kind: options.kind ?? 'local',
    simulated: options.simulated ?? (options.kind ?? 'local') === 'local',
    get status() { return store.get().status; },
    get muted() { return store.get().muted; },
    get transcript() { return store.get().transcript; },
    get error() { return store.get().error; },
    calls,
    getSnapshot: store.get,
    subscribe: store.subscribe,
    getInputVolume: () => (store.get().muted ? 0 : input),
    getOutputVolume: () => output,
    setMuted(muted) {
      calls.setMuted.push(muted);
      if (!closed()) store.set({ muted });
    },
    interrupt() {
      calls.interrupt += 1;
      if (store.get().status !== 'speaking') return;
      output = 0;
      store.set({ status: 'listening' });
    },
    end() {
      calls.end += 1;
      if (closed()) return;
      input = 0; output = 0;
      store.set({ status: 'ended' });
    },
    setStatus(status) { store.set({ status }); },
    say(role, text, opts = {}) {
      const id = opts.id ?? `fake-${++seq}`;
      store.upsertLine({ id, role, text, final: opts.final ?? true });
      return id;
    },
    setVolumes(i, o) { input = clamp01(i); output = clamp01(o); },
    fail(error) {
      input = 0; output = 0;
      store.set({ status: 'error', error });
    },
  };
}
