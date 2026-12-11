import type { Parcel, Priority, Reason } from '../../lib/types';

// Textos de la consola. La prioridad y las razones llegan calculadas desde la API;
// aquí solo se traducen y se resumen, nunca se recalculan.

export const priorityLabel: Record<Priority, string> = { ALTA: 'Prioridad alta', MEDIA: 'Prioridad media', BAJA: 'Prioridad baja' };
export const priorityShort: Record<Priority, string> = { ALTA: 'Alta', MEDIA: 'Media', BAJA: 'Baja' };

export const reasonLabel: Record<Reason, string> = {
  STANDING_WATER: 'Agua acumulada en la parcela',
  RECENT_HEAVY_RAIN: 'Lluvia fuerte reciente',
  DRAINAGE_LIMITED: 'Drenaje limitado: el canal o dren no saca el agua',
  NO_SIGNALS: 'Sin señales de riesgo',
};

export type SignalKey = 'standingWater' | 'recentHeavyRain' | 'drainageLimited';
export interface SignalDef { key: SignalKey; code: 'A' | 'B' | 'C'; label: string; short: string; tiny: string }

// Mismo orden y letras que el «Cuaderno de campo» de la portada (Señal A, B y C).
export const signalDefs: SignalDef[] = [
  { key: 'standingWater', code: 'A', label: 'Agua acumulada', short: 'Agua acumulada', tiny: 'Agua' },
  { key: 'recentHeavyRain', code: 'B', label: 'Lluvia fuerte reciente', short: 'Lluvia fuerte', tiny: 'Lluvia' },
  { key: 'drainageLimited', code: 'C', label: 'Drenaje limitado · canal o dren', short: 'Drenaje limitado', tiny: 'Drenaje' },
];

/** «1 inspección programada» / «N inspecciones programadas». */
export function inspectionsLabel(count: number): string {
  return count === 1 ? '1 inspección programada' : `${count} inspecciones programadas`;
}

/** Código corto de plano: «Parcela 01» → «P01». Si el nombre no lleva número, usa la posición. */
export function plotCode(parcel: Parcel, index: number): string {
  const digits = parcel.name.match(/(\d+)\s*$/)?.[1];
  return `P${(digits ?? String(index + 1)).padStart(2, '0')}`;
}

export interface Rule { active: number; total: number; lead: string; outcome: string }

/** Regla en lenguaje natural a partir de las razones recibidas: «3 de 3 señales activas → prioridad alta». */
export function ruleFor(parcel: Parcel): Rule {
  const total = signalDefs.length;
  const active = parcel.reasons.filter(reason => reason !== 'NO_SIGNALS').length;
  const lead = active === 0 ? 'Sin señales activas'
    : active === 1 ? `1 señal activa de ${total}`
      : `${active} de ${total} señales activas`;
  return { active, total, lead, outcome: `prioridad ${priorityShort[parcel.priority].toLowerCase()}` };
}

const timeFormat = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
}
