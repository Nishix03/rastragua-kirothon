// Estado de un procedimiento de Surco: plan de pasos visible y, si tiene efecto, una confirmación humana.
import type { Block, Procedure } from './engine';
import type { PlaybackSource } from './surco-voice';

export type StepState = 'pending' | 'active' | 'done' | 'error' | 'skipped';
export interface Step { id: string; label: string; detail?: string; state: StepState; parcelId?: string }

export type RunPhase = 'running' | 'awaiting' | 'executing' | 'done' | 'cancelled';
export type ScheduleResult = { ok: true } | { ok: false; message: string; requestId?: string };

export interface Run {
  id: string;
  procedure: Procedure;
  steps: Step[];
  phase: RunPhase;
  /** Parcelas que la persona aprobó en la tarjeta de confirmación. */
  parcelIds: string[];
  results: Record<string, ScheduleResult | 'skipped'>;
}

export type Message =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'assistant'; blocks: Block[]; runId?: string; suggestions?: string[]; voice?: PlaybackSource; ai?: boolean; memory?: boolean; prediction?: boolean; localPlan?: boolean; privateReport?: boolean; option?: Exclude<Procedure, { kind: 'schedule' }>; weatherAt?: string; weatherPlace?: string };

export const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** Latencia simulada determinista entre 300 y 700 ms según el texto. */
export function latencyFor(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 300 + (h % 401);
}

/** La autorización solo vale para la parcela que se muestra en este turno. */
export function currentParcel(run: Run) {
  if (run.procedure.kind !== 'schedule') return undefined;
  return run.procedure.parcelIds.find(id => !Object.hasOwn(run.results, id));
}
