/*
  Modo voz de Surco: interfaz común de la Sesión de voz.

  La vista (`VoiceModeView`) solo conoce `VoiceSessionHandle`. Detrás hay tres implementaciones:
    - 'turns':    voz por turnos sobre /v1/surco/{transcribe,chat,speech} (voice-turns.ts). Es el modo del
                  contrato Surco v1 (PROVISIONAL, D2).
    - 'local':    grabación, reconocimiento y síntesis del navegador con el motor local (voice-turns.ts).
                  Siempre `simulated: true`; la vista lo rotula como «Modo voz simulado».
    - 'realtime': ElevenLabs Agents en tiempo real (voice-realtime.ts). DESACTIVADO: no existe la ruta de
                  sesión (D2). Solo se usa con PUBLIC_VOICE_AGENT=elevenlabs y la ruta publicada.

  Las sesiones por turnos exponen además `turns` (TurnControls) y `turn` en el snapshot: grabar, revisar y
  editar el texto transcrito, enviarlo, reintentar o escribir en lugar de hablar.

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

/** `ready` y `review` solo los usan las sesiones por turnos: lista para grabar y revisando el texto. */
export type VoiceSessionStatus = 'connecting' | 'ready' | 'listening' | 'thinking' | 'review' | 'speaking' | 'ended' | 'error';
export type VoiceSessionKind = 'realtime' | 'turns' | 'local';

export interface VoiceTranscriptLine {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** false mientras la frase está en curso (transcripción parcial). */
  final: boolean;
  /** Parcelas citadas por la respuesta (D3) o deducidas por el motor local, con su etiqueta visible. */
  citations?: { id: string; label: string }[];
  /** De dónde sale una respuesta de Surco: el agente (AgentCore) o la guía local. */
  source?: 'agent' | 'local';
  /** Texto de usuario simulado (sin reconocimiento real). */
  simulated?: boolean;
}

/** Códigos de voice-agent.ts más los propios del navegador. */
export type VoiceSessionErrorCode = VoiceAgentErrorCode | 'microphone' | 'no-microphone' | 'unsupported' | 'disconnected' | 'quota' | 'forbidden';

export interface VoiceSessionError {
  code: VoiceSessionErrorCode;
  message: string;
  requestId?: string;
}

/** Aviso recuperable de un turno: la sesión sigue abierta y ofrece qué hacer. */
export interface VoiceNotice {
  code: string;
  message: string;
  requestId?: string;
  /** Ofrece «Reintentar» (repite el último paso: transcribir, preguntar o leer). */
  retry?: boolean;
  /** Ofrece «Escribir la pregunta» en lugar de hablar. */
  write?: boolean;
  /** Aviso informativo (p. ej. respuesta solo en texto): no es un error. */
  info?: boolean;
}

export type TurnPhase = 'ready' | 'requesting' | 'recording' | 'transcribing' | 'review' | 'answering' | 'speaking';

export interface TurnState {
  readonly phase: TurnPhase;
  /** Texto transcrito o escrito, editable antes de enviarlo. */
  readonly draft: string;
  /** El texto en revisión es de ejemplo (sin reconocimiento real). */
  readonly simulatedDraft: boolean;
  readonly seconds: number;
  readonly limit: number;
  readonly notice?: VoiceNotice;
}

export interface VoiceSessionState {
  readonly status: VoiceSessionStatus;
  readonly muted: boolean;
  readonly transcript: readonly VoiceTranscriptLine[];
  readonly error?: VoiceSessionError;
  /** Solo en las sesiones por turnos. */
  readonly turn?: TurnState;
}

/** Controles de las sesiones por turnos. */
export interface TurnControls {
  /** Pide el micrófono y graba hasta `limit` segundos. */
  record(): void;
  /** Para la grabación y la transcribe. */
  stopRecording(): void;
  /** Descarta la grabación o cancela la petición en curso. */
  cancel(): void;
  setDraft(text: string): void;
  /** Envía el texto revisado a Surco. */
  send(): void;
  /** Pasa a escribir la pregunta en lugar de hablar. */
  write(): void;
  retry(): void;
  dismissNotice(): void;
}

export interface VoiceSessionHandle extends VoiceSessionState {
  readonly kind: VoiceSessionKind;
  /** true en el Modo voz simulado: la vista lo rotula como tal. */
  readonly simulated: boolean;
  /** Solo en las sesiones por turnos ('turns' y 'local'). */
  readonly turns?: TurnControls;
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
