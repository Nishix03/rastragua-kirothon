// Guía de Surco sobre el velo (tarea 14.2): colocación, pasos reales, botones y estado del avatar.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ParcelConsole from '../src/features/parcels/ParcelConsole';
import TourGuide, { TOUR_AVATAR_SIZE, beamFor, moodForStep, placeTour, resolveTourRegion } from '../src/features/assistant/TourGuide';
import { TOUR_KEY, TOUR_STEPS } from '../src/features/assistant/WelcomeTour';

const viewport = { width: 1280, height: 800 };
const bubble = { width: 352, height: 220 };
const avatar = TOUR_AVATAR_SIZE.desktop;
const place = (hole: { x: number; y: number; width: number; height: number } | null, compact = false) =>
  placeTour({ hole, viewport, bubble, avatar, compact });

const hosts: HTMLElement[] = [];
// Primero se desmonta React (los portales del velo) y después se retiran las consolas de prueba.
afterEach(() => { cleanup(); hosts.splice(0).forEach(h => h.remove()); vi.unstubAllGlobals(); localStorage.clear(); });

describe('placeTour', () => {
  it('elige el lado con más sitio y apunta el pico al hueco', () => {
    // Hueco pegado a la izquierda: sobra sitio a la derecha.
    const r = place({ x: 20, y: 200, width: 300, height: 200 });
    expect(r.side).toBe('right');
    expect(r.bubble.x).toBeGreaterThanOrEqual(20 + 300);
    expect(r.bubble.y + r.arrow).toBe(300); // el pico queda a la altura del centro del hueco
    expect(r.avatar.x).toBeGreaterThan(r.bubble.x + bubble.width);
    // Hueco pegado a la derecha: el bocadillo va a la izquierda y el avatar fuera de él.
    const l = place({ x: 900, y: 200, width: 360, height: 200 });
    expect(l.side).toBe('left');
    expect(l.bubble.x + bubble.width).toBeLessThanOrEqual(900);
    expect(l.avatar.x + avatar).toBeLessThanOrEqual(l.bubble.x);
  });

  it('con un hueco a todo el ancho usa abajo o arriba según el espacio', () => {
    const b = place({ x: 0, y: 10, width: 1280, height: 300 });
    expect(b.side).toBe('bottom');
    expect(b.bubble.y).toBeGreaterThanOrEqual(310);
    const t = place({ x: 0, y: 460, width: 1280, height: 320 });
    expect(t.side).toBe('top');
    expect(t.bubble.y + bubble.height).toBeLessThanOrEqual(460);
  });

  it('a igual holgura desempata en el orden derecha, izquierda, abajo, arriba', () => {
    // Hueco centrado y simétrico: derecha e izquierda tienen la misma holgura.
    expect(place({ x: 540, y: 200, width: 200, height: 400 }).side).toBe('right');
  });

  it('nunca se sale de la ventana aunque ningún lado quepa', () => {
    const r = place({ x: 10, y: 10, width: 1260, height: 780 });
    expect(r.bubble.x).toBeGreaterThanOrEqual(0);
    expect(r.bubble.y).toBeGreaterThanOrEqual(0);
    expect(r.bubble.x + bubble.width).toBeLessThanOrEqual(viewport.width);
    expect(r.bubble.y + bubble.height).toBeLessThanOrEqual(viewport.height);
  });

  it('en pantalla pequeña es siempre la hoja inferior, y sin hueco se centra', () => {
    expect(place({ x: 20, y: 40, width: 200, height: 100 }, true).side).toBe('sheet');
    expect(place(null).side).toBe('center');
  });

  it('en pantalla pequeña la hoja sube arriba si la región está abajo, como el lanzador', () => {
    const phone = { width: 390, height: 844 };
    const r = placeTour({ hole: { x: 290, y: 740, width: 90, height: 90 }, viewport: phone, bubble: { width: 366, height: 230 }, avatar: TOUR_AVATAR_SIZE.compact, compact: true });
    expect(r.side).toBe('sheet-top');
    expect(r.bubble.y + 230).toBeLessThan(740);
  });
});

describe('beamFor', () => {
  it('el haz sale del pico del bocadillo y llega al borde de la región', () => {
    const hole = { x: 20, y: 200, width: 300, height: 200 };
    const r = place(hole);
    const b = beamFor(r, hole, bubble)!;
    expect(b.x1).toBeLessThan(r.bubble.x);
    expect(b.x2).toBe(320);
    expect(b.y2).toBeGreaterThanOrEqual(200);
    expect(b.y2).toBeLessThanOrEqual(400);
    // Hoja inferior: el haz sube en vertical hasta el borde inferior del hueco.
    const near = { x: 20, y: 300, width: 200, height: 100 };
    const s = beamFor(place(near, true), near, bubble)!;
    expect(s.x1).toBe(s.x2);
    expect(s.y2).toBe(400);
    // Si la región queda lejos de la hoja, no se cruza la pantalla: basta con el pico.
    const far = { x: 20, y: 40, width: 200, height: 100 };
    expect(beamFor(place(far, true), far, bubble)).toBeNull();
    expect(beamFor(place(null), null, bubble)).toBeNull();
  });
});

