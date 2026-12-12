/*
  Modo voz de Surco: vista de la conversación por voz.

  Se exporta por defecto para cargarla con React.lazy desde el panel (tarea 21.4). No se importa de forma
  estática en ningún sitio, así que viaja en su propio chunk.

  Solo conoce `VoiceSessionHandle` (voice-session.ts): da igual si detrás hay ElevenLabs en tiempo real,
  voz por turnos o la sesión simulada.

  Con una sesión por turnos (`session.turns`, voz de Surco v1 o simulada) añade el ciclo del turno: Hablar,
  Detener, revisar y EDITAR el texto transcrito, Enviar, Reintentar o escribir la pregunta. Las respuestas
  muestran sus citas. `children` es la ranura de la tarjeta de confirmación que pinta el panel.

  Contrato con el panel:
    - `onEnd(transcript)` se llama una sola vez, cuando la conversación termina por cualquier vía
      (Terminar, Escape, Volver al chat o fin desde la sesión). Sirve para pasar la transcripción al historial.
    - `onExit()` se llama al pulsar «Volver al chat», después de `onEnd`.
    - Escape se captura en la propia vista y no se propaga, para que el panel no se cierre a la vez.
*/
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type SyntheticEvent, type ReactNode } from 'react';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';
import type { TurnControls, TurnPhase, TurnState, VoiceNotice, VoiceSessionHandle, VoiceSessionStatus, VoiceTranscriptLine } from './voice-session';
import './VoiceModeView.css';

export interface VoiceModeViewProps {
  session: VoiceSessionHandle;
  onExit: () => void;
  onEnd: (transcript: readonly VoiceTranscriptLine[]) => void;
  /** Ranura de la tarjeta de confirmación (la pinta el panel con su ConfirmCard). */
  children?: ReactNode;
}

export const VOICE_STATUS_TEXT: Record<VoiceSessionStatus, string> = {
  connecting: 'Conectando…',
  ready: 'Pulsa Hablar y pregunta',
  review: 'Revisa lo que entendí',
  listening: 'Te escucho',
  thinking: 'Pensando…',
  speaking: 'Surco habla',
  ended: 'Conversación terminada',
  error: 'Se cortó la conversación',
};

/** Texto del estado en el modo por turnos, más preciso que el estado general. */
const TURN_TEXT: Partial<Record<TurnPhase, string>> = {
  requesting: 'Pidiendo el micrófono…',
  transcribing: 'Transcribiendo…',
  answering: 'Pensando…',
};

const moodFor = (status: VoiceSessionStatus): AvatarMood =>
  status === 'thinking' ? 'thinking' : status === 'speaking' ? 'explaining' : status === 'error' ? 'warning' : 'idle';

const SEGMENTS = 5;
const METER_MS = 250;

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [query]);
  return match;
}

/** Qué volumen manda en cada estado: el micrófono al escuchar, la voz de Surco al hablar. */
function sourceFor(status: VoiceSessionStatus, muted: boolean): 'input' | 'output' | null {
  if (status === 'speaking') return 'output';
  if (status === 'listening' && !muted) return 'input';
  return null;
}

/** Onda animada: lee el volumen en cada fotograma y escribe transform/opacity sin pasar por React. */
function VoiceRing({ session, source }: { session: VoiceSessionHandle; source: 'input' | 'output' | null }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const inRef = useRef<HTMLSpanElement>(null);
  const outRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
    let frame = 0;
    let visible = true;
    let lin = 0; let lout = 0;

    const paint = () => {
      // Suavizado corto para que la onda no tiemble con cada muestra.
      const tin = source === 'input' ? session.getInputVolume() : 0;
      const tout = source === 'output' ? session.getOutputVolume() : 0;
      lin += (tin - lin) * 0.35;
      lout += (tout - lout) * 0.35;
      if (inRef.current) {
        inRef.current.style.transform = `scale(${(1 + lin * 0.32).toFixed(3)})`;
        inRef.current.style.opacity = (source === 'input' ? 0.3 + lin * 0.7 : 0).toFixed(3);
      }
      if (outRef.current) {
        outRef.current.style.transform = `scale(${(1 + lout * 0.32).toFixed(3)})`;
        outRef.current.style.opacity = (source === 'output' ? 0.3 + lout * 0.7 : 0).toFixed(3);
      }
    };
    const loop = () => {
      frame = 0;
      if (!visible || document.hidden) return;
      paint();
      frame = requestAnimationFrame(loop);
    };
    const start = () => { if (!frame && visible && !document.hidden) frame = requestAnimationFrame(loop); };

    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(([entry]) => { visible = !!entry?.isIntersecting; start(); });
      io.observe(root);
    }
    document.addEventListener('visibilitychange', start);
    paint();
    start();
    return () => {
      cancelAnimationFrame(frame);
      io?.disconnect();
      document.removeEventListener('visibilitychange', start);
    };
  }, [session, source]);

  return <span ref={rootRef} className="sv-vm__ring" aria-hidden="true">
    <span ref={inRef} className="sv-vm__wave sv-vm__wave--in" />
    <span ref={outRef} className="sv-vm__wave sv-vm__wave--out" />
  </span>;
}

