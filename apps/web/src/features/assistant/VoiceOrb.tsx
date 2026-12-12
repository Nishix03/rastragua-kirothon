import { useEffect, useRef, type RefObject } from 'react';

interface Props {
  phase: string;
  line: string;
  orb: RefObject<HTMLDivElement | null>;
  stop(): void;
  interrupt(): void;
}

export default function VoiceOrb({ phase, line, orb, stop, interrupt }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const speaking = phase.includes('hablando');
  const listening = phase.startsWith('Te escucho');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog className="voice-room" ref={dialog} aria-labelledby="voice-title" onKeyDown={e=>e.stopPropagation()} onCancel={event=>{event.preventDefault();stop();}}>
    <div className="voice-stage" data-state={speaking ? 'talk' : listening ? 'listen' : 'wait'}>
      <div className="voice-name" id="voice-title">Surco</div>
      <div className="voice-art" aria-hidden="true">
        <div ref={orb} className="voice-orb">
          <div className="voice-planet">
            <svg viewBox="0 0 240 240" fill="none">
              {Array.from({length:12},(_,i) => <path key={i} d={`M-20 ${135+i*9} C55 ${55+i*10}, 133 ${247+i*6}, 263 ${55+i*11}`} stroke="currentColor" strokeWidth={i===0?3:1.6} />)}
            </svg>
            <div className="voice-wave">{[1,2,3,4,5].map(i=><i key={i} style={{animationDelay:-i*.23+'s'}}/>)}</div>
          </div>
        </div>
      </div>
      <h3 role="status">{listening ? 'Te escucho' : speaking ? 'Surco te responde' : phase}</h3>
      <p className="voice-caption">{listening ? 'Habla y haz una pausa para enviar.' : line}</p>
      <div className="voice-keys">
        {speaking && <button onClick={interrupt} type="button">Interrumpir y hablar</button>}
        <button className="voice-end" onClick={stop} type="button" aria-label="Terminar conversación">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
          Terminar
        </button>
      </div>
    </div>
  </dialog>;
}
