// Guía de Surco sobre el velo (Requirement 8.2 a 8.7, 8.9 y 8.10).
// Resuelve la región del paso, la lleva a la vista y pinta sobre <TourOverlay> el avatar de Surco, un
// bocadillo con el pico hacia el hueco y el haz de Surco que cruza hasta la región. En escritorio el
// bocadillo va al lado del hueco con más sitio; por debajo de 48rem es una hoja compacta fija abajo (o
// arriba, si la región queda en la mitad inferior, como el lanzador o la barra de acción).
// Accesibilidad: el foco queda atrapado entre los controles del bocadillo y la región resaltada, cada paso
// se anuncia en una región aria-live y Escape salta la guía. Quien la monta devuelve el foco al lanzador.
// El bocadillo es role="dialog" sin aria-modal: la región resaltada, fuera de él, sigue siendo operable
// con el lector de pantalla y entra en el ciclo de Tab.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';
import TourOverlay, { TOUR_HOLE_RADIUS, type TourHoleRect } from './TourOverlay';
import type { TourStep } from './WelcomeTour';
import './TourGuide.css';
import './SurcoTourMotion.css';

/** Tamaño del avatar en escritorio y en pantalla pequeña, en px. */
export const TOUR_AVATAR_SIZE = { desktop: 120, compact: 84 } as const;
/** Separación entre el hueco y el bocadillo (deja sitio al haz) y entre el bocadillo y el avatar. */
export const TOUR_GAP = 44;
export const TOUR_AVATAR_GAP = 8;
/** Margen mínimo con los bordes de la ventana. */
export const TOUR_PAD = 12;
/** Distancia mínima del pico a las esquinas del bocadillo. */
const ARROW_INSET = 24;
/** Barra de marca fija: la región no debe quedar debajo al desplazarla. */
const SCROLL_TOP = 72;

const COMPACT_QUERY = '(max-width: 47.99rem)';
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

export type TourSide = 'right' | 'left' | 'bottom' | 'top' | 'center' | 'sheet' | 'sheet-top';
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
    // Hoja fija (posición por CSS), abajo salvo que la región quede en la parte baja de la pantalla y
    // tenga más sitio por encima: entonces va arriba para no taparla. El pico apunta al centro del hueco.
    const arrow = hole ? clamp(hole.x + hole.width / 2 - TOUR_PAD, ARROW_INSET, vw - TOUR_PAD * 2 - ARROW_INSET) : 0;
    const below = hole ? vh - (hole.y + hole.height) : vh;
    const above = hole ? hole.y : 0;
    const fitsBelow = below >= bh + avatar * .8 + TOUR_PAD * 2;
    if (hole && !fitsBelow && above > below) {
      return { side: 'sheet-top', bubble: { x: TOUR_PAD, y: TOUR_PAD }, avatar: { x: vw - TOUR_PAD - avatar, y: TOUR_PAD + bh }, arrow };
    }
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

/** Lo que asoma el pico del bocadillo fuera de su borde, en px (cuadrado de 14 px girado 45°). */
const ARROW_TIP = 10;
/** Largo máximo del haz en pantalla pequeña, en px. */
export const COMPACT_BEAM_MAX = 180;

export interface TourBeam { x1: number; y1: number; x2: number; y2: number }

/**
 * Haz de Surco: sale de la punta del pico del bocadillo y llega al borde del hueco, a la altura (o el ancho)
 * más cercana dentro de sus esquinas redondeadas. Null sin hueco o si no queda tramo visible. Función pura.
 */
