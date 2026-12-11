import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import TourOverlay, { TOUR_HOLE_MARGIN, useTourHole } from '../src/features/assistant/TourOverlay';

const targets: HTMLElement[] = [];

// Objetivo con un rect controlado por la prueba.
function makeTarget(rect: { left: number; top: number; width: number; height: number }) {
  const el = document.createElement('div');
  targets.push(el);
  let current = rect;
  el.getBoundingClientRect = () => ({
    ...current, x: current.left, y: current.top, right: current.left + current.width,
    bottom: current.top + current.height, toJSON: () => current,
  }) as DOMRect;
  document.body.appendChild(el);
  return { el, set: (r: typeof rect) => { current = r; } };
}

const nextFrame = () => act(() => new Promise<void>(r => requestAnimationFrame(() => r())));

function HoleProbe() {
  const { hole } = useTourHole();
  return <p data-testid="probe">{hole ? `${hole.x},${hole.y},${hole.width},${hole.height}` : 'sin hueco'}</p>;
}

// Solo se retiran los objetivos creados; el portal lo desmonta Testing Library.
afterEach(() => { targets.splice(0).forEach(n => n.remove()); });

describe('TourOverlay', () => {
  it('coloca el hueco sobre el objetivo con el margen y lo expone a los hijos', () => {
    const { el } = makeTarget({ left: 100, top: 50, width: 200, height: 80 });
    render(<TourOverlay target={el}><HoleProbe /></TourOverlay>);
    const hole = screen.getByTestId('tour-hole');
    const m = TOUR_HOLE_MARGIN;
    expect(hole.getAttribute('x')).toBe(String(100 - m));
    expect(hole.getAttribute('y')).toBe(String(50 - m));
    expect(hole.getAttribute('width')).toBe(String(200 + 2 * m));
    expect(hole.getAttribute('height')).toBe(String(80 + 2 * m));
    expect(hole.getAttribute('rx')).toBe('14');
    expect(screen.getByTestId('probe')).toHaveTextContent(`${100 - m},${50 - m},${200 + 2 * m},${80 + 2 * m}`);
    // El velo es decorativo y el portal vive en body.
    expect(document.querySelector('.tour-overlay__veil')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.tour-overlay')?.parentElement).toBe(document.body);
  });

  it('rodea el hueco con cuatro bandas de bloqueo que dejan libre la región', () => {
    const { el } = makeTarget({ left: 100, top: 50, width: 200, height: 80 });
    render(<TourOverlay target={el} />);
    const blocks = [...document.querySelectorAll<HTMLElement>('.tour-overlay__block')];
    expect(blocks.map(b => b.dataset.block)).toEqual(['top', 'bottom', 'left', 'right']);
    const right = blocks[3];
    expect(right.style.left).toBe(`${100 + 200 + TOUR_HOLE_MARGIN}px`);
    expect(blocks[0].style.height).toBe(`${50 - TOUR_HOLE_MARGIN}px`);
  });

  it('actualiza el hueco al cambiar el tamaño de la ventana', async () => {
    const t = makeTarget({ left: 100, top: 50, width: 200, height: 80 });
    render(<TourOverlay target={t.el}>{({ hole }) => <p data-testid="fn">{hole?.x}</p>}</TourOverlay>);
    t.set({ left: 20, top: 300, width: 120, height: 60 });
    window.dispatchEvent(new Event('resize'));
    await nextFrame();
    const hole = screen.getByTestId('tour-hole');
    expect(hole.getAttribute('x')).toBe(String(20 - TOUR_HOLE_MARGIN));
    expect(hole.getAttribute('y')).toBe(String(300 - TOUR_HOLE_MARGIN));
    expect(screen.getByTestId('fn')).toHaveTextContent(String(20 - TOUR_HOLE_MARGIN));
  });

  it('sin objetivo cubre toda la pantalla sin hueco', () => {
    render(<TourOverlay target={null}><HoleProbe /></TourOverlay>);
    expect(screen.queryByTestId('tour-hole')).toBeNull();
    const blocks = document.querySelectorAll<HTMLElement>('.tour-overlay__block');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].style.width).toBe(`${window.innerWidth}px`);
    expect(blocks[0].style.height).toBe(`${window.innerHeight}px`);
    expect(screen.getByTestId('probe')).toHaveTextContent('sin hueco');
  });
});
