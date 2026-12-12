// Contrato entre la consola y el asistente. Lo cambian Iván y los dos agentes de común acuerdo.
import type { Parcel } from '../../lib/types';

export type SignalLayer = 'water' | 'rain' | 'drainage';

/** Estado de la consola que el asistente puede leer. Lo construye ParcelConsole en cada render. */
export interface ConsoleSnapshot {
  mode: 'fixture' | 'live';
  scenarioName: string;
  /** En el orden recibido de la API; el asistente no recalcula prioridades. */
  parcels: Parcel[];
  selectedId: string | null;
  scheduledIds: string[];
  /** Inspecciones activas con su hora real de registro (aditivo; puede faltar). */
  inspections?: { parcelId: string; createdAt: string }[];
  layers: Record<SignalLayer, boolean>;
  /** true mientras hay un envío de inspección en curso. */
  pending: boolean;
}

/** Acciones que el asistente puede pedir a la consola. Todas pasan por la lógica real de la consola. */
export interface ConsoleActions {
  /** Solo para consultas explícitas de autoría. El contexto del modelo no contiene identificadores. */
  reporterName?(parcelId: string): string | undefined;
  /** Cambia la pestaña sin quitarle el foco a la guía. */
  showTourView?(view: 'queue' | 'map'): void;
  selectParcel(parcelId: string): void;
  /**
   * Usa el mismo flujo que el botón «Programar inspección». Resuelve cuando la API responde.
   * Siempre resuelve: si ya hay un envío en curso, devuelve { ok: false } de inmediato.
   */
  scheduleInspection(parcelId: string): Promise<{ ok: true } | { ok: false; message: string; requestId?: string }>;
  setLayer(layer: SignalLayer, visible: boolean): void;
  /** Lleva la vista y el foco al plano o a la ficha. */
  reveal(target: 'map' | 'detail' | 'queue'): void;
}

export interface AssistantDockProps {
  snapshot: ConsoleSnapshot | null;
  actions: ConsoleActions;
  apiBaseUrl?: string;
}