describe('TOUR_STEPS', () => {
  it('recorre seis regiones que existen en la consola real con el fixture', async () => {
    localStorage.setItem(TOUR_KEY, 'done');
    const { container } = render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
    await screen.findByRole('heading', { level: 2, name: /.+/ });
    await screen.findByRole('region', { name: 'Cola de parcelas' });
    const host = container.querySelector<HTMLElement>('.parcel-console');
    expect(TOUR_STEPS.map(s => s.id)).toEqual(['header', 'queue', 'map', 'detail', 'schedule', 'launcher']);
    // El lanzador vive en un portal de body y llega tras el primer montaje.
    await vi.waitFor(() => expect(document.querySelector('.sv-launcher')).not.toBeNull());
    for (const step of TOUR_STEPS) {
      expect(resolveTourRegion(step, host), step.id).toBeInstanceOf(HTMLElement);
      if (step.compactRegion) expect(resolveTourRegion(step, host, true), `${step.id} compacto`).toBeInstanceOf(HTMLElement);
    }
    expect(TOUR_STEPS.filter(s => s.sample).map(s => s.id)).toEqual(['launcher']);
  });
});

function renderGuide(index: number) {
  const host = document.createElement('div');
  host.className = 'parcel-console';
  host.innerHTML = TOUR_STEPS.map(s => `<div class="${s.region!.slice(1).replace(/\./g, ' ')}"></div>`).join('');
  document.body.append(host);
  hosts.push(host);
  const fns = { onBack: vi.fn(), onNext: vi.fn(), onSkip: vi.fn(), onFinish: vi.fn() };
  render(<TourGuide step={TOUR_STEPS[index]} index={index} total={TOUR_STEPS.length} host={host} {...fns} />);
  return fns;
}

describe('TourGuide', () => {
  it('primer paso: diálogo etiquetado, Saltar y Siguiente, sin Atrás, Surco saluda', async () => {
    const fns = renderGuide(0);
    const dialog = screen.getByRole('dialog', { name: TOUR_STEPS[0].title });
    expect(dialog).toHaveAccessibleDescription(TOUR_STEPS[0].text);
    expect(screen.getByText('Paso 1 de 6')).toBeInTheDocument();
    expect(screen.getByText(TOUR_STEPS[0].label)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Atrás' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Terminar' })).toBeNull();
    expect(document.querySelector('.sv-avatar--greeting')).not.toBeNull();
    // El hueco del velo está sobre la región del paso.
    expect(screen.getByTestId('tour-hole')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Saltar' }));
    expect(fns.onNext).toHaveBeenCalledOnce();
    expect(fns.onSkip).toHaveBeenCalledOnce();
  });

  it('paso intermedio: Saltar, Atrás y Siguiente, Surco explica', async () => {
    const fns = renderGuide(2);
    expect(screen.getByText('Paso 3 de 6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saltar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Atrás' }));
    expect(fns.onBack).toHaveBeenCalledOnce();
    expect(document.querySelector('.sv-avatar--explaining')).not.toBeNull();
  });

  it('último paso: sin Saltar, Terminar y el ejemplo de confirmación sin botones reales', async () => {
    const fns = renderGuide(5);
    expect(screen.getByText('Paso 6 de 6')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saltar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Siguiente' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sí, programar/ })).toBeNull();
    expect(screen.getByText('¿Programo la inspección de P01?')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Terminar' }));
    expect(fns.onFinish).toHaveBeenCalledOnce();
    expect(document.querySelector('.sv-avatar--success')).not.toBeNull();
  });

  it('en pantalla pequeña el bocadillo es la hoja inferior y el avatar baja a 84 px', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width'), media: q, addEventListener() { }, removeEventListener() { },
    }));
    renderGuide(1);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-side', 'sheet');
    expect(document.querySelector<HTMLElement>('.sv-avatar')?.style.getPropertyValue('--sv-size')).toBe(`${TOUR_AVATAR_SIZE.compact}px`);
  });

  it('Escape salta, el foco empieza en el título y cada paso se anuncia en aria-live', async () => {
    const fns = renderGuide(1);
    const dialog = screen.getByRole('dialog');
    expect(dialog).not.toHaveAttribute('aria-modal');
    expect(screen.getByRole('heading', { name: TOUR_STEPS[1].title })).toHaveFocus();
    await vi.waitFor(() => expect(document.querySelector('.tour-overlay [aria-live="polite"]')).toHaveTextContent(`Paso 2 de 6. ${TOUR_STEPS[1].label}`));
    await userEvent.setup().keyboard('{Escape}');
    expect(fns.onSkip).toHaveBeenCalledOnce();
  });

  it('dibuja el anillo de la región y el haz', () => {
    renderGuide(2);
    expect(document.querySelector('.tg-beam .tg-beam__ring')).not.toBeNull();
  });

  it('asigna el estado del avatar por paso', () => {
    expect(TOUR_STEPS.map((_, i) => moodForStep(i, TOUR_STEPS.length)))
      .toEqual(['greeting', 'explaining', 'explaining', 'explaining', 'explaining', 'success']);
  });
});
