/*
  Puente entre el panel de Surco y la voz (tareas 21.3 a 21.5), sobre los módulos de Álvaro
  (`surco-api.ts` y `surco-voice.ts`), sin una segunda capa de transporte.

  - `SurcoNotice`: fallo accionable (Reintentar, Escribir la pregunta, requestId copiable).
  - `SurcoCitations`: parcelas citadas por la respuesta (D3, provisional), con enlace a su ficha.
  - `useVoiceDock`: «Hablar con Surco» monta el Modo voz (`voice-mode-panel.tsx`, con React.lazy). Las
    preguntas del Modo voz pasan por el mismo `ask()` del chat, así que la transcripción y las respuestas
    quedan en el historial y programar siempre pasa por la tarjeta de confirmación. Al cerrar el panel o
    desmontarlo, el Modo voz se cierra y suelta el micrófono; `pagehide` lo gestiona el propio panel de voz.
*/
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { RevealTarget } from './engine';
import { currentParcel, type Message, type Run } from './run';
import type { SurcoApi } from './surco-api';
import type { ConsoleActions, ConsoleSnapshot } from './types';
import type { SurcoFailure } from './voice-errors';
import { createVoiceTools, type ProposalOutcome, type VoiceTools } from './voice-tools';

export const loadVoicePanel = () => import('./voice-mode-panel');
const VoiceModePanel = lazy(loadVoicePanel);

/** Oculta el registro y la entrada del chat mientras dura el Modo voz (siguen montados y conservan su estado). */
export const VOICE_HIDDEN = { display: 'none' } as const;

/** Aviso de un fallo de Surco con sus salidas. */
export function SurcoNotice({ failure, onRetry, onWrite, onClose }: {
  failure: SurcoFailure; onRetry?: () => void; onWrite?: () => void; onClose?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!failure.requestId) return;
    try { await navigator.clipboard.writeText(failure.requestId); setCopied(true); } catch { setCopied(false); }
  };
  return <div className="sv-voice is-error sv-surco-notice" role="alert">
    <span className="sv-voice__text">{failure.message}
      {failure.requestId ? <> <span className="sv-surco-notice__ref">Referencia <code>{failure.requestId}</code></span></> : null}
    </span>
    {onRetry ? <button type="button" className="sv-btn sv-btn--small sv-voice__btn" onClick={onRetry}>Reintentar</button> : null}
    {failure.write && onWrite ? <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={onWrite}>Escribir la pregunta</button> : null}
    {failure.requestId ? <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={() => void copy()}>{copied ? 'Referencia copiada' : 'Copiar referencia'}</button> : null}
    {onClose ? <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-voice__btn" onClick={onClose}>Cerrar</button> : null}
  </div>;
}

/** Citas de la respuesta: cada parcela abre su ficha en la consola. */
export function SurcoCitations({ ids, label, onOpen }: { ids: string[]; label: (id: string) => string; onOpen: (id: string) => void }) {
  return <p className="sv-source sv-cites">
    <span>Cita</span>
    {ids.map(id => <button key={id} type="button" className="sv-chip sv-cites__chip" onClick={() => onOpen(id)}
      aria-label={`Abrir la ficha de ${label(id)} en la consola`}>{label(id)}</button>)}
  </p>;
}

export interface VoiceDockOptions {
  open: boolean;
  surcoApi: SurcoApi | null;
  messages: Message[];
  runs: Record<string, Run>;
  thinking: boolean;
  getSnapshot(): ConsoleSnapshot | null;
  actions(): ConsoleActions;
  beam(target: RevealTarget, label: string): void;
  /** El mismo envío del chat: añade la pregunta y la respuesta al historial. */
  ask(text: string): Promise<void> | void;
  append(messages: Message[]): void;
  nextId(prefix: string): string;
  /** Crea un procedimiento de programar (fase 'running') y devuelve su id. */
  createRun(parcelIds: string[]): string;
  startRun(runId: string): void;
  confirmRun(runId: string, id: string): void;
  cancelRun(runId: string): void;
  chatIssue: SurcoFailure | null;
  retryChat(): void;
  /** Al entrar: para el dictado y el audio del chat. */
  onEnter(): void;
  /** Al volver al chat, para devolver el foco al campo. */
  onExit(): void;
}

const LIVE_PHASES = new Set(['running', 'awaiting', 'executing']);

