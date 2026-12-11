// Controles de voz de Surco: micrófono con transcripción editable y «Escuchar» en cada respuesta.
// La lógica de audio vive en voice.ts; aquí solo están los estados, los anuncios y la interfaz.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Block } from './engine';
import { contractRules, priorityShort } from './knowledge';
import { VoiceError, browserRecognition, canRecord, voiceMessage, type VoiceAdapter } from './voice';

export const MAX_RECORDING_S = 60;

export type MicState =
  | { kind: 'idle' }
  | { kind: 'requesting' }
  | { kind: 'recording'; seconds: number; limit?: number }
  | { kind: 'transcribing' }
  | { kind: 'done'; simulated: boolean }
  | { kind: 'error'; message: string; retry: boolean };

/** Grabación con MediaRecorder y transcripción con el adaptador. El texto se entrega con `onText`; nunca se envía solo. */
export function useVoiceInput(voice: VoiceAdapter, onText: (text: string) => void, announce: (text: string, urgent?: boolean) => void) {
  const [state, setState] = useState<MicState>({ kind: 'idle' });
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recognition = useRef<ReturnType<typeof browserRecognition>>(null);
  const timer = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const onTextRef = useRef(onText); onTextRef.current = onText;
  const announceRef = useRef(announce); announceRef.current = announce;

  const release = useCallback(() => {
    window.clearInterval(timer.current);
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => () => { alive.current = false; abort.current?.abort(); recognition.current?.abort(); release(); }, [release]);

  const fail = (message: string, retry = true) => {
    if (!alive.current) return;
    setState({ kind: 'error', message, retry });
    announceRef.current(message, true);
  };

  const finish = useCallback(async () => {
    const type = recorder.current?.mimeType || chunks.current[0]?.type || 'audio/webm';
    const audio = new Blob(chunks.current, { type });
    chunks.current = [];
    release();
    recognition.current?.stop();
    // El reconocimiento del navegador entrega su último resultado un instante después de parar.
    await new Promise(r => setTimeout(r, voice.mode === 'fixture' && recognition.current ? 350 : 0));
    const hint = recognition.current?.result();
    recognition.current = null;
    if (!alive.current) return;
    setState({ kind: 'transcribing' });
    announceRef.current('Transcribiendo la grabación…');
    abort.current = new AbortController();
    try {
      const result = await voice.transcribe(audio, { signal: abort.current.signal, hint });
      if (!alive.current) return;
      setState({ kind: 'done', simulated: result.simulated });
      onTextRef.current(result.text);
      announceRef.current(result.simulated
        ? 'Transcripción simulada lista en el campo. Puedes editarla antes de enviarla.'
        : 'Transcripción lista en el campo. Puedes editarla antes de enviarla.');
    } catch (e) {
      if (e instanceof VoiceError && e.code === 'aborted') { setState({ kind: 'idle' }); return; }
      fail(e instanceof VoiceError ? e.message : voiceMessage('server'));
    }
  }, [voice, release]);

  const start = useCallback(async () => {
    if (!canRecord()) { fail(voiceMessage('unsupported'), false); return; }
    setState({ kind: 'requesting' });
    announceRef.current('Pidiendo permiso para usar el micrófono…');
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = (e as { name?: string })?.name;
      fail(name === 'NotFoundError' ? 'No se encontró ningún micrófono. Conecta uno o escribe la pregunta.' : voiceMessage('permission'));
      return;
    }
    if (!alive.current) { media.getTracks().forEach(t => t.stop()); return; }
    stream.current = media;
    chunks.current = [];
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(media); } catch { release(); fail(voiceMessage('unsupported'), false); return; }
    recorder.current = rec;
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.current.push(e.data); };
    rec.onstop = () => { void finish(); };
    if (voice.mode === 'fixture') { recognition.current = browserRecognition(); recognition.current?.start(); }
    rec.start();
    const began = Date.now();
    setState({ kind: 'recording', seconds: 0, limit: voice.recordingLimit });
    announceRef.current('Grabando. Pulsa Detener cuando termines.');
    timer.current = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - began) / 1000);
      if (seconds >= (voice.recordingLimit ?? MAX_RECORDING_S)) { stop(); return; }
      setState(s => s.kind === 'recording' ? { ...s, seconds } : s);
    }, 250);
  }, [voice, finish, release]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = useCallback(() => {
    window.clearInterval(timer.current);
    const rec = recorder.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  const cancel = useCallback(() => {
    abort.current?.abort();
    recognition.current?.abort();
    recognition.current = null;
    const rec = recorder.current;
    if (rec) { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); }
    chunks.current = [];
    release();
    setState({ kind: 'idle' });
  }, [release]);

  const reset = useCallback(() => setState({ kind: 'idle' }), []);

  return { state, start, stop, cancel, reset };
}

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

function MicIcon() {
  return <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
    <rect x="7" y="2.5" width="6" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>;
}
function StopIcon() {
  return <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="5" y="5" width="10" height="10" rx="2.2" fill="currentColor" /></svg>;
}

/** Botón de micrófono del campo de texto. */
export function MicButton({ state, onStart, onStop, disabled }: { state: MicState; onStart: () => void; onStop: () => void; disabled?: boolean }) {
  const recording = state.kind === 'recording';
  const busy = state.kind === 'requesting' || state.kind === 'transcribing';
  return <button type="button" className={`sv-mic${recording ? ' is-recording' : ''}${busy ? ' is-busy' : ''}`}
    onClick={recording ? onStop : onStart} disabled={disabled || busy} aria-pressed={recording}
    aria-label={recording ? 'Detener la grabación' : 'Hablar con Surco: grabar una pregunta'}
    title={recording ? 'Detener' : 'Grabar una pregunta'}>
    {recording ? <StopIcon /> : <MicIcon />}
  </button>;
}

