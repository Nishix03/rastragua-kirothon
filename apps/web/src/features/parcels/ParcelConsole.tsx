import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { asApiError, createFixtureApi, createLiveApi, getSessionId, type ParcelApi } from '../../lib/parcel-api';
import { type ApiError, type Inspection, type Parcel, type Scenario } from '../../lib/types';
import { BRAND_MARK_READY, BrandMark, BrandSymbol } from './BrandMark';
import { type SignalKey, formatTime, inspectionsLabel, plotCode, priorityLabel, priorityShort, reasonLabel, ruleFor, signalDefs } from './copy';
// Surco se carga en diferido (React.lazy en su propio chunk); hasta entonces pinta un lanzador estático equivalente.
import LazyAssistantDock from '../assistant/LazyAssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../assistant/types';
import FieldMap from './FieldMap';
import FieldReportInvite, { type RefreshOutcome } from './FieldReportInvite';
import { describeDetails } from './field-report';
import { prefersReducedMotion } from './motion';
import { AlertIcon, ArrowIcon, PinIcon, SignalIcon } from './icons';
import { firstOnScreen, flyToken } from './motion';
import './ParcelConsole.css';

export type DataMode = 'fixture' | 'live';
const REPORT_POLL_MS = 4000;
export interface ParcelConsoleProps { mode: DataMode; apiBaseUrl: string }

type Failure = { error: ApiError; parcelId?: string; parcelName?: string };
type Loaded = { scenario: Scenario; inspections: Inspection[]; api: ParcelApi; sessionId: string };
type ScheduleOutcome = Awaited<ReturnType<ConsoleActions['scheduleInspection']>>;
const layerKey: Record<SignalLayer, SignalKey> = { water: 'standingWater', rain: 'recentHeavyRain', drainage: 'drainageLimited' };
/** Pantalla pequeña: el mismo corte que la cabecera compacta, AssistantDock y TourGuide. */
const COMPACT_QUERY = '(max-width: 47.99rem)';
/** Vistas del selector segmentado de pantalla pequeña (Requirement 16.2). */
type View = 'queue' | 'map';
const VIEWS: View[] = ['queue', 'map'];

/** Coincidencia de una media query. Empieza en false para que la hidratación coincida con el HTML del servidor. */
function useMedia(query: string) {
  const [matches, setMatches] = useState(false);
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

/** true mientras la guía de bienvenida pinta su velo (portal .tour-overlay en <body>). */
function useTourActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    const check = () => setActive(Boolean(document.querySelector('body > .tour-overlay')));
    check();
    // Solo los hijos directos de <body>: el coste es mínimo y no observa el árbol entero.
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return active;
}

function ErrorNotice({ failure, retry, retryRef }: { failure: Failure; retry: () => void; retryRef?: Ref<HTMLButtonElement> }) {
  const [copyStatus, setCopyStatus] = useState('');
  const requestId = failure.error.requestId;
  async function copy() {
    try { await navigator.clipboard.writeText(requestId!); setCopyStatus('Identificador copiado.'); }
    catch { setCopyStatus('No se pudo copiar. Selecciona el identificador y cópialo manualmente.'); }
  }
  return <div className="pc-error" role="alert">
    <AlertIcon className="pc-error__icon" />
    <div className="pc-error__body">
      <p className="pc-error__title">{failure.parcelName ? `No se confirmó la inspección de ${failure.parcelName}.` : 'No se pudo cargar el escenario.'}</p>
      <p className="pc-error__message">{failure.error.message}</p>
      {requestId ? <p className="pc-error__id">Identificador de solicitud: <code>{requestId}</code></p> : null}
      <div className="pc-error__actions">
        <button ref={retryRef} className="pc-btn pc-btn--small" type="button" onClick={retry}>Reintentar</button>
        {requestId ? <button className="pc-btn pc-btn--ghost pc-btn--small" type="button" onClick={copy}>Copiar identificador de solicitud</button> : null}
      </div>
      {copyStatus ? <p className="pc-error__copy" role="status">{copyStatus}</p> : null}
    </div>
  </div>;
}

