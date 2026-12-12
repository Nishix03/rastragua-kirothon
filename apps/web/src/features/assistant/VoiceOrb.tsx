/*
  Sala de voz de Surco (conversación continua: se envía al hacer pausa).
  Surco v3 de pie sobre su surco de tierra y, alrededor, ondas de agua concéntricas en perspectiva:
  - Tú hablas: las ondas responden al nivel del micrófono (--volume, que escribe live-voice.ts en `orb`).
  - Surco piensa: una sola onda respira despacio.
  - Surco habla: las ondas salen de él en bucle.
  El estado se dice con texto (role=status) y con el relevo «Tú · Surco»; el color solo acompaña.
  Solo transform y opacity. Con movimiento reducido, todo queda quieto y el nivel del micrófono
  se muestra solo con opacidad. La lógica de la conversación sigue en live-voice.ts.
*/
import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';

interface Props {
  phase: string;
  line: string;
  orb: RefObject<HTMLDivElement | null>;
  stop(): void;
  interrupt(): void;
}

type Turn = 'open' | 'listen' | 'think' | 'talk';

/** Traduce la fase de live-voice.ts al turno visible. */
export function turnOf(phase: string): Turn {
  if (phase.startsWith('Te escucho')) return 'listen';
  if (phase.includes('hablando')) return 'talk';
  if (phase.startsWith('Abriendo')) return 'open';
  return 'think';
}

const MOOD: Record<Turn, AvatarMood> = { open: 'greeting', listen: 'idle', think: 'thinking', talk: 'explaining' };

const TITLE: Record<Turn, (phase: string) => string> = {
  open: () => 'Abriendo el micrófono',
  listen: () => 'Te escucho',
  think: phase => phase.replace(/…$/, ''),
  talk: () => 'Surco te responde',
};

const WHO: Record<Turn, string> = {
  open: 'Preparando',
  listen: 'Tú hablas · Surco escucha',
  think: 'Surco piensa',
  talk: 'Surco habla · tú escuchas',
};

export default function VoiceOrb({ phase, line, orb, stop, interrupt }: Props) {
  const room = useRef<HTMLElement>(null);
  const active = !!phase;
  const turn = active ? turnOf(phase) : 'open';
  useEffect(() => {
    if (active) room.current?.focus({ preventScroll: true });
  }, [active]);

  // Quién dijo el subtítulo: tras transcribir es tu frase; desde «Preparando la voz» es la respuesta.
  const fromSurco = turn === 'talk' || phase.startsWith('Preparando');
  const caption = turn === 'listen' || turn === 'open' || !line ? '' : line;

  return <section className="voice-room" inert={!active} ref={room} tabIndex={-1} aria-labelledby="voice-title" aria-describedby="voice-state"
    onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    }}>
    <div className="vr" data-state={turn}>
      <header className="vr-head">
        <p className="vr-name" id="voice-title">Surco <span>Conversación por voz</span></p>
        <p className="vr-mode">Se envía al hacer pausa</p>
      </header>

      <div className="vr-stage" aria-hidden="true">
        <svg className="vr-furrows" viewBox="0 0 400 120" preserveAspectRatio="none" focusable="false">
          {[0, 1, 2, 3].map(k => <path key={k} d={`M-10 ${20 + k * 28} C90 ${8 + k * 28} 160 ${36 + k * 28} 230 ${22 + k * 28} S350 ${12 + k * 28} 410 ${24 + k * 28}`} />)}
        </svg>
        <div ref={orb} className="vr-pond">
          <span className="vr-pool" />
          {[0, 1, 2, 3].map(k => <span key={k} className="vr-ring" style={{ '--k': k } as CSSProperties} />)}
        </div>
        <SurcoAvatar sheet="voz" frame={{ open: 0, listen: 1, think: 3, talk: 4 }[turn]} mood={MOOD[turn]} size={196} className="vr-surco" blink={turn === 'listen'} />
      </div>

      <div className="vr-turn" aria-hidden="true">
        <span data-on={turn === 'listen' || undefined}>Tú</span>
        <i />
        <span data-on={turn === 'talk' || turn === 'think' || undefined}>Surco</span>
      </div>
      <div className="vr-status">
        <h3 id="voice-state" role="status">{TITLE[turn](phase)}</h3>
        <p className="vr-who">{WHO[turn]}</p>
      </div>

      <div className="vr-caption" data-from={fromSurco ? 'surco' : 'you'} tabIndex={caption ? 0 : -1} aria-label={caption ? 'Subtítulo' : undefined}>
        {caption
          ? <><span className="vr-caption__who">{fromSurco ? 'Surco' : 'Tú dijiste'}</span><p>{caption}</p></>
          : <p className="vr-caption__hint">{turn === 'open'
            ? 'Si el navegador lo pide, permite el micrófono.'
            : 'Habla con calma. Cuando hagas una pausa, se lo envío a Surco.'}</p>}
      </div>

      <div className="vr-keys">
        <button type="button" className="vr-btn" onClick={interrupt} disabled={turn !== 'talk'}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          Interrumpir
        </button>
        <button type="button" className="vr-btn vr-btn--end" onClick={stop} title="Terminar conversación">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          Volver al chat
        </button>
      </div>
    </div>
  </section>;
}
