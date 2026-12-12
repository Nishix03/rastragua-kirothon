/*
  Audio del Modo voz simulado (sin API de Surco): grabación con el micrófono para el nivel de la onda,
  medidor de volumen de un MediaStream y lectura con speechSynthesis.
  La captura WAV de Surco v1 vive en surco-voice.ts (Álvaro); aquí no se duplica.
  - El volumen sale de un AnalyserNode; si el navegador no tiene AudioContext, vale 0.
  - `cancel()`/`stop()` paran las pistas del micrófono y cierran el AudioContext.
*/

/** Límite de una pregunta, igual que la demo de transcripción. */
export const MAX_TURN_SECONDS = 15;

export type MicrophoneErrorCode = 'microphone' | 'no-microphone' | 'unsupported';

export class MicrophoneError extends Error {
  constructor(readonly code: MicrophoneErrorCode, message: string) {
    super(message);
    this.name = 'MicrophoneError';
  }
}

export const microphoneMessages: Record<MicrophoneErrorCode, string> = {
  microphone: 'No tengo permiso para usar el micrófono. Actívalo desde el candado de la barra de direcciones o sigue por escrito en el chat.',
  'no-microphone': 'No encuentro ningún micrófono. Conecta uno y vuelve a intentarlo, o sigue por escrito en el chat.',
  unsupported: 'Este navegador no permite grabar audio. Sigue por escrito en el chat.',
};

type AudioContextCtor = typeof AudioContext;

const audioContextCtor = (): AudioContextCtor | undefined => typeof window === 'undefined' ? undefined
  : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;

/** Nivel RMS de un analizador, de 0 a 1 con una curva que da vida a las voces bajas. */
function levelOf(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.min(1, Math.sqrt(sum / buffer.length) * 4);
}

/** Medidor de volumen de un MediaStream (el de la grabación de Surco). Devuelve leer y cerrar. */
export function meterFor(stream: MediaStream): { level: () => number; close: () => void } {
  try {
    const Ctor = audioContextCtor();
    if (!Ctor) return { level: () => 0, close: () => { } };
    const context = new Ctor();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const buffer = new Float32Array(analyser.fftSize);
    context.createMediaStreamSource(stream).connect(analyser);
    let closed = false;
    return { level: () => (closed ? 0 : levelOf(analyser, buffer)), close: () => { closed = true; void context.close().catch(() => { }); } };
  } catch {
    return { level: () => 0, close: () => { } };
  }
}

export function canRecordAudio(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

export interface Recording {
  /** Para la grabación y devuelve el audio. */
  stop(): Promise<Blob>;
  /** Descarta la grabación y libera el micrófono. */
  cancel(): void;
  level(): number;
  readonly stream: MediaStream;
}

/** Pide el micrófono y empieza a grabar. Lanza MicrophoneError con un mensaje accionable. */
export async function startRecording(): Promise<Recording> {
  if (!canRecordAudio()) throw new MicrophoneError('unsupported', microphoneMessages.unsupported);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
      throw new MicrophoneError('no-microphone', microphoneMessages['no-microphone']);
    }
    throw new MicrophoneError('microphone', microphoneMessages.microphone);
  }
  const stopTracks = () => stream.getTracks().forEach(t => { try { t.stop(); } catch { /* ya parada */ } });
  let recorder: MediaRecorder;
  try { recorder = new MediaRecorder(stream); } catch { stopTracks(); throw new MicrophoneError('unsupported', microphoneMessages.unsupported); }

  let context: AudioContext | undefined;
  let analyser: AnalyserNode | undefined;
  let buffer: Float32Array<ArrayBuffer> | undefined;
  try {
    const Ctor = audioContextCtor();
    if (Ctor) {
      context = new Ctor();
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      buffer = new Float32Array(analyser.fftSize);
      context.createMediaStreamSource(stream).connect(analyser);
    }
  } catch { analyser = undefined; }

  const chunks: Blob[] = [];
  recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    stopTracks();
    void context?.close().catch(() => { /* ya cerrado */ });
  };
  recorder.start();

  return {
    stream,
    level: () => (released || !analyser || !buffer ? 0 : levelOf(analyser, buffer)),
    stop: () => new Promise<Blob>(resolve => {
      const done = () => { release(); resolve(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' })); };
      if (recorder.state === 'inactive') { done(); return; }
      recorder.onstop = done;
      try { recorder.stop(); } catch { done(); }
    }),
    cancel: () => {
      recorder.onstop = null;
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* ignorado */ }
      chunks.length = 0;
      release();
    },
  };
}

/** Lee con la síntesis del navegador. Resuelve al terminar o al abortar. Sin soporte, rechaza. */
export function speakWithSynthesis(text: string, options: { signal?: AbortSignal; onStart?: () => void } = {}): Promise<void> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.reject(new Error('unsupported'));
  if (options.signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-PE';
    const voices = synth.getVoices?.() ?? [];
    utterance.voice = voices.find(v => v.lang === 'es-PE') ?? voices.find(v => v.lang?.startsWith('es')) ?? null;
    let settled = false;
    // Algunos navegadores sin voces instaladas nunca emiten `end`: un tope según la longitud evita quedarse colgado.
    const guard = setTimeout(() => done(), Math.min(30_000, 2500 + text.length * 90));
    const done = () => { if (settled) return; settled = true; clearTimeout(guard); options.signal?.removeEventListener('abort', stop); resolve(); };
    const stop = () => { synth.cancel(); done(); };
    utterance.onstart = () => options.onStart?.();
    utterance.onend = done;
    utterance.onerror = done;
    options.signal?.addEventListener('abort', stop, { once: true });
    synth.cancel();
    synth.speak(utterance);
  });
}
