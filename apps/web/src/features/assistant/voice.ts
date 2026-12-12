/*
  Voz de Surco: transcribir lo que se graba y leer en voz alta las respuestas.

  Dos modos, según PUBLIC_VOICE_MODE:
  - `fixture` (por defecto): graba de verdad con el micrófono. La transcripción sale del reconocimiento del
    navegador (SpeechRecognition) si existe; si no, devuelve un texto de ejemplo rotulado como simulado.
    La lectura usa la síntesis del navegador (speechSynthesis).
  - `api`: usa las rutas de Álvaro (AWS) en PUBLIC_VOICE_BASE_URL o, si no está, en PUBLIC_API_BASE_URL.

  CONTRATO PROVISIONAL, pendiente de confirmar con Álvaro (rutas) y Piero (contrato):
    POST {base}/v1/assistant/transcribe   cuerpo: audio (Content-Type del grabador, p. ej. audio/webm)
                                          200 → {"text": "..."}
    POST {base}/v1/assistant/speech       cuerpo: {"text": "..."} (application/json)
                                          200 → audio (audio/mpeg u otro audio/*)
  Errores con la forma de api-v1: {"code","message","requestId"} y cabecera X-Request-Id.
*/

import { createSurcoApi, encodeWav, RECORD_SECONDS, SurcoRequestError } from './surco-api';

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
  readonly recordingLimit?: number;
  ask?: (message: string, signal: AbortSignal) => Promise<string>;
  /** `hint`: lo que el reconocimiento del navegador escuchó en paralelo (solo lo usa `fixture`). */
  transcribe(audio: Blob, options?: { signal?: AbortSignal; hint?: string }): Promise<Transcript>;
  /** Resuelve cuando termina de hablar. Abortar la señal detiene la reproducción y resuelve sin error. */
  speak(text: string, options?: { signal?: AbortSignal; onStart?: () => void }): Promise<void>;
}

export const SAMPLE_TRANSCRIPT = '¿Qué parcela reviso primero?';
const TIMEOUT_MS = 15000;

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

function errorFromStatus(status: number, requestId?: string): VoiceError {
  if (status === 429) return new VoiceError('rate', messages.rate, requestId);
  return new VoiceError('server', messages.server, requestId);
}

/** fetch con tiempo límite que respeta la señal externa. */
async function timedFetch(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), TIMEOUT_MS);
  const onAbort = () => controller.abort('aborted');
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    if (signal?.aborted) throw new VoiceError('aborted', messages.aborted);
    if (controller.signal.aborted) throw new VoiceError('timeout', messages.timeout);
    throw new VoiceError('network', messages.network);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function readRequestId(res: Response): Promise<string | undefined> {
  const header = res.headers.get('X-Request-Id') ?? undefined;
  try { const body = await res.clone().json() as { requestId?: string }; return body.requestId ?? header; } catch { return header; }
}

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

export function createApiVoice(baseUrl: string): VoiceAdapter {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    mode: 'api',
    async transcribe(audio, options = {}) {
      const res = await timedFetch(`${base}/v1/assistant/transcribe`, {
        method: 'POST', headers: { 'Content-Type': audio.type || 'audio/webm' }, body: audio,
      }, options.signal);
      if (!res.ok) throw errorFromStatus(res.status, await readRequestId(res));
      let text = '';
      try { text = String(((await res.json()) as { text?: unknown }).text ?? '').trim(); } catch { throw new VoiceError('server', messages.server, res.headers.get('X-Request-Id') ?? undefined); }
      if (!text) throw new VoiceError('empty', messages.empty);
      return { text, simulated: false };
    },
    async speak(text, options = {}) {
      const res = await timedFetch(`${base}/v1/assistant/speech`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      }, options.signal);
      if (!res.ok) throw errorFromStatus(res.status, await readRequestId(res));
      const blob = await res.blob();
      return playBlob(blob, options);
    },
  };
}

/** Adaptador según la configuración de compilación. */
export function createVoice(env: { mode?: string; baseUrl?: string } = {
  mode: import.meta.env.PUBLIC_VOICE_MODE,
  baseUrl: import.meta.env.PUBLIC_VOICE_BASE_URL || import.meta.env.PUBLIC_API_BASE_URL,
}): VoiceAdapter {
  return env.mode === 'api' && env.baseUrl ? createApiVoice(env.baseUrl) : createFixtureVoice();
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

async function playBlob(blob: Blob, options: { signal?: AbortSignal; onStart?: () => void }) {
  if (options.signal?.aborted) return;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  await new Promise<void>((resolve, reject) => {
    const finish = () => { options.signal?.removeEventListener('abort', stop); URL.revokeObjectURL(url); resolve(); };
    const stop = () => { audio.pause(); finish(); };
    audio.onplaying = () => options.onStart?.();
    audio.onended = finish;
    audio.onerror = () => { options.signal?.removeEventListener('abort', stop); URL.revokeObjectURL(url); reject(new VoiceError('server', messages.server)); };
    options.signal?.addEventListener('abort', stop, { once: true });
    audio.play().catch(() => { options.signal?.removeEventListener('abort', stop); URL.revokeObjectURL(url); reject(new VoiceError('server', messages.server)); });
  });
}

// El token firma el texto original, incluidos los saltos de línea.
export function createSurcoVoice(baseUrl: string): VoiceAdapter {
  const api = createSurcoApi(baseUrl);
  const clips = new Map<string, { text: string; token: string; audio?: Blob }>();
  return {
    mode: 'api',
    recordingLimit: RECORD_SECONDS,
    async ask(message, signal) {
      const { text, speechToken } = await api.chat(message, signal);
      const key = text.replace(/\s+/g, ' ').replace(/\.\./g, '.').trim();
      if (speechToken && !signal.aborted) {
        clips.delete(key);
        clips.set(key, { text, token: speechToken });
        if (clips.size > 10) clips.delete(clips.keys().next().value!);
      }
      return text;
    },
    async transcribe(audio, { signal = new AbortController().signal } = {}) {
      try {
        const wav = await encodeWav(audio);
        signal.throwIfAborted();
        return { text: await api.transcribe(wav, signal), simulated: false };
      } catch (error) {
        if (error instanceof SurcoRequestError) throw errorFromStatus(error.status);
        throw error;
      }
    },
    async speak(text, options = {}) {
      const clip = clips.get(text);
      if (!clip) return speakWithBrowser(text, options);
      const signal = options.signal ?? new AbortController().signal;
      try {
        clip.audio ??= await api.speech({ text: clip.text, speechToken: clip.token }, signal);
      } catch {
        if (signal.aborted) return;
        return speakWithBrowser(text, options);
      }
      return playBlob(clip.audio, options);
    },
  };
}
