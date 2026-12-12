/*
  Modo voz de Surco: vista de la conversación por voz.

  Se exporta por defecto para cargarla con React.lazy desde el panel (tarea 21.4). No se importa de forma
  estática en ningún sitio, así que viaja en su propio chunk.

  Solo conoce `VoiceSessionHandle` (voice-session.ts): da igual si detrás hay ElevenLabs en tiempo real,
  voz por turnos o la sesión simulada.

  Contrato con el panel:
    - `onEnd(transcript)` se llama una sola vez, cuando la conversación termina por cualquier vía
      (Terminar, Escape, Volver al chat o fin desde la sesión). Sirve para pasar la transcripción al historial.
    - `onExit()` se llama al pulsar «Volver al chat», después de `onEnd`.
    - Escape se captura en la propia vista y no se propaga, para que el panel no se cierre a la vez.
*/
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';
import type { VoiceSessionHandle, VoiceSessionStatus, VoiceTranscriptLine } from './voice-session';
import './VoiceModeView.css';

export interface VoiceModeViewProps {
  session: VoiceSessionHandle;
  onExit: () => void;
  onEnd: (transcript: readonly VoiceTranscriptLine[]) => void;
}

export const VOICE_STATUS_TEXT: Record<VoiceSessionStatus, string> = {
  connecting: 'Conectando…',
  listening: 'Te escucho',
  thinking: 'Pensando…',
  speaking: 'Surco habla',
  ended: 'Conversación terminada',
  error: 'Se cortó la conversación',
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

  return <span ref={rootRef} className="sv-voice__ring" aria-hidden="true">
    <span ref={inRef} className="sv-voice__wave sv-voice__wave--in" />
    <span ref={outRef} className="sv-voice__wave sv-voice__wave--out" />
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
  return <span className={`sv-voice__meter sv-voice__meter--${source ?? 'none'}`} role="meter" aria-label={label}
    aria-valuemin={0} aria-valuemax={SEGMENTS} aria-valuenow={level} aria-valuetext={`${level} de ${SEGMENTS}`}>
    {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} className={`sv-voice__seg${i < level ? ' is-on' : ''}`} />)}
  </span>;
}

export default function VoiceModeView({ session, onExit, onEnd }: VoiceModeViewProps) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { status, muted, transcript, error } = snap;
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const compact = useMedia('(max-width: 47.99rem)');
  const rootRef = useRef<HTMLElement>(null);
  const endedRef = useRef(false);
  const [copied, setCopied] = useState(false);

  const closed = status === 'ended' || status === 'error';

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
      const node = rootRef.current?.querySelector('.sv-voice__reqid');
      const sel = window.getSelection();
      if (node && sel) { const r = document.createRange(); r.selectNodeContents(node); sel.removeAllRanges(); sel.addRange(r); }
    }
  };

  const source = sourceFor(status, muted);
  const lines = transcript.slice(-2);
  const statusText = VOICE_STATUS_TEXT[status];

  return <section ref={rootRef} className={`sv-voice sv-voice--${status}${compact ? ' is-compact' : ''}`}
    aria-label="Modo voz con Surco" tabIndex={-1} onKeyDown={onKeyDown}>
    {session.simulated ? <p className="sv-voice__tag">Modo voz simulado</p> : null}

    <div className="sv-voice__stage">
      {reduced ? null : <VoiceRing session={session} source={source} />}
      <SurcoAvatar mood={moodFor(status)} size={compact ? 84 : 160} blink={status === 'listening'} />
    </div>

    <div className="sv-voice__status" aria-live="polite" aria-atomic="true">
      <p className="sv-voice__state">{statusText}</p>
      {muted && !closed ? <p className="sv-voice__sub">Micrófono silenciado</p> : null}
    </div>
    {reduced ? <VoiceMeter session={session} source={source} /> : null}

    <div className="sv-voice__alert" role="alert" aria-live="assertive">
      {status === 'error' && error ? <div className="sv-voice__error">
        <p>{error.message}</p>
        {error.requestId ? <p className="sv-voice__ref">
          Referencia <code className="sv-voice__reqid">{error.requestId}</code>
          <button type="button" className="sv-voice__copy" onClick={copyRequestId}>{copied ? 'Copiada' : 'Copiar'}</button>
        </p> : null}
      </div> : null}
    </div>

    {lines.length ? <ol className="sv-voice__transcript" aria-label="Transcripción en vivo">
      {lines.map(l => <li key={l.id} className={`sv-voice__line sv-voice__line--${l.role}${l.final ? '' : ' is-partial'}`}>
        <span className="sv-voice__who">{l.role === 'user' ? 'Tú' : 'Surco'}</span>
        <span className="sv-voice__text">{l.text}</span>
      </li>)}
    </ol> : null}

    {closed ? <div className="sv-voice__actions">
      <button type="button" className="sv-voice__btn sv-voice__btn--primary" onClick={backToChat}>Volver al chat</button>
    </div> : <>
      <div className="sv-voice__actions">
        <button type="button" className="sv-voice__btn sv-voice__btn--mute" aria-pressed={muted}
          onClick={() => session.setMuted(!muted)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
            {muted ? <path d="M4 4l16 16" /> : null}
          </svg>
          <span>Silenciar micrófono</span>
        </button>
        <button type="button" className="sv-voice__btn" disabled={status !== 'speaking'} onClick={() => session.interrupt()}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="6" width="3.5" height="12" rx="1" /><rect x="13.5" y="6" width="3.5" height="12" rx="1" /></svg>
          <span>Interrumpir</span>
        </button>
        <button type="button" className="sv-voice__btn sv-voice__btn--end" onClick={terminate}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.5" y="6.5" width="11" height="11" rx="2" /></svg>
          <span>Terminar</span>
        </button>
      </div>
      <button type="button" className="sv-voice__back" onClick={backToChat}>Volver al chat</button>
    </>}
  </section>;
}
