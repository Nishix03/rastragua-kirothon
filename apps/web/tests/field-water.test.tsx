import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import FieldMap, { WATER_TEXTURES } from '../src/features/parcels/FieldMap';
import type { SignalKey } from '../src/features/parcels/copy';
import type { Parcel } from '../src/lib/types';

const parcels = scenario.parcels as Parcel[];
const allOn: Record<SignalKey, boolean> = { standingWater: true, recentHeavyRain: true, drainageLimited: true };

/** IntersectionObserver que ve el plano en cuanto se observa: así se cargan las texturas. */
class VisibleObserver {
  constructor(private cb: IntersectionObserverCallback) { }
  observe(target: Element) { this.cb([{ isIntersecting: true, boundingClientRect: target.getBoundingClientRect(), target } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
  unobserve() { }
  disconnect() { }
}

function renderMap(layers = allOn, list = parcels) {
  return render(<FieldMap parcels={list} selectedId={list[0].id} linkedId={null} scheduledIds={new Set()} freshId={null}
    layers={layers} labelledBy="t" describedBy="d" onSelect={() => { }} onLink={() => { }} />);
}
const hrefs = (root: ParentNode, selector: string) => [...root.querySelectorAll(`${selector} image`)].map(i => i.getAttribute('href'));

describe('agua del plano', () => {
  beforeEach(() => { vi.stubGlobal('IntersectionObserver', VisibleObserver); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('define los patrones de superficie, orilla y charco con sus texturas', () => {
    const { container } = renderMap();
    expect(hrefs(container, '#pcmap-w-surface')).toEqual(['/field/agua-superficie-512.webp']);
    expect(hrefs(container, '#pcmap-w-pool')).toEqual(['/field/agua-charco-256.webp']);
    expect(hrefs(container, '#pcmap-w-shore-top')).toEqual([WATER_TEXTURES.shore]);
    expect(hrefs(container, '#pcmap-w-shore-low')).toEqual(['/field/agua-orilla-256.webp']);
    const canal = container.querySelector('[data-water="canal"]')!;
    expect(canal.getAttribute('clip-path')).toBe('url(#pcmap-w-canal)');
    expect(canal.querySelector('.pc-water__drift rect')!.getAttribute('fill')).toBe('url(#pcmap-w-surface)');
    expect(container.querySelector('[data-water="reservoir"] .pc-water__tex')!.getAttribute('fill')).toBe('url(#pcmap-w-surface)');
  });

  it('dibuja charcos solo en las parcelas con agua acumulada', () => {
    const { container } = renderMap();
    for (const parcel of parcels) {
      const pool = container.querySelector(`[data-plot-id="${parcel.id}"] [data-water="pool"]`);
      if (parcel.observations.standingWater) {
        expect(pool).not.toBeNull();
        expect(pool!.getAttribute('clip-path')).toMatch(/^url\(#pcmap-w-pool-\d+\)$/);
        expect(pool!.querySelector('.pc-water__tex')!.getAttribute('fill')).toBe('url(#pcmap-w-pool)');
      } else {
        expect(pool).toBeNull();
      }
    }
    expect(parcels.some(p => p.observations.standingWater)).toBe(true);
  });

  it('atenúa los charcos con la capa de agua apagada sin quitarlos', () => {
    const { container } = renderMap({ ...allOn, standingWater: false });
    const field = container.querySelector('.pc-field')!;
    expect(field).toHaveClass('is-off-standingWater');
    expect(container.querySelector('.pc-sig-water [data-water="pool"]')).not.toBeNull();
  });

  it('no pide ninguna textura de agua hasta que el plano entra en vista', () => {
    vi.unstubAllGlobals();
    const { container } = renderMap();
    expect(container.querySelector('[data-water]')).toBeNull();
    expect(container.querySelector('.pc-canal__water')).not.toBeNull();
  });
});