/** Sello de cuaderno: anillo con texto y, en el centro, el pin de inspección (o el símbolo de la marca). */
function Stamp({ time, fresh }: { time: string; fresh: boolean }) {
  const ring = 'INSPECCIÓN PROGRAMADA · RASTRAGUA · ';
  return <div className={`pc-stamp${fresh ? ' is-fresh' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 160 160" className="pc-stamp__svg">
      <defs><path id="pc-stamp-ring" d="M80 80 m-57 0 a57 57 0 1 1 114 0 a57 57 0 1 1 -114 0" /></defs>
      <circle cx="80" cy="80" r="75" className="pc-stamp__rim" />
      <circle cx="80" cy="80" r="69" className="pc-stamp__rim pc-stamp__rim--thin" />
      <circle cx="80" cy="80" r="46" className="pc-stamp__rim pc-stamp__rim--thin" />
      <text className="pc-stamp__ring"><textPath href="#pc-stamp-ring" textLength="352">{ring}</textPath></text>
      {BRAND_MARK_READY
        ? <g transform="translate(55 44) scale(.78)" className="pc-stamp__mark"><BrandSymbol pinClassName="pc-stamp__pin" /></g>
        : null}
      <text x="80" y="110" className="pc-stamp__time">{time}</text>
    </svg>
  </div>;
}

export default function ParcelConsole({ mode, apiBaseUrl }: ParcelConsoleProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [layers, setLayers] = useState<Record<SignalKey, boolean>>({ standingWater: true, recentHeavyRain: true, drainageLimited: true });
  const [arrival, setArrival] = useState<Parcel[]>([]);
  useEffect(() => {
    if (!arrival.length) return;
    const timer = setTimeout(() => setArrival([]), 8000);
    return () => clearTimeout(timer);
  }, [arrival]);
  const [reportNotice, setReportNotice] = useState('');
  // Fila plegable «Reporte del agricultor» (solo pantalla pequeña; en escritorio la tarjeta se ve siempre).
  const [reportOpen, setReportOpen] = useState(false);
  const headRef = useRef<HTMLElement>(null);
  const headSentinelRef = useRef<HTMLSpanElement>(null);
  // Hoja inferior de la ficha (solo móvil): abierta o recogida.
  const [sheetOpen, setSheetOpen] = useState(false);
  // Razones plegables (solo se pliegan en el modo compacto de la ficha).
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const focusSheetOnOpen = useRef(false);
  const swipe = useRef<{ y: number; moved: boolean } | null>(null);
  const submitting = useRef(false);
  const generation = useRef(0);
  const actionHadFocus = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const mapRef = useRef<HTMLElement>(null);
  const queueRef = useRef<HTMLElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const actionRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const peekRef = useRef<HTMLButtonElement>(null);
  // Selector Cola | Plano (solo pantalla pequeña). Con la guía activa se ven las dos vistas, como en escritorio,
  // para que cada paso encuentre su región a la vista.
  const compact = useMedia(COMPACT_QUERY);
  const touring = useTourActive();
  const [view, setView] = useState<View>('queue');
  const tabbed = compact && !touring;
  // En móvil la cola puede empezar a usarse sin montar el SVG oculto.
  // El primer toque en Plano o una visita de la guía se adelantan al turno libre.
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    if (!loaded || mapReady) return;
    if (!tabbed || view === 'map') { setMapReady(true); return; }
    const prepare = () => setMapReady(true);
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(prepare, { timeout: 1800 });
      return () => window.cancelIdleCallback(idle);
    }
    const timer = setTimeout(prepare, 700);
    return () => clearTimeout(timer);
  }, [loaded, mapReady, tabbed, view]);
  const tabRefs = useRef<Record<View, HTMLButtonElement | null>>({ queue: null, map: null });
  const panelRefs = useRef<Record<View, HTMLDivElement | null>>({ queue: null, map: null });
  /** true cuando la ficha se muestra como hoja inferior (lo decide el CSS por ancho de la consola). */
  const isSheetMode = useCallback(() => {
    const side = sideRef.current;
    return Boolean(side) && typeof getComputedStyle === 'function' && getComputedStyle(side!).getPropertyValue('--pc-sheet-mode').trim() === '1';
  }, []);
  /** Elegir una parcela; en móvil abre la hoja con su ficha sin salir del plano. */
  const choose = useCallback((id: string) => {
    const sheet = isSheetMode();
    setSelectedId(id);
    if (sheet) setSheetOpen(true);
  }, [isSheetMode]);
  const openSheet = (open: boolean, focus = false) => { focusSheetOnOpen.current = open && focus; setSheetOpen(open); };

  // Altura de la barra de acción fija (móvil) para que el lanzador del asistente se coloque encima.
  const hasWorkspace = Boolean(loaded);
  useLayoutEffect(() => {
    const root = rootRef.current, bar = sideRef.current;
    if (!root) return;
    const update = () => {
      const sheet = bar ? getComputedStyle(bar).getPropertyValue('--pc-sheet-mode').trim() === '1' : false;
      const height = sheet && bar ? bar.getBoundingClientRect().height : 0;
      // Altura real de la barra (con la hoja abierta incluida): la leen Surco y su botón de 48 px.
      root.style.setProperty('--pc-actionbar-h', `${Math.round(height)}px`);
      // Altura de la barra recogida, sin la hoja: reserva el hueco bajo la última tarjeta para que nada quede debajo.
      const card = sheetRef.current;
      const cardH = card && sheet ? card.getBoundingClientRect().height : 0;
      const open = card && cardH > 0 ? cardH + parseFloat(getComputedStyle(card).marginTop) + parseFloat(getComputedStyle(card).marginBottom) : 0;
      root.style.setProperty('--pc-actionbar-rest', `${Math.max(0, Math.round(height - (open || 0)))}px`);
      // Alto de la cabecera fija: la hoja abierta se limita para no taparla.
      root.style.setProperty('--pc-head-h', `${Math.round(headRef.current?.getBoundingClientRect().height ?? 0)}px`);
    };
    update();
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    observer.observe(root);
    if (headRef.current) observer.observe(headRef.current);
    return () => observer.disconnect();
  }, [hasWorkspace]);
  // Escape recoge la hoja desde cualquier punto (también con el foco en el plano o la cola).
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isSheetMode()) return;
      const inside = sideRef.current?.contains(document.activeElement) ?? false;
      setSheetOpen(false);
      if (inside) peekRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (sheetOpen && focusSheetOnOpen.current) { focusSheetOnOpen.current = false; sheetRef.current?.focus({ preventScroll: true }); }
  }, [sheetOpen]);
  // Hoja abierta con la cabecera aún en el flujo (p. ej. con la alerta de lluvia encima): se lleva la cabecera
  // a su posición fija para que la hoja, limitada a lo que queda bajo ella, nunca tape el selector.
  useEffect(() => {
    const head = headRef.current, sentinel = headSentinelRef.current;
    if (!sheetOpen || !head || !sentinel || 'stuck' in head.dataset || !isSheetMode()) return;
    const barH = parseFloat(rootRef.current ? getComputedStyle(rootRef.current).getPropertyValue('--pc-bar-h') : '') || 0;
    const delta = sentinel.getBoundingClientRect().top - barH;
    if (delta > 1) window.scrollBy({ top: delta, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [sheetOpen]);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = { reasons: `${uid}-razones`, queue: `${uid}-cola`, map: `${uid}-plano`, help: `${uid}-ayuda`, detail: `${uid}-detalle`, sheet: `${uid}-ficha`, report: `${uid}-reporte` };
  const tabId = (v: View) => `${uid}-pestana-${v}`;
  const panelId = (v: View) => `${uid}-vista-${v}`;

  useEffect(() => {
    let active = true;
    generation.current += 1;
    setLoaded(null);
    setFailure(null);
    setPendingId(null);
    setConfirmedId(null);
    submitting.current = false;
    async function load() {
      try {
        const api = mode === 'fixture' ? createFixtureApi() : createLiveApi(apiBaseUrl);
        const sessionId = getSessionId();
        const [scenario, inspections] = await Promise.all([api.getScenario(sessionId), api.getInspections(sessionId)]);
        if (active) {
          setLoaded({ scenario: scenario.data, inspections: inspections.data, api, sessionId });
          setSelectedId(previous => scenario.data.parcels.some(p => p.id === previous) ? previous : scenario.data.parcels[0]?.id ?? '');
        }
      } catch (error) { if (active) setFailure({ error: asApiError(error) }); }
    }
    void load();
    return () => { active = false; generation.current += 1; };
  }, [mode, apiBaseUrl, attempt]);

  // Reportes de campo: la cola se refresca sola cada pocos segundos para mostrar lo que reporta el agricultor.
  const loadedApi = loaded?.api;
  const loadedSession = loaded?.sessionId;
  const settled = !!loaded || !!failure;
  useEffect(() => {
    if (settled) window.dispatchEvent(new Event('rastragua:ready'));
  }, [settled]);
  const scenarioRef = useRef<Scenario | null>(null);
  scenarioRef.current = loaded?.scenario ?? null;
  // Misma consulta para el sondeo, la vuelta a la pestaña y el botón «Actualizar la cola» de la tarjeta de reporte.
  const refreshRef = useRef<() => Promise<RefreshOutcome>>(async () => 'busy');
  useEffect(() => {
    if (!loadedApi || !loadedSession) return;
    let busy = false;
    const refresh = async (): Promise<RefreshOutcome> => {
      if (busy || submitting.current) return 'busy';
      busy = true;
      try {
        const next = (await loadedApi.getScenario(loadedSession)).data;
        const current = scenarioRef.current;
        if (!current || JSON.stringify(current) === JSON.stringify(next)) return 'same';
        const before = new Map(current.parcels.map(p => [p.id, p.reportedAt]));
        const fresh = next.parcels.filter(p => p.reportedAt && p.reportedAt !== before.get(p.id));
        setLoaded(state => state && state.api === loadedApi ? { ...state, scenario: next } : state);
        if (fresh.length) {
          setArrival(fresh);
          setReportNotice(fresh.map(p => `Llegó un reporte de campo de ${p.name}: ${priorityLabel[p.priority].toLowerCase()}.`).join(' '));
        }
        return 'updated';
      } catch { return 'error'; /* Sin conexión momentánea: se reintenta en el siguiente ciclo. */ }
      finally { busy = false; }
    };
    refreshRef.current = refresh;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refresh();
    }, REPORT_POLL_MS);
    // Al volver a la pestaña de la consola (p. ej. tras enviar el reporte en otra), se consulta enseguida.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      refreshRef.current = async () => 'busy';
    };
  }, [loadedApi, loadedSession]);

  async function schedule(parcelId: string): Promise<ScheduleOutcome> {
    if (!loaded) return { ok: false, message: 'El escenario todavía no está cargado.' };
    if (submitting.current) return { ok: false, message: 'Ya hay una inspección en envío. Espera la confirmación.' };
    if (!loaded.scenario.parcels.some(p => p.id === parcelId)) return { ok: false, message: 'Esa parcela no está en el escenario.' };
    submitting.current = true;
    const currentGeneration = generation.current;
    const focused = typeof document === 'undefined' ? null : document.activeElement;
    actionHadFocus.current = focused !== null && (focused === ctaRef.current || focused === retryRef.current);
    setPendingId(parcelId);
    setConfirmedId(null);
    setFailure(null);
    try {
      const result = await loaded.api.scheduleInspection(loaded.sessionId, parcelId);
      if (currentGeneration === generation.current) {
        setLoaded(current => current ? {
          ...current, inspections: [...current.inspections.filter(i => i.parcelId !== parcelId), result.data],
        } : current);
        setConfirmedId(parcelId);
        setFreshId(parcelId);
      }
      return { ok: true };
    } catch (error) {
      const apiError = asApiError(error);
      if (currentGeneration === generation.current) setFailure({ error: apiError, parcelId, parcelName: loaded.scenario.parcels.find(p => p.id === parcelId)?.name });
      return { ok: false, message: apiError.message, requestId: apiError.requestId };
    } finally {
      if (currentGeneration === generation.current) { submitting.current = false; setPendingId(null); }
    }
  }

  // Clímax: el sello cae sobre la ficha, el pin cae sobre la parcela y una ficha viaja a la cola. Solo tras la respuesta.
  useEffect(() => {
    if (!freshId) return;
    const root = rootRef.current;
    const focused = document.activeElement;
    if (actionHadFocus.current && (!focused || focused === document.body || !root?.contains(focused))) statusRef.current?.focus({ preventScroll: true });
    actionHadFocus.current = false;
    const escape = (value: string) => typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value;
    const target = firstOnScreen([
      root?.querySelector('[data-counter]'),
      root?.querySelector(`[data-queue-id="${escape(freshId)}"] .pc-done-chip`),
      root?.querySelector(`[data-plot-id="${escape(freshId)}"] [data-stamp-target]`),
    ]);
    // En escritorio, si el sello quedaría bajo la barra de la página, se acerca a la vista.
    const stamp = root?.querySelector('.pc-stamp');
    if (stamp && !latest.current.isSheetMode()) {
      const top = stamp.getBoundingClientRect().top;
      const safe = parseFloat(getComputedStyle(root!).getPropertyValue('--pc-safe-top')) || 96;
      if (top < safe) window.scrollBy({ top: top - safe - 12, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    const origin = statusRef.current?.querySelector('.pc-achieve__seal') ?? statusRef.current;
    const launch = window.setTimeout(() => flyToken(origin, target, root), 240);
    const settle = window.setTimeout(() => setFreshId(null), 2600);
    return () => { window.clearTimeout(launch); window.clearTimeout(settle); };
  }, [freshId]);

  // Tras un error de envío, el foco pasa a «Reintentar» si la acción tenía el foco.
  useEffect(() => {
    if (failure?.parcelId && actionHadFocus.current) { retryRef.current?.focus(); actionHadFocus.current = false; }
  }, [failure]);

  const parcels = useMemo(() => loaded?.scenario.parcels ?? [], [loaded]);
  const selectedIndex = parcels.findIndex(p => p.id === selectedId);
  const selected: Parcel | undefined = parcels[selectedIndex];
  const scheduledIds = useMemo(() => new Set(loaded?.inspections.map(i => i.parcelId) ?? []), [loaded]);
  const timeOf = (id: string) => formatTime(loaded?.inspections.find(i => i.parcelId === id)?.createdAt ?? '');
  const isScheduled = selected ? scheduledIds.has(selected.id) : false;
  const confirmedParcel = isScheduled ? selected : parcels.find(p => p.id === confirmedId);
  const confirmedTime = confirmedParcel ? timeOf(confirmedParcel.id) : '';
  const retry = () => failure?.parcelId ? void schedule(failure.parcelId) : setAttempt(value => value + 1);
  const scheduledCount = loaded?.inspections.length ?? 0;
  const tally = (['ALTA', 'MEDIA', 'BAJA'] as const).map(p => ({ p, n: parcels.filter(x => x.priority === p).length })).filter(t => t.n > 0);
  const pendingParcel = parcels.find(p => p.id === pendingId);

  const hasCta = Boolean(selected) && !isScheduled && failure?.parcelId !== selected?.id;
  const selectedRule = selected ? ruleFor(selected) : null;
  const peekSignals = !selectedRule ? null : <><span>{selectedRule.active}/{selectedRule.total}</span><span className="pc-sr"> señales</span><span className="pc-peek__sig" aria-hidden="true"> señales</span></>;
  // Deslizar el asa o la pestaña: hacia arriba abre, hacia abajo cierra.
  const swipeHandlers = {
    onPointerDown: (event: ReactPointerEvent) => { swipe.current = { y: event.clientY, moved: false }; },
    onPointerUp: (event: ReactPointerEvent) => {
      const start = swipe.current;
      if (!start) return;
      const dy = event.clientY - start.y;
      if (Math.abs(dy) > 28) { start.moved = true; openSheet(dy < 0); } else swipe.current = null;
    },
    onPointerCancel: () => { swipe.current = null; },
  };
  const scheduledCount2 = scheduledIds.size;
  const reportedCount = parcels.filter(p => p.reportedAt).length;

  // Cabecera fija en pantalla pequeña: se pega bajo la barra de marca de BaseLayout (su alto real va en --pc-bar-h)
  // y, al despegarse del flujo, gana fondo y borde inferior mediante data-stuck. En escritorio el atributo no tiene estilos.
  useEffect(() => {
    const root = rootRef.current;
    const head = headRef.current;
    const sentinel = headSentinelRef.current;
    if (!root || !head || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const bar = document.querySelector<HTMLElement>('[data-brandbar]');
    let observer: IntersectionObserver | null = null;
    const watch = () => {
      const barH = bar && getComputedStyle(bar).position === 'fixed' ? Math.round(bar.getBoundingClientRect().height) : 0;
      root.style.setProperty('--pc-bar-h', `${barH}px`);
      observer?.disconnect();
      observer = new IntersectionObserver(([entry]) => {
        // Fuera de la vista por arriba (no por abajo): la cabecera está pegada.
        const stuck = !entry.isIntersecting && entry.boundingClientRect.top < barH + 1;
        if (stuck) head.dataset.stuck = ''; else delete head.dataset.stuck;
      }, { rootMargin: `-${barH + 1}px 0px 0px 0px` });
      observer.observe(sentinel);
    };
    watch();
    const resize = bar && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(watch) : null;
    if (bar) resize?.observe(bar);
    return () => { observer?.disconnect(); resize?.disconnect(); };
  }, []);

  // Dock de Surco (≥ 1280 px): la consola cede sitio a la derecha en lugar de quedar tapada.
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    const root = rootRef.current;
    const html = document.documentElement;
    if (!root) return;
    const rem = () => parseFloat(getComputedStyle(html).fontSize) || 16;
    const update = () => {
      // Primer antepasado con caja propia (el <astro-island> que envuelve la isla usa display: contents).
      let parent = root.parentElement;
      while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement;
      const dock = html.dataset.surco === 'dock' && window.innerWidth >= 1280 && parent;
      if (!dock) { root.style.setProperty('--pc-dock-push', '0px'); root.style.setProperty('--pc-dock-pull', '0px'); setDocked(false); return; }
      const styles = getComputedStyle(parent!);
      const box = parent!.getBoundingClientRect();
      const left = box.left + parseFloat(styles.paddingLeft);
      const right = box.right - parseFloat(styles.paddingRight);
      const raw = getComputedStyle(html).getPropertyValue('--surco-dock-w').trim();
      const dockW = raw.endsWith('rem') ? parseFloat(raw) * rem() : parseFloat(raw) || 28 * rem();
      const limit = window.innerWidth - dockW - 2.25 * rem();
      const needed = Math.max(0, right - limit);
      const pull = Math.min(Math.max(0, left - 0.5 * rem()), needed);
      root.style.setProperty('--pc-dock-push', `${Math.round(needed)}px`);
      root.style.setProperty('--pc-dock-pull', `${Math.round(pull)}px`);
      setDocked(needed > 0);
    };
    update();
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
    observer?.observe(html, { attributes: true, attributeFilter: ['data-surco', 'style'] });
    window.addEventListener('resize', update);
    return () => { observer?.disconnect(); window.removeEventListener('resize', update); };
  }, []);

  /** Cambia de vista. Si la cabecera ya va pegada, el panel nuevo empieza justo bajo ella (sin animar el scroll). */
  const showView = (next: View, focus = false) => {
    setView(next);
    if (focus) tabRefs.current[next]?.focus();
    const head = headRef.current;
    if (!head || !('stuck' in head.dataset)) return;
    requestAnimationFrame(() => {
      const panel = panelRefs.current[next];
      if (panel) window.scrollBy({ top: panel.getBoundingClientRect().top - head.getBoundingClientRect().bottom - 12, behavior: 'auto' });
    });
  };
  // Pestañas con activación automática: flechas izquierda y derecha (circulares), Inicio y Fin.
  const onTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const index = VIEWS.indexOf(view);
    const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: VIEWS.length - 1 };
    if (!(event.key in keys)) return;
    event.preventDefault();
    showView(VIEWS[(keys[event.key] + VIEWS.length) % VIEWS.length], true);
  };
  /** Atributos de cada vista: solo con el selector activo son paneles de pestaña y se ocultan. */
  const panelProps = (v: View) => tabbed ? { role: 'tabpanel', id: panelId(v), 'aria-labelledby': tabId(v), hidden: view !== v } : {};

  // ── Contrato con el asistente (src/features/assistant/types.ts) ──
  const snapshot = useMemo<ConsoleSnapshot | null>(() => loaded ? {
    mode, scenarioName: loaded.scenario.name, parcels: loaded.scenario.parcels.map(({ reporter: _worker, ...parcel }) => parcel),
    selectedId: selectedId || null, scheduledIds: loaded.inspections.map(i => i.parcelId),
    inspections: loaded.inspections.map(({ parcelId, createdAt }) => ({ parcelId, createdAt })),
    layers: { water: layers.standingWater, rain: layers.recentHeavyRain, drainage: layers.drainageLimited },
    pending: pendingId !== null,
  } : null, [loaded, mode, selectedId, layers, pendingId]);
  // Las acciones son estables y siempre llaman a la versión vigente de la lógica de la consola.
  const latest = useRef({ schedule, parcels, choose, isSheetMode, openSheet, tabbed, setView });
  latest.current = { schedule, parcels, choose, isSheetMode, openSheet, tabbed, setView };
  const actions = useMemo<ConsoleActions>(() => ({
    selectParcel: id => { if (latest.current.parcels.some(p => p.id === id)) latest.current.choose(id); },
    scheduleInspection: id => latest.current.schedule(id),
    setLayer: (layer, visible) => setLayers(current => ({ ...current, [layerKey[layer]]: visible })),
    reveal: target => {
      if (target === 'detail' && latest.current.isSheetMode()) { latest.current.openSheet(true, true); return; }
      const go = () => {
        const element = { map: mapRef, detail: sheetRef, queue: queueRef }[target].current;
        if (!element) return;
        element.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        element.focus({ preventScroll: true });
      };
      // Con el selector Cola | Plano, primero se muestra la vista pedida y se espera a que se pinte.
      if ((target === 'map' || target === 'queue') && latest.current.tabbed) { latest.current.setView(target); requestAnimationFrame(go); return; }
      go();
    },
  }), []);

  return <section ref={rootRef} className={`parcel-console${docked ? ' is-docked' : ''}`} aria-labelledby="consola-titulo" data-ready={settled || undefined} data-mode={mode} data-view={tabbed ? view : undefined}>
    {/* Testigo de 1 px: cuando sale por arriba bajo la barra de marca, la cabecera móvil ya está pegada (data-stuck). */}
    {arrival.length > 0 && <aside className="fr-toast" key={arrival[0].reportedAt} aria-label="Reportes recibidos">
      <button type="button" aria-label="Cerrar aviso" onClick={() => setArrival([])}>×</button>
      {arrival.map(p => <div key={p.id} role="status">
        <strong>{p.reporter?.name ?? 'Reporte del agricultor'}</strong>
        <div>{p.name} · {priorityLabel[p.priority]}</div>
        {p.reporter && <small>ID {p.reporter.id}</small>}
      </div>)}
    </aside>}
    <span ref={headSentinelRef} className="pc-head-sentinel" aria-hidden="true" />
    <header ref={headRef} className="pc-head">
      <div className="pc-head__eyebrow">
        <BrandMark className="pc-head__mark" />
        {/* En la cabecera compacta el modo de datos baja a su propia línea: «Escenario simulado» se lee entero. */}
        <p className="pc-eyebrow"><span className="pc-eyebrow__scope">Escenario simulado</span><span className="pc-eyebrow__sep"> · </span><span className="pc-eyebrow__mode">{mode === 'fixture' ? 'datos locales' : 'conectado a la API'}</span></p>
      </div>
      <h2 id="consola-titulo" className="pc-title">{loaded?.scenario.name ?? 'Consola de parcelas'}</h2>
      {/* Recuento compacto (solo pantalla pequeña): el mismo dato que «n de N parcelas programadas» del resumen. */}
      {loaded && parcels.length ? <p className="pc-head__count">
        <PinIcon filled={scheduledCount2 > 0} className="pc-head__count-pin" />
        <span aria-hidden="true"><b className="pc-head__count-num">{scheduledCount2}/{parcels.length}</b> programadas</span>
        <span className="pc-sr">{scheduledCount2} de {parcels.length} {parcels.length === 1 ? 'parcela programada' : 'parcelas programadas'}</span>
      </p> : null}
      {/* Selector segmentado Cola | Plano (Requirement 16.2): cambia de vista sin tocar la parcela elegida. */}
      {tabbed && loaded && selected ? <div className="pc-views" role="tablist" aria-label="Vista de la consola" data-view={view}>
        <span className="pc-views__thumb" aria-hidden="true" />
        {VIEWS.map(v => <button key={v} ref={el => { tabRefs.current[v] = el; }} type="button" role="tab" id={tabId(v)} aria-controls={panelId(v)}
          aria-selected={view === v} tabIndex={view === v ? 0 : -1} className={`pc-views__tab${view === v ? ' is-active' : ''}`}
          onClick={() => showView(v)} onKeyDown={onTabKey}>
          <span className="pc-views__label">{v === 'queue' ? 'Cola' : 'Plano'}</span>
          <span className="pc-views__meta" aria-hidden="true">{v === 'queue' ? parcels.length : plotCode(selected, selectedIndex)}</span>
        </button>)}
      </div> : null}
      <p className="pc-lead">Revisa las señales de cada parcela y programa la siguiente inspección.</p>
      <aside className="pc-header-aside" aria-label="Resumen de la sesión">
        {loaded && parcels.length ? <>
          <p className="pc-progress"><span className="pc-progress__num">{scheduledCount2}</span> de {parcels.length} {parcels.length === 1 ? 'parcela programada' : 'parcelas programadas'}</p>
          <span className="pc-progress__pins" aria-hidden="true">{parcels.map(p => <PinIcon key={p.id} filled={scheduledIds.has(p.id)} className={`pc-progress__pin${scheduledIds.has(p.id) ? ' is-on' : ''}`} />)}</span>
        </> : null}
        <p className={`pc-mode pc-mode--${mode}`}><span className="pc-mode__dot" aria-hidden="true" />{mode === 'fixture' ? 'Datos locales · se guardan en este navegador' : 'API conectada'}</p>
        <div className="pc-header-aside__tools">
          <div className="pc-header-aside__slot" data-assistant-slot />
          {/* Engranaje: abre el <dialog id="ajustes"> de BaseLayout por delegación (src/scripts/settings.ts). Icono: Lucide «settings», ISC. */}
          <button type="button" className="settings-gear settings-gear--console" data-open-settings aria-label="Configuración" aria-haspopup="dialog" aria-controls="ajustes" aria-expanded="false">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></svg>
          </button>
        </div>
      </aside>
      {loaded && parcels.length ? <p className="pc-tally">
        <span className="pc-tally__total">{parcels.length} {parcels.length === 1 ? 'parcela' : 'parcelas'}</span>
        {tally.map(t => <span key={t.p} className={`pc-tally__item pc-tally__item--${t.p.toLowerCase()}`}>{t.n} {priorityShort[t.p].toLowerCase()}</span>)}
      </p> : null}
    </header>

    {failure && !failure.parcelId ? <ErrorNotice key={`${failure.error.requestId}-${attempt}`} failure={failure} retry={retry} /> : null}
    {!loaded && !failure ? <div className="pc-loading"><span className="pc-loading__dot" aria-hidden="true" /><p role="status">Cargando escenario e inspecciones…</p></div> : null}
    {loaded && parcels.length === 0 ? <div className="pc-empty">
      <p role="status">No hay parcelas en este escenario. Vuelve a cargar para consultar los datos.</p>
      <button className="pc-btn pc-btn--ghost" type="button" onClick={() => setAttempt(v => v + 1)}>Reintentar</button>
    </div> : null}

    {/* En pantalla pequeña la invitación (QR, texto y acciones) se pliega tras una fila «Reporte del agricultor»;
        desde 48rem la fila no se pinta y la tarjeta se ve completa, como antes. */}
    {loaded && parcels.length ? <div className={`pc-report-fold${reportOpen ? ' is-open' : ''}`}>
      <button type="button" className="pc-report-fold__toggle" aria-expanded={reportOpen} aria-controls={ids.report} onClick={() => setReportOpen(open => !open)}>
        <span className="pc-report-fold__title">Reporte del agricultor</span>
        <span className="pc-report-fold__meta">{reportedCount ? `${reportedCount} ${reportedCount === 1 ? 'reportada' : 'reportadas'}` : 'Código QR'}</span>
        <svg className="pc-report-fold__chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {/* Plegada, la región viva de la tarjeta no se pinta: el aviso de reporte nuevo se lee aquí. */}
      <p className="pc-report-fold__notice" aria-live="polite">{reportOpen ? '' : reportNotice}</p>
      <div id={ids.report} className="pc-report-fold__body">
        <FieldReportInvite sessionId={loaded.sessionId} notice={reportNotice} parcels={parcels} onRefresh={() => refreshRef.current()} />
      </div>
    </div> : null}

    {loaded && selected ? <div className="pc-workspace">
      <div ref={el => { panelRefs.current.map = el; }} className="pc-panel pc-panel--map" {...panelProps('map')}>
      <section ref={mapRef} tabIndex={-1} className="pc-map" aria-labelledby={ids.map}>
        <div className="pc-section-head">
          <span className="pc-section-head__num" aria-hidden="true">01</span>
          <h3 id={ids.map} className="pc-section-head__title">Plano de parcelas</h3>
          <p id={ids.help} className="pc-map__help">Esquema ilustrativo, sin escala geográfica.<span className="pc-key-help"> También puedes usar las flechas e Intro.</span></p>
        </div>
        <div className="pc-layers" role="group" aria-label="Capas de señales del plano">
          <span className="pc-layers__title" aria-hidden="true">Capas</span>
          {signalDefs.map(s => {
            const count = parcels.filter(p => p.observations[s.key]).length;
            return <button key={s.key} type="button" className={`pc-layer pc-layer--${s.key}${layers[s.key] ? ' is-on' : ''}`} aria-pressed={layers[s.key]}
              onClick={() => setLayers(current => ({ ...current, [s.key]: !current[s.key] }))}>
              <span className="pc-layer__icon"><SignalIcon kind={s.key} /></span>
              <span className="pc-layer__label"><span className="pc-layer__full">{s.short}</span><span className="pc-layer__tiny" aria-hidden="true">{s.tiny}</span></span>
              <span className="pc-layer__count" aria-hidden="true">{count}</span>
              <span className="pc-sr">{`, en ${count} ${count === 1 ? 'parcela' : 'parcelas'}`}</span>
            </button>;
          })}
        </div>
        <span className="pc-anchor pc-anchor--map" data-anchor="map" data-assistant-anchor="map" data-anchor-side="right" aria-hidden="true" />
        {(!tabbed || view === 'map' || mapReady) && <FieldMap parcels={parcels} selectedId={selectedId} linkedId={linkedId} scheduledIds={scheduledIds} freshId={freshId} layers={layers}
          labelledBy={ids.map} describedBy={ids.help} onSelect={choose} onLink={setLinkedId} />}
        <ul className="pc-legend" aria-label="Leyenda del plano">
          <li><span className="pc-legend__swatch pc-legend__swatch--alta" aria-hidden="true" />Prioridad alta · borde continuo</li>
          <li><span className="pc-legend__swatch pc-legend__swatch--media" aria-hidden="true" />Media · discontinuo</li>
          <li><span className="pc-legend__swatch pc-legend__swatch--baja" aria-hidden="true" />Baja · punteado</li>
          <li><PinIcon className="pc-legend__icon pc-legend__icon--pin" filled />Inspección programada</li>
        </ul>
      </section>
      </div>

      <div ref={el => { panelRefs.current.queue = el; }} className="pc-panel pc-panel--queue" {...panelProps('queue')}>
      <section ref={queueRef} tabIndex={-1} className="pc-queue" aria-labelledby={ids.queue}>
        <div className="pc-section-head">
          <span className="pc-section-head__num" aria-hidden="true">02</span>
          <h3 id={ids.queue} className="pc-section-head__title">Cola de parcelas</h3>
          <span className="pc-anchor pc-anchor--queue" data-anchor="queue" data-assistant-anchor="queue" data-anchor-side="right" aria-hidden="true" />
          <p className="pc-counter">
            <span className="pc-counter__num" data-counter>{scheduledCount}</span> <span className="pc-counter__text">{inspectionsLabel(scheduledCount).replace(/^\d+ /, '')} <span className="pc-counter__scope">en esta sesión</span></span>
          </p>
        </div>
        <div className="pc-counter__track" aria-hidden="true">
          {parcels.map(p => <span key={p.id} className={`pc-counter__slot${scheduledIds.has(p.id) ? ' is-on' : ''}`} />)}
        </div>
        <ol className="pc-list">
          {parcels.map((parcel, index) => {
            const isSel = selectedId === parcel.id;
            const done = scheduledIds.has(parcel.id);
            return <li key={parcel.id} data-queue-id={parcel.id}>
              <button type="button"
                className={`pc-item pc-item--${parcel.priority.toLowerCase()}${isSel ? ' is-selected' : ''}${linkedId === parcel.id ? ' is-linked' : ''}${done ? ' is-done' : ''}${freshId === parcel.id ? ' is-fresh' : ''}`}
                aria-pressed={isSel} onClick={() => choose(parcel.id)}
                onPointerEnter={() => setLinkedId(parcel.id)} onPointerLeave={() => setLinkedId(null)}
                onFocus={() => setLinkedId(parcel.id)} onBlur={() => setLinkedId(null)}>
                <span className="pc-item__name">{parcel.name}</span>
                <span className="pc-item__crop">{parcel.crop}</span>
                {parcel.reportedAt ? <span className="pc-report-chip">Reportada {formatTime(parcel.reportedAt)}</span> : null}
                <span className={`pc-badge pc-badge--${parcel.priority.toLowerCase()} pc-item__prio`}>{priorityLabel[parcel.priority]}</span>
                {done ? <span className="pc-done-chip"><PinIcon className="pc-done-chip__icon" filled />Programada</span> : null}
                <span className="pc-item__rank" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span className="pc-item__signals" aria-hidden="true">
                  {signalDefs.map(s => <SignalIcon key={s.key} kind={s.key} className={`pc-mini${parcel.observations[s.key] ? ' is-on' : ''}`} />)}
                </span>
              </button>
            </li>;
          })}
        </ol>
      </section>
      </div>

      <div ref={sideRef} className={`pc-side${sheetOpen ? ' is-open' : ''}${hasCta ? '' : ' no-cta'}`}>
        <div className="pc-side__handle" aria-hidden="true" {...swipeHandlers} />
        <section ref={sheetRef} id={ids.sheet} tabIndex={-1} className={`pc-sheet${isScheduled ? ' has-stamp' : ''}${reasonsOpen ? ' reasons-open' : ''}${freshId === selected.id ? ' is-stamped' : ''}`} aria-labelledby={ids.detail}>
          <div key={selected.id} className="pc-sheet__body">
            <p className="pc-sheet__eyebrow"><span className="pc-sheet__eyebrow-long">Ficha de campo · </span>{plotCode(selected, selectedIndex)}</p>
            <h3 id={ids.detail} className="pc-sheet__title">{selected.name}</h3>
            <p className="pc-sheet__crop">Cultivo <strong>{selected.crop}</strong></p>
            <p className={`pc-badge pc-badge--lg pc-badge--${selected.priority.toLowerCase()}`}>{priorityLabel[selected.priority]}</p>

            <h4 className="pc-sheet__label">Señales observadas</h4>
            <dl className="pc-signals">
              {signalDefs.map(s => {
                const on = selected.observations[s.key];
                return <div key={s.key} className={`pc-signal pc-signal--${s.key}${on ? ' is-on' : ''}`}>
                  <dt><span className="pc-signal__icon"><SignalIcon kind={s.key} /></span><span className="pc-signal__label"><span className="pc-signal__full">{s.label}</span><span className="pc-signal__tiny" aria-hidden="true">{s.tiny}</span></span></dt>
                  <dd><span className="pc-signal__lamp" aria-hidden="true" />{on ? 'Sí' : 'No'}</dd>
                </div>;
              })}
            </dl>

            {selected.reportedAt ? <p className="pc-field-report">
              <span className="pc-field-report__label">Reporte del agricultor · {formatTime(selected.reportedAt)}</span>
              {selected.reporter && <span className="fr-worker">{selected.reporter.name}<small>ID {selected.reporter.id}</small></span>}
              {selected.details ? <span className="pc-field-report__text">{describeDetails(selected.details)}</span> : null}
            </p> : null}

            {(() => {
              const rule = ruleFor(selected);
              return <p className={`pc-rule pc-rule--${selected.priority.toLowerCase()}`}>
                <span className="pc-rule__pips" aria-hidden="true">{Array.from({ length: rule.total }, (_, k) => <span key={k} className={k < rule.active ? 'is-on' : ''} />)}</span>
                <span className="pc-rule__text"><span>{rule.lead}</span> <ArrowIcon className="pc-rule__arrow" /><span className="pc-sr">, por eso</span> <strong>{rule.outcome}</strong></span>
              </p>;
            })()}

            <div className="pc-reasons-head">
              <h4 className="pc-sheet__label">Por qué esta prioridad</h4>
              <button type="button" className="pc-reasons-toggle" aria-expanded={reasonsOpen} aria-controls={ids.reasons} onClick={() => setReasonsOpen(open => !open)}>
                {reasonsOpen ? 'Ocultar' : `Ver ${selected.reasons.length === 1 ? 'la razón' : `las ${selected.reasons.length} razones`}`}
              </button>
            </div>
            <ul id={ids.reasons} className="pc-reasons">{selected.reasons.map(reason => <li key={reason}>{reasonLabel[reason]}</li>)}</ul>
            <p className="pc-note">Reglas ilustrativas con datos ficticios. Las inspecciones se conservan durante 24 horas.</p>
          </div>
          {/* Punto de anclaje sin texto para el rayo de Surco: borde exterior derecho, en el margen libre. */}
          <span className="pc-anchor pc-anchor--detail" data-anchor="detail" data-assistant-anchor="detail" data-anchor-side="right" aria-hidden="true" />
          {isScheduled ? <Stamp key={`stamp-${selected.id}`} time={timeOf(selected.id)} fresh={freshId === selected.id} /> : null}
        </section>

        <div ref={actionRef} className={`pc-action${pendingId ? ' is-pending' : ''}${isScheduled ? ' is-done' : ''}`}>
          {failure?.parcelId ? <ErrorNotice key={`${failure.error.requestId}-${failure.parcelId}`} failure={failure} retry={retry} retryRef={retryRef} /> : null}
          <div className="pc-action__row">
            <button ref={peekRef} type="button" className="pc-peek" aria-expanded={sheetOpen} aria-controls={ids.sheet}
              onClick={() => { if (swipe.current?.moved) { swipe.current = null; return; } openSheet(!sheetOpen, !sheetOpen); }} {...swipeHandlers}>
              <span className="pc-sr">Ficha: </span>
              <span className="pc-peek__name">{pendingParcel && pendingParcel.id !== selected.id ? `Enviando ${pendingParcel.name}` : selected.name}</span>
              <span className="pc-peek__meta"><span className={`pc-peek__prio pc-peek__prio--${selected.priority.toLowerCase()}`}>{priorityShort[selected.priority]}</span> · {peekSignals}</span>
              <svg className="pc-peek__chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6" /></svg>
            </button>
            <div ref={statusRef} role="status" tabIndex={-1} className={`pc-status${isScheduled ? ' pc-status--done' : ''}`}>
              {pendingId ? <span className="pc-status__wait">Esperando confirmación de la inspección…</span>
                : confirmedParcel ? <span className={`pc-achieve${freshId === confirmedParcel.id ? ' is-fresh' : ''}${isScheduled ? '' : ' pc-achieve--compact'}`}>
                  <PinIcon className="pc-achieve__seal" filled />
                  <span className="pc-achieve__text"><strong>Programada · <span className="pc-nowrap">{confirmedParcel.name}</span></strong>{confirmedTime ? <span className="pc-achieve__meta"> Registrada a las {confirmedTime}</span> : null}</span>
                </span> : null}
            </div>
            {hasCta ? <button ref={ctaRef} className={`pc-btn pc-cta${pendingId ? ' is-pending' : ''}`} type="button" disabled={pendingId !== null} onClick={() => void schedule(selected.id)}>
              <span className="pc-cta__label">{pendingId !== null ? 'Programando…' : 'Programar inspección'}</span>
              {pendingId === null ? <ArrowIcon className="pc-cta__arrow" /> : null}
              <span className="pc-cta__progress" aria-hidden="true" />
            </button> : null}
            {/* Hueco de 48 × 48 px para el botón de Surco en pantalla pequeña: AssistantDock lo monta aquí con un portal. */}
            <div className="pc-actionbar__assistant" data-assistant-slot="actionbar" />
          </div>
        </div>
      </div>
    </div> : null}
    <LazyAssistantDock snapshot={snapshot} actions={actions}
      apiBaseUrl={mode === 'live' ? (import.meta.env.PUBLIC_SURCO_API_BASE_URL?.trim() || undefined) : undefined} />
  </section>;
}
