// Guía de Surco sobre el velo (Requirement 8.3 a 8.5 y 8.10).
// Resuelve la región del paso, la lleva a la vista y pinta sobre <TourOverlay> el avatar de Surco y un
// bocadillo con el pico hacia el hueco. En escritorio el bocadillo va al lado del hueco con más sitio;
// por debajo de 48rem es una hoja compacta fija abajo y la región se desplaza para quedar por encima.
// La trampa de foco, Escape y el aviso aria-live llegan en la tarea 14.3; aquí el bocadillo ya es un
// role="dialog" con su título y su texto enlazados.
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';
import TourOverlay, { type TourHoleRect } from './TourOverlay';
import type { TourStep } from './WelcomeTour';
import './TourGuide.css';

/** Tamaño del avatar en escritorio y en pantalla pequeña, en px. */
export const TOUR_AVATAR_SIZE = { desktop: 120, compact: 84 } as const;
/** Separación entre el hueco y el bocadillo, y entre el bocadillo y el avatar. */
export const TOUR_GAP = 16;
export const TOUR_AVATAR_GAP = 8;
/** Margen mínimo con los bordes de la ventana. */
export const TOUR_PAD = 12;
/** Distancia mínima del pico a las esquinas del bocadillo. */
const ARROW_INSET = 24;
/** Barra de marca fija: la región no debe quedar debajo al desplazarla. */
const SCROLL_TOP = 72;

const COMPACT_QUERY = '(max-width: 47.99rem)';
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

export type TourSide = 'right' | 'left' | 'bottom' | 'top' | 'center' | 'sheet';
export interface TourPlacement {
  side: TourSide;
  bubble: { x: number; y: number };
  avatar: { x: number; y: number };
  /** Posición del pico a lo largo del borde del bocadillo que mira al hueco, en px. */
  arrow: number;
}
export interface PlaceTourInput {
  hole: TourHoleRect | null;
  viewport: { width: number; height: number };
  bubble: { width: number; height: number };
  avatar: number;
  compact: boolean;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** Estado del avatar por paso: saluda en el primero, celebra en el último y explica en el resto. */
export function moodForStep(index: number, total: number): AvatarMood {
  if (index <= 0) return 'greeting';
  if (index >= total - 1) return 'success';
  return 'explaining';
}

/**
 * Coloca el bocadillo y el avatar respecto al hueco. Elige el lado con más holgura entre los que caben,
 * en el orden derecha, izquierda, abajo, arriba para desempatar. Si ninguno cabe, usa el de más holgura
 * y lo ajusta a la ventana. Función pura: la usan el componente y las pruebas.
 */
export function placeTour({ hole, viewport, bubble, avatar, compact }: PlaceTourInput): TourPlacement {
  const { width: vw, height: vh } = viewport;
  const { width: bw, height: bh } = bubble;

  if (compact) {
    // Hoja fija abajo (posición por CSS). El pico apunta al centro del hueco desde el borde superior.
    const arrow = hole ? clamp(hole.x + hole.width / 2 - TOUR_PAD, ARROW_INSET, vw - TOUR_PAD * 2 - ARROW_INSET) : 0;
    return { side: 'sheet', bubble: { x: TOUR_PAD, y: vh - bh - TOUR_PAD }, avatar: { x: TOUR_PAD, y: vh - bh - TOUR_PAD - avatar }, arrow };
  }

  if (!hole) {
    const groupW = avatar + TOUR_AVATAR_GAP + bw;
    const x = clamp((vw - groupW) / 2, TOUR_PAD, vw - groupW - TOUR_PAD);
    const y = clamp((vh - bh) / 2, TOUR_PAD, vh - bh - TOUR_PAD);
    return { side: 'center', bubble: { x: x + avatar + TOUR_AVATAR_GAP, y }, avatar: { x, y: y + bh - avatar }, arrow: 0 };
  }

  const right = vw - (hole.x + hole.width);
  const bottom = vh - (hole.y + hole.height);
  const needX = TOUR_GAP + bw + TOUR_AVATAR_GAP + avatar + TOUR_PAD;
  const needY = TOUR_GAP + Math.max(bh, avatar) + TOUR_PAD;
  const candidates: { side: TourSide; slack: number }[] = [
    { side: 'right', slack: right - needX },
    { side: 'left', slack: hole.x - needX },
    { side: 'bottom', slack: bottom - needY },
    { side: 'top', slack: hole.y - needY },
  ];
  const fitting = candidates.filter(c => c.slack >= 0);
  const pool = fitting.length ? fitting : candidates;
  // reduce conserva el primero en caso de empate: el orden de la lista es el desempate.
  const side = pool.reduce((best, c) => (c.slack > best.slack ? c : best)).side;

  const cx = hole.x + hole.width / 2;
  const cy = hole.y + hole.height / 2;

  if (side === 'right' || side === 'left') {
    const y = clamp(cy - bh / 2, TOUR_PAD, vh - bh - TOUR_PAD);
    const x = side === 'right'
      ? clamp(hole.x + hole.width + TOUR_GAP, TOUR_PAD, vw - bw - TOUR_AVATAR_GAP - avatar - TOUR_PAD)
      : clamp(hole.x - TOUR_GAP - bw, TOUR_PAD + avatar + TOUR_AVATAR_GAP, vw - bw - TOUR_PAD);
    const ax = side === 'right' ? x + bw + TOUR_AVATAR_GAP : x - TOUR_AVATAR_GAP - avatar;
    return { side, bubble: { x, y }, avatar: { x: ax, y: y + bh - avatar }, arrow: clamp(cy - y, ARROW_INSET, bh - ARROW_INSET) };
  }

  // Arriba o abajo: el bocadillo se centra en el hueco y el avatar queda a su derecha.
  const groupW = bw + TOUR_AVATAR_GAP + avatar;
  const x = clamp(cx - bw / 2, TOUR_PAD, vw - groupW - TOUR_PAD);
  const y = side === 'bottom'
    ? clamp(hole.y + hole.height + TOUR_GAP, TOUR_PAD, vh - Math.max(bh, avatar) - TOUR_PAD)
    : clamp(hole.y - TOUR_GAP - bh, TOUR_PAD, vh - bh - TOUR_PAD);
  return { side, bubble: { x, y }, avatar: { x: x + bw + TOUR_AVATAR_GAP, y: y + bh - avatar }, arrow: clamp(cx - x, ARROW_INSET, bw - ARROW_INSET) };
}

/** Busca la región del paso en la consola y, si no está, en el documento (portales como el lanzador). */
export function resolveTourRegion(step: TourStep, host: ParentNode | null, compact = false): HTMLElement | null {
  const selector = (compact && step.compactRegion) || step.region;
  if (!selector || typeof document === 'undefined') return null;
  return host?.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector);
}

