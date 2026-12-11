// Conocimiento fijo de Surco. Solo repite lo que ya dicen el contrato (contracts/api-v1.md) y la portada.
// La prioridad y las razones llegan calculadas desde la API: aquí se citan, nunca se recalculan.
import type { Parcel, Priority } from '../../lib/types';
import type { SignalLayer } from './types';

export const ASSISTANT_NAME = 'Surco';

export const priorityShort: Record<Priority, string> = { ALTA: 'Alta', MEDIA: 'Media', BAJA: 'Baja' };

export type SignalKey = 'standingWater' | 'recentHeavyRain' | 'drainageLimited';
export interface SignalInfo { key: SignalKey; layer: SignalLayer; code: 'A' | 'B' | 'C'; label: string; short: string; definition: string }

/** Mismo orden, letras y textos que el «Cuaderno de campo» de la portada. */
export const signals: SignalInfo[] = [
  { key: 'standingWater', layer: 'water', code: 'A', label: 'Agua acumulada', short: 'agua acumulada', definition: 'Charcos y suelo anegado que no se retiran tras la lluvia.' },
  { key: 'recentHeavyRain', layer: 'rain', code: 'B', label: 'Lluvia fuerte reciente', short: 'lluvia fuerte reciente', definition: 'Lluvia fuerte en los últimos días sobre la parcela.' },
  { key: 'drainageLimited', layer: 'drainage', code: 'C', label: 'Drenaje limitado', short: 'drenaje limitado', definition: 'Cuando el canal o el desagüe no dan abasto, el agua se queda.' },
];

export const layerLabel: Record<SignalLayer, string> = { water: 'agua', rain: 'lluvia', drainage: 'drenaje' };

/** Reglas ilustrativas, citadas del contrato api-v1. */
export const contractRules: { priority: Priority; text: string }[] = [
  { priority: 'ALTA', text: 'Se observa acumulación de agua, o coinciden lluvias fuertes y drenaje limitado.' },
  { priority: 'MEDIA', text: 'Se observa solo uno de esos dos factores.' },
  { priority: 'BAJA', text: 'Todas las observaciones son falsas.' },
];
export const contractOrder = 'La cola se ordena por prioridad descendente y luego por id ascendente.';
export const CONTRACT_SOURCE = 'contrato api-v1 · reglas ilustrativas';

/** «Parcela 01» → «P01». Si el nombre no lleva número, usa la posición en la cola. */
export function plotCode(parcel: Parcel, index: number): string {
  const digits = parcel.name.match(/(\d+)\s*$/)?.[1];
  return `P${(digits ?? String(index + 1)).padStart(2, '0')}`;
}

export function activeSignals(parcel: Parcel): SignalInfo[] {
  return signals.filter(s => parcel.observations[s.key]);
}

/** Cláusula del contrato que corresponde a la prioridad recibida, con el matiz de las observaciones. */
export function ruleClause(parcel: Parcel): string {
  const o = parcel.observations;
  if (parcel.priority === 'ALTA') {
    if (o.standingWater) return 'ALTA cuando se observa acumulación de agua';
    if (o.recentHeavyRain && o.drainageLimited) return 'ALTA cuando coinciden lluvias fuertes y drenaje limitado';
    return 'ALTA cuando se observa acumulación de agua o coinciden lluvias fuertes y drenaje limitado';
  }
  if (parcel.priority === 'MEDIA') return 'MEDIA cuando se observa solo uno de esos dos factores';
  return 'BAJA cuando todas las observaciones son falsas';
}

export function inspectionsLabel(count: number): string {
  return count === 1 ? '1 inspección programada' : `${count} inspecciones programadas`;
}

export function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

const timeFormat = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Hora local «14:05» de una marca ISO; vacía si no es válida. Solo se usa con horas reales de registro. */
export function formatTime(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
}
