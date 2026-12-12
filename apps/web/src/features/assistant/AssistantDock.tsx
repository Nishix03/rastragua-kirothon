import { validateActions } from '../../../../../services/api/src/surco/actions';
// Las acciones de la consola salen del motor local y la programación requiere confirmación.
// Las preguntas sobre el escenario base pueden usar la API pública de Surco y ofrecer audio.
import { type RefObject, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type SyntheticEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { BlockView, ConfirmCard, PlanCard, RunOutcome, type BlockEnv } from './blocks';
import { reporterAnswer, reporterScope } from '../../../../../services/api/src/surco/reporters';
import { isExplanation, projectInfo } from '../../../../../services/api/src/surco/project-info';
import { asksForecast, predictOnRequest, RAIN_QUESTION } from './prediction';
import { respond, suggestionsFor, type Procedure, type RevealTarget } from './engine';
import { ASSISTANT_NAME, layerLabel, plotCode, priorityShort, ruleClause, signals } from './knowledge';
import { currentParcel, latencyFor, sleep, type Message, type Run, type ScheduleResult, type Step } from './run';
import { SurcoAvatar, type AvatarMood } from './SurcoAvatar';
import { createSurcoApi, MAX_SURCO_MESSAGE, type SurcoChatAnswer, type SurcoTurn } from './surco-api';
import { getSessionId } from '../../lib/parcel-api';
import type { AssistantDockProps, ConsoleSnapshot, SignalLayer } from './types';
import { TOUR_EVENT, TOUR_STEPS, markTourDone, tourDone } from './WelcomeTour';
import TourGuide from './TourGuide';
import { ListenButton, MicButton, VoiceStatus, speakableText, useListen, useVoiceInput } from './VoiceControls';
import { createVoice, type VoiceAdapter } from './voice';
// La base y los accesos ya vienen en la carga inicial (los usa el lanzador estático); aquí se repiten por si
// el dock se monta solo (pruebas). El CSS del panel viaja en el chunk diferido de este módulo.
import './SurcoLauncher.css';
import VoiceOrb from './VoiceOrb';
import './orb.css';
import { useLiveVoice } from './live-voice';
import { useSurcoMicrophone, useSurcoPlayback } from './surco-voice';
import { VOICE_HIDDEN, SurcoCitations, SurcoNotice, loadVoicePanel, useVoiceDock } from './voice-dock';
import { describeSurcoError, type SurcoFailure } from './voice-errors';
import { BAR_SLOT, COMPACT_QUERY, HEADER_SLOT, useAssistantSlots, useTuckOnScroll } from './slots';
import './AssistantDock.css';
import { FieldMorning, TaskIcon } from './FieldMorning';
import './SurcoVoiceMotion.css';

const DROP_KEY = 'rastragua.surco.dropped';
const GREET_KEY = 'rastragua.surco.greeted';

/** Opciones del montaje diferido (LazyAssistantDock). Aditivas: el contrato ConsoleSnapshot/ConsoleActions no cambia. */
export interface DeferredDockOptions {
  /** Abre el panel nada más montarse, desde el lanzador flotante o desde la píldora de la cabecera. */
  openOnMount?: 'launcher' | 'slot' | null;
  /** El lanzador estático ya estaba a la vista: el real aparece sin transición. */
  startInView?: boolean;
  /** Se llama antes del primer pintado con el lanzador real en el DOM, para retirar el estático. */
  onReady?: () => void;
  /** Adaptador de voz (pruebas). Por defecto, el de la configuración de compilación. */
  voice?: VoiceAdapter;
  /** La guía se pidió (evento rastragua:tour) antes de que llegara el chunk: empieza al montarse. */
  startTour?: boolean;
}

/** Tamaños de la hoja en pantalla pequeña (Requirement 15.2): media altura al abrir y ampliada al arrastrar. */
type SheetSize = 'half' | 'full';
function sheetHeights(vh: number) {
  const rem = typeof document !== 'undefined' ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16;
  return { full: Math.round(Math.min(vh * .88, 46 * rem)), half: Math.round(Math.min(vh * .56, 32 * rem)) };
}
/** Caída a la franja: acelera al salir, como una hoja que se suelta. */
const EASE_IN = 'cubic-bezier(.4, 0, 1, 1)';
const EASE_OUT_EXPO = 'cubic-bezier(.16, 1, .3, 1)';
const targetLabel: Record<RevealTarget, string> = { map: 'Plano', detail: 'Ficha', queue: 'Cola' };

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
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

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

const canAnimate = (el: Element | null): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === 'function';

/** Sesión de la consola en modo live; el backend lee sus reportes e inspecciones. */
function sessionFor(snapshot: ConsoleSnapshot | null): string | undefined {
  if (snapshot?.mode !== 'live') return undefined;
  try { return getSessionId(); } catch { return undefined; }
}
export default function AssistantDock({ snapshot, actions, apiBaseUrl, openOnMount = null, startInView = false, onReady, voice: voiceProp, startTour: tourOnMount = false }: AssistantDockProps & DeferredDockOptions) {
  const surcoApi = useMemo(() => apiBaseUrl ? createSurcoApi(apiBaseUrl) : null, [apiBaseUrl]);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = { panel: `${uid}-surco`, title: `${uid}-surco-titulo`, input: `${uid}-surco-entrada`, hint: `${uid}-surco-pista` };
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const compact = useMedia(COMPACT_QUERY);

  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const restoreRef = useRef<HTMLButtonElement>(null);
  const [immersive, setImmersive] = useState(false);
  const [floatingMode, setFloatingMode] = useState(true);
  const docked = !compact && !immersive && !floatingMode;
  const dockWidth = useRef<number | null>(null);
  const [peek, setPeek] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [thinking, setThinking] = useState(false);
  const [pulse, setPulse] = useState<{ mood: AvatarMood; key: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [beam, setBeam] = useState<{ target: RevealTarget; label: string; key: number } | null>(null);
  const [beamGeo, setBeamGeo] = useState<{ y: number; gap: number; free: number } | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(startInView);
  const [dropping, setDropping] = useState(false);
  const [actionbar, setActionbar] = useState('0px');
  const [lift, setLift] = useState(0);
  /** Distancia de la franja al borde inferior: justo encima de la fila de «Programar inspección». */
  const [peekBottom, setPeekBottom] = useState<number | null>(null);
  const readBarRef = useRef<() => void>(() => {});
  const [host, setHost] = useState<HTMLElement | null>(null);
  const { header: slotEl, bar: barEl } = useAssistantSlots(host);
  /** Pantalla pequeña con el hueco de la barra de acción: Surco es un botón de 48 px ahí (Requirement 15.1). */
  const onBar = compact && !!barEl;
  const [sheetSize, setSheetSize] = useState<SheetSize>('half');
  const [vh, setVh] = useState(() => typeof window !== 'undefined' ? window.innerHeight : 800);
  const sheetH = useMemo(() => sheetHeights(vh), [vh, compact]);
  const sheetHRef = useRef(sheetH);
  const sheetSizeRef = useRef(sheetSize);
  sheetSizeRef.current = sheetSize;
  sheetHRef.current = sheetH;
  /** Lo que se ve en la franja tras una acción: el resultado en la consola. */
  const [peekNote, setPeekNote] = useState<string | null>(null);
  const peekRef = useRef(peek);
  peekRef.current = peek;
  const [barFocus, setBarFocus] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [announce, setAnnounce] = useState('');
  /** Paso de la guía de bienvenida en curso, o null. */
  const [tour, setTour] = useState<number | null>(null);
  const tourRef = useRef(tour);
  tourRef.current = tour;
  /** Estado del panel para startTour, que no depende de `open` para no cambiar de identidad. */
  const panelOpenRef = useRef(open);
  panelOpenRef.current = open;
  /** La consola entró de verdad en la vista (IntersectionObserver), condición para abrir la guía sola. */
  const [consoleSeen, setConsoleSeen] = useState(false);
  const [voice] = useState<VoiceAdapter>(() => voiceProp ?? createVoice());
  const say = useCallback((text: string) => setAnnounce(text), []);

  const anchorRef = useRef<HTMLSpanElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const headpillRef = useRef<HTMLButtonElement>(null);
  const pendingOpen = useRef(openOnMount);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef<ConsoleSnapshot | null>(snapshot);
  const actionsRef = useRef(actions);
  const runsRef = useRef<Record<string, Run>>({});
  const executing = useRef(new Set<string>());
  const alive = useRef(true);
  const seq = useRef(0);
  const launcherRect = useRef<DOMRect | null>(null);
  const animateOpen = useRef(false);
  const closing = useRef(false);
  const returnFocus = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const followRef = useRef(true);
  const autoUntil = useRef(0);
  const drag = useRef<{ y: number; dy: number; offset: number; moved: boolean; lastY: number; lastT: number; v: number } | null>(null);
  /** Fin del último arrastre: el clic que lo sigue no cuenta además como toque en el asa. */
  const dragEndAt = useRef(0);
  const sheetAnim = useRef<Animation | null>(null);
  const question = useRef<AbortController | null>(null);
  // Hilo de la conversación para el backend: lo que se dijo antes de la pregunta actual.
  const historyRef = useRef<SurcoTurn[]>([]);
  const microphone = useSurcoMicrophone(surcoApi, transcript => {
    setDraft(current => `${current.trim() ? `${current.trimEnd()} ` : ''}${transcript}`.slice(0, MAX_SURCO_MESSAGE));
    inputRef.current?.focus();
  });
  const playback = useSurcoPlayback(surcoApi);
  const live = useLiveVoice(surcoApi, ask);
  const stopLive = live.stop;
  // Prepara la sala tras la entrada de la ventana. No se abre el micrófono hasta pulsar.
  const [roomReady, setRoomReady] = useState(false);
  useEffect(() => {
    if (!open || !surcoApi) { setRoomReady(false); return; }
    if (roomReady) return;
    if (live.phase) { setRoomReady(true); return; }
    const timer = window.setTimeout(() => setRoomReady(true), 550);
    return () => window.clearTimeout(timer);
  }, [open, surcoApi, roomReady, live.phase]);
  const liveRef = useRef(false);
  useEffect(() => {
    if (liveRef.current && !live.phase && open && !minimized && !closing.current) {
      inputRef.current?.focus({ preventScroll: true });
    }
    liveRef.current = !!live.phase;
  }, [live.phase, open, minimized]);
  const cancelCapture = microphone.cancel;
  const stopPlayback = playback.stop;

  snapRef.current = snapshot;
  actionsRef.current = actions;
  historyRef.current = messages.slice(-6).flatMap((m): SurcoTurn[] => {
    if (m.role === 'user') return reporterScope(m.text) ? [] : [{ role: 'user', text: m.text }];
    if (m.privateReport) return [];
    const first = m.blocks.find(b => b.type === 'text');
    return first && first.type === 'text' ? [{ role: 'assistant', text: first.text }] : [];
  });
  const nextId = (prefix: string) => `${prefix}-${++seq.current}`;

  useEffect(() => { setMounted(true); alive.current = true; return () => { alive.current = false; }; }, []);
  // La consola se localiza antes de pintar para que el botón aparezca directamente en su hueco.
  useLayoutEffect(() => {
    if (!mounted) return;
    const el = anchorRef.current?.closest<HTMLElement>('.parcel-console') ?? null;
    hostRef.current = el;
    setHost(el);
  }, [mounted]);
  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => () => question.current?.abort(), [surcoApi]);

  // Visibilidad de la consola: el lanzador solo aparece con la consola en vista y cae con rebote la primera vez por sesión.
  useEffect(() => {
    if (!mounted) return;
    const host = anchorRef.current?.closest<HTMLElement>('.parcel-console') ?? null;
    const readBar = () => {
      if (!host) return;
      const bar = parseFloat(getComputedStyle(host).getPropertyValue('--pc-actionbar-h')) || 0;
      // La barra de la consola crece con su ficha abierta (y puede salirse por abajo). Si ocupa más del 40 % de la
      // vista, Surco se apoya en la fila de la acción (o en el borde) en lugar de montarse sobre el plano o la ficha.
      const tops = [host.querySelector<HTMLElement>('.pc-action .pc-cta'), host.querySelector<HTMLElement>('.pc-peek'), host.querySelector<HTMLElement>(BAR_SLOT)]
        .map(el => el?.getBoundingClientRect())
        .filter((b): b is DOMRect => !!b && b.height > 0 && b.top < window.innerHeight && b.bottom > 0)
        .map(b => b.top);
      const row = tops.length ? Math.max(0, Math.round(window.innerHeight - Math.min(...tops) + 10)) : 0;
      const offset = bar <= window.innerHeight * .4 ? bar : row;
      setActionbar(`${offset}px`);
      setPeekBottom(offset);
      // Separa el lanzador flotante al menos 24 px de la acción principal si llegan a coincidir. En pantalla
      // pequeña .pc-action no tiene caja (display: contents): se mide su botón.
      const boxed = (el: HTMLElement | null) => el && el.getBoundingClientRect().width > 0 ? el : null;
      const action = boxed(host.querySelector<HTMLElement>('.pc-action .pc-cta')) ?? boxed(host.querySelector<HTMLElement>('.pc-action'));
      const r = action?.getBoundingClientRect();
      const base = 20 + offset;
      const zoneLeft = window.innerWidth - 20 - 96 - 24;
      const zoneTop = window.innerHeight - base - 96 - 24;
      const clash = r && r.width > 0 && r.right > zoneLeft && r.bottom > zoneTop && r.top < window.innerHeight;
      setLift(clash ? Math.max(0, Math.round(window.innerHeight - r!.top + 24 - base)) : 0);
    };
    readBar();
    readBarRef.current = readBar;
    const markSeen = () => {
      let seen = true;
      try { seen = sessionStorage.getItem(DROP_KEY) === '1'; if (!seen) sessionStorage.setItem(DROP_KEY, '1'); } catch { seen = true; }
      if (!seen) { setDropping(true); window.setTimeout(() => { if (alive.current) setDropping(false); }, 1400); }
    };
    if (!host || typeof IntersectionObserver === 'undefined') { setInView(true); markSeen(); return; }
    let first = true;
    let visible = false;
    const io = new IntersectionObserver(entries => {
      visible = entries.some(e => e.isIntersecting);
      setInView(visible);
      if (visible && first) { first = false; markSeen(); }
      if (entries.some(e => e.isIntersecting && e.intersectionRatio >= 0.12)) setConsoleSeen(true);
      readBar();
    }, { threshold: [0, 0.12] });
    io.observe(host);
    let frame = 0;
    const onChange = () => {
      if (visible && !frame) frame = window.setTimeout(() => { frame = 0; readBar(); }, 70);
    };
    window.addEventListener('resize', onChange);
    window.addEventListener('scroll', onChange, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onChange) : null;
    ro?.observe(host);
    return () => { io.disconnect(); ro?.disconnect(); window.removeEventListener('resize', onChange); window.removeEventListener('scroll', onChange); clearTimeout(frame); };
  }, [mounted]);

  // Una única medida distribuye el ancho entre la consola y el chat.
  useLayoutEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    root.dataset.surco = !open ? 'closed' : compact ? 'sheet' : minimized ? 'minimized' : immersive ? 'immersive' : docked ? 'docked' : 'floating';
    if (open && docked && !minimized && dockWidth.current !== null) {
      root.style.setProperty('--surco-width', dockWidth.current + 'px');
    }
    return () => {
      delete root.dataset.surco;
      root.style.removeProperty('--surco-width');
    };
  }, [mounted, open, immersive, compact, minimized, docked]);

  useLayoutEffect(() => {
    if (!open || compact) { setMinimized(false); return; }
    if (minimized) restoreRef.current?.focus({ preventScroll: true });
  }, [minimized, open, compact]);

  /* ── Apertura y cierre ─────────────────────────────────────────── */

  const openPanel = useCallback((origin?: HTMLElement | null) => {
    // Abrir Surco durante la guía (lanzador, cabecera o atajo) la da por vista: la conversación toma el relevo.
    if (tourRef.current !== null) { markTourDone(); setTour(null); }
    setPeek(false);
    setPeekNote(null);
    if (open) {
      setMinimized(false);
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      return;
    }
    // En pantalla pequeña la hoja siempre se abre a media altura: la consola sigue a la vista encima.
    setSheetSize('half');
    const opener = origin ?? launcherRef.current;
    openerRef.current = opener;
    const visual = opener?.querySelector('.sv-avatar') ?? opener;
    const rect = visual?.getBoundingClientRect() ?? null;
    launcherRect.current = rect && rect.width > 0 ? rect : launcherRef.current?.getBoundingClientRect() ?? null;
    animateOpen.current = true;
    setOpen(true);
    // Primera apertura de la sesión: Surco saluda con la hoja mientras se lee la bienvenida.
    let first = false;
    try { first = sessionStorage.getItem(GREET_KEY) !== '1'; if (first) sessionStorage.setItem(GREET_KEY, '1'); } catch { first = false; }
    if (first) setPulse({ mood: 'greeting', key: Date.now() });
  }, [open]);

  const finishClose = useCallback(() => {
    closing.current = false;
    returnFocus.current = true;
    setOpen(false);
    setFloatingMode(true);
    setImmersive(false);
    setPeek(false);
    setPeekNote(null);
    sheetAnim.current?.cancel();
    sheetAnim.current = null;
    // El saludo pertenece a la primera apertura: no se arrastra a la siguiente.
    setPulse(p => p?.mood === 'greeting' ? null : p);
  }, []);

  const closePanel = useCallback(() => {
    if (!open || closing.current) return;
    closing.current = true;
    stopLive();
    cancelCapture();
    stopPlayback();
    const panel = panelRef.current;
    // Hoja (pantalla pequeña): baja y sale por el borde inferior. Solo transform y opacity.
    if (compact) {
      const anim = !reduced && canAnimate(panel) ? panel.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(100%)', opacity: .6 }], { duration: 240, easing: EASE_IN, fill: 'forwards' }) : null;
      if (!anim) { finishClose(); return; }
      anim.onfinish = () => flushSync(finishClose);
      anim.oncancel = finishClose;
      return;
    }
    if (docked) {
      const animation = !reduced && canAnimate(panel) && panel.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: 165, easing: EASE_IN, fill: 'forwards' });
      if (animation) animation.onfinish = animation.oncancel = finishClose;
      else finishClose();
      return;
    }
    const opener = openerRef.current;
    const fromOpener = (opener?.querySelector('.sv-avatar') ?? opener)?.getBoundingClientRect();
    const from = fromOpener && fromOpener.width > 0 && opener !== launcherRef.current ? fromOpener : launcherRef.current?.getBoundingClientRect();
    if (reduced || !canAnimate(panel) || !from || from.width === 0) { finishClose(); return; }
    const pr = panel.getBoundingClientRect();
    const cx = from.left + from.width / 2 - pr.left;
    const cy = from.top + from.height / 2 - pr.top;
    const origin = `${cx}px ${cy}px`;
    const anim = panel.animate([
      { transformOrigin: origin, transform: 'none', opacity: 1 },
      { transformOrigin: origin, transform: 'scale(.65)', opacity: 0 },
    ], { duration: 300, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'forwards' });
    anim.onfinish = finishClose;
    anim.oncancel = finishClose;
  }, [open, reduced, compact, docked, finishClose, cancelCapture, stopPlayback, stopLive]);

  // El pin se expande en el panel: escala desde el lanzador y FLIP del avatar hasta la cabecera.
  useLayoutEffect(() => {
    if (!open || !animateOpen.current) return;
    animateOpen.current = false;
    const panel = panelRef.current;
    const from = launcherRect.current;
    if (compact) {
      // Hoja: sube desde el borde inferior a media altura. El foco va al diálogo y no al campo, para que el
      // teclado del móvil no tape la consola nada más abrir.
      if (!reduced && canAnimate(panel)) {
        panel.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: EASE_OUT_EXPO });
      }
      panel?.focus({ preventScroll: true });
      return;
    }
    if (!reduced && canAnimate(panel) && from && from.width > 0) {
      const pr = panel.getBoundingClientRect();
      const avatar = panel.querySelector('.sv-head .sv-avatar');
      const ar = avatar?.getBoundingClientRect();
      const cx = from.left + from.width / 2 - pr.left;
      const cy = from.top + from.height / 2 - pr.top;
      const origin = `${cx}px ${cy}px`;
      panel.animate([
        { transformOrigin: origin, transform: 'scale(.65)', opacity: 0 },
        { transformOrigin: origin, transform: 'none', opacity: 1 },
      ], { duration: 440, easing: EASE_OUT_EXPO });
      const inner = panel.querySelector('.sv-panel__inner');
      if (canAnimate(inner)) inner.animate([{ transform: 'translateY(10px)' }, { transform: 'none' }], { duration: 320, delay: 140, easing: EASE_OUT_EXPO, fill: 'backwards' });
      if (ar && canAnimate(avatar)) {
        const dx = from.left + from.width / 2 - (ar.left + ar.width / 2);
        const dy = from.top + from.height / 2 - (ar.top + ar.height / 2);
        const sc = from.width / Math.max(ar.width, 1);
        avatar.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sc})` }, { transform: 'none' }], { duration: 440, easing: EASE_OUT_EXPO });
      }
    }
    inputRef.current?.focus({ preventScroll: true });
  }, [open, reduced, compact]);

  useEffect(() => {
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      const opener = openerRef.current;
      (opener && opener.isConnected ? opener : launcherRef.current)?.focus();
    }
  }, [open]);

  // Atajos: «/» o Ctrl/Cmd+K cuando el foco no está en un campo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
      const cmdK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
      if (!slash && !cmdK) return;
      if (isEditable(e.target)) return;
      e.preventDefault();
      openPanel(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openPanel]);

  // Montaje diferido: avisa en cuanto el lanzador real está en el DOM (antes de pintar) para retirar el estático.
  useLayoutEffect(() => {
    if (mounted) onReadyRef.current?.();
  }, [mounted]);

  // Montaje diferido: si la persona pidió abrir antes de que llegara el chunk, se abre ahora desde el mismo acceso.
  useEffect(() => {
    if (!mounted || !pendingOpen.current) return;
    const wantsSlot = pendingOpen.current === 'slot';
    // La píldora de la cabecera se monta un render después del lanzador: se espera a que exista su hueco.
    if (wantsSlot && !headpillRef.current && hostRef.current?.querySelector(HEADER_SLOT)) return;
    pendingOpen.current = null;
    openPanel(wantsSlot ? headpillRef.current ?? launcherRef.current : launcherRef.current);
  }, [mounted, slotEl, openPanel]);

  /* ── Guía de bienvenida ────────────────────────────────────────── */

  const everOpened = useRef(false);
  useEffect(() => { if (open) everOpened.current = true; }, [open]);

  /**
   * La guía vive fuera del panel, sobre su propio velo (TourGuide). Si el panel está abierto (Ayuda), se
   * cierra al instante y sin devolver el foco: lo recoge el bocadillo de la guía.
   */
  const startTour = useCallback(() => {
    stopLive();
    if (panelOpenRef.current) {
      closing.current = false;
      returnFocus.current = false;
      setOpen(false);
      setImmersive(false);
      setPeek(false);
    }
    setTour(0);
  }, [stopLive]);

  /** Saltar, Escape o Terminar: se recuerda, se retira el velo y el foco vuelve al lanzador de Surco. */
  const tourFocusBack = useRef(false);
  const endTour = useCallback(() => {
    markTourDone();
    tourFocusBack.current = true;
    setTour(null);
  }, []);
  useEffect(() => {
    if (tour !== null || !tourFocusBack.current) return;
    tourFocusBack.current = false;
    launcherRef.current?.focus({ preventScroll: true });
  }, [tour]);

  // «Ver la guía otra vez» de la Configuración (isla de Astro) la pide con un evento de window.
  useEffect(() => {
    const onTour = () => startTour();
    window.addEventListener(TOUR_EVENT, onTour);
    return () => window.removeEventListener(TOUR_EVENT, onTour);
  }, [startTour]);

  // La guía se pidió antes de que llegara el chunk (LazyAssistantDock la guardó): empieza ahora.
  const tourOnMountDone = useRef(false);
  useEffect(() => {
    if (!mounted || !tourOnMount || tourOnMountDone.current) return;
    tourOnMountDone.current = true;
    pendingOpen.current = null;
    startTour();
  }, [mounted, tourOnMount, startTour]);

  // Primer ingreso: con la consola en vista y el escenario cargado, se abre la guía una sola vez por navegador.
  // Espera a que termine la intro de apertura y a que no haya un envío en curso; no aparece si ya se abrió Surco.
  const hasParcels = (snapshot?.parcels.length ?? 0) > 0;
  useEffect(() => {
    if (!mounted || !consoleSeen || open || tour !== null || !hasParcels || everOpened.current || tourDone()) return;
    let timer = 0;
    const tryStart = () => {
      if (!alive.current || everOpened.current || tourDone()) return;
      // La capa #intro de BaseLayout se retira del DOM al terminar o al saltarla.
      if (document.getElementById('intro') || snapRef.current?.pending) { timer = window.setTimeout(tryStart, 500); return; }
      startTour();
    };
    timer = window.setTimeout(tryStart, 900);
    return () => window.clearTimeout(timer);
  }, [mounted, consoleSeen, open, tour, hasParcels, startTour]);

  const tourStep = tour !== null ? TOUR_STEPS[tour] : null;

  useLayoutEffect(() => {
    if (tourStep?.target) actionsRef.current.showTourView?.(tourStep.target === 'map' ? 'map' : 'queue');
  }, [tourStep]);

  // El paso de la ficha elige antes la primera parcela de la cola, por la acción pública de la consola.
  // TourGuide lleva la región a la vista, mueve el hueco y dibuja el haz de Surco hasta ella.
  useEffect(() => {
    if (!tourStep?.selectFirst) return;
    const s = snapRef.current;
    if (s?.parcels[0] && s.selectedId !== s.parcels[0].id) actionsRef.current.selectParcel(s.parcels[0].id);
  }, [tourStep]);

  const launcherHidden = !!tourStep && tourStep.id !== 'launcher';
  // Se recoge al bajar con el scroll, salvo con la hoja abierta, durante la guía o con el foco encima.
  const tucked = useTuckOnScroll(onBar && !open && tour === null) && !barFocus;

  const tourGuide = mounted && tourStep ? <TourGuide step={tourStep} index={tour!} total={TOUR_STEPS.length} host={hostRef.current}
    onBack={() => setTour(t => Math.max(0, (t ?? 1) - 1))} onNext={() => setTour(t => Math.min(TOUR_STEPS.length - 1, (t ?? 0) + 1))}
    onSkip={endTour} onFinish={endTour} /> : null;

  /* ── Voz ───────────────────────────────────────────────────────── */

  const mic = useVoiceInput(voice, text => {
    setDraft(text);
    window.setTimeout(() => { const input = inputRef.current; if (input) { input.focus(); input.setSelectionRange(text.length, text.length); } }, 0);
  }, say);
  const listen = useListen(voice, say);
  const micRef = useRef(mic); micRef.current = mic;
  const listenRef = useRef(listen); listenRef.current = listen;
  // Al cerrar el panel se para cualquier grabación o lectura.
  useEffect(() => { if (!open) { micRef.current.cancel(); listenRef.current.stop(); } }, [open]);

  const onPanelKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (live.phase) { stopLive(); return; }
    if (mic.state.kind === 'recording' || mic.state.kind === 'transcribing') { mic.cancel(); return; }
    closePanel();
  };

  /* ── Hoja inferior (pantalla pequeña): media altura, ampliada y franja ── */
  // Todas las transiciones de la hoja mueven solo transform y opacity. La altura cambia de golpe y se compensa
  // con un desplazamiento (FLIP), así el navegador no recalcula el diseño en cada fotograma.

  /** Anima la hoja y devuelve la animación (null con movimiento reducido). Mantiene el estado final hasta `settle`. */
  const glide = (el: HTMLElement | null, frames: Keyframe[], duration: number, easing = EASE_OUT_EXPO): Animation | null => {
    sheetAnim.current?.cancel();
    sheetAnim.current = null;
    if (reduced || !canAnimate(el)) return null;
    const anim = el.animate(frames, { duration, easing, fill: 'forwards' });
    sheetAnim.current = anim;
    return anim;
  };
  /** Ejecuta `fn` al terminar y suelta la animación en la misma tarea, sin un fotograma intermedio. */
  const settle = (anim: Animation | null, fn: () => void = () => {}) => {
    if (!anim) { fn(); return; }
    anim.onfinish = () => { fn(); anim.cancel(); if (sheetAnim.current === anim) sheetAnim.current = null; };
  };

  /** Amplía o reduce la hoja. Ampliar: crece al instante y sube desde donde estaba. Reducir: baja y luego encoge. */
  const resizeSheet = (to: SheetSize) => {
    const panel = panelRef.current;
    if (!panel || peekRef.current || sheetSizeRef.current === to) return;
    const { full, half } = sheetHRef.current;
    if (to === 'full') {
      flushSync(() => setSheetSize('full'));
      settle(glide(panel, [{ transform: `translateY(${full - half}px)` }, { transform: 'none' }], 380));
    } else {
      settle(glide(panel, [{ transform: 'none' }, { transform: `translateY(${full - half}px)` }], 300), () => flushSync(() => setSheetSize('half')));
    }
  };

  /** Tras una acción en la consola, la hoja baja a la franja y deja ver el resultado (Requirement 15.3). */
  const dropToPeek = (note: string | null) => {
    if (!compact || !panelOpenRef.current) return;
    setPeekNote(note);
    if (peekRef.current) return;
    const panel = panelRef.current;
    const hadFocus = !!panel?.contains(document.activeElement);
    settle(glide(panel, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(40%)', opacity: 0 }], 220, EASE_IN), () => {
      flushSync(() => { readBarRef.current(); setPeek(true); });
      const strip = panelRef.current;
      settle(glide(strip, [{ transform: 'translateY(28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 360));
      // El foco no se pierde con el compositor oculto: pasa a «Volver a la conversación».
      if (hadFocus) strip?.querySelector<HTMLElement>('.sv-peekbar button')?.focus({ preventScroll: true });
    });
  };
  /** Espera a que la consola termine de moverse y, si no hay un aviso que leer, baja a la franja. */
  const chatIssueRef = useRef(false);
  const settleAfterAction = (note: string) => {
    if (!compact) return;
    // Con la voz continua abierta no se baja: su orbe vive dentro del compositor y la franja lo ocultaría.
    window.setTimeout(() => { if (alive.current && !chatIssueRef.current && !liveRef.current) dropToPeek(note); }, 650);
  };
  /** De la franja a la conversación, a media altura. */
  const liftFromPeek = (focusInput = true) => {
    flushSync(() => { setPeek(false); setPeekNote(null); setSheetSize('half'); });
    const panel = panelRef.current;
    settle(glide(panel, [{ transform: 'translateY(35%)', opacity: .3 }, { transform: 'none', opacity: 1 }], 380));
    if (focusInput) inputRef.current?.focus({ preventScroll: true });
    else panel?.focus({ preventScroll: true });
  };

  // El desplazamiento de escritorio se compone con el transform de apertura.
  const desktopDrag = useRef<{ id: number; x: number; y: number; left: number; top: number; right: number; bottom: number } | null>(null);
  const resetPosition = useCallback(() => {
    desktopDrag.current = null;
    for (const prop of ['translate', '--panel-width', '--panel-height']) panelRef.current?.style.removeProperty(prop);
    if (panelRef.current) delete panelRef.current.dataset.dragging;
  }, []);
  useLayoutEffect(() => {
    resetPosition();
    if (!open || compact || immersive) return;
    window.addEventListener('resize', resetPosition);
    return () => window.removeEventListener('resize', resetPosition);
  }, [open, compact, immersive, floatingMode, resetPosition]);

  const onDragStart = (e: ReactPointerEvent) => {
    if (!compact) {
      const panel = panelRef.current;
      if (!panel || !floatingMode || immersive || !e.isPrimary || e.button !== 0 || (e.target as Element).closest('button, a, input')) return;
      const left = panel.offsetLeft, top = panel.offsetTop;
      const box = panel.getBoundingClientRect();
      desktopDrag.current = {
        id: e.pointerId, x: e.clientX - box.left + left, y: e.clientY - box.top + top,
        left: 8 - left, top: 8 - top,
        right: document.documentElement.clientWidth - left - panel.offsetWidth - 8,
        bottom: window.innerHeight - top - panel.offsetHeight - 8,
      };
      panel.dataset.dragging = 'true';
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (peek || drag.current || e.button > 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button') && !t.closest('.sv-handle')) return;
    const { full, half } = sheetHRef.current;
    drag.current = { y: e.clientY, dy: 0, offset: sheetSize === 'half' ? full - half : 0, moved: false, lastY: e.clientY, lastT: performance.now(), v: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onDragMove = (e: ReactPointerEvent) => {
    const move = desktopDrag.current;
    if (move && panelRef.current && move.id === e.pointerId) {
      const x = Math.max(move.left, Math.min(move.right, e.clientX - move.x));
      const y = Math.max(move.top, Math.min(move.bottom, e.clientY - move.y));
      panelRef.current.style.translate = `${x}px ${y}px`;
      return;
    }
    const d = drag.current;
    const panel = panelRef.current;
    if (!d || !panel) return;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.abs(dy) < 6) return;
      // Empieza el arrastre: la hoja toma su altura ampliada y se compensa con transform (sin saltos).
      d.moved = true;
      sheetAnim.current?.cancel();
      sheetAnim.current = null;
      panel.style.height = `${sheetHRef.current.full}px`;
    }
    const now = performance.now();
    d.v = (e.clientY - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = e.clientY;
    d.lastT = now;
    d.dy = dy;
    panel.style.transform = `translateY(${Math.max(0, d.offset + dy)}px)`;
  };
  const onDragEnd = () => {
    if (desktopDrag.current) {
      desktopDrag.current = null;
      if (panelRef.current) delete panelRef.current.dataset.dragging;
      return;
    }
    const d = drag.current;
    drag.current = null;
    const panel = panelRef.current;
    if (!d || !panel || !d.moved) return;
    dragEndAt.current = performance.now();
    const { full, half } = sheetHRef.current;
    const off = full - half;
    const pos = Math.max(0, d.offset + d.dy);
    // Velocidad en px/ms (positiva hacia abajo). Un gesto rápido manda sobre la posición.
    const to: SheetSize | 'close' = pos > off + 90 || (d.v > 1 && pos > off - 40) ? 'close'
      : d.v < -.4 ? 'full' : d.v > .4 ? 'half' : pos < off / 2 ? 'full' : 'half';
    const target = to === 'full' ? 0 : to === 'half' ? off : full;
    const anim = glide(panel, [{ transform: `translateY(${pos}px)` }, { transform: `translateY(${target}px)` }], to === 'close' ? 220 : 340, to === 'close' ? EASE_IN : EASE_OUT_EXPO);
    panel.style.transform = '';
    settle(anim, () => {
      if (to === 'close') { returnFocus.current = true; flushSync(finishClose); return; }
      flushSync(() => setSheetSize(to));
      // La altura la vuelve a fijar React; aquí se iguala por si el tamaño no cambió.
      panel.style.height = `${sheetHHeight(to)}px`;
    });
  };
  const sheetHHeight = (size: SheetSize) => sheetHRef.current[size];
  /** Toque o teclado en el asa: alterna media altura y ampliada (equivalente accesible del arrastre). */
  const onHandleClick = () => {
    if (performance.now() - dragEndAt.current < 350) return;
    resizeSheet(sheetSize === 'full' ? 'half' : 'full');
  };

  /* ── Procedimientos ─────────────────────────────────────────────── */

  const commit = (id: string, fn: (run: Run) => Run) => {
    const current = runsRef.current[id];
    if (!current || !alive.current) return;
    runsRef.current = { ...runsRef.current, [id]: fn(current) };
    setRuns(runsRef.current);
  };
  const setStep = (runId: string, stepId: string, state: Step['state'], detail?: string) =>
    commit(runId, run => ({ ...run, steps: run.steps.map(s => s.id === stepId ? { ...s, state, detail: detail ?? s.detail } : s) }));

  const pace = (ms: number) => sleep(reduced ? Math.min(ms, 120) : ms);

  const fireBeam = (target: RevealTarget, label: string) => setBeam({ target, label, key: Date.now() });

  /**
   * Geometría del haz: termina en el borde derecho de la región afectada (o en su ancla, si la consola la expone)
   * y a la altura de su parte visible. `gap` es el hueco libre entre esa región y el panel.
   */
  const measureBeam = useCallback((target: RevealTarget) => {
    const panel = panelRef.current;
    const host = hostRef.current;
    if (!panel || !host) return null;
    const selector = { queue: '.pc-queue', map: '.pc-map', detail: '.pc-sheet' }[target];
    const region = host.querySelector<HTMLElement>(`[data-assistant-anchor="${target}"]`) ?? host.querySelector<HTMLElement>(selector);
    const r = region?.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return null;
    const top = Math.max(r.top, pr.top + 72);
    const bottom = Math.min(r.bottom, pr.bottom - 72);
    if (bottom <= top) return null;
    // `free`: hueco real entre el borde de la consola y el panel; la etiqueta solo puede vivir ahí.
    const free = Math.round(pr.left - host.getBoundingClientRect().right);
    return { y: Math.round((top + bottom) / 2 - pr.top), gap: Math.round(pr.left - r.right), free };
  }, []);
  useLayoutEffect(() => {
    if (!beam || compact) { setBeamGeo(null); return; }
    setBeamGeo(measureBeam(beam.target));
    // La consola desplaza la vista al revelar: se vuelve a medir cuando termina.
    const t = window.setTimeout(() => setBeamGeo(measureBeam(beam.target)), 450);
    return () => window.clearTimeout(t);
  }, [beam, compact, measureBeam]);
  useEffect(() => {
    if (!beam) return;
    const t = window.setTimeout(() => setBeam(null), 2400);
    return () => window.clearTimeout(t);
  }, [beam]);

  const codeOf = (id: string) => {
    const s = snapRef.current;
    const i = s?.parcels.findIndex(p => p.id === id) ?? -1;
    return s && i >= 0 ? plotCode(s.parcels[i], i) : id;
  };

  function planFor(procedure: Procedure): Step[] {
    const s = snapRef.current;
    if (procedure.kind === 'show') {
      const out: Step[] = [];
      if (procedure.parcelId) out.push({ id: 'select', label: `Seleccionar ${codeOf(procedure.parcelId)} en la consola`, state: 'pending' });
      out.push({ id: 'reveal', label: procedure.target === 'detail' ? 'Abrir su ficha de campo' : procedure.target === 'map' ? 'Llevarte al plano' : 'Llevarte a la cola', state: 'pending' });
      return out;
    }
    if (procedure.kind === 'layers') {
      return [
        ...(Object.entries(procedure.changes) as [SignalLayer, boolean][]).map(([layer, v]) => ({ id: `layer-${layer}`, label: `${v ? 'Mostrar' : 'Ocultar'} la capa de ${layerLabel[layer]}`, state: 'pending' as const })),
        { id: 'reveal', label: 'Llevarte al plano', state: 'pending' },
      ];
    }
    const targets = procedure.parcelIds;
    if (!procedure.batch) {
      const p = s?.parcels.find(x => x.id === targets[0]);
      const pos = (s?.parcels.findIndex(x => x.id === targets[0]) ?? 0) + 1;
      return [
        { id: 'select', label: `Seleccionar ${codeOf(targets[0])} en la consola`, state: 'pending' },
        { id: 'explain', label: `Explicar su prioridad${p ? ` (${priorityShort[p.priority].toLowerCase()}, puesto ${pos} de ${s?.parcels.length})` : ''}`, detail: p ? `«${ruleClause(p)}»` : undefined, state: 'pending' },
        { id: 'propose', label: 'Proponer la inspección y esperar tu confirmación', state: 'pending' },
        { id: `send-${targets[0]}`, label: `Programar ${codeOf(targets[0])}`, parcelId: targets[0], state: 'pending' },
      ];
    }
    return [
      { id: 'review', label: 'Revisar la cola de la API', detail: `${targets.length} sin programar: ${targets.map(codeOf).join(', ')}`, state: 'pending' },
      { id: 'propose', label: 'Pedir permiso para cada inspección', state: 'pending' },
      ...targets.map(id => ({ id: `send-${id}`, label: `Programar ${codeOf(id)}`, parcelId: id, state: 'pending' as const })),
    ];
  }

  async function startRun(runId: string, procedure: Procedure) {
    const act = () => actionsRef.current;
    if (procedure.kind === 'show') {
      if (procedure.parcelId) {
        setStep(runId, 'select', 'active'); await pace(280);
        act().selectParcel(procedure.parcelId); setStep(runId, 'select', 'done');
      }
      setStep(runId, 'reveal', 'active'); await pace(280);
      act().reveal(procedure.target);
      fireBeam(procedure.target, procedure.parcelId ? `${targetLabel[procedure.target]} · ${codeOf(procedure.parcelId)}` : targetLabel[procedure.target]);
      setStep(runId, 'reveal', 'done');
      commit(runId, r => ({ ...r, phase: 'done' }));
      settleAfterAction(procedure.target === 'detail' && procedure.parcelId ? `Abrí la ficha de ${codeOf(procedure.parcelId)}.`
        : procedure.target === 'map' ? 'Te llevé al plano.' : procedure.target === 'queue' ? 'Te llevé a la cola.' : 'Listo en la consola.');
      return;
    }
    if (procedure.kind === 'layers') {
      for (const [layer, v] of Object.entries(procedure.changes) as [SignalLayer, boolean][]) {
        setStep(runId, `layer-${layer}`, 'active'); await pace(240);
        act().setLayer(layer, v); setStep(runId, `layer-${layer}`, 'done');
      }
      setStep(runId, 'reveal', 'active'); await pace(200);
      act().reveal('map'); fireBeam('map', 'Plano · capas');
      setStep(runId, 'reveal', 'done');
      commit(runId, r => ({ ...r, phase: 'done' }));
      settleAfterAction('Capas actualizadas en el plano.');
      return;
    }
    if (!procedure.batch) {
      const id = procedure.parcelIds[0];
      setStep(runId, 'select', 'active'); await pace(320);
      act().selectParcel(id); act().reveal('detail'); fireBeam('detail', `Ficha · ${codeOf(id)}`);
      setStep(runId, 'select', 'done');
      setStep(runId, 'explain', 'active'); await pace(420);
      setStep(runId, 'explain', 'done');
    } else {
      setStep(runId, 'review', 'active'); await pace(360);
      setStep(runId, 'review', 'done');
      actionsRef.current.selectParcel(procedure.parcelIds[0]);
    }
    setStep(runId, 'propose', 'active', 'Esperando tu respuesta en la tarjeta');
    commit(runId, r => ({ ...r, phase: 'awaiting' }));
    // Una decisión merece sitio: en pantalla pequeña la hoja se amplía para que la tarjeta se lea entera.
    if (compact && alive.current && panelOpenRef.current) resizeSheet('full');
    setAnnounce('Surco propone programar. Revisa la tarjeta y confirma o cancela.');
  }

  function advance(runId: string) {
    const run = runsRef.current[runId];
    if (!run || run.procedure.kind !== 'schedule' || !alive.current) return;
    const next = currentParcel(run);
    if (next) {
      actionsRef.current.selectParcel(next);
      commit(runId, r => ({ ...r, phase: 'awaiting' }));
      setAnnounce(`Inspección ${run.procedure.parcelIds.indexOf(next) + 1} de ${run.procedure.parcelIds.length}. ¿Programar ${codeOf(next)}?`);
      return;
    }
    setStep(runId, 'propose', 'done', 'Revisión finalizada');
    commit(runId, r => ({ ...r, phase: 'done' }));
    const results = Object.values(run.results);
    const ok = results.filter(r => r !== 'skipped' && r.ok).length;
    const failed = results.some(r => r !== 'skipped' && !r.ok);
    setAnnounce(`Inspecciones programadas: ${ok}.${failed ? ' Puedes reintentar las que fallaron.' : ''}`);
    express(failed ? 'warning' : ok ? 'success' : 'explaining');
    if (ok && results.length === 1) settleAfterAction(`Programada · ${codeOf(run.parcelIds[0])}. Mírala en la cola.`);
  }

  function skipRun(runId: string, id: string, remaining = false) {
    const run = runsRef.current[runId];
    if (run?.phase !== 'awaiting' || run.procedure.kind !== 'schedule' || currentParcel(run) !== id) return;
    for (const target of remaining ? run.procedure.parcelIds : [id]) {
      if (run.results[target]) continue;
      commit(runId, r => ({ ...r, results: { ...r.results, [target]: 'skipped' } }));
      setStep(runId, 'send-' + target, 'skipped', 'Omitida por ti');
    }
    advance(runId);
  }

  async function confirmRun(runId: string, id: string, retry = false) {
    const run = runsRef.current[runId];
    const snapshot = snapRef.current;
    if (!run || run.procedure.kind !== 'schedule' || executing.current.size || !snapshot || snapshot.pending) return;
    const previous = run.results[id];
    if (retry) {
      if (run.phase !== 'done' || !previous || previous === 'skipped' || previous.ok) return;
    } else if (run.phase !== 'awaiting' || currentParcel(run) !== id) return;

    executing.current.add(runId);
    try {
      const stepId = 'send-' + id;
      if (snapshot.scheduledIds.includes(id) || !snapshot.parcels.some(p => p.id === id)) {
        commit(runId, r => ({ ...r, results: { ...r.results, [id]: 'skipped' } }));
        setStep(runId, stepId, 'skipped', 'Ya programada o fuera de la cola');
        return;
      }
      commit(runId, r => {
        const results = { ...r.results };
        delete results[id];
        return { ...r, phase: 'executing', results, parcelIds: retry ? r.parcelIds : [...r.parcelIds, id] };
      });
      setStep(runId, stepId, 'active', 'Enviando a la API…');
      let result: ScheduleResult;
      try {
        const r = await actionsRef.current.scheduleInspection(id);
        result = r && typeof r === 'object' && 'ok' in r ? r : { ok: false, message: 'La consola no devolvió respuesta. Vuelve a intentar.' };
      } catch (error) {
        result = { ok: false, message: error instanceof Error && error.message ? error.message : 'No se pudo completar la solicitud. Vuelve a intentar.' };
      }
      commit(runId, r => ({ ...r, results: { ...r.results, [id]: result } }));
      setStep(runId, stepId, result.ok ? 'done' : 'error', result.ok ? 'Registrada en esta sesión' : result.message);
      if (result.ok) fireBeam('queue', `Cola · ${codeOf(id)} programada`);
    } finally {
      executing.current.delete(runId);
      advance(runId);
    }
  }

  function cancelRun(runId: string) {
    const run = runsRef.current[runId];
    if (run?.phase !== 'awaiting') return;
    const id = currentParcel(run);
    if (id && Object.keys(run.results).length) return skipRun(runId, id, true);
    commit(runId, r => ({
      ...r, phase: 'cancelled',
      steps: r.steps.map(s => s.id === 'propose' ? { ...s, state: 'skipped', detail: 'Cancelada por ti' } : s.state === 'pending' ? { ...s, state: 'skipped' } : s),
    }));
    setAnnounce('Propuesta cancelada. No se envió nada.');
  }

  /* ── Voz de Surco v1 (tareas 21.3 a 21.5): errores accionables, citas (D3), acción sugerida y Modo voz ── */

  /** Último fallo del chat con Surco, con Reintentar y requestId copiable. */
  const [chatIssue, setChatIssue] = useState<{ question: string; failure: SurcoFailure } | null>(null);
  chatIssueRef.current = !!chatIssue;
  /** Parcelas citadas por cada respuesta de Surco (D3, provisional). */
  const [cites, setCites] = useState<Record<string, string[]>>({});

  // El modelo propone, nunca aprueba. Una orden local explícita mantiene su alcance.
  function applySuggestedAction(reply: ReturnType<typeof respond>, answer?: SurcoChatAnswer) {
    const s = snapRef.current;
    if (!s || reply.intent === 'schedule-batch' || reply.procedure || !answer) return;
    const actions = validateActions(answer.suggestedActions ?? (answer.suggestedAction ? [answer.suggestedAction] : []),
      s.parcels.map(p => p.id), s.scheduledIds);
    const first = actions[0];
    if (!first) return;
    if (first.type === 'SHOW_PARCEL') return { kind: 'show', parcelId: first.parcelId, target: 'detail' } as const;
    if (first.type === 'SET_LAYER') {
      const changes = Object.fromEntries(actions.flatMap(a => a.type === 'SET_LAYER' ? [[a.layer, a.visible]] : []));
      return { kind: 'layers', changes } as const;
    }
    const parcelIds = actions.flatMap(a => a.type === 'SCHEDULE_INSPECTION' ? [a.parcelId] : []);
    reply.procedure = { kind: 'schedule', parcelIds, batch: parcelIds.length > 1 };
  }

  function renderOption(message: Message) {
    if (message.role !== 'assistant' || !message.option) return null;
    const option = message.option;
    return <button type="button" className="sv-btn sv-btn--primary" onClick={() => acceptOption(message.id, option)}>
      {option.kind === 'show' && option.parcelId ? 'Abrir ficha de ' + codeOf(option.parcelId) : 'Aplicar capas al plano'}
    </button>;
  }

  function acceptOption(messageId: string, procedure: Exclude<Procedure, { kind: 'schedule' }>) {
    const id = nextId('run');
    const run: Run = { id, procedure, steps: planFor(procedure), phase: 'running', parcelIds: [], results: {} };
    runsRef.current = { ...runsRef.current, [id]: run };
    setRuns(runsRef.current);
    setMessages(messages => messages.map(m => m.id === messageId ? { ...m, option: undefined, runId: id } : m));
    void startRun(id, procedure);
  }
  function noteAnswer(answerId: string, question: string, answer: SurcoChatAnswer | undefined, failure: SurcoFailure | null) {
    if (!alive.current) return;
    setChatIssue(failure ? { question, failure } : null);
    const ids = answer?.citations?.filter(id => snapRef.current?.parcels.some(p => p.id === id));
    if (ids?.length) setCites(c => ({ ...c, [answerId]: ids }));
  }
  const openParcel = (id: string) => {
    actionsRef.current.selectParcel(id);
    actionsRef.current.reveal('detail');
    fireBeam('detail', `Ficha · ${codeOf(id)}`);
  };

  const voiceDock = useVoiceDock({
    open: open && !minimized,
    surcoApi,
    messages,
    runs,
    thinking,
    getSnapshot: () => snapRef.current,
    actions: () => actionsRef.current,
    beam: fireBeam,
    ask: async text => { await ask(text); },
    append: list => setMessages(m => [...m, ...list]),
    nextId,
    createRun: parcelIds => {
      const procedure: Procedure = { kind: 'schedule', parcelIds, batch: parcelIds.length > 1 };
      const runId = nextId('run');
      runsRef.current = { ...runsRef.current, [runId]: { id: runId, procedure, steps: planFor(procedure), phase: 'running', parcelIds: [], results: {} } };
      setRuns(runsRef.current);
      return runId;
    },
    startRun: runId => { const run = runsRef.current[runId]; if (run) void startRun(runId, run.procedure); },
    confirmRun: (runId, id) => void confirmRun(runId, id),
    cancelRun: runId => cancelRun(runId),
    chatIssue: chatIssue?.failure ?? null,
    retryChat: () => { if (chatIssue) void ask(chatIssue.question); },
    onEnter: () => { cancelCapture(); stopPlayback(); mic.cancel(); listen.stop(); },
    onExit: () => window.setTimeout(() => inputRef.current?.focus(), 0),
  });

  /* ── Conversación ─────────────────────────────────────────────── */

  /** Estado pasajero del avatar: explicando al responder, éxito tras programar, aviso ante error o límite. */
  function express(mood: AvatarMood) {
    setPulse({ mood, key: Date.now() });
  }
  useEffect(() => {
    if (!pulse) return;
    const t = window.setTimeout(() => setPulse(null), pulse.mood === 'explaining' ? 1800 : 2800);
    return () => window.clearTimeout(t);
  }, [pulse]);

  async function ask(raw: string, signal?: AbortSignal) {
    const text = raw.trim();
    if (!text || thinking || question.current || microphone.phase !== 'idle') return;
    // Escribir durante la guía la da por vista: la conversación toma el relevo con el panel abierto.
    if (tour !== null) { markTourDone(); setTour(null); }
    if (mic.state.kind !== 'idle') mic.reset();
    const request = new AbortController();
    const abort = () => request.abort();
    signal?.addEventListener('abort', abort, { once: true });
    question.current = request;
    if (!signal && !voiceDock.active) setDraft('');
    microphone.clearNote();
    setAnnounce('');
    setPeek(false);
    followRef.current = true;
    setHasNew(false);
    setMessages(m => [...m, { id: nextId('u'), role: 'user', text }]);
    setThinking(true);
    setChatIssue(null);
    let chatFailure: SurcoFailure | null = null;
    try {
      const scope = reporterScope(text);
      const snapshot = snapRef.current;
      const options = scope ? { sessionId: sessionFor(snapshot), selectedId: snapshot?.selectedId ?? undefined } : undefined;
      const info = scope
        ? snapshot ? reporterAnswer(scope, snapshot.parcels, snapshot.selectedId, actionsRef.current.reporterName) : 'Espera a que cargue la consola.'
        : projectInfo(text, Date.now());
      if (info) {
        // Una Lambda anterior puede contestar con texto libre o acciones. Solo aceptamos la ficha firmada.
        const spoken = !!signal || voiceDock.active;
        const canRead = surcoApi && (!scope || options?.sessionId) && text.length <= MAX_SURCO_MESSAGE;
        const signed = spoken && canRead
          ? await surcoApi.chat(text, request.signal, options).catch(() => undefined) : undefined;
        if (!alive.current || request.signal.aborted) return;
        const voice = signed?.projectInfo && signed.speechToken
          ? { text: signed.text, speechToken: signed.speechToken } : undefined;
        setMessages(m => [...m, { id: nextId('a'), role: 'assistant',
          blocks: [{ type: 'text', text: signed?.projectInfo ? signed.text : info }], localPlan: !!surcoApi, privateReport: !!scope,
          voice: !spoken && canRead ? { text: info, projectQuestion: text, options } : voice,
          suggestions: scope ? ['¿Quién hizo el último reporte?', '¿Cómo se usa el QR?'] : ['¿Quién te creó?', '¿Qué servicios de AWS usas?', '¿Cómo pruebo la demo?'].filter(s => s !== text) }]);
        express('explaining');
        return voice && { voice, review: false };
      }
      if (asksForecast(text)) {
        if (compact && panelOpenRef.current) resizeSheet('full');
        const signed = await surcoApi?.chat(text, request.signal, {
          forecast: true, sessionId: sessionFor(snapRef.current),
        }).catch(() => undefined);
        if (!alive.current || request.signal.aborted) return;
        const result = signed?.forecast ? signed : await predictOnRequest(text, snapRef.current, request.signal);
        if (!alive.current || request.signal.aborted) return;
        const voice = signed?.forecast && signed.speechToken
          ? { text: signed.text, speechToken: signed.speechToken }
          : undefined;
        setMessages(m => [...m, { id: nextId('a'), role: 'assistant',
          blocks: [{ type: 'text', text: result.text }], voice, prediction: true, weatherAt: result.weatherAt, weatherPlace: result.weatherPlace,
          suggestions: ['¿Qué parcela reviso primero?', '¿Lloverá mañana?'] }]);
        express(result.weatherAt ? 'explaining' : 'warning');
        return voice && { voice, review: false };
      }
      let answer: SurcoChatAnswer | undefined;
      const plan = respond(text, snapRef.current);
      const readOnly = isExplanation(text);
      let localPlan = !readOnly && (plan.intent === 'schedule-batch' || plan.intent === 'clarify');
      if (!localPlan && surcoApi && text.length <= MAX_SURCO_MESSAGE) {
        try { answer = await surcoApi.chat(text, request.signal, { sessionId: sessionFor(snapRef.current), selectedId: snapRef.current?.selectedId ?? undefined, history: historyRef.current }); }
        catch (error) {
          if (!request.signal.aborted) {
            setAnnounce('No se pudo conectar con Surco. Te muestro la respuesta de la consola.');
            chatFailure = describeSurcoError(error, 'chat');
          }
        }
      } else if (!localPlan) await sleep(latencyFor(text));
      if (!alive.current || request.signal.aborted) return;
      const reply = localPlan ? plan : respond(text, snapRef.current);
      if (readOnly && reply.procedure) {
        delete reply.procedure;
        reply.blocks = [{ type: 'text', text: 'Necesito consultar a Surco para explicar ese caso. No se hizo ningún cambio.' }];
      }
      // Una firma de voz nunca debe acompañar una propuesta distinta de la tarjeta.
      if (reply.procedure && answer?.suggestedActions?.length) {
        const local = reply.procedure;
        const proposed = answer.suggestedActions;
        const matches = local.kind === 'schedule'
          ? proposed.length === local.parcelIds.length && proposed.every((a, i) => a.type === 'SCHEDULE_INSPECTION' && a.parcelId === local.parcelIds[i])
          : local.kind === 'show'
            ? proposed.length === 1 && proposed[0].type === 'SHOW_PARCEL' && proposed[0].parcelId === local.parcelId
            : proposed.length === Object.keys(local.changes).length && proposed.every(a => a.type === 'SET_LAYER' && local.changes[a.layer] === a.visible);
        if (!matches) { answer = undefined; localPlan = true; }
      }
      const option = readOnly ? undefined : applySuggestedAction(reply, answer);
      let runId: string | undefined;
      if (reply.procedure) {
        runId = nextId('run');
        const run: Run = { id: runId, procedure: reply.procedure, steps: planFor(reply.procedure), phase: 'running', parcelIds: [], results: {} };
        runsRef.current = { ...runsRef.current, [runId]: run };
        setRuns(runsRef.current);
      }
      // Bedrock explica. Solo la consola puede ejecutar las acciones y pedir confirmación.
      const blocks = answer
        ? [{ type: 'text' as const, text: answer.text }, ...reply.blocks.filter(b => b.type === 'parcel' || b.type === 'ranking')]
        : reply.blocks;
      const voice = answer?.speechToken ? { text: answer.text, speechToken: answer.speechToken } : undefined;
      const answerId = nextId('a');
      setMessages(m => [...m, { id: answerId, role: 'assistant', blocks, runId, option, localPlan, suggestions: reply.suggestions, voice, ai: !!answer, memory: answer?.memory, weatherPlace: answer?.weatherPlace, weatherAt: answer?.weatherAt }]);
      noteAnswer(answerId, text, answer, chatFailure);
      express(reply.intent === 'out-of-scope' || reply.intent === 'dates' || reply.intent === 'fallback' ? 'warning' : 'explaining');
      if (runId && reply.procedure) void startRun(runId, reply.procedure);
      return voice && { voice, review: !!option || reply.procedure?.kind === 'schedule' };
    } finally {
      signal?.removeEventListener('abort', abort);
      if (question.current === request) {
        question.current = null;
        if (alive.current) setThinking(false);
      }
    }
  }

  const onSubmit = (e: SyntheticEvent) => { e.preventDefault(); void ask(draft); };

  /**
   * Sigue a la conversación: lleva a la vista lo nuevo y, sobre todo, la tarjeta que pide una acción.
   * Si la persona subió a leer, no salta: muestra la píldora «Nuevo ↓».
   */
  function scrollToLatest(force: boolean) {
    const log = logRef.current;
    if (!log || typeof log.scrollTo !== 'function') return;
    if (!force && !followRef.current) { setHasNew(true); return; }
    const lr = log.getBoundingClientRect();
    const pad = 16;
    const last = log.lastElementChild as HTMLElement | null;
    let top = log.scrollHeight;
    if (last?.classList.contains('sv-msg--assistant')) {
      const action = [...last.querySelectorAll<HTMLElement>('.sv-confirm.is-awaiting, .sv-outcome')].pop();
      const target = action ?? last;
      const tr = target.getBoundingClientRect();
      const fits = tr.height <= log.clientHeight - pad * 2;
      // Cabe: se alinea su borde inferior. No cabe: se muestra su inicio para leerla de arriba abajo.
      top = log.scrollTop + (fits ? tr.bottom - lr.bottom + pad : tr.top - lr.top - pad);
    }
    autoUntil.current = performance.now() + (reduced ? 80 : 800);
    followRef.current = true;
    setHasNew(false);
    log.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
  }
  const onLogScroll = () => {
    const log = logRef.current;
    if (!log || performance.now() < autoUntil.current) return;
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    followRef.current = near;
    if (near) setHasNew(false);
  };
  // La intención de la persona manda sobre el seguimiento automático: subir con la rueda, el dedo o el teclado.
  const onLogUserIntent = (e: { type: string; deltaY?: number; key?: string }) => {
    autoUntil.current = 0;
    if ((e.type === 'wheel' && (e.deltaY ?? 0) < 0) || (e.type === 'keydown' && /^(ArrowUp|PageUp|Home)$/.test(e.key ?? ''))) followRef.current = false;
  };

  // Mantiene a la vista lo último que dice Surco.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    scrollToLatest(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, thinking, runs]);

  const env: BlockEnv = {
    snapshot,
    onShowParcel: (parcelId: string) => {
      actionsRef.current.selectParcel(parcelId);
      actionsRef.current.reveal('detail');
      fireBeam('detail', `Ficha · ${codeOf(parcelId)}`);
      settleAfterAction(`Abrí la ficha de ${codeOf(parcelId)}.`);
    },
  };

  /* ── Render ─────────────────────────────────────────────────── */

  const lastAssistant = [...messages].reverse().find((m): m is Extract<Message, { role: 'assistant' }> => m.role === 'assistant');
  const chips = [...new Set([...(lastAssistant?.suggestions ?? suggestionsFor(snapshot)).slice(0, compact ? 2 : 4), RAIN_QUESTION])];
  const selected = snapshot?.parcels.find(p => p.id === snapshot.selectedId);
  const selectedIndex = selected && snapshot ? snapshot.parcels.indexOf(selected) : -1;
  const scheduledCount = snapshot?.scheduledIds.length ?? 0;
  const mood: AvatarMood = thinking ? 'thinking' : pulse?.mood ?? 'idle';
  const busy = snapshot?.pending ?? false;
  const composing = !!live.phase || thinking || microphone.phase !== 'idle';
  const lastLine = (() => {
    const t = lastAssistant?.blocks.find(b => b.type === 'text');
    return t && t.type === 'text' ? t.text : 'Te sigo desde aquí.';
  })();

  const questions = suggestionsFor(snapshot).slice(0, compact ? 2 : 4);
  questions.splice(1, 0, RAIN_QUESTION);
  const welcome = <div className="sv-welcome">
    {docked ? <FieldMorning /> : <div className="sv-welcome__hero">
      <SurcoAvatar mood={mood} size={112} interactive />
      <div>
        <p className="sv-welcome__hello">Soy {ASSISTANT_NAME}.</p>
        <p className="sv-welcome__lead">Pregúntame por tus parcelas o la lluvia. Tú confirmas las inspecciones.</p>
      </div>
    </div>}
    <p className="sv-welcome__honest">{surcoApi
      ? <>El micrófono permite editar el mensaje. En modo voz se envía al hacer una pausa.</>
      : <><strong>Asistente simulado.</strong> Respondo con reglas locales sobre datos ficticios. Consulto Open-Meteo cuando pides un pronóstico.</>}</p>
    <p className="sv-eyebrow sv-welcome__label">Empieza por aquí</p>
    <ul className="sv-tasks">
      {questions.map((s, i) => <li key={s}>
        <button type="button" className="sv-task" onClick={() => void ask(s)} disabled={composing}>
          {docked ? <TaskIcon kind={s === RAIN_QUESTION ? 'rain' : s.startsWith('Programa') ? 'visit' : 'field'} />
            : <span className="sv-task__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>}
          <span className="sv-task__text">{s === RAIN_QUESTION ? 'Pronóstico de lluvia · 6 h' : s}</span>
          <span className="sv-task__arrow" aria-hidden="true">→</span>
        </button>
      </li>)}
    </ul>
  </div>;

  const contextPane = snapshot ? <aside className="sv-context" aria-label="Consola en vivo">
    <p className="sv-eyebrow">Consola en vivo</p>
    <p className="sv-context__name">{snapshot.scenarioName}</p>
    <p className="sv-context__mode">Escenario simulado · {snapshot.mode === 'fixture' ? 'datos locales' : 'conectado a la API'}</p>
    <p className="sv-context__count"><strong>{scheduledCount}</strong> de {snapshot.parcels.length} programadas</p>
    <BlockView block={{ type: 'ranking', parcelIds: snapshot.parcels.map(p => p.id), caption: 'Cola de la API' }} env={env} />
    <p className="sv-eyebrow">Capas del plano</p>
    <div className="sv-layers">
      {signals.map(s => {
        const on = snapshot.layers[s.layer];
        return <button key={s.layer} type="button" className={`sv-layer sv-layer--${s.layer}${on ? ' is-on' : ''}`} aria-pressed={on}
          onClick={() => { actionsRef.current.setLayer(s.layer, !on); fireBeam('map', `Plano · ${layerLabel[s.layer]}`); }}>
          <span className="sv-layer__code" aria-hidden="true">{s.code}</span>{s.label}
        </button>;
      })}
    </div>
  </aside> : null;

  const launcherLabel = `Abrir ${ASSISTANT_NAME}, ${surcoApi ? 'asistente de la consola' : 'asistente simulado'}`;
  // Botón de la barra: con la hoja abierta en la franja, devuelve la conversación; abierta, la cierra.
  const onBarClick = () => {
    if (!open) openPanel(launcherRef.current);
    else if (peek) liftFromPeek();
    else closePanel();
  };
  const barButton = onBar && barEl ? createPortal(<span className={`sv-root sv-barslot${reduced ? ' is-reduced' : ''}`}>
    <button ref={launcherRef} type="button"
      className={`sv-launcher sv-launcher--bar${open ? ' is-open' : ''}${tucked ? ' is-tucked' : ''}${dropping ? ' is-dropping' : ''}`}
      aria-label={launcherLabel} aria-expanded={open} aria-controls={open ? ids.panel : undefined}
      aria-keyshortcuts="/ Control+K Meta+K" tabIndex={launcherHidden || tucked ? -1 : 0} aria-hidden={launcherHidden || tucked ? true : undefined}
      data-ready="true" onClick={onBarClick} onFocus={() => setBarFocus(true)} onBlur={() => setBarFocus(false)}
      onKeyDown={e => { if (e.key === 'Escape' && open) { e.preventDefault(); closePanel(); } }}
      style={launcherHidden ? { visibility: 'hidden' } : undefined}>
      <span className="sv-barbtn__disc" aria-hidden="true" />
      <span className="sv-barbtn__art" aria-hidden="true"><SurcoAvatar mood="idle" size={46} /></span>
      <span className="sv-barbtn__ring" aria-hidden="true" />
    </button>
  </span>, barEl) : null;

  const floating = <div className={`sv-root${compact ? ' is-compact' : ''}${reduced ? ' is-reduced' : ''}`} style={{ '--sv-actionbar-h': actionbar, '--sv-lift': `${lift}px`, ...(peekBottom !== null ? { '--sv-peek-b': `${peekBottom}px` } : {}) } as CSSProperties}>
    {onBar ? null : <button ref={launcherRef} type="button"
      className={`sv-launcher${open ? ' is-open' : ''}${inView || open ? '' : ' is-away'}${dropping ? ' is-dropping' : ''}`}
      aria-label={launcherLabel} aria-expanded={open} aria-controls={open ? ids.panel : undefined}
      aria-keyshortcuts="/ Control+K Meta+K" tabIndex={(inView || open) && !launcherHidden ? 0 : -1} aria-hidden={(!inView && !open) || launcherHidden ? true : undefined}
      data-ready="true" onClick={() => openPanel(launcherRef.current)}
      // Durante la guía Surco ya está en el avatar: el lanzador fijo se oculta (no debe asomar dentro del
      // hueco de otra región) y solo vuelve en su propio paso.
      style={launcherHidden ? { visibility: 'hidden' } : undefined}>
      <span className="sv-launcher__base" aria-hidden="true" />
      <span className="sv-launcher__pin" aria-hidden="true"><SurcoAvatar mood="idle" size={compact ? 64 : 72} /></span>
      <span className="sv-launcher__tag" aria-hidden="true">
        <span className="sv-launcher__name">Pregunta a {ASSISTANT_NAME}</span>
        <kbd className="sv-kbd">/</kbd>
      </span>
    </button>}

    {open && minimized && !compact && <button type="button" className="sv-restore" ref={restoreRef}
      onClick={() => openPanel()} aria-label="Restaurar chat de Surco">
      <SurcoAvatar size={40} mood={mood} /> Surco <span aria-hidden="true">↗</span>
    </button>}
    {open && !minimized && immersive && !compact ? <div className="sv-scrim" aria-hidden="true" onClick={() => setImmersive(false)} /> : null}

    {open ? <div ref={panelRef} hidden={!compact && minimized} id={ids.panel} role="dialog" aria-modal="false" aria-labelledby={ids.title} tabIndex={-1}
      className={`sv-panel${docked ? ' is-docked' : ''}${immersive && !compact ? ' is-immersive' : ''}${compact ? ` is-sheet is-${sheetSize}${surcoApi ? ' has-live' : ''}` : ''}${peek ? ' is-peek' : ''}`}
      data-sheet={compact ? peek ? 'peek' : sheetSize : undefined}
      style={compact && !peek ? { height: sheetH[sheetSize] } : undefined}
      onKeyDown={onPanelKey}>
      {beam && compact ? <span key={beam.key} className={`sv-beam sv-beam--${beam.target}`} aria-hidden="true"><span className="sv-beam__line" /><span className="sv-beam__tag">{beam.label}</span></span> : null}
      {beam && !compact && beamGeo ? (() => {
        // La etiqueta solo vive en el hueco: horizontal si cabe, vertical si es estrecho y ninguna si no hay hueco.
        const gap = Math.max(0, beamGeo.gap);
        const free = Math.max(0, Math.min(beamGeo.free, gap));
        const tag = free >= 180 ? 'h' : free >= 26 ? 'v' : 'none';
        return <span key={beam.key} className={`sv-beam sv-beam--fit sv-beam--tag-${tag}${gap === 0 ? ' is-edge' : ''}`} aria-hidden="true"
          style={{ top: beamGeo.y, width: gap, '--sv-free': `${free}px` } as CSSProperties}>
          <span className="sv-beam__line" />
          {tag !== 'none' ? <span className="sv-beam__tag">{beam.label}</span> : null}
        </span>;
      })() : null}
      {!compact && !immersive && <PanelResize panel={panelRef} docked={docked} width={dockWidth} />}
      <div className="sv-panel__inner">
        <div className="sv-head"
          title={floatingMode && !compact && !immersive ? 'Arrastra para mover o haz doble clic para volver al lateral' : undefined}
          onDoubleClick={e => { if (floatingMode && !compact && !immersive && !(e.target as Element).closest('button')) setFloatingMode(false); }}
          onLostPointerCapture={() => { if (desktopDrag.current) onDragEnd(); }}
          onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
          {compact && !peek ? <button type="button" className="sv-handle" onClick={onHandleClick}
            aria-label={sheetSize === 'full' ? `Reducir ${ASSISTANT_NAME} a media altura` : `Ampliar ${ASSISTANT_NAME}`}
            title={sheetSize === 'full' ? 'Arrastra hacia abajo para reducir o cerrar' : 'Arrastra hacia arriba para ampliar'}><span aria-hidden="true" /></button> : null}
          <SurcoAvatar mood={mood} size={56} interactive={!compact} />
          <div className="sv-head__id">
            <h2 id={ids.title} className="sv-head__name">{ASSISTANT_NAME}</h2>
            <p className="sv-badge">{surcoApi ? 'Asistente de la consola' : 'Asistente simulado'}</p>
          </div>
          <div className="sv-head__tools">
            <button type="button" className="sv-help" aria-label="Ayuda" onClick={startTour} title="Repetir la guía de la consola">
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M7.9 7.8a2.2 2.2 0 1 1 3 2c-.6.3-.9.7-.9 1.3v.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="10" cy="14.2" r="1" fill="currentColor" /></svg>
              <span>Ayuda</span>
            </button>
            {!compact && !immersive && <button type="button" className="sv-icon-btn sv-detach"
              title={docked ? 'Usar chat flotante' : 'Fijar a la derecha'} aria-label={docked ? 'Usar chat flotante' : 'Fijar a la derecha'}
              onClick={() => setFloatingMode(v => !v)}>
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                {docked ? <path d="M9 16H3V4h14v4M9 10h12v10H9z" />
                  : <path d="M3 4h18v16H3zM14 4v16m-8-8h5m-3-3 3 3-3 3" />}
              </svg>
            </button>}
            {!compact && <button type="button" className="sv-icon-btn" title="Minimizar" aria-label="Minimizar chat de Surco"
              onClick={() => { stopLive(); cancelCapture(); stopPlayback(); setMinimized(true); }}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 12h14" stroke="currentColor" strokeWidth="2" /></svg>
            </button>}
            {!compact ? <button type="button" className="sv-icon-btn" aria-pressed={immersive} onClick={() => setImmersive(v => !v)}
              aria-label={immersive ? (floatingMode ? 'Volver al chat flotante' : 'Volver al panel lateral') : 'Ampliar el asistente'} title={immersive ? (floatingMode ? 'Volver al chat flotante' : 'Volver al panel lateral') : 'Ampliar'}>
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                {immersive
                  ? <path d="M8 3v5H3M12 17v-5h5M8 8 3 3M12 12l5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  : <path d="M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </button> : null}
            <button type="button" className="sv-icon-btn" onClick={closePanel} aria-label={`Cerrar ${ASSISTANT_NAME}`} title="Cerrar (Esc)">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
          </div>
        </div>

        <svg className="sv-furrow" viewBox="0 0 400 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path className="sv-furrow__shade" d="M0 8.5 C40 5.5 70 10.5 110 8 S180 5 220 8.2 S300 11 340 7.6 S385 6.4 400 8" />
          <path d="M0 6 C40 3 70 8 110 5.5 S180 2.5 220 5.7 S300 8.5 340 5.1 S385 3.9 400 5.5" />
        </svg>

        {peek ? <div className="sv-peekbar">
          <p className="sv-peekbar__text">{peekNote ?? lastLine}</p>
          <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => liftFromPeek()}>Volver a la conversación</button>
        </div> : null}

        {voiceDock.render(run => <>
          {run.phase === 'running' ? <p className="sv-hint" role="status">Preparando la propuesta en la consola…</p>
            : <ConfirmCard run={run} env={env} busy={busy} onConfirm={id => void confirmRun(run.id, id)} onSkip={id => skipRun(run.id, id)} onCancel={() => cancelRun(run.id)} />}
          <RunOutcome run={run} env={env} onRetry={id => void confirmRun(run.id, id, true)} />
        </>, renderOption)}

        <div className="sv-modes" style={voiceDock.active || peek ? VOICE_HIDDEN : undefined}>
          {(roomReady || live.phase) && <VoiceOrb phase={live.phase} line={live.caption} orb={live.orb} stop={stopLive}
            interrupt={() => { stopLive(); void live.start(); }} />}
          <div className="sv-chat" inert={!!live.phase}>
        <div className="sv-strip">
          <span className="sv-sr">Lo que {ASSISTANT_NAME} ve en la consola: </span>
          {selected ? <span className="sv-strip__item"><span className="sv-strip__k">Seleccionada</span> {plotCode(selected, selectedIndex)} <span className={`sv-strip__prio sv-strip__prio--${selected.priority.toLowerCase()}`}>{priorityShort[selected.priority]}</span></span>
            : <span className="sv-strip__item">{snapshot ? 'Sin parcela seleccionada' : 'Esperando el escenario…'}</span>}
          {snapshot ? <span className="sv-strip__item"><span className="sv-strip__k">Programadas</span> {scheduledCount}/{snapshot.parcels.length}</span> : null}
          {snapshot ? <span className="sv-strip__item sv-strip__layers"><span className="sv-strip__k">Capas</span>
            {signals.map(s => <span key={s.layer} className={`sv-strip__layer sv-strip__layer--${s.layer}${snapshot.layers[s.layer] ? ' is-on' : ''}`} title={`${s.label}: ${snapshot.layers[s.layer] ? 'visible' : 'oculta'}`}><span aria-hidden="true">{s.code}</span><span className="sv-sr">{s.label} {snapshot.layers[s.layer] ? 'visible' : 'oculta'}, </span></span>)}
          </span> : null}
          {busy ? <span className="sv-strip__item sv-strip__busy">Enviando…</span> : null}
        </div>

        <div className="sv-body">
          <div ref={logRef} className="sv-log" role="log" aria-live="polite" aria-relevant="additions" aria-label={`Conversación con ${ASSISTANT_NAME}`} tabIndex={0} onScroll={onLogScroll} onWheel={onLogUserIntent} onTouchStart={onLogUserIntent} onKeyDown={onLogUserIntent}>
            {messages.length === 0 ? welcome : null}
            {messages.map(m => m.role === 'user'
              ? <div key={m.id} className="sv-msg sv-msg--user"><p className="sv-tag"><span className="sv-sr">Tú: </span>{m.text}</p></div>
              : <article key={m.id} className="sv-msg sv-msg--assistant" aria-label={`${ASSISTANT_NAME} responde`}>
                <p className="sv-note__by" aria-hidden="true"><SurcoAvatar size={30} blink={false} />{ASSISTANT_NAME}</p>
                <div className="sv-note">
                  {m.blocks.map((b, i) => <BlockView key={i} block={b} env={env} />)}
                  {cites[m.id] ? <SurcoCitations ids={cites[m.id]} label={codeOf} onOpen={openParcel} /> : null}
                  {m.ai ? <p className="sv-source">Respuesta con IA de Bedrock{m.memory ? ' · Memoria de 7 días' : ''}</p> : null}
                  {m.prediction && surcoApi && !m.voice && m.weatherAt ? <p className="sv-source">Voz de Surco no disponible para este parte.</p> : null}
                  {m.weatherAt && <p className="sv-source">{m.weatherPlace ?? 'Chiclayo'} · {m.weatherAt.replace('T', ' ')} (Perú) · <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></p>}
                  {m.voice && surcoApi ? (() => {
                    const voice = m.voice;
                    const clip = playback.state?.id === m.id ? playback.state : null;
                    const label = clip?.phase === 'playing' ? 'Pausar' : clip?.phase === 'loading' ? 'Preparando audio…' : clip?.phase === 'ready' ? 'Reproducir' : 'Escuchar';
                    return <div className="sv-agent-voice">
                      <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-agent-voice__button"
                        disabled={!!live.phase || clip?.phase === 'loading' || microphone.phase !== 'idle'} onClick={() => void playback.toggle(m.id, voice)}>
                        <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" focusable="false"><path d="M3 8v4h3l4 3V5L6 8H3Zm10-.5a3.5 3.5 0 0 1 0 5m2-7a6 6 0 0 1 0 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        {label}
                      </button>
                      {clip?.note ? <p className="sv-agent-voice__note" role="status">{clip.note}</p> : null}
                    </div>;
                  })() : null}
                  {renderOption(m)}
                  {m.runId && runs[m.runId] ? <>
                    <PlanCard run={runs[m.runId]} />
                    {runs[m.runId].procedure.kind === 'schedule' && runs[m.runId].phase !== 'running'
                      ? <ConfirmCard run={runs[m.runId]} env={env} busy={busy} onConfirm={id => void confirmRun(m.runId!, id)} onSkip={id => skipRun(m.runId!, id)} onCancel={() => cancelRun(m.runId!)} />
                      : null}
                    <RunOutcome run={runs[m.runId]} env={env} onRetry={id => void confirmRun(m.runId!, id, true)} />
                  </> : null}
                  {m.prediction || m.localPlan ? null : surcoApi ? (!m.ai ? <p className="sv-source">Guía local · No se pudo consultar Bedrock.</p> : !m.voice ? <p className="sv-source">Voz de ElevenLabs no disponible.</p> : null) : <ListenButton id={m.id} text={speakableText(m.blocks)} state={listen.state} onPlay={(id, text) => void listen.play(id, text)} onStop={listen.stop} />}
                </div>
              </article>)}
            {thinking ? <div className="sv-thinking" aria-hidden="true">
              <SurcoAvatar mood="thinking" size={40} blink={false} />
              <span className="sv-thinking__text">{ASSISTANT_NAME} está leyendo el escenario</span>
              <span className="sv-thinking__dots"><i /><i /><i /></span>
            </div> : null}
          </div>
          {hasNew ? <button type="button" className="sv-newpill" onClick={() => scrollToLatest(true)} aria-label="Ir a lo nuevo de la conversación">Nuevo <span aria-hidden="true">↓</span></button> : null}
          {immersive && !compact ? contextPane : null}
        </div>
        <p className="sv-sr" role="status">{thinking ? `${ASSISTANT_NAME} está pensando…` : announce}</p>

        <div className="sv-composer">
          {messages.length > 0 && !docked && !compact ? <div className="sv-chips" role="group" aria-label="Sugerencias">
            {chips.map(c => <button key={c} type="button" className="sv-chip" onClick={() => void ask(c)} disabled={composing}>{c}</button>)}
          </div> : null}
          {surcoApi ? null : <VoiceStatus state={mic.state} onStop={mic.stop} onCancel={mic.cancel} onRetry={() => void mic.start()}
            onDismiss={() => { mic.reset(); inputRef.current?.focus(); }} />}
          {microphone.failure ? <SurcoNotice failure={microphone.failure} onRetry={microphone.failure.retry ? () => void microphone.retry() : undefined}
            onWrite={() => { microphone.clearNote(); inputRef.current?.focus(); }} onClose={microphone.clearNote} />
            : chatIssue ? <SurcoNotice failure={chatIssue.failure} onRetry={chatIssue.failure.retry ? () => void ask(chatIssue.question) : undefined}
              onClose={() => setChatIssue(null)} /> : null}
          <div className="sv-voice-options">
            {messages.length > 0 && (docked || compact) && <details className="sv-more" onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
            }} onKeyDown={e => {
              if (e.key === 'Escape' && e.currentTarget.open) {
                e.stopPropagation();
                e.currentTarget.open = false;
                e.currentTarget.querySelector('summary')?.focus();
              }
            }}>
              <summary aria-label="Sugerencias" title="Sugerencias">
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10h14M10 3v14"/></svg>
              </summary>
              <div className="sv-choices">
                {chips.map(c => <button key={c} type="button" disabled={composing} onClick={e => {
                  e.currentTarget.closest('details')!.open = false;
                  inputRef.current?.focus({ preventScroll: true });
                  void ask(c);
                }}>{c}</button>)}
              </div>
            </details>}

            <button type="button" className="sv-btn sv-btn--ghost sv-btn--small sv-talk" disabled={composing} onPointerEnter={loadVoicePanel} onFocus={loadVoicePanel} onClick={voiceDock.start}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 10h1M6 7v6M9 4.5v11M12 7v6M15 8.5v3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
              {surcoApi ? 'Voz por turnos' : `Hablar con ${ASSISTANT_NAME}`}
            </button>
            {surcoApi && <div className="sv-live">
              <button type="button" className="sv-btn sv-btn--small" title="Se envía al hacer una pausa"
                disabled={composing}
                onClick={() => { stopPlayback(); if (compact && sheetH.half < 410) resizeSheet('full'); void live.start(); }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4"/></svg> Conversar por voz
              </button>
            </div>}
          </div>
          {live.notice && <p className="sv-live-notice" role="status">{live.notice}</p>}
          <form className="sv-form" onSubmit={onSubmit}>
            {surcoApi ? null : <MicButton state={mic.state} onStart={() => { listen.stop(); void mic.start(); }} onStop={mic.stop} disabled={thinking} />}
            <label htmlFor={ids.input} className="sv-sr">Escribe a {ASSISTANT_NAME}</label>
            <input readOnly={!!live.phase} ref={inputRef} id={ids.input} className="sv-input" type="text" autoComplete="off" enterKeyHint="send" maxLength={surcoApi ? MAX_SURCO_MESSAGE : undefined}
              placeholder={compact ? 'Pregunta a Surco' : 'Ej. Programa la más urgente'} value={draft} onChange={e => setDraft(e.target.value)} aria-describedby={ids.hint} />
            {surcoApi ? <button type="button" className={`sv-mic sv-mic--agent${microphone.phase === 'recording' ? ' is-recording' : ''}`}
              aria-label={microphone.phase === 'recording' ? 'Detener grabación' : 'Grabar pregunta por voz'}
              title={microphone.phase === 'recording' ? 'Detener grabación' : 'Grabar pregunta por voz'}
              disabled={!!live.phase || thinking || microphone.phase === 'requesting' || microphone.phase === 'transcribing'}
              onClick={() => { stopPlayback(); void microphone.toggle(); }}>
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                {microphone.phase === 'recording' ? <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" />
                  : <path d="M10 2.8a2.2 2.2 0 0 0-2.2 2.2v4a2.2 2.2 0 0 0 4.4 0V5A2.2 2.2 0 0 0 10 2.8ZM5.5 8.8v.5a4.5 4.5 0 0 0 9 0v-.5M10 14v3.2m-2 0h4" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </button> : null}
            <button type="submit" className="sv-send" disabled={composing || !draft.trim()} aria-label={`Enviar a ${ASSISTANT_NAME}`}>
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="M4 10h11M11 5.5 15.5 10 11 14.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </form>
          <p id={ids.hint} className={compact ? "sv-sr" : "sv-hint"}>{surcoApi ? 'Texto o voz · memoria de texto por 7 días · Esc cierra' : 'Reglas locales, sin IA · Esc cierra'}{compact ? '' : ' · / abre'}</p>
          {surcoApi ? <p role="status" className={`sv-agent-note${microphone.note && !microphone.failure ? '' : ' sv-sr'}`}>{microphone.failure ? '' : microphone.note}</p> : null}
        </div>
          </div>
        </div>
      </div>
    </div> : null}
  </div>;

  return <>
    <span ref={anchorRef} className="sv-anchor" hidden />
    {mounted ? createPortal(floating, document.body) : null}
    {mounted ? barButton : null}
    {tourGuide}
    {mounted && slotEl ? createPortal(<span className="sv-root sv-slot">
      <button ref={headpillRef} type="button" className="sv-headpill" aria-expanded={open}
        onClick={e => openPanel(e.currentTarget)}>
        <SurcoAvatar mood="idle" size={34} blink={false} />
        <span className="sv-headpill__text">Pregúntale a {ASSISTANT_NAME}<span className="sv-sr">, abrir desde la cabecera</span></span>
        <kbd className="sv-kbd sv-headpill__kbd" aria-hidden="true">/</kbd>
      </button>
    </span>, slotEl) : null}
  </>;
}

// El vértice inferior derecho queda fijo al redimensionar desde la esquina superior izquierda.
function PanelResize({ panel, docked, width }: {
  panel: RefObject<HTMLDivElement | null>;
  docked: boolean;
  width: RefObject<number | null>;
}) {
  const start = useRef<{ x: number; y: number; box: DOMRect } | null>(null);
  const size = (box: DOMRect, dx: number, dy: number) => {
    if (docked) {
      width.current = Math.min(document.documentElement.clientWidth * .5, 680, Math.max(340, box.width - dx));
      document.documentElement.style.setProperty('--surco-width', width.current + 'px');
      return;
    }
    panel.current?.style.setProperty('--panel-width', Math.min(box.right - 8, Math.max(340, box.width - dx)) + 'px');
    panel.current?.style.setProperty('--panel-height', Math.min(box.bottom - 8, Math.max(440, box.height - dy)) + 'px');
  };
  return <button type="button" className="sv-resizer" aria-label="Cambiar tamaño del chat con las flechas"
    title={docked ? "Arrastra a los lados o usa las flechas para ajustar el ancho. Intro para restablecerlo." : "Arrastra o usa las flechas para ajustar el tamaño. Intro para restablecerlo."}
    onPointerDown={e => {
      if (e.button || !panel.current) return;
      start.current = { x: e.clientX, y: e.clientY, box: panel.current.getBoundingClientRect() };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      const drag = start.current;
      if (drag) size(drag.box, e.clientX - drag.x, e.clientY - drag.y);
    }}
    onLostPointerCapture={() => { start.current = null; }}
    onClick={e => {
      if (e.detail !== 0) return;
      if (docked) {
        width.current = null;
        document.documentElement.style.removeProperty('--surco-width');
        return;
      }
      panel.current?.style.removeProperty('--panel-width');
      panel.current?.style.removeProperty('--panel-height');
      panel.current?.style.removeProperty('translate');
    }}
    onKeyDown={e => {
      if (!panel.current || !e.key.startsWith('Arrow') || (docked && !['ArrowLeft', 'ArrowRight'].includes(e.key))) return;
      e.preventDefault();
      size(panel.current.getBoundingClientRect(), e.key === 'ArrowRight' ? 24 : e.key === 'ArrowLeft' ? -24 : 0,
        e.key === 'ArrowDown' ? 24 : e.key === 'ArrowUp' ? -24 : 0);
    }}>
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 9 9 2M2 14 14 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
  </button>;
}
