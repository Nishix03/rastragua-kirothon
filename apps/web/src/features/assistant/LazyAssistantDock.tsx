// Surco diferido: el panel (AssistantDock y su CSS) sale de la carga inicial y viaja en un chunk propio.
// Mientras no llega, se pintan un lanzador y una píldora de cabecera estáticos con el mismo aspecto y posición.
// El chunk se monta en inactividad (requestIdleCallback, con respaldo de setTimeout) o al primer uso:
// tocar un acceso estático, «/» o Ctrl/Cmd+K. Si la persona pidió abrir, el panel se abre en cuanto se monta.
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ASSISTANT_NAME } from './knowledge';
import type { AssistantDockProps } from './types';
import './SurcoLauncher.css';

const loadDock = () => import('./AssistantDock');
const AssistantDock = lazy(loadDock);

const DROP_KEY = 'rastragua.surco.dropped';
const IDLE_FALLBACK_MS = 1500;
const STILL = '/assistant/surco-reposo-256.webp';
const STILL_SET = '/assistant/surco-reposo-256.webp 256w, /assistant/surco-reposo-512.webp 512w';

type Trigger = 'idle' | 'launcher' | 'slot';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

export default function LazyAssistantDock(props: AssistantDockProps) {
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [ready, setReady] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [actionbar, setActionbar] = useState('0px');
  const anchorRef = useRef<HTMLSpanElement>(null);
  const compact = useMedia('(max-width: 47.99rem)');
  const reduced = useMedia('(prefers-reduced-motion: reduce)');

  const [mounted, setMounted] = useState(false);
  // Un acceso pedido por la persona (lanzador o cabecera) manda sobre el montaje en inactividad.
  const mount = useCallback((t: Trigger) => setTrigger(prev => prev && prev !== 'idle' ? prev : t), []);

  useEffect(() => {
    setHost(anchorRef.current?.closest<HTMLElement>('.parcel-console') ?? null);
    setMounted(true);
  }, []);

  // Inactividad: el panel se prepara sin competir con la carga de la consola.
  useEffect(() => {
    if (trigger) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => mount('idle'), { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => mount('idle'), IDLE_FALLBACK_MS);
    return () => window.clearTimeout(t);
  }, [trigger, mount]);

  // Atajos antes de que llegue el chunk. Después los atiende el propio dock.
  useEffect(() => {
    if (ready) return;
    const onKey = (e: KeyboardEvent) => {
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
      const cmdK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
      if ((!slash && !cmdK) || isEditable(e.target)) return;
      e.preventDefault();
      mount('launcher');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ready, mount]);

  // El lanzador estático sigue las mismas reglas que el real: solo con la consola en vista y con la caída
  // de la primera vez por sesión. Al marcarla aquí, el dock real ya no la repite al montarse.
  useEffect(() => {
    if (ready) return;
    const readBar = () => { if (host) setActionbar(getComputedStyle(host).getPropertyValue('--pc-actionbar-h').trim() || '0px'); };
    readBar();
    let first = true;
    const markSeen = () => {
      if (!first) return;
      first = false;
      let seen = true;
      try { seen = sessionStorage.getItem(DROP_KEY) === '1'; if (!seen) sessionStorage.setItem(DROP_KEY, '1'); } catch { seen = true; }
      if (!seen) { setDropping(true); window.setTimeout(() => setDropping(false), 1400); }
    };
    if (!host || typeof IntersectionObserver === 'undefined') { setInView(true); markSeen(); return; }
    const io = new IntersectionObserver(entries => {
      const visible = entries.some(e => e.isIntersecting);
      setInView(visible);
      if (visible) markSeen();
      readBar();
    }, { threshold: [0, 0.12] });
    io.observe(host);
    window.addEventListener('resize', readBar);
    return () => { io.disconnect(); window.removeEventListener('resize', readBar); };
  }, [host, ready]);

  const slotEl = host?.querySelector<HTMLElement>('[data-assistant-slot]') ?? null;
  const warm = () => { void loadDock(); };
  const openOnMount = trigger === 'launcher' || trigger === 'slot' ? trigger : null;

  // Solo en el cliente (createPortal necesita document) y hasta que el dock real esté listo.
  const still = mounted && !ready ? <>
    {createPortal(<div className={`sv-root${compact ? ' is-compact' : ''}${reduced ? ' is-reduced' : ''}`} style={{ '--sv-actionbar-h': actionbar } as CSSProperties}>
      <button type="button" className={`sv-launcher${inView ? '' : ' is-away'}${dropping ? ' is-dropping' : ''}`}
        aria-label={`Abrir ${ASSISTANT_NAME}, ${import.meta.env.PUBLIC_SURCO_API_BASE_URL && import.meta.env.PUBLIC_DATA_MODE === 'live' ? 'asistente con IA' : 'asistente simulado'}`} aria-expanded={false}
        aria-keyshortcuts="/ Control+K Meta+K" tabIndex={inView ? 0 : -1} aria-hidden={!inView ? true : undefined}
        aria-busy={openOnMount === 'launcher' ? true : undefined}
        onPointerEnter={warm} onFocus={warm} onClick={() => mount('launcher')}>
        <span className="sv-launcher__base" aria-hidden="true" />
        <span className="sv-launcher__pin" aria-hidden="true">
          <img className="sv-launcher__still" src={STILL} srcSet={STILL_SET} sizes={`${compact ? 64 : 72}px`} alt="" width={72} height={72} draggable={false} decoding="async" />
        </span>
        <span className="sv-launcher__tag" aria-hidden="true">
          <span className="sv-launcher__name">Pregunta a {ASSISTANT_NAME}</span>
          <kbd className="sv-kbd">/</kbd>
        </span>
      </button>
    </div>, document.body)}
    {slotEl ? createPortal(<span className="sv-root sv-slot">
      <button type="button" className="sv-headpill" aria-expanded={false} aria-busy={openOnMount === 'slot' ? true : undefined}
        onPointerEnter={warm} onFocus={warm} onClick={() => mount('slot')}>
        <img className="sv-headpill__still" src={STILL} alt="" width={34} height={34} draggable={false} decoding="async" />
        <span className="sv-headpill__text">Pregúntale a {ASSISTANT_NAME}<span className="sv-sr">, abrir desde la cabecera</span></span>
        <kbd className="sv-kbd sv-headpill__kbd" aria-hidden="true">/</kbd>
      </button>
    </span>, slotEl) : null}
  </> : null;

  return <>
    <span ref={anchorRef} className="sv-anchor" hidden />
    {still}
    {trigger ? <Suspense fallback={null}>
      <AssistantDock {...props} openOnMount={openOnMount} startInView={inView} onReady={() => setReady(true)} />
    </Suspense> : null}
  </>;
}