/** Movimiento reducido: barra de 5 segmentos que cambia sin animación, a unos 4 Hz. */
function VoiceMeter({ session, source }: { session: VoiceSessionHandle; source: 'input' | 'output' | null }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const read = () => {
      const v = source === 'input' ? session.getInputVolume() : source === 'output' ? session.getOutputVolume() : 0;
      setLevel(Math.round(Math.min(1, Math.max(0, v)) * SEGMENTS));
    };
    read();
    const id = window.setInterval(read, METER_MS);
    return () => window.clearInterval(id);
  }, [session, source]);

  const label = source === 'output' ? 'Volumen de Surco' : 'Volumen del micrófono';
  return <span className={`sv-vm__meter sv-vm__meter--${source ?? 'none'}`} role="meter" aria-label={label}
    aria-valuemin={0} aria-valuemax={SEGMENTS} aria-valuenow={level} aria-valuetext={`${level} de ${SEGMENTS}`}>
    {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} className={`sv-vm__seg${i < level ? ' is-on' : ''}`} />)}
  </span>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

function MicGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>;
}
function StopGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="is-solid"><rect x="6.5" y="6.5" width="11" height="11" rx="2" /></svg>;
}

/** Aviso recuperable del turno, con las salidas que tenga: Reintentar, Escribir o Cerrar. */
function NoticeView({ notice, turns }: { notice: VoiceNotice; turns: TurnControls }) {
  return <div className={`sv-vm__notice${notice.info ? ' is-info' : ''}`} role={notice.info ? 'status' : 'alert'}>
    <p>{notice.message}</p>
    {notice.requestId ? <p className="sv-vm__ref">Referencia <code className="sv-vm__reqid">{notice.requestId}</code></p> : null}
    <div className="sv-vm__notice-actions">
      {notice.retry ? <button type="button" className="sv-vm__btn sv-vm__btn--primary" onClick={turns.retry}>Reintentar</button> : null}
      {notice.write ? <button type="button" className="sv-vm__btn" onClick={turns.write}>Escribir la pregunta</button> : null}
      <button type="button" className="sv-vm__back" onClick={turns.dismissNotice}>Cerrar aviso</button>
    </div>
  </div>;
}

