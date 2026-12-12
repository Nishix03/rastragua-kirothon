// Velo de la guía de Surco (Requirement 8.2 y 8.10).
// Portal en <body> con un SVG a pantalla completa: un trazado par-impar deja un hueco redondeado sobre
// el elemento objetivo. Cuatro capas de bloqueo alrededor del hueco impiden los clics fuera
// de él; dentro, la región sigue siendo interactiva. Los roles y aria del diálogo los pone
// quien lo use (tarea 14.3); el SVG es decorativo.
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './TourOverlay.css';

/** Margen del hueco alrededor del objetivo, en px. */
export const TOUR_HOLE_MARGIN = 10;
/** Radio de las esquinas del hueco, en px. */
export const TOUR_HOLE_RADIUS = 14;

export interface TourHoleRect { x: number; y: number; width: number; height: number }
export interface TourOverlayState {
  /** Hueco en coordenadas de la ventana (ya con el margen); null si no hay objetivo. */
  hole: TourHoleRect | null;
  viewport: { width: number; height: number };
}

const TourOverlayContext = createContext<TourOverlayState | null>(null);

/** Hueco y tamaño de la ventana para colocar el avatar y el bocadillo dentro del velo. */
export function useTourHole(): TourOverlayState {
  const state = useContext(TourOverlayContext);
  if (!state) throw new Error('useTourHole debe usarse dentro de <TourOverlay>');
  return state;
}

function viewportSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Rect del objetivo ampliado con el margen. Exportado para las pruebas y la colocación. */
export function holeFor(el: HTMLElement | null, margin = TOUR_HOLE_MARGIN): TourHoleRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left - margin, y: r.top - margin, width: r.width + margin * 2, height: r.height + margin * 2 };
}

function sameState(a: TourOverlayState, b: TourOverlayState) {
  const h = a.hole, k = b.hole;
  const holeEq = h === k || (!!h && !!k && h.x === k.x && h.y === k.y && h.width === k.width && h.height === k.height);
  return holeEq && a.viewport.width === b.viewport.width && a.viewport.height === b.viewport.height;
}

/** Sigue al objetivo con ResizeObserver, scroll (captura) y resize, agrupado en un rAF. */
function useHoleTracking(target: HTMLElement | null): TourOverlayState {
  const [state, setState] = useState<TourOverlayState>(() => ({ hole: holeFor(target), viewport: viewportSize() }));

  useLayoutEffect(() => {
    let frame = 0;
    let cached: TourHoleRect | null = null;
    let scroll = 0;
    const fixed = target && getComputedStyle(target).position === 'fixed';
    const update = (hole: TourHoleRect | null) => {
      const next = { hole, viewport: viewportSize() };
      setState(prev => sameState(prev, next) ? prev : next);
    };
    const measure = () => {
      cached = holeFor(target);
      scroll = window.scrollY;
      update(cached);
    };
    measure();
    const follow = () => {
      if (frame || fixed || !cached) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (cached) update({ ...cached, y: cached.y + scroll - window.scrollY });
      });
    };
    // Las transformaciones de entrada de un panel no disparan ResizeObserver.
    const finishEntry = (event: AnimationEvent) => {
      if (target && event.target instanceof Element && event.target.contains(target)) measure();
    };
    document.addEventListener('animationend', finishEntry);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('scrollend', measure, true);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (ro && target) ro.observe(target);
    return () => {
      document.removeEventListener('animationend', finishEntry);
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('scrollend', measure, true);
      ro?.disconnect();
    };
  }, [target]);

  return state;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Capas de bloqueo: todo el velo sin hueco, o cuatro bandas alrededor del hueco. */
function blockers({ hole, viewport }: TourOverlayState) {
  const { width: vw, height: vh } = viewport;
  if (!hole) return [{ key: 'full', left: 0, top: 0, width: vw, height: vh }];
  const top = clamp(hole.y, 0, vh);
  const bottom = clamp(hole.y + hole.height, top, vh);
  const left = clamp(hole.x, 0, vw);
  const right = clamp(hole.x + hole.width, left, vw);
  return [
    { key: 'top', left: 0, top: 0, width: vw, height: top },
    { key: 'bottom', left: 0, top: bottom, width: vw, height: vh - bottom },
    { key: 'left', left: 0, top, width: left, height: bottom - top },
    { key: 'right', left: right, top, width: vw - right, height: bottom - top },
  ];
}

export interface TourOverlayProps {
  /** Elemento que queda dentro del hueco. Con null, el velo cubre toda la pantalla. */
  target: HTMLElement | null;
  /** Avatar y bocadillo. Como función reciben el hueco; también pueden usar useTourHole(). */
  children?: ReactNode | ((state: TourOverlayState) => ReactNode);
  className?: string;
}

export default function TourOverlay({ target, children, className }: TourOverlayProps) {
  const state = useHoleTracking(target);
  // Solo se monta en el cliente: el portal necesita document.body.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const { hole, viewport } = state;
  const radius = TOUR_HOLE_RADIUS;
  let shade = `M0 0H${viewport.width}V${viewport.height}H0Z`;
  if (hole) {
    const { x, y, width, height } = hole;
    const right = x + width, bottom = y + height;
    shade += `M${x + radius} ${y}H${right - radius}Q${right} ${y} ${right} ${y + radius}
      V${bottom - radius}Q${right} ${bottom} ${right - radius} ${bottom}
      H${x + radius}Q${x} ${bottom} ${x} ${bottom - radius}
      V${y + radius}Q${x} ${y} ${x + radius} ${y}Z`;
  }

  return createPortal(
    <TourOverlayContext.Provider value={state}>
      <div className={className ? `tour-overlay ${className}` : 'tour-overlay'} data-has-hole={hole ? '' : undefined}>
        <svg className="tour-overlay__veil" aria-hidden="true" focusable="false"
          width={viewport.width} height={viewport.height} viewBox={`0 0 ${viewport.width} ${viewport.height}`}>
          <path className="tour-overlay__shade" d={shade} fillRule="evenodd" />
          {hole && <rect className="tour-overlay__hole" data-testid="tour-hole" {...hole}
            rx={radius} ry={radius} fill="none" />}
        </svg>
        {blockers(state).map(b => <div key={b.key} className="tour-overlay__block" data-block={b.key}
          style={{ left: b.left, top: b.top, width: b.width, height: b.height }} />)}
        <div className="tour-overlay__layer">
          {typeof children === 'function' ? children(state) : children}
        </div>
      </div>
    </TourOverlayContext.Provider>,
    document.body,
  );
}
