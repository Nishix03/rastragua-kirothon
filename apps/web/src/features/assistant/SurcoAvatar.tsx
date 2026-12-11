// Avatar de Surco: personaje 2D que parece 3D.
// Capas (de abajo arriba): sombra de contacto CSS · imagen del estado (render 2D con alfa, fundido cruzado)
// · brillo especular que sigue al puntero · SVG de ondas de agua y gotas.
// Movimiento: flotación, squash & stretch al cambiar de estado, parallax rotateX/rotateY con perspectiva,
// parpadeo aleatorio (reposo ↔ parpadeo cada 3-6 s). Con reduced-motion: imagen estática del estado.
// Mientras no existan las imágenes en /assistant/, se dibuja el pin de la marca en SVG (respaldo).
import { useEffect, useRef, useState, type CSSProperties } from 'react';

export type AvatarMood = 'idle' | 'thinking' | 'explaining' | 'success' | 'warning';

/** Arte en apps/web/public/assistant/: mismo lienzo cuadrado y fondo transparente en todos los estados, a 256 y 512 px. */
const ART_NAMES = { idle: 'reposo', blink: 'parpadeo', thinking: 'pensando', explaining: 'explicando', success: 'exito', warning: 'aviso' } as const;
export const AVATAR_ASSETS = Object.fromEntries(Object.entries(ART_NAMES).map(([k, name]) => [k, {
  src: `/assistant/surco-${name}-256.webp`,
  srcSet: `/assistant/surco-${name}-256.webp 256w, /assistant/surco-${name}-512.webp 512w`,
}])) as Record<keyof typeof ART_NAMES, { src: string; srcSet: string }>;
type AssetKey = keyof typeof AVATAR_ASSETS;

// Estado compartido de disponibilidad de las imágenes: si reposo falla, todos los avatares usan el SVG.
let assetsStatus: 'unknown' | 'ok' | 'missing' = 'unknown';
const listeners = new Set<() => void>();
function setAssetsStatus(next: 'ok' | 'missing') {
  if (assetsStatus === next) return;
  assetsStatus = next;
  listeners.forEach(fn => fn());
}

const PIN = 'M32 50 C28.6 45.6 19 38.4 19 29.4 A13 13 0 0 1 45 29.4 C45 38.4 35.4 45.6 32 50 Z';

function FallbackPin() {
  return <svg className="sv-avatar__svg" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
    <ellipse className="sv-avatar__puddle" cx="32" cy="52.5" rx="11" ry="3" />
    <g className="sv-avatar__pin">
      <path className="sv-avatar__body" d={PIN} />
      <path className="sv-avatar__furrow" d="M24.5 27.5 C27.5 26.4 30 28.6 33.2 27.8 C35.4 27.2 37.2 26.9 39.5 27.3" />
      <path className="sv-avatar__furrow" d="M24 32.6 C27.4 31.4 30.4 33.7 33.8 32.9 C36 32.4 37.6 32.1 40 32.5" />
      <circle className="sv-avatar__eye" cx="32" cy="22.4" r="3.1" />
    </g>
  </svg>;
}

/** Ondas y gotas: capa SVG común al respaldo y a las imágenes. */
function WaterLayer() {
  return <svg className="sv-avatar__water" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
    <g className="sv-avatar__ripples">
      <ellipse cx="32" cy="56" rx="12" ry="3" />
      <ellipse cx="32" cy="56" rx="12" ry="3" />
      <ellipse cx="32" cy="56" rx="12" ry="3" />
    </g>
    <g className="sv-avatar__drops">
      <path d="M22 6 c-1.4 2.2 -2.2 3.4 -2.2 4.5 a2.2 2.2 0 0 0 4.4 0 c0 -1.1 -.8 -2.3 -2.2 -4.5z" />
      <path d="M42 3 c-1.2 1.9 -1.9 3 -1.9 3.9 a1.9 1.9 0 0 0 3.8 0 c0 -.9 -.7 -2 -1.9 -3.9z" />
      <path d="M32 0 c-1 1.6 -1.6 2.5 -1.6 3.3 a1.6 1.6 0 0 0 3.2 0 c0 -.8 -.6 -1.7 -1.6 -3.3z" />
    </g>
    <g className="sv-avatar__sparks">
      <path d="M12 18 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" />
      <path d="M52 12 l.9 2.2 2.2 .9 -2.2 .9 -.9 2.2 -.9 -2.2 -2.2 -.9 2.2 -.9z" />
      <path d="M53 34 l.7 1.6 1.6 .7 -1.6 .7 -.7 1.6 -.7 -1.6 -1.6 -.7 1.6 -.7z" />
    </g>
  </svg>;
}

function usePrefersReduced() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return reduced;
}

