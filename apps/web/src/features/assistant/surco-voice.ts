// Voz real de Surco (ElevenLabs a través del backend de AWS): captura WAV, transcripción y audio de respuestas.
import { useCallback, useEffect, useRef, useState } from 'react';
import { SurcoNetworkError, SurcoRequestError, type SurcoSpeech, type SurcoApi } from './surco-api';
import { describeSurcoError, type SurcoFailure } from './voice-errors';

import { VoiceGate } from './voice-gate';

const RECORD_SECONDS = 15;
const SAMPLE_RATE = 16_000;

export async function captureAudio(signal: AbortSignal, onStart: (stop: () => void) => void, handsFree = false, level?: (n: number) => void, onStream?: (stream: MediaStream | null) => void): Promise<Blob> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || typeof OfflineAudioContext === 'undefined') {
    throw new DOMException('Captura de audio no disponible', 'NotSupportedError');
  }
  let meter: AudioContext | undefined;
  let sampling: number | undefined;
  const gate = new VoiceGate();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 1 } } });
  onStream?.(stream);
  try {
    signal.throwIfAborted();
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let timer: number | undefined;
      const complete = () => {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
      };
      const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
      const onAbort = () => {
        complete();
        stop();
        reject(signal.reason);
      };
      recorder.ondataavailable = event => chunks.push(event.data);
      recorder.onstop = () => { complete(); resolve(handsFree && !gate.heard ? new Blob() : new Blob(chunks, { type: recorder.mimeType })); };
      recorder.onerror = () => { complete(); reject(new Error('No se pudo grabar el audio.')); };
      recorder.start();
      signal.addEventListener('abort', onAbort, { once: true });
      timer = window.setTimeout(stop, RECORD_SECONDS * 1000);
      if (handsFree) {
        meter = new AudioContext();
        const analyser = meter.createAnalyser();
        analyser.fftSize = 2048;
        meter.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        sampling = window.setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          if (gate.sample(samples, performance.now())) stop();
          level?.(gate.level);
        }, 40);
      }
      onStart(stop);
    });
  } finally {
    window.clearInterval(sampling);
    void meter?.close();
    stream.getTracks().forEach(track => track.stop());
    onStream?.(null);
  }
}

