import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Parcel, Priority } from '../../lib/types';
import type { SignalKey } from './copy';
import { plotCode, priorityLabel, priorityShort, signalDefs } from './copy';
import { BRAND_PATHS, PIN_TIP } from './BrandMark';
import './FieldWater.css';

// Plano cenital esquemático. Cada parcela es un cuadrilátero algo irregular con surcos,
// y las tres señales se dibujan a partir de los datos: manchas de agua, estrías de lluvia
// y desagüe al canal abierto u obstruido. Sin escala geográfica.

export interface FieldMapProps {
  parcels: Parcel[];
  selectedId: string;
  linkedId: string | null;
  scheduledIds: ReadonlySet<string>;
  freshId: string | null;
  layers: Record<SignalKey, boolean>;
  labelledBy: string;
  describedBy: string;
  onSelect(id: string): void;
  onLink(id: string | null): void;
}

type Point = [number, number];
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const PAD = 26;
const CANAL = 46;
const FALLBACK_WIDTH = 560;
// Media anchura del agua del canal; la orilla de tierra (trazo de 30) asoma 2 unidades por cada lado.
const CANAL_WATER = 13;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function random(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const poly = (pts: Point[]) => `M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join(' L')} Z`;
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function blob(cx: number, cy: number, rx: number, ry: number, rnd: () => number): string {
  const n = 7;
  const pts: Point[] = Array.from({ length: n }, (_, k) => {
    const angle = (k / n) * Math.PI * 2;
    const s = 0.74 + rnd() * 0.38;
    return [cx + Math.cos(angle) * rx * s, cy + Math.sin(angle) * ry * s];
  });
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d} Z`;
}

interface Cell { x: number; y: number; row: number; col: number }
interface Plot {
  parcel: Parcel; index: number; code: string; cell: Cell;
  d: string; outline: string; focus: string; angle: number; centre: Point; furrows: string;
  water: { wet: string; pools: string[]; glints: string[] } | null;
  outlet: { from: Point; to: Point; mid: Point; toCanal: boolean };
  bbox: { x: number; y: number; w: number; h: number };
}

function columnsFor(count: number, width: number): number {
  const wanted = count <= 4 ? 2 : count <= 6 ? 3 : 4;
  return Math.max(Math.min(count, 2), Math.min(wanted, Math.floor((width - PAD * 2) / 150)));
}

function useLayout(parcels: Parcel[], width: number) {
  return useMemo(() => {
    const count = parcels.length;
    const cols = Math.max(1, columnsFor(count, width));
    const rows = Math.max(1, Math.ceil(count / cols));
    const cw = (width - PAD * 2) / cols;
    const ch = Math.round(Math.min(280, Math.max(138, cw * (cols <= 2 ? 0.86 : 0.8))));
    const gap = Math.max(9, Math.min(15, cw * 0.06));
    const canalAfter = rows === 1 ? 1 : Math.ceil(rows / 2);
    const height = PAD * 2 + rows * ch + CANAL;
    const canalY = PAD + canalAfter * ch + CANAL / 2;
    const cell = (i: number): Cell => {
      const col = i % cols, row = Math.floor(i / cols);
      return { x: PAD + col * cw, y: PAD + row * ch + (row >= canalAfter ? CANAL : 0), row, col };
    };
    const jitter = Math.min(7, cw * 0.035);
    const plots: Plot[] = parcels.map((parcel, index) => {
      const rnd = random(hash(parcel.id));
      const c = cell(index);
      const j = () => (rnd() - 0.5) * 2 * jitter;
      const pts: Point[] = [
        [c.x + gap + j(), c.y + gap + j()], [c.x + cw - gap + j(), c.y + gap + j()],
        [c.x + cw - gap + j(), c.y + ch - gap + j()], [c.x + gap + j(), c.y + ch - gap + j()],
      ];
      const centre: Point = [pts.reduce((s, p) => s + p[0], 0) / 4, pts.reduce((s, p) => s + p[1], 0) / 4];
      const grow = (by: number) => poly(pts.map(([x, y]) => {
        const dx = x - centre[0], dy = y - centre[1], len = Math.hypot(dx, dy) || 1;
        return [x + (dx / len) * by, y + (dy / len) * by] as Point;
      }));
      const outline = grow(6);
      const focus = grow(11);
      const angles = [-8, 6, 82, 96, -14, 12, 88, 2];
      const angle = angles[hash(parcel.id + 'a') % angles.length];
      // Surcos curvos suaves (mismo idioma que la marca): curvas que cubren la parcela rotada.
      const reach = Math.hypot(cw, ch) / 2 + 12;
      const bow = (rnd() - 0.5) * 22 + (rnd() > 0.5 ? 9 : -9);
      let furrows = '';
      for (let off = -reach; off <= reach; off += 11) {
        const fy = centre[1] + off;
        furrows += `M${r1(centre[0] - reach)} ${r1(fy)} Q${r1(centre[0])} ${r1(fy + bow)} ${r1(centre[0] + reach)} ${r1(fy)} `;
      }
      let water: Plot['water'] = null;
      if (parcel.observations.standingWater) {
        const wx = centre[0] + (rnd() - 0.3) * cw * 0.16;
        const wy = centre[1] + ch * 0.1;
        const pools = [blob(wx, wy, cw * 0.2, ch * 0.15, rnd), blob(wx - cw * 0.2, wy - ch * 0.03 + rnd() * 6, cw * 0.075, ch * 0.065, rnd)];
        const wet = blob(wx - cw * 0.04, wy, cw * 0.34, ch * 0.27, rnd);
        const glints = [
          `M${r1(wx - cw * 0.1)} ${r1(wy - ch * 0.06)} q${r1(cw * 0.05)} ${r1(-ch * 0.035)} ${r1(cw * 0.12)} ${r1(-ch * 0.02)}`,
          `M${r1(wx + cw * 0.02)} ${r1(wy + ch * 0.05)} q${r1(cw * 0.03)} ${r1(-ch * 0.015)} ${r1(cw * 0.07)} 0`,
        ];
        water = { wet, pools, glints };
      }
      const toCanal = c.row === canalAfter - 1 || c.row === canalAfter;
      const below = c.row >= canalAfter;
      const from = below ? lerp(pts[0], pts[1], 0.3) : lerp(pts[3], pts[2], 0.3);
      const to: Point = toCanal ? [from[0], canalY + (below ? 1 : -1) * CANAL * 0.2] : [from[0], from[1] + (below ? -1 : 1) * gap];
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return {
        parcel, index, code: plotCode(parcel, index), cell: c, d: poly(pts), outline, focus, angle, centre, furrows: furrows.trim(), water,
        outlet: { from, to, mid: lerp(from, to, 0.5), toCanal },
        bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
      };
    });
    // Huecos de la cuadrícula: el primero es un reservorio conectado al canal; el resto, terreno sin cultivo rotulado.
    const fallow = Array.from({ length: cols * rows - count }, (_, k) => {
      const c = cell(count + k);
      const rnd = random(hash(`hueco-${k}`));
      const d = poly([[c.x + gap + 3, c.y + gap - 2], [c.x + cw - gap - 2, c.y + gap + 4], [c.x + cw - gap + 1, c.y + ch - gap - 3], [c.x + gap - 2, c.y + ch - gap + 1]]);
      const cx = c.x + cw * 0.5, cy = c.y + ch * 0.5;
      const below = c.row >= canalAfter;
      const pondR = { rx: Math.min(cw * 0.3, 120), ry: Math.min(ch * 0.26, 70) };
      const edgeY = below ? cy - pondR.ry * 0.85 : cy + pondR.ry * 0.85;
      return {
        kind: k === 0 ? 'reservoir' as const : 'fallow' as const, d, cx, cy,
        bank: blob(cx, cy, pondR.rx + 9, pondR.ry + 8, rnd), pond: blob(cx, cy, pondR.rx, pondR.ry, rnd),
        ripples: [0.55, 0.3].map(f => `M${r1(cx - pondR.rx * f)} ${r1(cy + pondR.ry * (0.5 - f))} q${r1(pondR.rx * f * 0.5)} -5 ${r1(pondR.rx * f)} 0 t${r1(pondR.rx * f)} 0`),
        channel: { x: cx + pondR.rx * 0.2, from: edgeY, to: canalY + (below ? 1 : -1) * CANAL * 0.2 },
        label: { x: cx, y: below ? cy + pondR.ry + 24 : cy - pondR.ry - 14 },
        toCanal: c.row === canalAfter - 1 || c.row === canalAfter,
      };
    });
    let canal = `M0 ${canalY}`;
    const step = 110;
    const waves: Array<{ x: number; cy: number }> = [];
    for (let x = 0, k = 0; x < width; x += step, k += 1) {
      canal += ` Q${x + step / 2} ${canalY + (k % 2 ? 4 : -4)} ${x + step} ${canalY}`;
      waves.push({ x, cy: canalY + (k % 2 ? 4 : -4) });
    }
    // Cauce como superficie cerrada: la misma curva desplazada ±h, ida por arriba y vuelta por abajo.
    // Sirve de clipPath para la textura del agua, que sigue la ondulación del canal.
    const band = (h: number) => {
      let d = `M0 ${r1(canalY - h)}`;
      for (const w of waves) d += ` Q${r1(w.x + step / 2)} ${r1(w.cy - h)} ${r1(w.x + step)} ${r1(canalY - h)}`;
      const end = waves.length ? waves[waves.length - 1].x + step : 0;
      d += ` L${r1(end)} ${r1(canalY + h)}`;
      for (const w of [...waves].reverse()) d += ` Q${r1(w.x + step / 2)} ${r1(w.cy + h)} ${r1(w.x)} ${r1(canalY + h)}`;
      return `${d} Z`;
    };
    const canalBed = { water: band(CANAL_WATER), end: waves.length ? waves[waves.length - 1].x + step : width };
    const contours = [0.18, 0.42, 0.66, 0.9].map((f, k) => {
      const y = height * f;
      let d = `M-10 ${r1(y)}`;
      for (let x = 0; x < width + 120; x += 120) d += ` q60 ${k % 2 ? 14 : -12} 120 ${k % 2 ? 4 : -6}`;
      return d;
    });
    return { cols, rows, cw, ch, gap, width, height, canalY, canal, canalBed, plots, fallow, contours };
  }, [parcels, width]);
}

const hatchFor: Record<Priority, string | null> = { ALTA: 'alta', MEDIA: 'media', BAJA: null };

// Texturas cenitales (public/field). Se eligen por cultivo; un cultivo desconocido conserva el patrón vectorial.
const FIELD = '/field/';
const cropKey = (crop: string) => crop.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const cropTexture: Record<string, string> = { maiz: 'parcela-maiz', hortalizas: 'parcela-hortalizas', camote: 'parcela-camote' };
export function textureFor(parcel: Parcel, waterLayer: boolean): string | null {
  const base = cropTexture[cropKey(parcel.crop)];
  if (!base) return null;
  return base === 'parcela-maiz' && parcel.observations.standingWater && waterLayer ? 'parcela-maiz-anegada' : base;
}

// Texturas de agua vista desde arriba. Cada archivo existe en un solo tamaño, así que no hay variante móvil:
// la superficie (512, enlosable) cubre canal y reservorio, la orilla (256, enlosable en horizontal) hace el
// borde húmedo del canal y el charco (256, enlosable) rellena el agua acumulada en las parcelas.
export const WATER_TEXTURES = {
  surface: `${FIELD}agua-superficie-512.webp`,
  shore: `${FIELD}agua-orilla-256.webp`,
  pool: `${FIELD}agua-charco-256.webp`,
} as const;
// Tamaño del azulejo en unidades del plano. La corriente se desplaza exactamente un azulejo por ciclo
// (ver FieldWater.css), así el bucle no tiene salto.
const SURFACE_TILE = 128;
const POOL_TILE = 96;
const SHORE_TILE = { w: 40, h: 9 };

// React aún no declara decoding para SVGImageElement.
const asyncDecode = { decoding: 'async' } as const;

function FieldMap({ parcels, selectedId, linkedId, scheduledIds, freshId, layers, labelledBy, describedBy, onSelect, onLink }: FieldMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const plotRefs = useRef(new Map<string, SVGGElement>());
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const [focusId, setFocusId] = useState(selectedId);
  const [live, setLive] = useState(true);
  // Carga perezosa: las fotos solo se piden cuando el plano entra en vista (nunca compiten con el hero).
  const [seen, setSeen] = useState(false);
  const uid = 'pcmap';
  const layout = useLayout(parcels, width);

  useEffect(() => { setFocusId(selectedId); }, [selectedId]);

  useIsoLayoutEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const measure = () => { const w = Math.round(element.clientWidth); if (w > 200) setWidth(w); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 200) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Las animaciones ambientales (lluvia, corriente) solo corren con el plano en pantalla.
  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    // En móvil la caja se prepara durante la inactividad. Al intersectar solicita las fotos
    // con el ancho definitivo. El CSS pausa el agua mientras la pestaña siga oculta.
    let visible = false;
    const sync = () => setLive(visible && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
      if (!entry.isIntersecting) return;
      const w = Math.round(entry.boundingClientRect.width);
      if (w > 200) setWidth(w);
      setSeen(true);
    });
    observer.observe(element);
    document.addEventListener('visibilitychange', sync);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, []);

  // Cuando solo asoma el borde del plano, el canal y las señales aún quedan fuera.
  // Observamos sus grupos estables para evitar repintar los trazos que nadie puede ver.
  useEffect(() => {
    const field = wrapRef.current;
    if (!field || !live || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.toggleAttribute('data-outside-map-view', !entry.isIntersecting);
    }, { rootMargin: '24px' });
    const groups = field.querySelectorAll('.pc-canal, .pc-reservoir, .pc-sig-rain, .pc-sig-water, .pc-outlet');
    groups.forEach(group => observer.observe(group));
    return () => {
      observer.disconnect();
      groups.forEach(group => group.removeAttribute('data-outside-map-view'));
    };
  }, [live, layout]);

  function move(event: KeyboardEvent<SVGGElement>, index: number) {
    const last = parcels.length - 1;
    const keys: Record<string, number> = {
      ArrowRight: index + 1, ArrowLeft: index - 1, ArrowDown: index + layout.cols, ArrowUp: index - layout.cols, Home: 0, End: last,
    };
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(parcels[index].id); return; }
    if (!(event.key in keys)) return;
    event.preventDefault();
    const next = keys[event.key];
    if (next < 0 || next > last || next === index) return;
    const id = parcels[next].id;
    setFocusId(id);
    plotRefs.current.get(id)?.focus();
  }

  const { width: W, height: H } = layout;
  const tabbable = parcels.some(p => p.id === focusId) ? focusId : parcels[0]?.id;

  // 256 px en anchos de móvil, 512 px en escritorio.
  const res = width < 560 ? 256 : 512;
  const tex = (name: string) => `${FIELD}${name}-${res}.webp`;
  const canalTile = { h: 30, w: 90 };
  const off = signalDefs.filter(sig => !layers[sig.key]).map(sig => ` is-off-${sig.key}`).join('');
  return <div className={`pc-field${off}`} ref={wrapRef} data-live={live ? 'true' : 'false'}>
    <svg className="pc-field__svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-labelledby={labelledBy} aria-describedby={describedBy}>
      <defs>
        <pattern id={`${uid}-rain`} width="26" height="34" patternUnits="userSpaceOnUse">
          <path d="M8 3 6 10M21 19l-2 7" className="pc-rain-streak" />
          <circle cx="15" cy="12" r="1.3" className="pc-rain-drop" />
        </pattern>
        <pattern id={`${uid}-hatch-alta`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0v7" className="pc-hatch pc-hatch--alta" />
        </pattern>
        <pattern id={`${uid}-hatch-media`} width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <path d="M0 0v12" className="pc-hatch pc-hatch--media" />
        </pattern>
        <pattern id={`${uid}-fallow`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <path d="M0 4.5h9" className="pc-fallow-line" />
        </pattern>
        <pattern id={`${uid}-ticks`} width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M12 10v4M10 12h4" className="pc-ground-tick" />
        </pattern>
        <filter id={`${uid}-lift`} x="-20%" y="-20%" width="140%" height="150%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        {layout.plots.map(plot => <g key={plot.parcel.id}>
          <clipPath id={`${uid}-clip-${plot.index}`}><path d={plot.d} /></clipPath>
        </g>)}
        {seen ? <pattern id={`${uid}-canal`} width={canalTile.w} height={canalTile.h} patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${r1(layout.canalY - canalTile.h / 2)})`}>
          <image {...asyncDecode} href={`${FIELD}canal-riego-${res === 256 ? 512 : 1024}.webp`} width={canalTile.w} height={canalTile.h} preserveAspectRatio="none" />
        </pattern> : null}
        {seen ? layout.fallow.map((f, k) => <clipPath key={k} id={`${uid}-hole-${k}`}><path d={f.kind === 'reservoir' ? f.pond : f.d} /></clipPath>) : null}
        {/* Agua: solo se piden las texturas cuando el plano entra en vista. */}
        {seen ? <g data-water-defs="">
          <pattern id={`${uid}-w-surface`} width={SURFACE_TILE} height={SURFACE_TILE} patternUnits="userSpaceOnUse">
            <image {...asyncDecode} href={WATER_TEXTURES.surface} width={SURFACE_TILE} height={SURFACE_TILE} preserveAspectRatio="none" />
          </pattern>
          <pattern id={`${uid}-w-pool`} width={POOL_TILE} height={POOL_TILE} patternUnits="userSpaceOnUse">
            <image {...asyncDecode} href={WATER_TEXTURES.pool} width={POOL_TILE} height={POOL_TILE} preserveAspectRatio="none" />
          </pattern>
          {/* Orilla del canal: tierra arriba y agua abajo en el archivo; la orilla inferior es la misma tira volteada. */}
          <pattern id={`${uid}-w-shore-top`} width={SHORE_TILE.w} height={SHORE_TILE.h} patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${r1(layout.canalY - CANAL_WATER)})`}>
            <image {...asyncDecode} href={WATER_TEXTURES.shore} width={SHORE_TILE.w} height={SHORE_TILE.h} preserveAspectRatio="none" />
          </pattern>
          <pattern id={`${uid}-w-shore-low`} width={SHORE_TILE.w} height={SHORE_TILE.h} patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${r1(layout.canalY + CANAL_WATER)}) scale(1 -1)`}>
            <image {...asyncDecode} href={WATER_TEXTURES.shore} width={SHORE_TILE.w} height={SHORE_TILE.h} preserveAspectRatio="none" />
          </pattern>
          {/* Profundidad: más oscuro en el eje del cauce y en el centro de los charcos y del reservorio. */}
          <linearGradient id={`${uid}-w-depth-lin`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="pc-water__stop pc-water__stop--edge" />
            <stop offset=".5" className="pc-water__stop pc-water__stop--deep" />
            <stop offset="1" className="pc-water__stop pc-water__stop--edge" />
          </linearGradient>
          <radialGradient id={`${uid}-w-depth-rad`} cx=".5" cy=".55" r=".55">
            <stop offset="0" className="pc-water__stop pc-water__stop--deep" />
            <stop offset=".75" className="pc-water__stop pc-water__stop--mid" />
            <stop offset="1" className="pc-water__stop pc-water__stop--edge" />
          </radialGradient>
          <filter id={`${uid}-w-soft`} x="-10%" y="-30%" width="120%" height="160%">
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
          <clipPath id={`${uid}-w-canal`}><path d={layout.canalBed.water} /></clipPath>
          {layout.plots.filter(plot => plot.water).map(plot => <clipPath key={plot.parcel.id} id={`${uid}-w-pool-${plot.index}`}>
            <path d={plot.water!.pools.join(' ')} />
          </clipPath>)}
        </g> : null}
      </defs>

      <rect className="pc-ground" x="0" y="0" width={W} height={H} />
      <rect x="0" y="0" width={W} height={H} fill={`url(#${uid}-ticks)`} />
      <path d={layout.contours.join(' ')} className="pc-contour" />

      <g className="pc-frame" aria-hidden="true">
        <rect x="7" y="7" width={W - 14} height={H - 14} className="pc-frame__line" />
        {Array.from({ length: layout.cols }, (_, c) => <text key={`c${c}`} className="pc-frame__ref" x={PAD + layout.cw * (c + 0.5)} y="19">{String.fromCharCode(65 + c)}</text>)}
        {Array.from({ length: layout.rows }, (_, r) => {
          const y = PAD + layout.ch * (r + 0.5) + (r >= (layout.rows === 1 ? 1 : Math.ceil(layout.rows / 2)) ? CANAL : 0);
          return <text key={`r${r}`} className="pc-frame__ref" x="16" y={y + 4}>{r + 1}</text>;
        })}
        <g transform={`translate(${W - 22} 24)`} className="pc-north">
          <path d="M0 -10 5 5 0 2 -5 5Z" />
          <text y="17">N</text>
        </g>
      </g>

      <g className="pc-canal" aria-hidden="true">
        <path d={layout.canal} className="pc-canal__bank" />
        {seen ? <>
          <path d={layout.canal} className="pc-canal__photo" stroke={`url(#${uid}-canal)`} />
          {/* Filete de orilla húmeda: barro oscuro desenfocado justo fuera del agua. */}
          <path d={layout.canal} className="pc-water__shore pc-water__shore--canal" filter={`url(#${uid}-w-soft)`} />
          <g className="pc-water pc-water--canal" clipPath={`url(#${uid}-w-canal)`} data-water="canal">
            <rect x="0" y={r1(layout.canalY - CANAL_WATER - 6)} width={r1(layout.canalBed.end)} height={CANAL_WATER * 2 + 12} className="pc-water__base" />
            {/* Corriente: el <g> se traslada un azulejo por ciclo dentro del recorte del cauce. */}
            <g className="pc-water__drift pc-water__drift--canal">
              <rect x={-SURFACE_TILE} y={r1(layout.canalY - CANAL_WATER - 6)} width={r1(layout.canalBed.end + SURFACE_TILE * 2)} height={CANAL_WATER * 2 + 12} fill={`url(#${uid}-w-surface)`} className="pc-water__tex" />
            </g>
            <rect x="0" y={r1(layout.canalY - CANAL_WATER)} width={r1(layout.canalBed.end)} height={CANAL_WATER * 2} fill={`url(#${uid}-w-depth-lin)`} className="pc-water__depth" />
            <rect x="0" y={r1(layout.canalY - CANAL_WATER - 1)} width={r1(layout.canalBed.end)} height={SHORE_TILE.h + 1} fill={`url(#${uid}-w-shore-top)`} className="pc-water__edge" />
            <rect x="0" y={r1(layout.canalY + CANAL_WATER - SHORE_TILE.h)} width={r1(layout.canalBed.end)} height={SHORE_TILE.h + 1} fill={`url(#${uid}-w-shore-low)`} className="pc-water__edge" />
          </g>
          {/* Brillo especular: un trazo fino y discontinuo, algo por encima del eje, que avanza con la corriente. */}
          <path d={layout.canal} transform="translate(0 -3.5)" className="pc-water__glint pc-water__glint--canal" />
          <path d={layout.canal} transform="translate(0 4)" className="pc-water__glint pc-water__glint--canal pc-water__glint--late" />
        </> : <>
          <path d={layout.canal} className="pc-canal__water" />
          <path d={layout.canal} className="pc-canal__flow" />
        </>}
        <text x={W - PAD - 6} y={layout.canalY + 4} className="pc-canal__label">Canal de riego</text>
      </g>

      {layout.fallow.map((f, k) => f.kind === 'reservoir'
        ? <g key={`f${k}`} className="pc-reservoir" aria-hidden="true">
          {f.toCanal ? <path d={`M${r1(f.channel.x)} ${r1(f.channel.from)} L${r1(f.channel.x)} ${r1(f.channel.to)}`} className="pc-reservoir__channel" /> : null}
          <path d={f.bank} className="pc-reservoir__bank" />
          {seen ? <>
            <path d={f.pond} className="pc-water__shore pc-water__shore--pond" filter={`url(#${uid}-w-soft)`} />
            <g className="pc-water pc-water--pond" clipPath={`url(#${uid}-hole-${k})`} data-water="reservoir">
              <path d={f.pond} className="pc-water__base" />
              {/* Deriva lenta en diagonal: el viento mueve la lámina del reservorio. */}
              <g className="pc-water__drift pc-water__drift--pond">
                <rect x={r1(f.cx - 300)} y={r1(f.cy - 220)} width="600" height="440" fill={`url(#${uid}-w-surface)`} className="pc-water__tex" />
              </g>
              <path d={f.pond} fill={`url(#${uid}-w-depth-rad)`} className="pc-water__depth" />
              <path d={f.pond} className="pc-water__inner" filter={`url(#${uid}-w-soft)`} />
            </g>
          </> : <path d={f.pond} className="pc-reservoir__water" />}
          <path d={f.pond} className="pc-reservoir__rim" />
          {f.ripples.map((d, i) => <path key={i} d={d} className={`pc-reservoir__ripple${seen ? ' pc-water__glint' : ''}`} style={seen ? { animationDelay: `${i * 2.1}s` } : undefined} />)}
          <text x={f.cx} y={f.label.y} className="pc-terrain-label">Reservorio</text>
        </g>
        : <g key={`f${k}`} className="pc-fallow" aria-hidden="true">
          <path d={f.d} className="pc-fallow__soil" />
          {seen ? <image {...asyncDecode} href={tex('terreno-camino')} x={r1(f.cx - layout.cw / 2)} y={r1(f.cy - layout.ch / 2)} width={r1(layout.cw)} height={r1(layout.ch)} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${uid}-hole-${k})`} className="pc-photo" />
            : <path d={f.d} fill={`url(#${uid}-fallow)`} />}
          <path d={f.d} className="pc-fallow__edge" />
          <text x={f.cx} y={f.cy + 4} className="pc-terrain-label">{seen ? 'Camino' : 'Sin cultivo'}</text>
        </g>)}

      {layout.plots.map(plot => {
        const { parcel } = plot;
        const p = parcel.priority.toLowerCase();
        const selected = parcel.id === selectedId;
        const scheduled = scheduledIds.has(parcel.id);
        const signals = signalDefs.filter(s => parcel.observations[s.key]).map(s => s.label.toLowerCase());
        const name = `${parcel.name}. ${parcel.crop}. ${priorityLabel[parcel.priority]}. ${signals.length ? `Señales: ${signals.join(', ')}` : 'Sin señales de riesgo'}${scheduled ? '. Inspección programada' : ''}`;
        const hatch = hatchFor[parcel.priority];
        const texture = textureFor(parcel, layers.standingWater);
        const photo = seen ? texture : null;
        const side = Math.hypot(plot.bbox.w, plot.bbox.h) + 6;
        const { x, y } = plot.cell;
        const { cw, ch, gap } = layout;
        const roomy = cw >= 190;
        const limited = parcel.observations.drainageLimited;
        const pin = { x: x + cw - gap - (roomy ? 30 : 22), y: y + ch - gap - 14, s: roomy ? 2.5 : 2 };
        const angle = Math.atan2(plot.outlet.to[1] - plot.outlet.from[1], plot.outlet.to[0] - plot.outlet.from[0]) * 180 / Math.PI;
        return <g key={parcel.id} data-plot-id={parcel.id}
          className={`pc-plot pc-plot--${p}${photo ? ' has-photo' : ''}${selected ? ' is-selected' : ''}${linkedId === parcel.id ? ' is-linked' : ''}${scheduled ? ' is-scheduled' : ''}${freshId === parcel.id ? ' is-fresh' : ''}`}>
          <g className="pc-plot__visual" aria-hidden="true">
            <g className={`pc-outlet${limited ? ' pc-outlet--blocked' : ' pc-outlet--open'}`}>
              <path d={`M${r1(plot.outlet.from[0])} ${r1(plot.outlet.from[1])} L${r1(plot.outlet.to[0])} ${r1(plot.outlet.to[1])}`} className="pc-outlet__bed" />
              {limited
                ? <g transform={`translate(${r1(plot.outlet.mid[0])} ${r1(plot.outlet.mid[1])}) rotate(${r1(angle + 90)})`} className="pc-outlet__dam">
                  <rect x="-12" y="-3.6" width="24" height="7.2" rx="1.6" />
                  <path d="M-4.5 -10.5 4.5 -1.5M4.5 -10.5 -4.5 -1.5" transform="translate(0 -3)" className="pc-outlet__x" />
                </g>
                : <path d={`M${r1(plot.outlet.from[0])} ${r1(plot.outlet.from[1])} L${r1(plot.outlet.to[0])} ${r1(plot.outlet.to[1])}`} className="pc-outlet__flow" />}
            </g>
            <path d={plot.d} className="pc-plot__shadow" filter={`url(#${uid}-lift)`} />
            <g className="pc-plot__body">
              <path d={plot.d} className="pc-plot__soil" />
              <g clipPath={`url(#${uid}-clip-${plot.index})`}>
                <g transform={`rotate(${plot.angle} ${r1(plot.centre[0])} ${r1(plot.centre[1])})`}>
                  {photo ? <image {...asyncDecode} href={tex(photo)} x={r1(plot.centre[0] - side / 2)} y={r1(plot.centre[1] - side / 2)} width={r1(side)} height={r1(side)} preserveAspectRatio="xMidYMid slice" className="pc-photo" />
                    : <><path d={plot.furrows} className="pc-plot__furrows" /><path d={plot.furrows} className="pc-plot__sprouts" /></>}
                </g>
                {photo ? <path d={plot.d} className="pc-plot__veil" /> : null}
                {plot.water ? <g className="pc-sig-water">
                  <path d={plot.water.wet} className="pc-sig-water__wet" />
                  {seen ? <>
                    {plot.water.pools.map((d, k) => <path key={`s${k}`} d={d} className="pc-water__shore pc-water__shore--pool" filter={`url(#${uid}-w-soft)`} />)}
                    {/* Charco: textura propia recortada con la forma del charco, oscurecida hacia el centro. */}
                    <g className="pc-water pc-water--pool" clipPath={`url(#${uid}-w-pool-${plot.index})`} data-water="pool">
                      <rect x={r1(plot.bbox.x)} y={r1(plot.bbox.y)} width={r1(plot.bbox.w)} height={r1(plot.bbox.h)} className="pc-water__base" />
                      <rect x={r1(plot.bbox.x)} y={r1(plot.bbox.y)} width={r1(plot.bbox.w)} height={r1(plot.bbox.h)} fill={`url(#${uid}-w-pool)`} className="pc-water__tex" />
                      {plot.water.pools.map((d, k) => <path key={`d${k}`} d={d} fill={`url(#${uid}-w-depth-rad)`} className="pc-water__depth" />)}
                      {plot.water.pools.map((d, k) => <path key={`i${k}`} d={d} className="pc-water__inner" filter={`url(#${uid}-w-soft)`} />)}
                    </g>
                  </> : plot.water.pools.map((d, k) => <path key={k} d={d} className="pc-sig-water__pool" />)}
                  <path d={plot.water.glints.join(' ')} className="pc-sig-water__glint" />
                </g> : null}
                {parcel.observations.recentHeavyRain ? <g className="pc-sig-rain">
                  <rect x={plot.bbox.x - 18} y={plot.bbox.y - 34} width={plot.bbox.w + 36} height={plot.bbox.h + 68} fill={`url(#${uid}-rain)`} />
                </g> : null}
                {hatch ? <path d={plot.d} stroke={`url(#${uid}-hatch-${hatch})`} className="pc-plot__hatch" /> : null}
              </g>
              <path d={plot.d} className="pc-plot__edge-halo" />
              <path d={plot.d} className="pc-plot__edge" />
              <path d={plot.outline} className="pc-plot__trace" pathLength={1} />
            </g>
          </g>
          {/* Zona interactiva: solo la forma de la parcela (su caja no cambia con la lluvia animada ni con la foto rotada). */}
          <g className="pc-plot__hit"
            ref={node => { if (node) plotRefs.current.set(parcel.id, node); else plotRefs.current.delete(parcel.id); }}
            role="button" tabIndex={parcel.id === tabbable ? 0 : -1} aria-pressed={selected} aria-label={name}
            onClick={() => { setFocusId(parcel.id); onSelect(parcel.id); }}
            onKeyDown={event => move(event, plot.index)}
            onFocus={() => { setFocusId(parcel.id); onLink(parcel.id); }} onBlur={() => onLink(null)}
            onPointerEnter={() => onLink(parcel.id)} onPointerLeave={() => onLink(null)}>
            <path d={plot.focus} className="pc-plot__focus-halo" />
            <path d={plot.focus} className="pc-plot__focus" />
            <path d={plot.d} className="pc-plot__hitarea" />
          </g>
          {/* Rótulos fuera del botón: el nombre accesible viene de aria-label y el texto visible es decorativo. */}
          <g className="pc-plot__labels" aria-hidden="true">
            <g className="pc-plot__tag" transform={`translate(${r1(x + gap + 9)} ${r1(y + gap + 10)})`}>
              <rect width="60" height="44" rx="3" className="pc-plot__chip" />
              <text x="8" y="20" className="pc-plot__code">{plot.code}</text>
              <text x="8" y="36" className="pc-plot__prio">{priorityShort[parcel.priority].toUpperCase()}</text>
            </g>
            {roomy ? <text x={r1(x + gap + 12)} y={r1(y + ch - gap - 14)} className="pc-plot__crop">{parcel.crop}</text> : null}
            {scheduled && roomy ? <text x={r1(pin.x + 12)} y={r1(pin.y - 16.5 * pin.s)} className="pc-plot__done">PROGRAMADA</text> : null}
            {selected || scheduled ? <g transform={`translate(${r1(pin.x - PIN_TIP.x * pin.s)} ${r1(pin.y - PIN_TIP.y * pin.s)}) scale(${pin.s})`}>
              <g className={`pc-pin${scheduled ? ' is-filled' : ''}`} data-stamp-target={scheduled ? '' : undefined}>
                <ellipse cx={PIN_TIP.x} cy={PIN_TIP.y + 0.4} rx="3.2" ry="0.9" className="pc-pin__shadow" />
                <path d={BRAND_PATHS.pin} className="pc-pin__fill" />
                <path d={BRAND_PATHS.pin} className="pc-pin__drop" vectorEffect="non-scaling-stroke" />
                <path d={BRAND_PATHS.pinPunto} className="pc-pin__dot" vectorEffect="non-scaling-stroke" />
              </g>
            </g> : null}
          </g>
        </g>;
      })}
    </svg>
  </div>;
}

export default memo(FieldMap);