export function SurcoAvatar({ mood = 'idle', size = 40, className = '', interactive = false, blink = true }: {
  mood?: AvatarMood; size?: number; className?: string;
  /** Parallax con el puntero (solo escritorio con puntero fino y sin reduced-motion). */
  interactive?: boolean;
  blink?: boolean;
}) {
  const reduced = usePrefersReduced();
  const [status, setStatus] = useState(assetsStatus);
  const [loaded, setLoaded] = useState<Set<AssetKey>>(() => new Set<AssetKey>(['idle']));
  const [blinking, setBlinking] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const prevMood = useRef(mood);

  useEffect(() => {
    const sync = () => setStatus(assetsStatus);
    listeners.add(sync);
    sync();
    return () => { listeners.delete(sync); };
  }, []);

  // Si la imagen de reposo ya estaba en caché antes de hidratar, onLoad no llega: se comprueba a mano.
  useEffect(() => {
    if (assetsStatus !== 'unknown') return;
    const img = rootRef.current?.querySelector<HTMLImageElement>('img[data-idle]');
    if (img?.complete) setAssetsStatus(img.naturalWidth > 0 ? 'ok' : 'missing');
  }, []);

  // Monta la imagen de cada estado solo cuando se necesita (reposo se precarga; el resto, perezoso).
  useEffect(() => {
    setLoaded(prev => prev.has(mood) ? prev : new Set(prev).add(mood));
  }, [mood]);

  // Squash & stretch al cambiar de estado.
  useEffect(() => {
    if (prevMood.current === mood) return;
    prevMood.current = mood;
    const el = bodyRef.current;
    if (reduced || !el || typeof el.animate !== 'function') return;
    el.animate([
      { transform: 'scale(1, 1)' },
      { transform: 'scale(1.08, .9)', offset: .28 },
      { transform: 'scale(.95, 1.06)', offset: .58 },
      { transform: 'scale(1.02, .98)', offset: .8 },
      { transform: 'scale(1, 1)' },
    ], { duration: 520, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
  }, [mood, reduced]);

  // Parpadeo por fundido cruzado cada 3-6 s, solo en reposo.
  useEffect(() => {
    if (!blink || reduced || mood !== 'idle' || status !== 'ok') return;
    let timer = 0; let off = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setLoaded(prev => prev.has('blink') ? prev : new Set(prev).add('blink'));
        setBlinking(true);
        off = window.setTimeout(() => { setBlinking(false); schedule(); }, 160);
      }, 3000 + Math.random() * 3000);
    };
    schedule();
    return () => { window.clearTimeout(timer); window.clearTimeout(off); setBlinking(false); };
  }, [blink, reduced, mood, status]);

  // Parallax con el puntero: rotación de pocos grados y brillo especular desplazado.
  useEffect(() => {
    const root = rootRef.current;
    if (!interactive || reduced || !root || typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = root.getBoundingClientRect();
        if (!r.width) return;
        const nx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 3)));
        const ny = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 3)));
        root.style.setProperty('--sv-rx', `${(-ny * 7).toFixed(2)}deg`);
        root.style.setProperty('--sv-ry', `${(nx * 9).toFixed(2)}deg`);
        root.style.setProperty('--sv-gx', `${(50 + nx * 28).toFixed(1)}%`);
        root.style.setProperty('--sv-gy', `${(32 + ny * 22).toFixed(1)}%`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(frame); };
  }, [interactive, reduced]);

  const useImages = status !== 'missing';
  const shown: AssetKey = mood === 'idle' && blinking ? 'blink' : mood;
  const keys = (Object.keys(AVATAR_ASSETS) as AssetKey[]).filter(k => loaded.has(k));

  return <span ref={rootRef}
    className={`sv-avatar sv-avatar--${mood}${status === 'ok' ? ' has-art' : ''}${interactive ? ' is-interactive' : ''} ${className}`}
    style={{ '--sv-size': `${size}px` } as CSSProperties} aria-hidden="true">
    <span className="sv-avatar__shadow" />
    <span ref={bodyRef} className="sv-avatar__body-wrap">
      <span className="sv-avatar__float">
        <span className="sv-avatar__tilt">
          {status !== 'ok' ? <FallbackPin /> : null}
          {useImages ? keys.map(k => <img key={k} className={`sv-avatar__img${k === shown ? ' is-shown' : ''}`} src={AVATAR_ASSETS[k].src} srcSet={AVATAR_ASSETS[k].srcSet} sizes={`${size}px`} alt=""
            width={size} height={size} draggable={false}
            decoding={k === 'idle' ? 'sync' : 'async'} loading={k === 'idle' ? 'eager' : 'lazy'}
            fetchPriority={k === 'idle' ? 'high' : 'low'} data-idle={k === 'idle' ? '' : undefined}
            onLoad={k === 'idle' ? () => setAssetsStatus('ok') : undefined}
            onError={k === 'idle' ? () => setAssetsStatus('missing') : undefined} />) : null}
          <span className="sv-avatar__gloss" />
        </span>
      </span>
    </span>
    <WaterLayer />
  </span>;
}
