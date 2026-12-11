import { BRAND_PATHS } from './BrandMark';
import type { SignalKey } from './copy';

// Iconos propios de trazo fino (24×24, currentColor). Siempre decorativos: el texto acompaña.

const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

export function SignalIcon({ kind, className }: { kind: SignalKey; className?: string }) {
  if (kind === 'standingWater') return <svg {...base} className={className}>
    <path d="M12 3.2c1.7 2.1 2.6 3.6 2.6 4.9a2.6 2.6 0 0 1-5.2 0c0-1.3.9-2.8 2.6-4.9z" />
    <path d="M3 15.6c2.2-2.4 5.2-3 9-3s6.8.6 9 3c-2.2 2.5-5.2 3.4-9 3.4s-6.8-.9-9-3.4z" />
    <path d="M7.6 15.8h3.2M13.4 16.4h2.8" />
  </svg>;
  if (kind === 'recentHeavyRain') return <svg {...base} className={className}>
    <path d="M6.5 11.5a3.6 3.6 0 0 1 .4-7.1 4.8 4.8 0 0 1 9.1 1.1 3 3 0 0 1 1.3 5.8" />
    <path d="M8.6 13.6 7 18.4M12.6 13.6 10.6 20M16.6 13.6 15 18.4" />
  </svg>;
  return <svg {...base} className={className}>
    <path d="M2.5 9.5h6.2M2.5 14.5h6.2M15.3 9.5h6.2M15.3 14.5h6.2" />
    <path d="M10.3 6.5v11M13.7 6.5v11" strokeWidth={2.2} />
    <path d="M17.2 3.2l3.2 3.2M20.4 3.2l-3.2 3.2" />
  </svg>;
}

/** Sello circular pequeño con marca de verificación (estado «Programada»). */
export function SealIcon({ className }: { className?: string }) {
  return <svg {...base} className={className}>
    <path d="M12 2.8l1.6 1.3 2-.4.9 1.8 1.9.8-.2 2 1.3 1.6-1.3 1.6.2 2-1.9.8-.9 1.8-2-.4L12 17l-1.6-1.3-2 .4-.9-1.8-1.9-.8.2-2L4.5 10l1.3-1.6-.2-2 1.9-.8.9-1.8 2 .4z" />
    <path d="M9 10.1l2 2 4-4" />
    <path d="M8.6 17.4 7.4 21.2l2.4-.9 1.4 2M15.4 17.4l1.2 3.8-2.4-.9-1.4 2" />
  </svg>;
}

export function ArrowIcon({ className }: { className?: string }) {
  return <svg {...base} className={className}><path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5" /></svg>;
}

export function AlertIcon({ className }: { className?: string }) {
  return <svg {...base} className={className}><path d="M12 3.5 21.5 20h-19z" /><path d="M12 9.5v5M12 17.4v.1" /></svg>;
}

/** Pin de inspección: el #pin del símbolo de la marca, recortado. */
export function PinIcon({ className, filled = false }: { className?: string; filled?: boolean }) {
  return <svg viewBox="37.6 34.6 16.8 17.6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable={false} className={className}>
    <path d={BRAND_PATHS.pin} className="pc-pinicon__drop" fill={filled ? 'currentColor' : 'none'} strokeWidth={1.7} />
    <path d={BRAND_PATHS.pinPunto} className="pc-pinicon__dot" fill={filled ? 'var(--pc-sheet, #fbf8f0)' : 'none'} strokeWidth={1.4} />
  </svg>;
}