/** Ciclo del turno: hablar, revisar y editar, enviar. */
function TurnPanel({ turn, turns, muted, compact }: { turn: TurnState; turns: TurnControls; muted: boolean; compact: boolean }) {
  const ids = useId();
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const talkRef = useRef<HTMLButtonElement>(null);
  const phase = turn.phase;
  const prev = useRef(phase);

  // El foco acompaña al turno: al texto para revisarlo y de vuelta a Hablar cuando termina la respuesta.
  useEffect(() => {
    const from = prev.current;
    prev.current = phase;
    if (phase === 'review' && from !== 'review') {
      const el = draftRef.current;
      if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); }
    } else if (from === 'review' && phase !== 'review') {
      // El formulario de revisión desaparece: el foco pasa al botón de hablar, que sigue en su sitio.
      talkRef.current?.focus({ preventScroll: true });
    }
  }, [phase]);

  const submit = (e: SyntheticEvent) => { e.preventDefault(); turns.send(); };
  const recording = phase === 'recording';
  const busy = phase === 'requesting' || phase === 'transcribing' || phase === 'answering';
  const progress = turn.limit ? Math.min(1, turn.seconds / turn.limit) : 0;
  const locked = !recording && (busy || phase === 'speaking' || muted);

  return <div className="sv-vm__turn">
    {phase === 'review' ? <form className="sv-vm__review" onSubmit={submit} aria-labelledby={`${ids}-l`}>
      <label id={`${ids}-l`} htmlFor={`${ids}-t`} className="sv-vm__review-label">
        Tu pregunta para Surco. Revísala y corrígela antes de enviarla.
      </label>
      {turn.simulatedDraft ? <p className="sv-vm__hint" id={`${ids}-h`}>Transcripción simulada: es un texto de ejemplo. Cámbialo por tu pregunta.</p> : null}
      <textarea ref={draftRef} id={`${ids}-t`} className="sv-vm__draft" rows={compact ? 2 : 3} maxLength={1200}
        value={turn.draft} onChange={e => turns.setDraft(e.target.value)} aria-describedby={turn.simulatedDraft ? `${ids}-h` : undefined}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); turns.send(); } }} />
      <div className="sv-vm__review-actions">
        <button type="submit" className="sv-vm__btn sv-vm__btn--primary" disabled={!turn.draft.trim()}>Enviar pregunta</button>
        <button type="button" className="sv-vm__btn" onClick={turns.record} disabled={muted}><MicGlyph /><span>Volver a grabar</span></button>
        <button type="button" className="sv-vm__back" onClick={turns.cancel}>Descartar</button>
      </div>
    </form> : <div className="sv-vm__talk">
      {/* aria-disabled en lugar de disabled: el botón conserva el foco mientras cambia de estado (y Escape sigue funcionando). */}
      <button ref={talkRef} type="button" className={`sv-vm__mic${recording ? ' is-recording' : ''}`}
        onClick={recording ? turns.stopRecording : locked ? undefined : turns.record} aria-disabled={locked || undefined}
        aria-describedby={`${ids}-c`}>
        {recording ? <StopGlyph /> : <MicGlyph />}
        <span>{recording ? 'Detener y transcribir' : 'Hablar'}</span>
      </button>
      <p id={`${ids}-c`} className="sv-vm__clock">
        {recording ? <><span className="sv-vm__clock-now">{clock(turn.seconds)}</span> / {clock(turn.limit)}</>
          : muted ? 'Activa el micrófono para hablar.' : `Hasta ${turn.limit} segundos por pregunta.`}
      </p>
      {recording ? <span className="sv-vm__progress" aria-hidden="true"><span style={{ transform: `scaleX(${progress.toFixed(3)})` }} /></span> : null}
      <div className="sv-vm__talk-alt">
        {recording ? <button type="button" className="sv-vm__back" onClick={turns.cancel}>Descartar</button>
          : busy ? <button type="button" className="sv-vm__back" onClick={turns.cancel}>Cancelar</button>
            : <button type="button" className="sv-vm__back" onClick={turns.write}>Prefiero escribir</button>}
      </div>
    </div>}
    {turn.notice ? <NoticeView notice={turn.notice} turns={turns} /> : null}
  </div>;
}