export async function encodeWav(recording: Blob): Promise<string> {
  if (!recording.size) throw new Error('No se grabó audio.');
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await decoder.decodeAudioData(await recording.arrayBuffer());
  const length = Math.min(audio.length, RECORD_SECONDS * SAMPLE_RATE);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel));
  const bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset: number, label: string) => bytes.set(new TextEncoder().encode(label), offset);

  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, length * 2, true);

  for (let index = 0; index < length; index++) {
    const mix = channels.reduce((sum, channel) => sum + channel[index], 0) / channels.length;
    const sample = Math.max(-1, Math.min(1, mix));
    view.setInt16(44 + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

type CapturePhase = 'idle' | 'requesting' | 'recording' | 'transcribing';
type Capture = { controller: AbortController; stop?: () => void };

function captureError(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return 'Permite el micrófono en tu navegador o escribe tu pregunta.';
  if (error instanceof DOMException && ['NotFoundError', 'NotSupportedError', 'NotReadableError'].includes(error.name)) {
    return 'El micrófono no está disponible. Puedes escribir tu pregunta.';
  }
  // Errores del contrato (cuota, formato, tamaño, proveedor, gateway, corte de 25 s): mensaje accionable.
  if (error instanceof SurcoRequestError || error instanceof SurcoNetworkError) return describeSurcoError(error, 'transcribe').message;
  return 'No se pudo transcribir. Graba de nuevo o escribe tu pregunta.';
}

/** Fallo descrito (código, `requestId`, Reintentar o Escribir) para mostrarlo con acciones. */
function captureFailure(error: unknown): SurcoFailure {
  const f = describeSurcoError(error, error instanceof DOMException ? 'microphone' : 'transcribe');
  return { ...f, message: captureError(error) };
}

export function useSurcoMicrophone(api: SurcoApi | null, onTranscript: (text: string) => void, options: { onStream?: (stream: MediaStream | null) => void } = {}) {
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [note, setNote] = useState('');
  const [failure, setFailure] = useState<SurcoFailure | null>(null);
  const current = useRef<Capture | null>(null);
  /** Último WAV enviado, para «Reintentar» sin volver a grabar. */
  const lastWav = useRef<string | null>(null);
  const onStream = useRef(options.onStream);
  onStream.current = options.onStream;
  const release = useCallback(() => {
    current.current?.controller.abort();
    current.current = null;
  }, []);
  useEffect(() => release, [api, release]);

  const cancel = useCallback(() => {
    release();
    setPhase('idle');
    setNote('');
    setFailure(null);
  }, [release]);
  // Al abandonar la página se suelta el micrófono.
  useEffect(() => {
    window.addEventListener('pagehide', cancel);
    return () => window.removeEventListener('pagehide', cancel);
  }, [cancel]);

  async function transcribe(capture: Capture, wav: string) {
    const { signal } = capture.controller;
    setPhase('transcribing');
    setNote('Transcribiendo el audio…');
    lastWav.current = wav;
    const text = await api!.transcribe(wav, signal);
    signal.throwIfAborted();
    lastWav.current = null;
    onTranscript(text);
    setNote('Transcripción lista. Revísala antes de enviarla.');
  }

  /** Reenvía la última grabación (tras un fallo transitorio). */
  async function retry() {
    const wav = lastWav.current;
    if (!api || !wav || current.current) return;
    const capture: Capture = { controller: new AbortController() };
    current.current = capture;
    setFailure(null);
    try {
      await transcribe(capture, wav);
    } catch (error) {
      if (!capture.controller.signal.aborted) { setNote(captureError(error)); setFailure(captureFailure(error)); }
    } finally {
      if (current.current === capture) { current.current = null; setPhase('idle'); }
    }
  }

  async function toggle() {
    if (current.current) { current.current.stop?.(); return; }
    if (!api) return;
    const capture: Capture = { controller: new AbortController() };
    current.current = capture;
    const { signal } = capture.controller;
    setPhase('requesting');
    setNote('Esperando permiso del micrófono…');
    setFailure(null);
    lastWav.current = null;
    try {
      const audio = await captureAudio(signal, stop => {
        capture.stop = () => {
          capture.stop = undefined;
          stop();
        };
        setPhase('recording');
        setNote(`Grabando · hasta ${RECORD_SECONDS} segundos`);
      }, false, undefined, stream => onStream.current?.(stream));
      signal.throwIfAborted();
      capture.stop = undefined;
      setPhase('transcribing');
      setNote('Transcribiendo el audio…');
      const wav = await encodeWav(audio);
      signal.throwIfAborted();
      await transcribe(capture, wav);
    } catch (error) {
      if (!signal.aborted) { setNote(captureError(error)); setFailure(captureFailure(error)); }
    } finally {
      if (current.current === capture) {
        current.current = null;
        setPhase('idle');
      }
    }
  }

  return { phase, note, failure, toggle, cancel, retry, clearNote: () => { setNote(''); setFailure(null); } };
}

type Playback = { id: string; controller: AbortController; audio?: HTMLAudioElement; url?: string };
type PlaybackState = { id: string; phase: 'loading' | 'playing' | 'ready' | 'error'; note?: string };

export type PlaybackSource = SurcoSpeech | { text: string; projectQuestion: string; options?: { sessionId?: string; selectedId?: string } };

export function useSurcoPlayback(api: SurcoApi | null) {
  const [state, setState] = useState<PlaybackState | null>(null);
  const current = useRef<Playback | null>(null);
  const release = useCallback(() => {
    const clip = current.current;
    current.current = null;
    if (!clip) return;
    clip.controller.abort();
    if (clip.audio) {
      clip.audio.onended = null;
      clip.audio.pause();
    }
    if (clip.url) URL.revokeObjectURL(clip.url);
  }, []);
  useEffect(() => release, [api, release]);

  const stop = useCallback(() => { release(); setState(null); }, [release]);

  async function play(clip: Playback, audio: HTMLAudioElement) {
    try {
      await audio.play();
      if (current.current === clip) setState({ id: clip.id, phase: 'playing' });
    } catch (error) {
      if (current.current !== clip) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setState({ id: clip.id, phase: 'ready', note: 'Audio listo. Pulsa Reproducir.' });
      } else {
        release();
        setState({ id: clip.id, phase: 'error', note: 'No se pudo reproducir el audio.' });
      }
    }
  }

  async function toggle(id: string, voice: PlaybackSource) {
    if (!api) return;
    const active = current.current;
    if (active?.id === id) {
      if (!active.audio) return;
      if (!active.audio.paused) {
        active.audio.pause();
        setState({ id, phase: 'ready' });
      } else await play(active, active.audio);
      return;
    }
    release();
    const clip: Playback = { id, controller: new AbortController() };
    current.current = clip;
    setState({ id, phase: 'loading', note: 'Preparando el audio…' });
    try {
      if ('projectQuestion' in voice) {
        // Una respuesta local solo se puede leer si Lambda firma el mismo texto.
        const signed = await api.chat(voice.projectQuestion, clip.controller.signal, voice.options);
        if (current.current !== clip) return;
        if (!signed.projectInfo || !signed.speechToken || signed.text !== voice.text) {
          release();
          setState({ id, phase: 'error', note: 'No se pudo verificar la lectura. Vuelve a preguntar a Surco.' });
          return;
        }
        voice = { text: signed.text, speechToken: signed.speechToken };
      }
      const blob = await api.speech(voice, clip.controller.signal);
      if (current.current !== clip) return;
      clip.url = URL.createObjectURL(blob);
      const audio = clip.audio = new Audio(clip.url);
      audio.onended = () => { if (current.current === clip) setState({ id, phase: 'ready' }); };
      await play(clip, audio);
    } catch (error) {
      if (current.current !== clip) return;
      release();
      const note = error instanceof SurcoRequestError && error.status === 403
        ? 'El permiso para escuchar caducó. Vuelve a preguntar a Surco.'
        : 'El audio no está disponible ahora. Puedes leer la respuesta.';
      setState({ id, phase: 'error', note });
    }
  }

  return { state, stop, toggle };
}
