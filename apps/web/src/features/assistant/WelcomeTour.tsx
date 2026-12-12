// Datos de la guía de bienvenida de Surco: seis pasos sobre la consola real, una vez por navegador.
// El cierre se guarda en localStorage («Ayuda» la repite incluso tras recargar). La guía se pinta con
// TourGuide sobre el velo de TourOverlay.
import type { RevealTarget } from './engine';

export const TOUR_KEY = 'rastragua.surco.tour';
/** Evento de window con el que la Configuración pide repetir la guía (Requirement 8.8). */
export const TOUR_EVENT = 'rastragua:tour';

export interface TourStep {
  id: string;
  title: string;
  text: string;
  /** Región que se resalta: se busca dentro de .parcel-console y, si no está, en todo el documento
   *  (el lanzador de Surco vive en un portal de body). */
  region: string | null;
  /** Región alternativa en pantalla pequeña (<48rem): la ficha es una hoja inferior cerrada y la acción
   *  vive en la barra inferior. */
  compactRegion?: string;
  target: RevealTarget | null;
  /** Selecciona la primera parcela de la cola antes de mostrar su ficha. */
  selectFirst?: boolean;
  /** Muestra el ejemplo de confirmación, sin efecto. */
  sample?: boolean;
  label: string;
}

// Requirement 8.4: cabecera, Cola, Plano y capas, Ficha, «Programar inspección» y lanzador de Surco.
export const TOUR_STEPS: TourStep[] = [
  {
    id: 'header', label: 'Escenario', region: '.pc-head', target: null,
    title: 'Hola, soy Surco',
    text: 'Te enseño la consola en seis pasos. Arriba ves el escenario simulado y cuántas parcelas llevas programadas.',
  },
  {
    id: 'queue', label: 'Cola de parcelas', region: '.pc-queue', target: 'queue',
    title: 'La cola ya viene ordenada',
    text: 'Pongo primero la parcela más urgente. La prioridad se lee en texto y en color: Alta, Media o Baja.',
  },
  {
    id: 'map', label: 'Plano y sus capas', region: '.pc-map', target: 'map',
    title: 'El plano muestra las señales',
    text: 'Cada capa enciende una señal: A agua acumulada, B lluvia fuerte y C drenaje limitado. Si eliges una parcela aquí, también queda elegida en la cola.',
  },
  {
    id: 'detail', label: 'Ficha de parcela', region: '.pc-sheet', compactRegion: '.pc-item.is-selected', target: 'detail', selectFirst: true,
    title: 'La ficha explica el porqué',
    text: 'Aquí te muestro las señales observadas y la regla que fija su prioridad.',
  },
  {
    // En pantalla pequeña .pc-action es display: contents (sin caja): se señala su botón en la barra inferior.
    id: 'schedule', label: 'Programar inspección', region: '.pc-action', compactRegion: '.pc-action .pc-cta', target: 'detail',
    title: 'Programa la visita',
    text: 'Con «Programar inspección» la parcela entra en la cola de visitas. Si recargas, sigue programada. Ahora no programo nada.',
  },
  {
    id: 'launcher', label: 'Surco', region: '.sv-launcher', target: null, sample: true,
    title: 'Aquí me encuentras',
    text: 'Pregúntame por escrito o con la voz. Si me pides programar, antes te enseño qué voy a hacer y espero tu confirmación.',
  },
];

export function tourDone(): boolean {
  try { return localStorage.getItem(TOUR_KEY) === 'done'; } catch { return true; }
}
export function markTourDone() {
  try { localStorage.setItem(TOUR_KEY, 'done'); } catch { /* sin almacenamiento: la guía no se recuerda */ }
}
