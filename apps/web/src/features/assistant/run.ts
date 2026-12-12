// Estado de un procedimiento de Surco: plan de pasos visible y, si tiene efecto, una confirmación humana.
import type { Block, Procedure } from './engine';
import type { SurcoAnswer } from './surco-api';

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
  | { id: string; role: 'assistant'; blocks: Block[]; runId?: string; suggestions?: string[]; voice?: Required<SurcoAnswer>; ai?: boolean; memory?: boolean; prediction?: boolean; weatherAt?: string; weatherPlace?: string };

export const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** Latencia simulada determinista entre 300 y 700 ms según el texto. */
export function latencyFor(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 300 + (h % 401);
}
