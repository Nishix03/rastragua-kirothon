/*
  Modo voz por turnos (contrato Surco v1, PROVISIONAL D2) y Modo voz simulado (tarea 21.5), como un
  `VoiceSessionHandle` que entiende VoiceModeView.

  Un turno: hablar → transcribir → la persona REVISA y EDITA el texto → enviarlo → Surco responde →
  escuchar la respuesta.
    - Con `api` (TurnsVoiceSession): graba y transcribe con `useSurcoMicrophone` (WAV PCM 16 bits, mono,
      16 kHz, 15 s) y reproduce con `useSurcoPlayback` si la respuesta trae `speechToken`; sin token, solo
      texto. Son los hooks de Álvaro (surco-voice.ts): aquí no hay otra capa de transporte.
    - Sin `api` (LocalVoiceSession, `simulated: true`): micrófono del navegador para la onda,
      SpeechRecognition (o un texto de ejemplo rotulado como simulado) y speechSynthesis.
  En los dos casos la pregunta se envía con el mismo `ask()` del chat: respuesta, respaldo local, citas,
  `suggestedAction` (D3) y tarjeta de confirmación son los del panel, y todo queda en el historial.
  Un «sí» o un «no» explícitos responden a la tarjeta que esté esperando.

  El micrófono se suelta al parar de grabar, al cancelar, al terminar, al desmontar y en `pagehide`.
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from './run';
import type { SurcoApi } from './surco-api';
import { useSurcoMicrophone, useSurcoPlayback } from './surco-voice';
import { speakableText } from './VoiceControls';
import { SAMPLE_TRANSCRIPT, browserRecognition } from './voice';
import { MAX_TURN_SECONDS, MicrophoneError, meterFor, speakWithSynthesis, startRecording, type Recording } from './voice-audio';
import type { SurcoFailure } from './voice-errors';
import { explicitAnswer, type VoiceTools } from './voice-tools';
import {
  VoiceSessionStore, type TurnControls, type TurnPhase, type TurnState, type VoiceNotice, type VoiceSessionError,
  type VoiceSessionHandle, type VoiceSessionState, type VoiceSessionStatus, type VoiceTranscriptLine,
} from './voice-session';

export interface TurnSessionProps {
  api: SurcoApi | null;
  /** Mensajes del chat desde que empezó el Modo voz. */
  messages: Message[];
  thinking: boolean;
  ask(text: string): Promise<void> | void;
  append(messages: Message[]): void;
  nextId(prefix: string): string;
  tools: VoiceTools;
  chatIssue: SurcoFailure | null;
  retryChat(): void;
  /** Pruebas: grabación y reconocimiento del modo simulado. */
  record?: () => Promise<Recording>;
  recognition?: typeof browserRecognition;
  synthesize?: typeof speakWithSynthesis;
}

export interface TurnVoiceSession extends VoiceSessionHandle {
  readonly turns: TurnControls;
}

const statusFor: Record<TurnPhase, VoiceSessionStatus> = {
  ready: 'ready', requesting: 'connecting', recording: 'listening', transcribing: 'thinking',
  review: 'review', answering: 'thinking', speaking: 'speaking',
};

const noticeOf = (f: SurcoFailure, retry?: boolean): VoiceNotice =>
  ({ code: f.code, message: f.message, requestId: f.requestId, retry: retry ?? f.retry, write: f.write });

/** Texto que se lee de una respuesta del panel. */
function answerText(m: Extract<Message, { role: 'assistant' }>): string {
  const first = m.blocks.find(b => b.type === 'text');
  return first && first.type === 'text' ? first.text : speakableText(m.blocks);
}