export default function VoiceModeView({ session, onExit, onEnd, children }: VoiceModeViewProps) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { status, muted, transcript, error, turn } = snap;
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const compact = useMedia('(max-width: 47.99rem)');
  const rootRef = useRef<HTMLElement>(null);
  const endedRef = useRef(false);
  const [copied, setCopied] = useState(false);

  const closed = status === 'ended' || status === 'error';
  const turns = session.turns;

  // onEnd una sola vez, con la transcripción más reciente.
  const finish = useCallback(() => {
    if (endedRef.current) return;
    endedRef.current = true;
    onEnd(session.getSnapshot().transcript);
  }, [onEnd, session]);

  const terminate = useCallback(() => {
    session.end();
    finish();
  }, [session, finish]);

  // Si la sesión termina o falla por su cuenta, el historial también se entrega.
  useEffect(() => { if (closed) finish(); }, [closed, finish]);

  // Al desmontar (cerrar el panel), la sesión se cierra y suelta el micrófono.
  useEffect(() => () => { session.end(); }, [session]);

  // El foco entra en la vista para que Escape funcione sin tocar nada.
  useEffect(() => { rootRef.current?.focus({ preventScroll: true }); }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    terminate();
  };

  const backToChat = () => {
    terminate();
    onExit();
  };

  const copyRequestId = async () => {
    if (!error?.requestId) return;
    try {
      await navigator.clipboard.writeText(error.requestId);
      setCopied(true);
    } catch {
      // Sin portapapeles: se selecciona el texto para copiarlo a mano.
      const node = rootRef.current?.querySelector('.sv-vm__reqid');
      const sel = window.getSelection();
      if (node && sel) { const r = document.createRange(); r.selectNodeContents(node); sel.removeAllRanges(); sel.addRange(r); }
    }
  };

  const source = sourceFor(status, muted);
  const lines = transcript.slice(-2);
  const statusText = (turn && !closed ? TURN_TEXT[turn.phase] : undefined) ?? VOICE_STATUS_TEXT[status];

  return <section ref={rootRef} className={`sv-vm sv-vm--${status}${compact ? ' is-compact' : ''}${turns ? ' is-turns' : ''}`}
    aria-label="Modo voz con Surco" tabIndex={-1} onKeyDown={onKeyDown}>
    {session.simulated ? <p className="sv-vm__tag">Modo voz simulado</p> : turns ? <p className="sv-vm__tag is-live">Voz por turnos · Surco</p> : null}

    <div className="sv-vm__stage" data-source={source}>
      {reduced ? null : <VoiceRing session={session} source={source} />}
      <SurcoAvatar sheet={closed ? undefined : 'voz'}
        frame={source === 'input' ? 1 : source === 'output' ? 4 : status === 'thinking' ? 3 : 0}
        mood={moodFor(status)} size={compact ? 84 : 160} blink={status === 'listening'} />
    </div>

    <div className="sv-vm__status" aria-live="polite" aria-atomic="true">
      <p className="sv-vm__state">{statusText}</p>
      {muted && !closed ? <p className="sv-vm__sub">Micrófono silenciado</p> : null}
    </div>
    {reduced ? <VoiceMeter session={session} source={source} /> : null}

    <div className="sv-vm__alert" role="alert" aria-live="assertive">
      {status === 'error' && error ? <div className="sv-vm__error">
        <p>{error.message}</p>
        {error.requestId ? <p className="sv-vm__ref">
          Referencia <code className="sv-vm__reqid">{error.requestId}</code>
          <button type="button" className="sv-vm__copy" onClick={copyRequestId}>{copied ? 'Copiada' : 'Copiar'}</button>
        </p> : null}
      </div> : null}
    </div>

    {lines.length ? <ol className="sv-vm__transcript" aria-label="Transcripción en vivo">
      {lines.map(l => <li key={l.id} className={`sv-vm__line sv-vm__line--${l.role}${l.final ? '' : ' is-partial'}`}>
        <span className="sv-vm__who">{l.role === 'user' ? 'Tú' : 'Surco'}</span>
        <span className="sv-vm__body">
          <span className="sv-vm__text">{l.text}</span>
          {l.role === 'agent' && (l.citations?.length || (turns && !session.simulated && l.source === 'local')) ? <span className="sv-vm__meta">
            {l.citations?.length ? <span className="sv-vm__cites"><span className="sv-vm__cites-k">Cita</span>
              {l.citations.map(c => <span key={c.id} className="sv-vm__cite">{c.label}</span>)}</span> : null}
            {turns && !session.simulated && l.source === 'local' ? <span className="sv-vm__src">Guía local</span> : null}
          </span> : null}
        </span>
      </li>)}
    </ol> : null}

    {children && !closed ? <div className="sv-vm__slot">{children}</div> : null}

    {turns && turn && !closed ? <TurnPanel turn={turn} turns={turns} muted={muted} compact={compact} /> : null}

    {closed ? <div className="sv-vm__actions">
      <button type="button" className="sv-vm__btn sv-vm__btn--primary" onClick={backToChat}>Volver al chat</button>
    </div> : <>
      <div className="sv-vm__actions">
        <button type="button" className="sv-vm__btn sv-vm__btn--mute" aria-pressed={muted}
          onClick={() => session.setMuted(!muted)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
            {muted ? <path d="M4 4l16 16" /> : null}
          </svg>
          <span>Silenciar micrófono</span>
        </button>
        <button type="button" className="sv-vm__btn" disabled={status !== 'speaking'} onClick={() => session.interrupt()}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="6" width="3.5" height="12" rx="1" /><rect x="13.5" y="6" width="3.5" height="12" rx="1" /></svg>
          <span>Interrumpir</span>
        </button>
        <button type="button" className="sv-vm__btn sv-vm__btn--end" onClick={terminate}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.5" y="6.5" width="11" height="11" rx="2" /></svg>
          <span>Terminar</span>
        </button>
      </div>
      <button type="button" className="sv-vm__back" onClick={backToChat}>Volver al chat</button>
    </>}
  </section>;
}