export function useVoiceDock(options: VoiceDockOptions) {
  const opts = useRef(options);
  opts.current = options;
  const [active, setActive] = useState(false);
  const [generation, setGeneration] = useState(0);
  /** Mensajes anteriores al Modo voz: la vista muestra solo lo nuevo. */
  const [since, setSince] = useState(0);
  const sinceRef = useRef(0);
  const runsRef = useRef(options.runs);
  runsRef.current = options.runs;
  const pending = useRef<{ runId: string; resolve: (o: ProposalOutcome) => void } | null>(null);

  /** Última propuesta del Modo voz o del chat que sigue esperando o acaba de resolverse. */
  const latestRun = (): Run | undefined => {
    const fresh = opts.current.messages.slice(sinceRef.current).flatMap(m => m.role === 'assistant' && m.runId && runsRef.current[m.runId] ? [runsRef.current[m.runId]] : []);
    return fresh.at(-1);
  };

  const tools = useRef<VoiceTools | null>(null);
  tools.current ??= createVoiceTools({
    getSnapshot: () => opts.current.getSnapshot(),
    actions: () => opts.current.actions(),
    beam: (t, l) => opts.current.beam(t, l),
    awaiting: () => { const r = latestRun(); return !!r && r.procedure.kind === 'schedule' && LIVE_PHASES.has(r.phase) && r.phase !== 'executing'; },
    answer: yes => {
      const r = latestRun();
      if (!r || r.procedure.kind !== 'schedule' || r.phase !== 'awaiting') return false;
      const id = currentParcel(r);
      if (!id) return false;
      if (yes) opts.current.confirmRun(r.id, id); else opts.current.cancelRun(r.id);
      return true;
    },
    // Herramienta `proposeSchedule` (agente en tiempo real): abre la tarjeta del panel y espera la decisión.
    propose: parcelIds => {
      const o = opts.current;
      const runId = o.createRun(parcelIds);
      o.append([{ id: o.nextId('a'), role: 'assistant', runId,
        blocks: [{ type: 'text', text: 'Propuesta desde el Modo voz. Confirma o cancela en la tarjeta; sin tu confirmación no se envía nada.' }] }]);
      o.startRun(runId);
      return new Promise<ProposalOutcome>(resolve => {
        pending.current?.resolve({ outcome: 'cancelled' });
        pending.current = { runId, resolve };
      });
    },
  });

  useEffect(() => {
    const p = pending.current;
    const run = p ? options.runs[p.runId] : undefined;
    if (!p || !run) return;
    if (run.phase === 'done') { pending.current = null; p.resolve({ outcome: 'confirmed', results: run.results }); }
    else if (run.phase === 'cancelled') { pending.current = null; p.resolve({ outcome: 'cancelled' }); }
  }, [options.runs]);

  const close = useCallback(() => { setActive(false); }, []);
  const start = useCallback(() => {
    opts.current.onEnter();
    sinceRef.current = opts.current.messages.length;
    setSince(sinceRef.current);
    setGeneration(g => g + 1);
    setActive(true);
  }, []);
  // Cerrar el panel termina el Modo voz: el panel de voz se desmonta y suelta el micrófono.
  useEffect(() => { if (!options.open) setActive(false); }, [options.open]);

  const onExit = useCallback(() => { setActive(false); opts.current.onExit(); }, []);

  /** Se llama en el JSX del panel, cuando ya existen `env` y `busy`. */
  const render = (renderRun: (run: Run) => ReactNode, renderOption: (message: Message) => ReactNode): ReactNode => {
    if (!active) return null;
    const run = latestRun();
    const last = options.messages.length > since ? options.messages.at(-1) : undefined;
    const showRun = run && run.procedure.kind === 'schedule' ? run : undefined;
    return <Suspense fallback={<p className="sv-sr" role="status">Preparando el Modo voz…</p>}>
      <VoiceModePanel key={generation} api={options.surcoApi} messages={options.messages.slice(since)} thinking={options.thinking}
        ask={options.ask} append={options.append} nextId={options.nextId} tools={tools.current!}
        chatIssue={options.chatIssue} retryChat={options.retryChat} getSnapshot={options.getSnapshot} onExit={onExit}>
        {last && renderOption(last)}
        {showRun ? renderRun(showRun) : null}
      </VoiceModePanel>
    </Suspense>;
  };

  return { active, start, render, close };
}
