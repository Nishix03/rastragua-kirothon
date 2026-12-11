// Símbolo de Rastragua (marca C): parcela en perspectiva con tres surcos curvos y un pin de inspección.
// Paths copiados de brand/svg/rastragua-simbolo.svg (viewBox 0 0 64 64, trazo currentColor 2.6, extremos redondeados).

export const BRAND_MARK_READY = true;

export const BRAND_PATHS = {
  parcela: 'M 17 13 H 47 L 59 51 H 5 Z',
  surcos: [
    'M 14.16 22 C 23 19.8 29 24.8 37 23.2 C 42 22.2 45 21.7 49.84 22',
    'M 11.32 31 C 21.7 28.7 28.9 33.4 37.6 32 C 44.1 30.8 47.4 29.5 52.68 31',
    'M 7.21 44 C 19.7 39.8 27.4 46.8 35.5 44.1 Q 36.15 43.89 36.8 43.64',
  ],
  pin: 'M 46 50.2 C 44.6 48.4 40.2 45 40.2 41.7 A 5.8 5.8 0 0 1 51.8 41.7 C 51.8 45 47.4 48.4 46 50.2 Z',
  pinPunto: 'M 48.1 41.7 A 2.1 2.1 0 1 1 43.9 41.7 A 2.1 2.1 0 1 1 48.1 41.7 Z',
} as const;
/** Punta del pin en el lienzo de 64 (para colocarlo sobre una parcela). */
export const PIN_TIP = { x: 46, y: 50.2 } as const;

/** Trazados del símbolo en el lienzo de 64×64, para incrustar dentro de otro SVG. */
export function BrandSymbol({ pinClassName }: { pinClassName?: string }) {
  return <g fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
    <path d={BRAND_PATHS.parcela} pathLength={1} />
    {BRAND_PATHS.surcos.map(d => <path key={d} d={d} pathLength={1} />)}
    <path d={BRAND_PATHS.pin} pathLength={1} className={pinClassName} />
    <path d={BRAND_PATHS.pinPunto} pathLength={1} />
  </g>;
}

export function BrandMark({ className }: { className?: string }) {
  if (!BRAND_MARK_READY) return null;
  return <span className={className} aria-hidden="true">
    <svg viewBox="0 0 64 64" focusable="false"><BrandSymbol /></svg>
  </span>;
}