export function beamFor(place: TourPlacement, hole: TourHoleRect | null, bubble: { width: number; height: number }): TourBeam | null {
  if (!hole || place.side === 'center') return null;
  const r = 14;
  const alongY = (y: number) => clamp(y, hole.y + r, hole.y + hole.height - r);
  const alongX = (x: number) => clamp(x, hole.x + r, hole.x + hole.width - r);
  let b: TourBeam;
  switch (place.side) {
    case 'right': { const y = place.bubble.y + place.arrow; b = { x1: place.bubble.x - ARROW_TIP, y1: y, x2: hole.x + hole.width, y2: alongY(y) }; break; }
    case 'left': { const y = place.bubble.y + place.arrow; b = { x1: place.bubble.x + bubble.width + ARROW_TIP, y1: y, x2: hole.x, y2: alongY(y) }; break; }
    case 'bottom': { const x = place.bubble.x + place.arrow; b = { x1: x, y1: place.bubble.y - ARROW_TIP, x2: alongX(x), y2: hole.y + hole.height }; break; }
    case 'top': { const x = place.bubble.x + place.arrow; b = { x1: x, y1: place.bubble.y + bubble.height + ARROW_TIP, x2: alongX(x), y2: hole.y }; break; }
    case 'sheet': { const x = place.bubble.x + place.arrow; b = { x1: x, y1: place.bubble.y - ARROW_TIP, x2: x, y2: hole.y + hole.height }; if (b.y2 > b.y1) return null; break; }
    case 'sheet-top': { const x = place.bubble.x + place.arrow; b = { x1: x, y1: place.bubble.y + bubble.height + ARROW_TIP, x2: x, y2: hole.y }; if (b.y2 < b.y1) return null; break; }
    default: return null;
  }
  const length = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
  // En la hoja, un haz que cruzara media pantalla taparía la consola: basta con el pico.
  const compactSide = place.side === 'sheet' || place.side === 'sheet-top';
  return length < 6 || (compactSide && length > COMPACT_BEAM_MAX) ? null : b;
}

const FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Elementos que reciben el foco con Tab dentro de `root` (incluido `root`), en orden del documento. */
export function tabbablesIn(root: Element | null): HTMLElement[] {
  if (!root) return [];
  const all = [root, ...Array.from(root.querySelectorAll(FOCUSABLE))] as HTMLElement[];
  return all.filter(el => el.matches(FOCUSABLE) && el.tabIndex >= 0 && !el.closest('[hidden], [inert], [aria-hidden="true"]'));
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
  const targetRef = useRef<HTMLElement | null>(null);
  targetRef.current = target;
  const skipRef = useRef(onSkip);
  skipRef.current = onSkip;
  const [live, setLive] = useState('');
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
      // El cambio de pestaña puede terminar después de montar este paso.
      const region = resolveTourRegion(step, host, compact);
      const el = region?.closest('[hidden]') ? null : region;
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
    target.style.scrollMarginTop = compact && step.id !== 'map' && target.closest('.pc-workspace')
      ? `calc(${SCROLL_TOP}px + var(--pc-head-h, 0px))`
      : `${SCROLL_TOP}px`;
    // La hoja más el avatar que asoma por encima de ella.
    if (compact) target.style.scrollMarginBottom = `${bubbleSize.height + avatarSize + TOUR_PAD * 2}px`;
    // El lanzador vive en una capa fija (.sv-root): ya está a la vista y desplazar la página no lo mueve.
    const fixed = !!target.closest('.sv-root');
    // Una región más alta que el sitio libre se alinea arriba, bajo la barra fija: centrada, la barra
    // quedaría dentro del hueco sobre la región.
    const tall = target.getBoundingClientRect().height > window.innerHeight - SCROLL_TOP - TOUR_PAD * 2;
    if (!fixed) target.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: compact || tall ? 'start' : 'center', inline: 'nearest' });
    return () => {
      target.style.scrollMarginTop = prevTop;
      target.style.scrollMarginBottom = prevBottom;
    };
  }, [target, compact, reduced, bubbleSize.height, avatarSize, step.id]);

  /** ¿El foco está en la guía o en la región del paso? */
  const owns = useCallback((node: Node | null) => !!node && node !== document.body &&
    (!!bubbleRef.current?.contains(node) || !!targetRef.current?.contains(node)), []);

  // Cada título nuevo recibe el foco si nada de la guía lo tiene (al abrirse o si el control enfocado
  // desaparece al cambiar de paso). Si el foco está en «Siguiente», se queda ahí y el paso se anuncia.
  const titleRef = useCallback((el: HTMLHeadingElement | null) => {
    if (el && !owns(document.activeElement)) el.focus({ preventScroll: true });
  }, [owns]);

  // Trampa de foco entre el bocadillo y la región, y Escape para saltar (Requirement 8.6 y 8.9).
  // En captura sobre window: llega antes que los atajos de la consola y del panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        skipRef.current();
        return;
      }
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
      const bubble = bubbleRef.current;
      const items = [...tabbablesIn(bubble), ...tabbablesIn(targetRef.current).filter(el => !bubble?.contains(el))];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus({ preventScroll: true });
    };
    // Si el foco sale por otra vía (lector de pantalla, código de la página), vuelve al bocadillo.
    const onFocusIn = (e: FocusEvent) => {
      if (owns(e.target as Node)) return;
      const bubble = bubbleRef.current;
      (bubble?.querySelector<HTMLElement>('.tg-bubble__title') ?? bubble)?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [owns]);

  // Aviso de cada paso en la región aria-live. Se vacía y se rellena para que se lea aunque se repita.
  useEffect(() => {
    setLive('');
    const t = window.setTimeout(() => setLive(`Paso ${index + 1} de ${total}. ${step.label}. ${step.title}. ${step.text}`), 60);
    return () => window.clearTimeout(t);
  }, [step, index, total]);

  return <TourOverlay target={target} className={`tour-guide${compact ? ' is-compact' : ''}${reduced ? ' is-reduced' : ''}`}>
    {({ hole, viewport }) => {
      const place = placeTour({ hole, viewport, bubble: bubbleSize, avatar: avatarSize, compact });
      const moveBubble = compact ? undefined : { transform: `translate3d(${Math.round(place.bubble.x)}px, ${Math.round(place.bubble.y)}px, 0)` };
      // En la hoja, el avatar asoma sobre su borde superior: la altura medida de la hoja lo coloca por CSS.
      const moveAvatar = compact
        ? { '--tg-sheet-h': `${Math.round(bubbleSize.height)}px` } as CSSProperties
        : { transform: `translate3d(${Math.round(place.avatar.x)}px, ${Math.round(place.avatar.y)}px, 0)` };
      const beam = beamFor(place, hole, bubbleSize);
      return <>
        <svg className="tg-beam" aria-hidden="true" focusable="false" width={viewport.width} height={viewport.height}>
          {hole ? <rect className="tg-beam__ring" x={hole.x} y={hole.y} width={hole.width} height={hole.height}
            rx={TOUR_HOLE_RADIUS} ry={TOUR_HOLE_RADIUS} style={{ x: hole.x, y: hole.y, width: hole.width, height: hole.height }} /> : null}
          {beam ? <g key={step.id} className="tg-beam__ray">
            <line className="tg-beam__glow" x1={beam.x1} y1={beam.y1} x2={beam.x2} y2={beam.y2} pathLength={1} />
            <line className="tg-beam__line" x1={beam.x1} y1={beam.y1} x2={beam.x2} y2={beam.y2} pathLength={1} />
            <line className="tg-beam__spark" x1={beam.x1} y1={beam.y1} x2={beam.x2} y2={beam.y2} pathLength={1} />
            <circle className="tg-beam__dot" cx={beam.x2} cy={beam.y2} r={4.5} />
          </g> : null}
        </svg>
        <div className="tg-avatar" data-step={step.id} data-side={place.side} style={moveAvatar} aria-hidden="true">
          <SurcoAvatar sheet="guia" frame={index} mood={moodForStep(index, total)} size={avatarSize} blink={false} />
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
            <h3 id={titleId} ref={titleRef} className="tg-bubble__title" tabIndex={-1}>{step.title}</h3>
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
        <p className="tg-sr" aria-live="polite" aria-atomic="true">{live}</p>
      </>;
    }}
  </TourOverlay>;
}
