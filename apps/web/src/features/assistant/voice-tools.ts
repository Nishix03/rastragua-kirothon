/*
  Herramientas de cliente del Modo voz (tarea 21.3): `selectParcel`, `reveal`, `setLayer`, `getConsoleState`
  y `proposeSchedule`, sobre las ConsoleActions de la consola.

  Las usan las tres sesiones de voz: el agente en tiempo real las recibe como `clientTools` (PROVISIONAL, D2:
  los nombres se acuerdan con Álvaro para configurarlos en el agente) y las sesiones por turnos y local las
  llaman al aplicar `suggestedAction` o el procedimiento que deduce el motor local.

  Regla: `proposeSchedule` NUNCA programa. Abre la tarjeta de confirmación existente del panel y resuelve
  cuando la persona confirma (por toque o con un «sí» explícito) o cancela.
*/
import { layerLabel, plotCode } from './knowledge';
import type { RevealTarget } from './engine';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from './types';
import type { ScheduleResult } from './run';

export type ProposalOutcome =
  | { outcome: 'confirmed'; results: Record<string, ScheduleResult | 'skipped'> }
  | { outcome: 'cancelled' }
  | { outcome: 'rejected'; message: string };

export interface VoiceToolHost {
  getSnapshot(): ConsoleSnapshot | null;
  actions(): ConsoleActions;
  /** Señala la región con el haz del panel. */
  beam?(target: RevealTarget, label: string): void;
  /** Abre la tarjeta de confirmación con estas parcelas y resuelve con la decisión. */
  propose(parcelIds: string[]): Promise<ProposalOutcome>;
  /** Responde a la propuesta en curso con un «sí» o un «no» explícitos. false si no hay ninguna esperando. */
  answer(yes: boolean): boolean;
  /** ¿Hay una propuesta esperando la confirmación? */
  awaiting(): boolean;
}

export interface VoiceTools {
  selectParcel(params: { parcelId?: unknown }): string;
  reveal(params: { target?: unknown }): string;
  setLayer(params: { layer?: unknown; visible?: unknown }): string;
  getConsoleState(): string;
  proposeSchedule(params: { parcelIds?: unknown; parcelId?: unknown }): Promise<string>;
  /** «Sí» o «no» dichos a la propuesta en curso. */
  answerProposal(yes: boolean): boolean;
  awaitingConfirmation(): boolean;
  /** Etiqueta corta de una parcela («P01 · Maíz»), o null si no existe en el escenario. */
  label(parcelId: string): string | null;
}

const TARGETS: RevealTarget[] = ['map', 'detail', 'queue'];
const LAYERS: SignalLayer[] = ['water', 'rain', 'drainage'];
const targetName: Record<RevealTarget, string> = { map: 'Plano', detail: 'Ficha', queue: 'Cola' };

/** Respuesta explícita a la tarjeta: solo frases cortas que empiezan por sí o no. */
export function explicitAnswer(text: string): boolean | null {
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¡!¿?.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 6) return null;
  if (/^(si|confirmo|confirmar|confirma|adelante|de acuerdo|programala|programalo|hazlo)\b/.test(t)) return true;
  if (/^(no|cancela|cancelar|cancelalo|cancelala|mejor no|todavia no|aun no)\b/.test(t)) return false;
  return null;
}

export function createVoiceTools(host: VoiceToolHost): VoiceTools {
  const parcelIndex = (id: string) => host.getSnapshot()?.parcels.findIndex(p => p.id === id) ?? -1;
  const label = (id: string) => {
    const s = host.getSnapshot();
    const i = parcelIndex(id);
    return s && i >= 0 ? plotCode(s.parcels[i], i) : null;
  };

  return {
    label,
    selectParcel({ parcelId }) {
      if (typeof parcelId !== 'string' || parcelIndex(parcelId) < 0) return 'ERROR: esa parcela no existe en el escenario.';
      host.actions().selectParcel(parcelId);
      host.actions().reveal('detail');
      host.beam?.('detail', `Ficha · ${label(parcelId)}`);
      return `Seleccionada ${label(parcelId)}.`;
    },
    reveal({ target }) {
      if (typeof target !== 'string' || !TARGETS.includes(target as RevealTarget)) return 'ERROR: usa map, detail o queue.';
      host.actions().reveal(target as RevealTarget);
      host.beam?.(target as RevealTarget, targetName[target as RevealTarget]);
      return `Mostrando ${targetName[target as RevealTarget].toLowerCase()}.`;
    },
    setLayer({ layer, visible }) {
      if (typeof layer !== 'string' || !LAYERS.includes(layer as SignalLayer) || typeof visible !== 'boolean') {
        return 'ERROR: usa layer water, rain o drainage y visible true o false.';
      }
      host.actions().setLayer(layer as SignalLayer, visible);
      host.actions().reveal('map');
      host.beam?.('map', `Plano · ${layerLabel[layer as SignalLayer]}`);
      return `Capa de ${layerLabel[layer as SignalLayer]} ${visible ? 'visible' : 'oculta'}.`;
    },
    getConsoleState() {
      const s = host.getSnapshot();
      if (!s) return JSON.stringify({ ready: false });
      // Resumen sin datos personales: lo que la persona ve en la consola.
      return JSON.stringify({
        ready: true,
        scenario: s.scenarioName,
        simulated: true,
        selected: s.selectedId,
        scheduled: s.scheduledIds,
        layers: s.layers,
        pending: s.pending,
        awaitingConfirmation: host.awaiting(),
        queue: s.parcels.map((p, i) => ({ id: p.id, code: plotCode(p, i), name: p.name, priority: p.priority, scheduled: s.scheduledIds.includes(p.id) })),
      });
    },
    async proposeSchedule({ parcelIds, parcelId }) {
      const raw = Array.isArray(parcelIds) ? parcelIds : typeof parcelId === 'string' ? [parcelId] : [];
      const s = host.getSnapshot();
      const ids = [...new Set(raw.filter((id): id is string => typeof id === 'string' && parcelIndex(id) >= 0))]
        .filter(id => !s?.scheduledIds.includes(id));
      if (!ids.length) return 'ERROR: no hay parcelas válidas sin programar para proponer.';
      if (host.awaiting()) return 'ERROR: ya hay una propuesta esperando la confirmación.';
      // Abre la tarjeta y espera la decisión de la persona. Aquí no se llama a scheduleInspection.
      const result = await host.propose(ids);
      if (result.outcome === 'cancelled') return 'La persona canceló la propuesta. No se programó nada.';
      if (result.outcome === 'rejected') return `ERROR: ${result.message}`;
      const parts = ids.map(id => {
        const r = result.results[id];
        return `${label(id)}: ${r === 'skipped' ? 'ya estaba programada' : r?.ok ? 'programada' : `no se programó (${r?.message ?? 'sin respuesta'})`}`;
      });
      return `Confirmada por la persona. ${parts.join('; ')}.`;
    },
    answerProposal: yes => host.answer(yes),
    awaitingConfirmation: () => host.awaiting(),
  };
}
