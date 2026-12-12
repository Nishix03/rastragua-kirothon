// Avatar de Surco: personaje 2D que parece 3D.
// Capas (de abajo arriba): imagen del estado (render 2D con alfa y su propio surco de tierra, fundido cruzado)
// · brillo especular que sigue al puntero. El arte ya trae el suelo: no hay sombra de contacto ni capa de agua.
// Movimiento: flotación corta (2-3 px), squash & stretch al cambiar de estado, parallax rotateX/rotateY con
// perspectiva y parpadeo aleatorio (reposo ↔ parpadeo cada 3-6 s). Con reduced-motion: imagen estática del estado.
// Mientras no existan las imágenes en /assistant/, se dibuja el pin de la marca en SVG (respaldo).
import { useEffect, useRef, useState, type CSSProperties } from 'react';

export type AvatarMood = 'idle' | 'thinking' | 'explaining' | 'success' | 'warning' | 'greeting';

/** Arte en apps/web/public/assistant/: mismo lienzo cuadrado y fondo transparente en todos los estados, a 256 y 512 px. */
const ART_NAMES = {
  idle: 'reposo', blink: 'parpadeo', thinking: 'pensando', explaining: 'explicando',
  success: 'exito', warning: 'aviso', greeting: 'saludo',
} as const;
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

/** Respaldo sin arte: el pin de la marca sobre un surco de tierra, en la misma paleta del personaje. */
function FallbackPin() {
  return <svg className="sv-avatar__svg" viewBox="0 0 64 64" focusable="false" aria-hidden="true">
    <path className="sv-avatar__soil" d="M14 52.5 C20 50 44 50 50 52.5 L52 57 C44 59.5 20 59.5 12 57 Z" />
    <g className="sv-avatar__pin">
      <path className="sv-avatar__body" d={PIN} />
      <circle className="sv-avatar__face" cx="32" cy="28.6" r="8.4" />
      <circle className="sv-avatar__eye" cx="29" cy="28.4" r="1.6" />
      <circle className="sv-avatar__eye" cx="35" cy="28.4" r="1.6" />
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

const moods: AvatarMood[] = ['idle', 'greeting', 'thinking', 'explaining', 'success', 'warning'];
const tileSize = { chat: 160, guia: 192, voz: 224 };

export function SurcoAvatar({ mood = 'idle', size = 40, className = '', interactive = false, blink = true, sheet = 'chat', frame = moods.indexOf(mood) }: {
  sheet?: 'guia' | 'voz' | 'chat'; frame?: number;
  mood?: AvatarMood; size?: number; className?: string;
  /** Parallax con el puntero (solo escritorio con puntero fino y sin reduced-motion). */
  interactive?: boolean;
  blink?: boolean;
}) {
  const reduced = usePrefersReduced();
  const [status, setStatus] = useState(assetsStatus);
  const [loaded, setLoaded] = useState<Set<AssetKey>>(() => new Set<AssetKey>(['idle']));
  const [readySheet, setReadySheet] = useState<typeof sheet>();
  const illustrated = sheet && readySheet === sheet;
  const [blinking, setBlinking] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const prevMood = useRef(mood);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let inView = true;
    const sync = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, []);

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

  // Squash & stretch al cambiar de estado, con el origen en la base de tierra.
  useEffect(() => {
    if (prevMood.current === mood) return;
    prevMood.current = mood;
    const el = bodyRef.current;
    if (reduced || !el || typeof el.animate !== 'function') return;
    el.animate([
      { transform: 'scale(1, 1)' },
      { transform: 'scale(1.06, .93)', offset: .28 },
      { transform: 'scale(.97, 1.04)', offset: .58 },
      { transform: 'scale(1.01, .99)', offset: .8 },
      { transform: 'scale(1, 1)' },
    ], { duration: 520, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
  }, [mood, reduced]);

  // Parpadeo por fundido cruzado cada 3-6 s, solo en reposo.
  useEffect(() => {
    if (illustrated || !visible || !blink || reduced || mood !== 'idle' || status !== 'ok') return;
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
  }, [illustrated, visible, blink, reduced, mood, status]);

  // Parallax con el puntero: rotación de pocos grados y brillo especular desplazado.
  useEffect(() => {
    const root = rootRef.current;
    if (!visible || !interactive || reduced || !root || typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      const r = root.getBoundingClientRect();
      if (!r.width) return;
      frame = requestAnimationFrame(() => {
        const nx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 3)));
        const ny = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 3)));
        root.style.setProperty('--sv-rx', `${(-ny * 6).toFixed(2)}deg`);
        root.style.setProperty('--sv-ry', `${(nx * 8).toFixed(2)}deg`);
        root.style.setProperty('--sv-gx', `${(50 + nx * 28).toFixed(1)}%`);
        root.style.setProperty('--sv-gy', `${(32 + ny * 22).toFixed(1)}%`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(frame); };
  }, [visible, interactive, reduced]);

  const useImages = status !== 'missing';
  const shown: AssetKey = mood === 'idle' && blinking ? 'blink' : mood;
  const keys = (Object.keys(AVATAR_ASSETS) as AssetKey[]).filter(k => loaded.has(k));

  return <span ref={rootRef}
    className={`sv-avatar ${visible ? '' : 'motion-off'} sv-avatar--${mood}${status === 'ok' ? ' has-art' : ''}${interactive ? ' is-interactive' : ''} ${className}`}
    style={{ '--sv-size': `${size}px` } as CSSProperties} aria-hidden="true">
    <span ref={bodyRef} className="sv-avatar__body-wrap">
      <span className="sv-avatar__float">
        <span className="sv-avatar__tilt">
          {!illustrated && status !== 'ok' ? <FallbackPin /> : null}
          <span className="sv-sprite" data-sheet={sheet} data-frame={frame} hidden={!illustrated}
            style={{ '--sprite-row': `${-frame * 100 / 6}%` } as CSSProperties}>
            <img key={sheet} src={`/assistant/surco-${sheet}-24.webp`} width={tileSize[sheet] * 4} height={tileSize[sheet] * 6}
              alt="" draggable={false} decoding="async" fetchPriority={sheet === 'chat' ? 'low' : 'auto'}
              onLoad={() => setReadySheet(sheet)} onError={() => setReadySheet(undefined)} />
          </span>
          {!illustrated && useImages ? keys.map(k => <img key={k} className={`sv-avatar__img${k === shown ? ' is-shown' : ''}`} src={AVATAR_ASSETS[k].src} srcSet={AVATAR_ASSETS[k].srcSet} sizes={`${size}px`} alt=""
            width={size} height={size} draggable={false}
            decoding={k === 'idle' ? 'sync' : 'async'} loading={k === 'idle' ? 'eager' : 'lazy'}
            fetchPriority={k === 'idle' ? 'high' : 'low'} data-idle={k === 'idle' ? '' : undefined} data-art={k}
            onLoad={k === 'idle' ? () => setAssetsStatus('ok') : undefined}
            onError={k === 'idle' ? () => setAssetsStatus('missing') : undefined} />) : null}
          {!illustrated && <span className="sv-avatar__gloss" />}
        </span>
      </span>
    </span>
  </span>;
}