/** Franja de estado de la voz, encima del campo. Nada cuando está en reposo. */
export function VoiceStatus({ state, onStop, onCancel, onRetry, onDismiss }: {
  state: MicState; onStop: () => void; onCancel: () => void; onRetry: () => void; onDismiss: () => void;
}) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'requesting') return <div className="sv-voice"><span className="sv-voice__dot is-wait" aria-hidden="true" /><span className="sv-voice__text">Pidiendo permiso para el micrófono…</span></div>;
  if (state.kind === 'recording') return <div className="sv-voice is-recording">
    <span className="sv-voice__wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
    <span className="sv-voice__text">Grabando <span className="sv-voice__clock">{clock(state.seconds)}</span><span className="sv-voice__max"> / {clock(state.limit ?? MAX_RECORDING_S)}</span></span>
    <button type="button" className="sv-btn sv-btn--small sv-voice__btn" onClick={onStop}><StopIcon />Detener</button>
    <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={onCancel}>Descartar</button>
  </div>;
  if (state.kind === 'transcribing') return <div className="sv-voice"><span className="sv-voice__dot is-wait" aria-hidden="true" /><span className="sv-voice__text">Transcribiendo…</span>
    <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={onCancel}>Cancelar</button></div>;
  if (state.kind === 'done') return <div className="sv-voice is-done">
    <span className="sv-voice__dot" aria-hidden="true" />
    <span className="sv-voice__text">{state.simulated ? 'Transcripción simulada. ' : ''}Revisa el texto y pulsa enviar.</span>
    <button type="button" className="sv-icon-btn sv-voice__close" onClick={onDismiss} aria-label="Ocultar el aviso de la transcripción">
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
    </button>
  </div>;
  return <div className="sv-voice is-error" role="alert">
    <span className="sv-voice__text">{state.message}</span>
    {state.retry ? <button type="button" className="sv-btn sv-btn--small sv-voice__btn" onClick={onRetry}>Reintentar</button> : null}
    <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={onDismiss}>Cerrar</button>
  </div>;
}

/** Texto legible de una respuesta: texto, traza, reglas, definiciones y límites. Omite piezas de interfaz. */
export function speakableText(blocks: Block[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === 'text') parts.push(b.text);
    else if (b.type === 'trace') parts.push(`${b.trace.from}: ${b.trace.items.join(', ')}. ${b.trace.to}.`);
    else if (b.type === 'rules') parts.push(...contractRules.map(r => `${priorityShort[r.priority]}: ${r.text}`));
    else if (b.type === 'definition') parts.push(`${b.term}: ${b.text}`);
    else if (b.type === 'limit') parts.push(`${b.title}. ${b.text}`);
    else if (b.type === 'compare') parts.push(b.verdict);
  }
  return parts.join(' ').replace(/\s+/g, ' ').replace(/\.\./g, '.').trim();
}

export type ListenState = { id: string; phase: 'loading' | 'playing' } | { id: string; phase: 'error'; message: string } | null;

/** Una sola lectura a la vez; se detiene al cambiar de mensaje o al desmontar. */
export function useListen(voice: VoiceAdapter, announce: (text: string, urgent?: boolean) => void) {
  const [state, setState] = useState<ListenState>(null);
  const current = useRef<AbortController | null>(null);
  const announceRef = useRef(announce); announceRef.current = announce;

  const stop = useCallback(() => { current.current?.abort(); current.current = null; setState(null); }, []);
  useEffect(() => () => { current.current?.abort(); }, []);

  const play = useCallback(async (id: string, text: string) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setState({ id, phase: 'loading' });
    announceRef.current('Preparando la lectura en voz alta…');
    try {
      await voice.speak(text, { signal: controller.signal, onStart: () => { if (current.current === controller) { setState({ id, phase: 'playing' }); announceRef.current('Leyendo la respuesta en voz alta.'); } } });
      if (current.current === controller) { current.current = null; setState(null); }
    } catch (e) {
      if (current.current !== controller) return;
      current.current = null;
      const message = e instanceof VoiceError ? e.message : voiceMessage('server');
      setState({ id, phase: 'error', message });
      announceRef.current(message, true);
    }
  }, [voice]);

  return { state, play, stop };
}

/** Botón «Escuchar» al pie de cada respuesta de Surco. */
export function ListenButton({ id, text, state, onPlay, onStop }: {
  id: string; text: string; state: ListenState; onPlay: (id: string, text: string) => void; onStop: () => void;
}) {
  if (!text) return null;
  const mine = state?.id === id ? state : null;
  const active = mine && (mine.phase === 'loading' || mine.phase === 'playing');
  return <div className="sv-listen">
    <button type="button" className={`sv-listen__btn${mine?.phase === 'playing' ? ' is-playing' : ''}${mine?.phase === 'loading' ? ' is-loading' : ''}`}
      onClick={() => active ? onStop() : onPlay(id, text)} aria-pressed={!!active}>
      {active
        ? <><StopIcon /><span>{mine!.phase === 'loading' ? 'Preparando…' : 'Detener'}</span></>
        : <><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3.5 8v4h3l4 3.5v-11l-4 3.5ZM13.5 7.2a4 4 0 0 1 0 5.6M15.6 5a7 7 0 0 1 0 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg><span>Escuchar</span></>}
      {mine?.phase === 'playing' ? <span className="sv-listen__eq" aria-hidden="true"><i /><i /><i /></span> : null}
    </button>
    {mine?.phase === 'error' ? <p className="sv-listen__error" role="alert">{mine.message}</p> : null}
  </div>;
}