function useMedia(query: string) {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

/** Tamaño real del bocadillo; antes de medir se usa uno razonable para que la primera colocación no salte. */
function useBoxSize(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  const [size, setSize] = useState({ width: 352, height: 220 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const width = el.offsetWidth, height = el.offsetHeight;
      if (!width || !height) return;
      setSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return size;
}

export interface TourGuideProps {
  step: TourStep;
  /** Índice del paso, desde 0. */
  index: number;
  total: number;
  /** La consola (.parcel-console) donde se buscan las regiones. */
  host: HTMLElement | null;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  onFinish: () => void;
}

export default function TourGuide({ step, index, total, host, onBack, onNext, onSkip, onFinish }: TourGuideProps) {
  const compact = useMedia(COMPACT_QUERY);
  const reduced = useMedia(REDUCED_QUERY);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const bubbleRef = useRef<HTMLElement>(null);
  const bubbleSize = useBoxSize(bubbleRef, [step.id, compact]);
  const ids = useId();
  const titleId = `${ids}-title`, textId = `${ids}-text`;
  const first = index === 0;
  const last = index === total - 1;
  const avatarSize = compact ? TOUR_AVATAR_SIZE.compact : TOUR_AVATAR_SIZE.desktop;

  // Resuelve la región; si aún no existe (p. ej. el lanzador montándose), lo reintenta en el siguiente fotograma.
  useLayoutEffect(() => {
    let frame = 0;
    const find = (tries: number) => {
      const el = resolveTourRegion(step, host, compact);
      setTarget(el);
      if (!el && step.region && tries > 0) frame = requestAnimationFrame(() => find(tries - 1));
    };
    find(10);
    return () => cancelAnimationFrame(frame);
  }, [step, host, compact]);

  // Lleva la región a la vista. scroll-margin deja libre la barra fija y, en pantalla pequeña, la hoja.
  useEffect(() => {
    if (!target) return;
    const prevTop = target.style.scrollMarginTop;
    const prevBottom = target.style.scrollMarginBottom;
    target.style.scrollMarginTop = `${SCROLL_TOP}px`;
    // La hoja más el avatar que asoma por encima de ella.
    if (compact) target.style.scrollMarginBottom = `${bubbleSize.height + avatarSize + TOUR_PAD * 2}px`;
    // El lanzador vive en una capa fija (.sv-root): ya está a la vista y desplazar la página no lo mueve.
    const fixed = !!target.closest('.sv-root');
    if (!fixed) target.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: compact ? 'start' : 'center', inline: 'nearest' });
    return () => {
      target.style.scrollMarginTop = prevTop;
      target.style.scrollMarginBottom = prevBottom;
    };
  }, [target, compact, reduced, bubbleSize.height, avatarSize]);

  return <TourOverlay target={target} className={`tour-guide${compact ? ' is-compact' : ''}${reduced ? ' is-reduced' : ''}`}>
    {({ hole, viewport }) => {
      const place = placeTour({ hole, viewport, bubble: bubbleSize, avatar: avatarSize, compact });
      const moveBubble = compact ? undefined : { transform: `translate3d(${Math.round(place.bubble.x)}px, ${Math.round(place.bubble.y)}px, 0)` };
      // En la hoja, el avatar asoma sobre su borde superior: la altura medida de la hoja lo coloca por CSS.
      const moveAvatar = compact
        ? { '--tg-sheet-h': `${Math.round(bubbleSize.height)}px` } as CSSProperties
        : { transform: `translate3d(${Math.round(place.avatar.x)}px, ${Math.round(place.avatar.y)}px, 0)` };
      return <>
        <div className="tg-avatar" data-side={place.side} style={moveAvatar} aria-hidden="true">
          <SurcoAvatar mood={moodForStep(index, total)} size={avatarSize} blink={false} />
        </div>
        <section ref={bubbleRef} className="tg-bubble" role="dialog" aria-labelledby={titleId} aria-describedby={textId}
          data-side={place.side} data-has-hole={hole ? '' : undefined}
          style={{ ...moveBubble, '--tg-arrow': `${Math.round(place.arrow)}px` } as CSSProperties}>
          <div className="tg-bubble__top">
            <p className="tg-bubble__count">Paso {index + 1} de {total}</p>
            <ol className="tg-bubble__dots" aria-hidden="true">
              {Array.from({ length: total }, (_, i) => <li key={i} className={i === index ? 'is-on' : i < index ? 'is-past' : ''} />)}
            </ol>
          </div>
          <div key={step.id} className="tg-bubble__body">
            <p className="tg-bubble__label">{step.label}</p>
            <h3 id={titleId} className="tg-bubble__title" tabIndex={-1}>{step.title}</h3>
            <p id={textId} className="tg-bubble__text">{step.text}</p>
            {step.sample ? <div className="tg-sample" aria-label="Ejemplo de confirmación, sin efecto">
              <p className="tg-sample__k">Ejemplo · no programa nada</p>
              <p className="tg-sample__q">¿Programo la inspección de P01?</p>
              <div className="tg-sample__btns" aria-hidden="true">
                <span className="tg-btn tg-btn--primary is-inert">Sí, programar</span>
                <span className="tg-btn tg-btn--ghost is-inert">Cancelar</span>
              </div>
            </div> : null}
          </div>
          <div className="tg-bubble__nav">
            {last ? null : <button type="button" className="tg-btn tg-btn--quiet" onClick={onSkip}>Saltar</button>}
            <span className="tg-bubble__spacer" />
            {first ? null : <button type="button" className="tg-btn tg-btn--ghost" onClick={onBack}>Atrás</button>}
            {last
              ? <button type="button" className="tg-btn tg-btn--primary" onClick={onFinish}>Terminar</button>
              : <button type="button" className="tg-btn tg-btn--primary" onClick={onNext}>Siguiente</button>}
          </div>
        </section>
      </>;
    }}
  </TourOverlay>;
}