export function useTurnVoiceSession(props: TurnSessionProps): TurnVoiceSession {
  const { api } = props;
  const live = useRef(props);
  live.current = props;

  const [phase, setPhase] = useState<TurnPhase>('ready');
  const [draft, setDraftState] = useState('');
  const [simulatedDraft, setSimulatedDraft] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<VoiceNotice | undefined>();
  const [error, setError] = useState<VoiceSessionError | undefined>();
  const [ended, setEnded] = useState(false);
  const [muted, setMutedState] = useState(false);

  const meter = useRef<{ level: () => number; close: () => void } | null>(null);
  const recording = useRef<Recording | null>(null);
  const recognition = useRef<ReturnType<typeof browserRecognition>>(null);
  const speech = useRef<AbortController | null>(null);
  const speaking = useRef<{ id: string; started: boolean } | null>(null);
  const sent = useRef<number | null>(null);
  const output = useRef<() => number>(() => 0);
  const closed = useRef(false);

  /* ── Surco v1: hooks de Álvaro ── */
  const mic = useSurcoMicrophone(api, text => {
    if (closed.current) return;
    setDraftState(text);
    setSimulatedDraft(false);
    setPhase('review');
  }, { onStream: stream => { meter.current?.close(); meter.current = stream ? meterFor(stream) : null; } });
  const playback = useSurcoPlayback(api);
  const micRef = useRef(mic); micRef.current = mic;
  const playRef = useRef(playback); playRef.current = playback;

  // Fases del micrófono de Surco → fases del turno.
  useEffect(() => {
    if (!api || closed.current) return;
    if (mic.phase === 'requesting') setPhase('requesting');
    else if (mic.phase === 'recording') setPhase('recording');
    else if (mic.phase === 'transcribing') setPhase('transcribing');
    else setPhase(p => (p === 'requesting' || p === 'recording' || p === 'transcribing') ? 'ready' : p);
  }, [api, mic.phase]);

  // Fallo del micrófono o de la transcripción: fatal (permiso, cuota) o aviso con salidas.
  useEffect(() => {
    const f = mic.failure;
    if (!f || closed.current) return;
    if (f.fatal) { setError({ code: f.code === 'DEMO_QUOTA_EXCEEDED' ? 'quota' : f.code as VoiceSessionError['code'], message: f.message, requestId: f.requestId }); return; }
    setNotice(noticeOf(f));
  }, [mic.failure]);

  /* ── Reloj de la grabación ── */
  useEffect(() => {
    if (phase !== 'recording') { setSeconds(0); return; }
    const began = Date.now();
    const id = window.setInterval(() => {
      const s = Math.min(MAX_TURN_SECONDS, Math.floor((Date.now() - began) / 1000));
      setSeconds(s);
      // El modo simulado corta a los 15 s; el de Surco corta solo (surco-voice.ts).
      if (!live.current.api && s >= MAX_TURN_SECONDS) void stopLocal();
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Modo simulado ── */
  async function recordLocal() {
    setPhase('requesting');
    let rec: Recording;
    try {
      rec = await (live.current.record ?? startRecording)();
    } catch (e) {
      if (closed.current) return;
      const m = e instanceof MicrophoneError ? e : new MicrophoneError('microphone', 'No pude usar el micrófono. Sigue por escrito en el chat.');
      setError({ code: m.code, message: m.message });
      return;
    }
    if (closed.current) { rec.cancel(); return; }
    recording.current = rec;
    recognition.current = (live.current.recognition ?? browserRecognition)();
    recognition.current?.start();
    setPhase('recording');
  }

  async function stopLocal() {
    const rec = recording.current;
    if (!rec) return;
    recording.current = null;
    setPhase('transcribing');
    const blob = await rec.stop(); // también suelta el micrófono
    const r = recognition.current;
    recognition.current = null;
    r?.stop();
    // El reconocimiento entrega su último resultado un instante después de parar.
    if (r) await new Promise(res => setTimeout(res, 350));
    if (closed.current) return;
    const heard = r?.result().trim();
    if (!heard && !blob.size) {
      setNotice({ code: 'empty', write: true, message: 'No se grabó audio. Vuelve a grabar o escribe la pregunta.' });
      setPhase('ready');
      return;
    }
    setDraftState(heard || SAMPLE_TRANSCRIPT);
    setSimulatedDraft(!heard);
    setPhase('review');
  }

  function cancelLocal() {
    recording.current?.cancel();
    recording.current = null;
    recognition.current?.abort();
    recognition.current = null;
  }

  /* ── Respuesta: se lee la que llega tras enviar ── */
  useEffect(() => {
    if (phase !== 'answering' || sent.current === null || props.thinking) return;
    const fresh = props.messages.slice(sent.current);
    const answer = fresh.filter((m): m is Extract<Message, { role: 'assistant' }> => m.role === 'assistant').at(-1);
    if (!answer) return;
    sent.current = null;
    // El chat no llegó a Surco: aviso con Reintentar (la guía local ya respondió).
    if (live.current.chatIssue) setNotice(noticeOf(live.current.chatIssue));
    if (muted || (answer.prediction && !api)) { setPhase('ready'); return; }
    if (api) {
      if (!answer.voice) { setPhase('ready'); return; }
      speaking.current = { id: answer.id, started: false };
      setPhase('speaking');
      void playRef.current.toggle(answer.id, answer.voice);
      return;
    }
    const c = new AbortController();
    speech.current = c;
    setPhase('speaking');
    const began = performance.now();
    output.current = () => 0.35 + 0.25 * Math.abs(Math.sin((performance.now() - began) / 160));
    (live.current.synthesize ?? speakWithSynthesis)(speakableText(answer.blocks) || answerText(answer), { signal: c.signal })
      .catch(() => { /* sin síntesis: queda el texto */ })
      .finally(() => {
        output.current = () => 0;
        if (speech.current === c) { speech.current = null; if (!closed.current) setPhase(p => p === 'speaking' ? 'ready' : p); }
      });
  }, [phase, props.messages, props.thinking, api, muted]);

  // Fin del audio de Surco (useSurcoPlayback): vuelve a estar lista para hablar.
  useEffect(() => {
    const s = speaking.current;
    if (!s) return;
    const st = playback.state;
    if (st?.id === s.id && (st.phase === 'loading' || st.phase === 'playing')) {
      s.started = true;
      // useSurcoPlayback no expone el volumen: una onda suave mientras suena.
      output.current = st.phase === 'playing' ? () => 0.35 + 0.25 * Math.abs(Math.sin(performance.now() / 160)) : () => 0;
      return;
    }
    if (!s.started && st?.id !== s.id) return;
    speaking.current = null;
    output.current = () => 0;
    if (st?.phase === 'error' || (st?.phase === 'ready' && st.note)) setNotice({ code: 'speech', info: true, message: st.note ?? 'El audio no está disponible ahora. Puedes leer la respuesta.' });
    if (!closed.current) setPhase(p => p === 'speaking' ? 'ready' : p);
  }, [playback.state]);

  /* ── Controles ── */
  const end = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    micRef.current.cancel();
    playRef.current.stop();
    cancelLocal();
    speech.current?.abort();
    speech.current = null;
    meter.current?.close();
    meter.current = null;
    output.current = () => 0;
    setEnded(true);
  }, []);

  // Al desmontar (cerrar el panel) y en `pagehide` se suelta todo.
  useEffect(() => {
    window.addEventListener('pagehide', end);
    return () => { window.removeEventListener('pagehide', end); end(); };
  }, [end]);
  // Un fallo fatal también suelta el micrófono.
  useEffect(() => { if (error) { micRef.current.cancel(); cancelLocal(); playRef.current.stop(); speech.current?.abort(); closed.current = true; } }, [error]);

  function send() {
    const text = draft.trim().slice(0, 1200);
    if (closed.current || phase === 'answering' || phase === 'speaking') return;
    if (!text) { setPhase('review'); setNotice({ code: 'INVALID_MESSAGE', write: true, message: 'Escribe o graba una pregunta antes de enviarla.' }); return; }
    setNotice(undefined);
    setDraftState('');
    setSimulatedDraft(false);
    const p = live.current;
    // Un «sí» o un «no» explícitos responden a la tarjeta de confirmación abierta.
    if (p.tools.awaitingConfirmation()) {
      const yes = explicitAnswer(text);
      if (yes !== null && p.tools.answerProposal(yes)) {
        p.append([
          { id: p.nextId('u'), role: 'user', text },
          { id: p.nextId('a'), role: 'assistant', blocks: [{ type: 'text', text: yes ? 'Confirmado. Programo la inspección en la consola.' : 'Entendido. Cancelo la propuesta pendiente. Se conserva lo ya registrado.' }] },
        ]);
        setPhase('ready');
        return;
      }
    }
    sent.current = p.messages.length;
    setPhase('answering');
    void Promise.resolve(p.ask(text)).finally(() => {
      // Si el panel no aceptó la pregunta (ya estaba respondiendo otra), no se queda esperando.
      window.setTimeout(() => {
        if (sent.current !== null && !live.current.thinking && live.current.messages.length <= sent.current) {
          sent.current = null;
          setPhase('review');
          setDraftState(text);
        }
      }, 50);
    });
  }

  const turns: TurnControls = {
    record() {
      if (closed.current || muted || (phase !== 'ready' && phase !== 'review')) return;
      setNotice(undefined);
      if (api) void micRef.current.toggle(); else void recordLocal();
    },
    stopRecording() {
      if (phase !== 'recording') return;
      if (api) void micRef.current.toggle(); else void stopLocal();
    },
    cancel() {
      if (phase === 'recording' || phase === 'requesting' || phase === 'transcribing') { micRef.current.cancel(); cancelLocal(); setPhase('ready'); return; }
      if (phase === 'speaking') { playRef.current.stop(); speech.current?.abort(); setPhase('ready'); return; }
      if (phase === 'review') { setDraftState(''); setSimulatedDraft(false); setNotice(undefined); setPhase('ready'); }
    },
    setDraft(text) { if (closed.current) return; setDraftState(text.slice(0, 1200)); setPhase(p => p === 'ready' ? 'review' : p); },
    send,
    write() { if (closed.current) return; micRef.current.cancel(); cancelLocal(); setNotice(undefined); setSimulatedDraft(false); setPhase('review'); },
    retry() {
      const n = notice;
      setNotice(undefined);
      if (!n) return;
      if (live.current.chatIssue && n.code === live.current.chatIssue.code) {
        sent.current = live.current.messages.length;
        setPhase('answering');
        live.current.retryChat();
      } else if (api) void micRef.current.retry();
    },
    dismissNotice() { setNotice(undefined); if (api) micRef.current.clearNote(); },
  };

  /* ── Snapshot para la vista ── */
  const transcript: VoiceTranscriptLine[] = props.messages.map(m => m.role === 'user'
    ? { id: m.id, role: 'user', text: m.text, final: true }
    : {
      id: m.id, role: 'agent', text: answerText(m), final: true, source: m.ai ? 'agent' : 'local',
      citations: m.blocks.flatMap(b => b.type === 'parcel' ? [{ id: b.parcelId, label: props.tools.label(b.parcelId) ?? b.parcelId }] : []).slice(0, 3),
    });
  const turn: TurnState = { phase, draft, simulatedDraft, seconds, limit: MAX_TURN_SECONDS, notice };
  const status: VoiceSessionStatus = error ? 'error' : ended ? 'ended' : statusFor[phase];

  const next: VoiceSessionState = { status, muted, transcript, error, turn };
  const store = useRef<VoiceSessionStore | null>(null);
  store.current ??= new VoiceSessionStore(next);
  // La vista lee un snapshot estable: solo cambia de identidad cuando cambia algo.
  const serial = JSON.stringify(next);
  useLayoutEffect(() => {
    if (JSON.stringify(store.current!.get()) !== serial) store.current!.set(JSON.parse(serial) as VoiceSessionState);
  }, [serial]);

  const handle = useRef<TurnVoiceSession | null>(null);
  const turnsRef = useRef(turns); turnsRef.current = turns;
  handle.current ??= {
    kind: api ? 'turns' : 'local',
    simulated: !api,
    turns: {
      record: () => turnsRef.current.record(),
      stopRecording: () => turnsRef.current.stopRecording(),
      cancel: () => turnsRef.current.cancel(),
      setDraft: t => turnsRef.current.setDraft(t),
      send: () => turnsRef.current.send(),
      write: () => turnsRef.current.write(),
      retry: () => turnsRef.current.retry(),
      dismissNotice: () => turnsRef.current.dismissNotice(),
    },
    get status() { return store.current!.get().status; },
    get muted() { return store.current!.get().muted; },
    get transcript() { return store.current!.get().transcript; },
    get error() { return store.current!.get().error; },
    getSnapshot: () => store.current!.get(),
    subscribe: l => store.current!.subscribe(l),
    getInputVolume: () => (store.current!.get().muted ? 0 : recording.current?.level() ?? meter.current?.level() ?? 0),
    getOutputVolume: () => output.current(),
    setMuted: m => {
      setMutedState(m);
      if (m) { micRef.current.cancel(); cancelLocal(); setPhase(p => (p === 'recording' || p === 'requesting') ? 'ready' : p); }
    },
    interrupt: () => { playRef.current.stop(); speech.current?.abort(); speaking.current = null; output.current = () => 0; setPhase(p => p === 'speaking' ? 'ready' : p); },
    end,
  };
  return handle.current;
}
