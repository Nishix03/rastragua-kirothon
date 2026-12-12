import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import ParcelConsole from '../src/features/parcels/ParcelConsole';
import { createFixtureApi, getSessionId } from '../src/lib/parcel-api';

const inspection = { parcelId: 'p01', status: 'PROGRAMADA', createdAt: '2026-12-11T15:00:00Z' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'X-Request-Id': 'request-test' } });
const queue = () => screen.getByRole('region', { name: 'Cola de parcelas' });
const detail = () => screen.getByRole('region', { name: /^Parcela/ });
const parcelButton = (name: string) => within(queue()).getByRole('button', { name: new RegExp(`^${name}`) });
function liveFetch(write: () => Promise<Response>, catalog: unknown = scenario) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
    if (init?.method === 'PUT') return write();
    return String(_url).endsWith('/scenario') ? json(catalog) : json({ inspections: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('sincroniza lista, SVG y detalle por clic y teclado, con razones traducidas', async () => {
  const user = userEvent.setup();
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  expect(screen.getByRole('status')).toHaveTextContent('Cargando');
  await screen.findByRole('heading', { name: scenario.name });
  // La etiqueta se parte en piezas (en móvil el modo de datos baja a su línea): se compara el párrafo entero.
  expect(screen.getByText((_, el) => el?.classList.contains('pc-eyebrow') === true && el.textContent === 'Escenario simulado · datos locales')).toBeVisible();
  const reasons = within(detail()).getByRole('list');
  expect(reasons).toHaveTextContent('Agua acumulada en la parcela');
  expect(reasons).toHaveTextContent('Lluvia fuerte reciente');
  expect(reasons).toHaveTextContent('Drenaje limitado');
  expect(within(detail()).getAllByText('Sí')).toHaveLength(3);
  await user.click(parcelButton('Parcela 02'));
  const plot2 = within(screen.getByRole('group', { name: 'Plano de parcelas' })).getByRole('button', { name: /^Parcela 02/ });
  expect(plot2).toHaveAttribute('aria-pressed', 'true');
  expect(within(detail()).getByText('Hortalizas')).toBeVisible();
  expect(within(detail()).getAllByText('No')).toHaveLength(2);
  const plot3 = within(screen.getByRole('group', { name: 'Plano de parcelas' })).getByRole('button', { name: /^Parcela 03/ });
  plot3.focus();
  await user.keyboard(' ');
  expect(parcelButton('Parcela 03')).toHaveAttribute('aria-pressed', 'true');
  expect(within(detail()).getByText('Sin señales de riesgo')).toBeVisible();
  plot2.focus();
  await user.keyboard('{Enter}');
  expect(parcelButton('Parcela 02')).toHaveAttribute('aria-pressed', 'true');
});

it('conserva el orden y las prioridades de la API aunque difieran del fixture', async () => {
  const parcels = [{ ...scenario.parcels[2], priority: 'ALTA' }, scenario.parcels[0], scenario.parcels[1]];
  liveFetch(async () => json(inspection), { ...scenario, parcels });
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await screen.findByRole('heading', { name: scenario.name });
  const buttons = within(queue()).getAllByRole('button');
  expect(buttons.map(b => b.textContent?.slice(0, 10))).toEqual(['Parcela 03', 'Parcela 01', 'Parcela 02']);
  expect(buttons[0]).toHaveTextContent('Prioridad alta');
});

it('deshabilita durante el envío, evita el doble clic y confirma solo tras la respuesta', async () => {
  let resolve!: (response: Response) => void;
  const fetcher = liveFetch(() => new Promise<Response>(done => { resolve = done; }));
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  const button = await screen.findByRole('button', { name: 'Programar inspección' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Programando…' })).toBeDisabled();
  expect(screen.getByRole('status')).not.toHaveTextContent('Programada');
  expect(parcelButton('Parcela 01')).not.toHaveTextContent('Programada');
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
  await act(async () => resolve(json(inspection, 201)));
  expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01');
  expect(screen.queryByRole('button', { name: /Programar inspección|Programando/ })).not.toBeInTheDocument();
  expect(parcelButton('Parcela 01')).toHaveTextContent('Programada');
});

it('conserva la selección ante error, permite copiar el ID y reintenta la misma operación', async () => {
  const user = userEvent.setup();
  const write = vi.fn().mockResolvedValueOnce(json({ code: 'INTERNAL_ERROR', message: 'Error', requestId: 'body-id' }, 500)).mockResolvedValueOnce(json(inspection, 200));
  const fetcher = liveFetch(write);
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await user.click(await screen.findByRole('button', { name: 'Programar inspección' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('body-id');
  expect(parcelButton('Parcela 01')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).not.toHaveTextContent('Programada');
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await user.click(screen.getByRole('button', { name: 'Copiar identificador de solicitud' }));
  expect(copy).toHaveBeenCalledWith('body-id');
  await user.click(parcelButton('Parcela 02'));
  await user.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(parcelButton('Parcela 01')).toHaveTextContent('Programada'));
  expect(parcelButton('Parcela 02')).toHaveAttribute('aria-pressed', 'true');
  const writes = fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('anuncia la parcela confirmada aunque la selección cambie durante el envío', async () => {
  let resolve!: (response: Response) => void;
  liveFetch(() => new Promise<Response>(done => { resolve = done; }));
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Programar inspección' }));
  fireEvent.click(parcelButton('Parcela 02'));
  expect(screen.getByRole('button', { name: 'Programando…' })).toBeDisabled();
  await act(async () => resolve(json(inspection, 201)));
  expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01');
  expect(parcelButton('Parcela 02')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Programar inspección' })).toBeEnabled();
});

it('muestra error de configuración visible y Reintentar', async () => {
  render(<ParcelConsole mode="live" apiBaseUrl="" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('PUBLIC_API_BASE_URL');
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
});

it('recupera la carga inicial tras un fallo de red', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async url => String(url).endsWith('/scenario') ? json(scenario) : json({ inspections: [] }));
  fetcher.mockRejectedValueOnce(new TypeError('offline'));
  vi.stubGlobal('fetch', fetcher);
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('conexión');
  await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByRole('button', { name: 'Programar inspección' });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('muestra el estado vacío', async () => {
  liveFetch(async () => json(inspection), { ...scenario, parcels: [] });
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  expect(await screen.findByText(/No hay parcelas/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Programar inspección' })).not.toBeInTheDocument();
});

it('recupera las inspecciones existentes al montar', async () => {
  await createFixtureApi().scheduleInspection(getSessionId(), 'p01');
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01'));
  expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01');
  expect(screen.queryByRole('button', { name: 'Programar inspección' })).not.toBeInTheDocument();
  expect(queue()).toHaveTextContent('1 inspección programada');
  expect(parcelButton('Parcela 01')).toHaveTextContent('Programada');
});

const map = () => screen.getByRole('group', { name: 'Plano de parcelas' });
const plot = (name: string) => within(map()).getByRole('button', { name: new RegExp(`^${name}`) });

it('recorre el plano con flechas, Inicio y Fin (tabindex itinerante) y elige con Intro', async () => {
  const user = userEvent.setup();
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  expect(plot('Parcela 01')).toHaveAttribute('tabindex', '0');
  expect(plot('Parcela 02')).toHaveAttribute('tabindex', '-1');
  expect(plot('Parcela 03')).toHaveAttribute('tabindex', '-1');
  plot('Parcela 01').focus();
  await user.keyboard('{ArrowRight}');
  expect(plot('Parcela 02')).toHaveFocus();
  expect(plot('Parcela 02')).toHaveAttribute('tabindex', '0');
  expect(plot('Parcela 01')).toHaveAttribute('tabindex', '-1');
  // Las flechas mueven el foco, no la selección.
  expect(plot('Parcela 01')).toHaveAttribute('aria-pressed', 'true');
  await user.keyboard('{End}');
  expect(plot('Parcela 03')).toHaveFocus();
  await user.keyboard('{Home}');
  expect(plot('Parcela 01')).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(plot('Parcela 03')).toHaveFocus();
  await user.keyboard('{ArrowUp}{ArrowRight}{Enter}');
  expect(plot('Parcela 02')).toHaveAttribute('aria-pressed', 'true');
  expect(parcelButton('Parcela 02')).toHaveAttribute('aria-pressed', 'true');
  expect(detail()).toHaveAccessibleName('Parcela 02');
});

it('sincroniza el resaltado entre plano y cola al pasar el puntero', async () => {
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  fireEvent.pointerEnter(plot('Parcela 03'));
  expect(parcelButton('Parcela 03')).toHaveClass('is-linked');
  fireEvent.pointerLeave(plot('Parcela 03'));
  expect(parcelButton('Parcela 03')).not.toHaveClass('is-linked');
  fireEvent.pointerEnter(parcelButton('Parcela 02'));
  expect(plot('Parcela 02').closest('[data-plot-id]')).toHaveClass('is-linked');
});

it('explica la prioridad con la regla en lenguaje natural derivada de las razones', async () => {
  const user = userEvent.setup();
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  expect(detail()).toHaveTextContent(/3 de 3 señales activas.*prioridad alta/);
  await user.click(parcelButton('Parcela 02'));
  expect(detail()).toHaveTextContent('1 señal activa de 3');
  expect(detail()).toHaveTextContent('prioridad media');
  await user.click(parcelButton('Parcela 03'));
  expect(detail()).toHaveTextContent('Sin señales activas');
  expect(detail()).toHaveTextContent('prioridad baja');
  expect(within(detail()).getAllByText('No')).toHaveLength(3);
});

it('usa un único botón de acción, concuerda el contador y sella solo tras la respuesta', async () => {
  const user = userEvent.setup();
  let resolve!: (response: Response) => void;
  liveFetch(() => new Promise<Response>(done => { resolve = done; }));
  const { container } = render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await screen.findByRole('heading', { name: scenario.name });
  expect(screen.getAllByRole('button', { name: 'Programar inspección' })).toHaveLength(1);
  expect(queue()).toHaveTextContent('0 inspecciones programadas');
  const cta = screen.getByRole('button', { name: 'Programar inspección' });
  await user.click(cta);
  expect(screen.getByRole('button', { name: 'Programando…' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Esperando confirmación');
  expect(container.querySelector('.pc-stamp')).toBeNull();
  expect(container.querySelector('.pc-pin.is-filled')).toBeNull();
  expect(plot('Parcela 01')).not.toHaveAccessibleName(/programada/i);
  await act(async () => resolve(json(inspection, 201)));
  expect(container.querySelector('.pc-stamp')).not.toBeNull();
  expect(container.querySelector('[data-plot-id="p01"] .pc-pin.is-filled')).not.toBeNull();
  expect(plot('Parcela 01')).toHaveAccessibleName(/Inspección programada$/);
  expect(queue()).toHaveTextContent('1 inspección programada');
  // El foco no se pierde: pasa a la confirmación.
  expect(screen.getByRole('status')).toHaveFocus();
  await user.click(parcelButton('Parcela 02'));
  expect(screen.getAllByRole('button', { name: 'Programar inspección' })).toHaveLength(1);
});

it('mueve el foco a Reintentar cuando falla el envío', async () => {
  const user = userEvent.setup();
  liveFetch(async () => json({ code: 'INTERNAL_ERROR', message: 'Error' }, 500));
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await user.click(await screen.findByRole('button', { name: 'Programar inspección' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se confirmó la inspección de Parcela 01');
  expect(screen.getByRole('button', { name: 'Reintentar' })).toHaveFocus();
  // Una sola acción a la vista: mientras el error es de esta parcela, «Reintentar» sustituye al botón principal.
  expect(screen.queryByRole('button', { name: 'Programar inspección' })).not.toBeInTheDocument();
  await user.click(parcelButton('Parcela 02'));
  expect(screen.getByRole('button', { name: 'Programar inspección' })).toBeEnabled();
});

it('conmuta capas de señales sobre el mismo plano, todas activas por defecto', async () => {
  const user = userEvent.setup();
  const { container } = render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  const layers = screen.getByRole('group', { name: 'Capas de señales del plano' });
  const water = within(layers).getByRole('button', { name: 'Agua acumulada, en 1 parcela' });
  const rain = within(layers).getByRole('button', { name: 'Lluvia fuerte, en 2 parcelas' });
  const drain = within(layers).getByRole('button', { name: 'Drenaje limitado, en 1 parcela' });
  for (const layer of [water, rain, drain]) expect(layer).toHaveAttribute('aria-pressed', 'true');
  const field = container.querySelector('.pc-field')!;
  expect(field.className).not.toMatch(/is-off-/);
  await user.click(rain);
  expect(rain).toHaveAttribute('aria-pressed', 'false');
  expect(field).toHaveClass('is-off-recentHeavyRain');
  expect(field).not.toHaveClass('is-off-standingWater');
  await user.click(rain);
  expect(field).not.toHaveClass('is-off-recentHeavyRain');
  // Las capas no cambian la selección ni la ficha.
  expect(detail()).toHaveAccessibleName('Parcela 01');
});

// Cabecera compacta de pantalla pequeña (Requirement 16.1): el CSS decide qué se ve; aquí se comprueba la estructura.
it('lleva en la cabecera el recuento compacto y pliega el reporte del agricultor tras una fila', async () => {
  const user = userEvent.setup();
  const { container } = render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  const head = container.querySelector<HTMLElement>('header.pc-head')!;
  // El testigo de pegado va justo antes de la cabecera.
  expect(head.previousElementSibling).toHaveClass('pc-head-sentinel');
  const count = head.querySelector('.pc-head__count')!;
  expect(count).toHaveTextContent(`0/${scenario.parcels.length} programadas`);
  expect(count).toHaveTextContent(`0 de ${scenario.parcels.length} parcelas programadas`);
  // La invitación sigue en el DOM (en escritorio se ve completa); la fila la abre y la cierra.
  const toggle = screen.getByRole('button', { name: /^Reporte(?: QR)? del agricultor/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
  expect(within(body).getByRole('heading', { name: 'El agricultor reporta su parcela desde el celular' })).toBeInTheDocument();
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(toggle.closest('.pc-report-fold')).toHaveClass('is-open');
  // El recuento sigue al dato de la sesión.
  await user.click(screen.getByRole('button', { name: 'Programar inspección' }));
  await waitFor(() => expect(count).toHaveTextContent(`1/${scenario.parcels.length} programadas`));
});

// Selector Cola | Plano de pantalla pequeña (Requirement 16.2): pestañas ARIA que conservan la parcela elegida.
function stubCompact(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches && query.includes('47.99rem'), media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }));
}

it('en pantalla pequeña alterna Cola y Plano con pestañas y conserva la parcela elegida', async () => {
  stubCompact(true);
  const user = userEvent.setup();
  const { container } = render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  const tablist = await screen.findByRole('tablist', { name: 'Vista de la consola' });
  const [cola, plano] = within(tablist).getAllByRole('tab');
  expect(cola).toHaveAccessibleName('Cola');
  expect(plano).toHaveAccessibleName('Plano');
  expect(cola).toHaveAttribute('aria-selected', 'true');
  expect(cola).toHaveAttribute('tabindex', '0');
  expect(plano).toHaveAttribute('tabindex', '-1');
  const mapPanel = document.getElementById(plano.getAttribute('aria-controls')!)!;
  const queuePanel = document.getElementById(cola.getAttribute('aria-controls')!)!;
  expect(queuePanel).toHaveAttribute('role', 'tabpanel');
  expect(queuePanel).toHaveAttribute('aria-labelledby', cola.id);
  expect(queuePanel).not.toHaveAttribute('hidden');
  expect(mapPanel).toHaveAttribute('hidden');

  await user.click(parcelButton('Parcela 02'));
  // Flechas (circulares), Inicio y Fin con activación automática.
  cola.focus();
  await user.keyboard('{ArrowRight}');
  expect(plano).toHaveFocus();
  expect(plano).toHaveAttribute('aria-selected', 'true');
  expect(mapPanel).not.toHaveAttribute('hidden');
  expect(queuePanel).toHaveAttribute('hidden');
  expect(container.querySelector('[data-plot-id="p02"] [aria-pressed="true"]')).not.toBeNull();
  expect(plano).toHaveTextContent('P02');
  await user.keyboard('{ArrowRight}');
  expect(cola).toHaveFocus();
  await user.keyboard('{End}');
  expect(plano).toHaveFocus();
  await user.keyboard('{Home}');
  expect(cola).toHaveAttribute('aria-selected', 'true');
  expect(container.querySelector('.parcel-console')).toHaveAttribute('data-view', 'queue');
  // Un solo botón de acción y el hueco del botón de Surco en la barra.
  expect(screen.getAllByRole('button', { name: 'Programar inspección' })).toHaveLength(1);
  expect(container.querySelectorAll('[data-assistant-slot="actionbar"]')).toHaveLength(1);
});

it('en escritorio no hay selector y las dos vistas se ven sin roles de pestaña', async () => {
  stubCompact(false);
  const { container } = render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(0);
  expect(container.querySelectorAll('.pc-panel[hidden]')).toHaveLength(0);
  expect(screen.getByRole('region', { name: 'Plano de parcelas' })).toBeInTheDocument();
});
