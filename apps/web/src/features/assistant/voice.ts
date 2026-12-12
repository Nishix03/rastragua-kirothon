/*
  Voz local de Surco (respaldo sin API): transcribir lo que se graba y leer en voz alta las respuestas.

  - Graba de verdad con el micrófono. La transcripción sale del reconocimiento del navegador
    (SpeechRecognition) si existe; si no, devuelve un texto de ejemplo rotulado como simulado.
  - La lectura usa la síntesis del navegador (speechSynthesis).

  La voz real de Surco (transcripción, lectura con ElevenLabs y Modo voz) usa la API de Surco v1
  (`/v1/surco/*`) a través de surco-api.ts y surco-voice.ts, y el panel la elige siempre que hay
  PUBLIC_SURCO_API_BASE_URL. El adaptador `api` antiguo llamaba a `/v1/assistant/*`, rutas que no
  existen en el contrato: se retiró. Con `PUBLIC_VOICE_MODE=api` se usa este respaldo local y se avisa
  en la consola del navegador.
*/

export type VoiceMode = 'fixture' | 'api';
export type VoiceErrorCode = 'permission' | 'unsupported' | 'network' | 'rate' | 'server' | 'timeout' | 'empty' | 'aborted';

export class VoiceError extends Error {
  constructor(readonly code: VoiceErrorCode, message: string, readonly requestId?: string) {
    super(message);
    this.name = 'VoiceError';
  }
}

export interface Transcript { text: string; simulated: boolean }

export interface VoiceAdapter {
  readonly mode: VoiceMode;
  /** `hint`: lo que el reconocimiento del navegador escuchó en paralelo (solo lo usa `fixture`). */
  transcribe(audio: Blob, options?: { signal?: AbortSignal; hint?: string }): Promise<Transcript>;
  /** Resuelve cuando termina de hablar. Abortar la señal detiene la reproducción y resuelve sin error. */
  speak(text: string, options?: { signal?: AbortSignal; onStart?: () => void }): Promise<void>;
}

export const SAMPLE_TRANSCRIPT = '¿Qué parcela reviso primero?';

const messages: Record<VoiceErrorCode, string> = {
  permission: 'No tengo permiso para usar el micrófono. Actívalo desde el candado de la barra de direcciones y vuelve a intentarlo.',
  unsupported: 'Este navegador no permite grabar audio. Puedes escribir la pregunta.',
  network: 'No se pudo conectar con el servicio de voz. Revisa la conexión e inténtalo de nuevo.',
  rate: 'Hay muchas solicitudes de voz ahora mismo. Espera unos segundos e inténtalo de nuevo.',
  server: 'El servicio de voz falló. Inténtalo de nuevo; si sigue fallando, escribe la pregunta.',
  timeout: 'El servicio de voz tardó demasiado. Inténtalo de nuevo.',
  empty: 'No se entendió nada en la grabación. Habla más cerca del micrófono e inténtalo de nuevo.',
  aborted: 'Se canceló la operación de voz.',
};
export const voiceMessage = (code: VoiceErrorCode) => messages[code];

/** Lee con la síntesis del navegador. Sin soporte, lanza `unsupported`. */
function speakWithBrowser(text: string, options: { signal?: AbortSignal; onStart?: () => void } = {}): Promise<void> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    return Promise.reject(new VoiceError('unsupported', 'Este navegador no puede leer en voz alta.'));
  }
  return new Promise(resolve => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-PE';
    const voices = synth.getVoices?.() ?? [];
    utterance.voice = voices.find(v => v.lang === 'es-PE') ?? voices.find(v => v.lang?.startsWith('es')) ?? null;
    utterance.rate = 1;
    const done = () => { options.signal?.removeEventListener('abort', stop); resolve(); };
    const stop = () => { synth.cancel(); done(); };
    utterance.onstart = () => options.onStart?.();
    utterance.onend = done;
    utterance.onerror = done;
    options.signal?.addEventListener('abort', stop, { once: true });
    synth.cancel();
    synth.speak(utterance);
  });
}

export function createFixtureVoice(): VoiceAdapter {
  return {
    mode: 'fixture',
    async transcribe(audio, options = {}) {
      if (options.signal?.aborted) throw new VoiceError('aborted', messages.aborted);
      const hint = options.hint?.trim();
      if (hint) return { text: hint, simulated: false };
      if (audio.size === 0) throw new VoiceError('empty', messages.empty);
      return { text: SAMPLE_TRANSCRIPT, simulated: true };
    },
    speak: speakWithBrowser,
  };
}

/** Aviso único de que `PUBLIC_VOICE_MODE=api` ya no tiene adaptador propio. */
let warnedApiMode = false;

/**
 * Adaptador según la configuración de compilación. Siempre es el local: la voz con API pasa por
 * `/v1/surco/*` (surco-voice.ts). Con `mode: 'api'` se avisa una vez y se sigue con el respaldo.
 */
export function createVoice(env: { mode?: string } = { mode: import.meta.env.PUBLIC_VOICE_MODE }): VoiceAdapter {
  if (env.mode === 'api' && !warnedApiMode) {
    warnedApiMode = true;
    console.warn('PUBLIC_VOICE_MODE=api está retirado: la voz con API usa /v1/surco/* cuando hay PUBLIC_SURCO_API_BASE_URL. Se usa la voz local del navegador.');
  }
  return createFixtureVoice();
}

/** ¿Se puede grabar en este navegador? */
export function canRecord(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

/** Reconocimiento del navegador (con prefijo en Chrome y Safari), si existe. */
export function browserRecognition(): { start(): void; stop(): void; abort(): void; result(): string } | null {
  if (typeof window === 'undefined') return null;
  const Ctor = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = 'es-PE';
  rec.continuous = true;
  rec.interimResults = false;
  let text = '';
  rec.onresult = e => {
    text = Array.from(e.results).map(r => r[0]?.transcript ?? '').join(' ').replace(/\s+/g, ' ').trim();
  };
  rec.onerror = () => {};
  return {
    start: () => { try { rec.start(); } catch { /* ya iniciado o sin permiso */ } },
    stop: () => { try { rec.stop(); } catch { /* ignorado */ } },
    abort: () => { try { rec.abort(); } catch { /* ignorado */ } },
    result: () => text,
  };
}

interface SpeechRecognitionLike {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
