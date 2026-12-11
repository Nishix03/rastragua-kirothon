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
  expect(screen.getByText('Escenario simulado · datos locales')).toBeVisible();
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
  expect(screen.getByRole('button', { name: 'Programada' })).toBeDisabled();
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
  expect(await screen.findByRole('button', { name: 'Programada' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01');
  expect(parcelButton('Parcela 01')).toHaveTextContent('Programada');
});
