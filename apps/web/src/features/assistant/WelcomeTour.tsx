// Guía de bienvenida de Surco: seis pasos sobre la consola real, una vez por navegador.
// El cierre se guarda en localStorage («Ayuda» la repite incluso tras recargar).
import { useEffect, useRef } from 'react';
import type { RevealTarget } from './engine';

export const TOUR_KEY = 'rastragua.surco.tour';

export interface TourStep {
  id: string;
  title: string;
  text: string;
  /** Región que se resalta: se busca dentro de .parcel-console y, si no está, en todo el documento
   *  (el lanzador de Surco vive en un portal de body). */
  region: string | null;
  /** Región alternativa en pantalla pequeña (<48rem), donde la ficha es una hoja inferior cerrada. */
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
    id: 'schedule', label: 'Programar inspección', region: '.pc-action', target: 'detail',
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

/** Resalta la región del paso en la consola mientras la guía está abierta. */
export function useTourHighlight(host: HTMLElement | null, region: string | null) {
  useEffect(() => {
    if (!host || !region) return;
    const el = host.querySelector<HTMLElement>(region);
    if (!el) return;
    el.setAttribute('data-tour-active', '');
    return () => el.removeAttribute('data-tour-active');
  }, [host, region]);
}

export function TourCard({ step, index, total, onBack, onNext, onSkip, onFinish }: {
  step: TourStep; index: number; total: number;
  onBack: () => void; onNext: () => void; onSkip: () => void; onFinish: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const last = index === total - 1;
  // Cada paso nuevo lleva el foco a su título, para que el lector de pantalla lo anuncie.
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, [index]);

  return <section className="sv-tour" aria-labelledby="sv-tour-title" aria-describedby="sv-tour-text">
    <div className="sv-tour__top">
      <p className="sv-eyebrow sv-tour__count">Guía · paso {index + 1} de {total}</p>
      <ol className="sv-tour__dots" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <li key={i} className={i === index ? 'is-on' : i < index ? 'is-past' : ''} />)}
      </ol>
    </div>
    <div key={step.id} className="sv-tour__body">
      <p className="sv-tour__label">{step.label}</p>
      <h3 id="sv-tour-title" ref={titleRef} tabIndex={-1} className="sv-tour__title">{step.title}</h3>
      <p id="sv-tour-text" className="sv-tour__text">{step.text}</p>
      {step.sample ? <div className="sv-tour__sample" aria-label="Ejemplo de confirmación, sin efecto">
        <p className="sv-tour__sample-k">Ejemplo · no programa nada</p>
        <p className="sv-tour__sample-q">¿Programo la inspección de P01?</p>
        <div className="sv-tour__sample-btns" aria-hidden="true">
          <span className="sv-btn sv-btn--small">Sí, programar</span>
          <span className="sv-btn sv-btn--ghost sv-btn--small">Cancelar</span>
        </div>
      </div> : null}
    </div>
    <div className="sv-tour__nav">
      {last ? null : <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-tour__skip" onClick={onSkip}>Saltar</button>}
      <span className="sv-tour__spacer" />
      {index > 0 ? <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={onBack}>Atrás</button> : null}
      {last
        ? <button type="button" className="sv-btn sv-btn--small" onClick={onFinish}>Terminar</button>
        : <button type="button" className="sv-btn sv-btn--small" onClick={onNext}>Siguiente</button>}
    </div>
  </section>;
}
