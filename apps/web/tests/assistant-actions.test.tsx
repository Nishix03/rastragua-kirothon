import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import type { AssistantDockProps } from '../src/features/assistant/types';

// Captura las props que la consola entrega al asistente.
const dock = vi.hoisted(() => ({ props: null as AssistantDockProps | null, mounts: 0 }));
vi.mock('../src/features/assistant/AssistantDock', () => ({
  default: (props: AssistantDockProps) => { dock.props = props; dock.mounts += 1; return null; },
}));
import ParcelConsole from '../src/features/parcels/ParcelConsole';

const inspection = { parcelId: 'p01', status: 'PROGRAMADA', createdAt: '2026-12-11T15:00:00Z' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'X-Request-Id': 'request-test' } });
beforeEach(() => { localStorage.clear(); dock.props = null; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('expone una instantánea y acciones estables que usan la lógica real de la consola', async () => {
  render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
  await screen.findByRole('heading', { name: scenario.name });
  const first = dock.props!;
  expect(first.snapshot).toMatchObject({ mode: 'fixture', scenarioName: scenario.name, selectedId: 'p01', scheduledIds: [], inspections: [], pending: false, layers: { water: true, rain: true, drainage: true } });
  expect(first.snapshot!.parcels.map(p => p.id)).toEqual(['p01', 'p02', 'p03']);
  act(() => first.actions.selectParcel('p02'));
  expect(screen.getByRole('region', { name: /^Parcela/ })).toHaveAccessibleName('Parcela 02');
  expect(dock.props!.snapshot!.selectedId).toBe('p02');
  expect(dock.props!.actions).toBe(first.actions);
  act(() => first.actions.selectParcel('desconocida'));
  expect(dock.props!.snapshot!.selectedId).toBe('p02');
  act(() => first.actions.setLayer('rain', false));
  expect(dock.props!.snapshot!.layers.rain).toBe(false);
  expect(screen.getByRole('button', { name: /^Lluvia fuerte,/ })).toHaveAttribute('aria-pressed', 'false');
  act(() => first.actions.reveal('detail'));
  expect(screen.getByRole('region', { name: 'Parcela 02' })).toHaveFocus();
  act(() => first.actions.reveal('map'));
  expect(screen.getByRole('region', { name: 'Plano de parcelas' })).toHaveFocus();
});

it('scheduleInspection sigue el flujo del botón y respeta el bloqueo de doble envío', async () => {
  let resolve!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') return new Promise<Response>(done => { resolve = done; });
    return String(url).endsWith('/scenario') ? json(scenario) : json({ inspections: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await screen.findByRole('heading', { name: scenario.name });
  const { actions } = dock.props!;
  let firstCall!: Promise<unknown>;
  let second: unknown;
  await act(async () => { firstCall = actions.scheduleInspection('p01'); second = await actions.scheduleInspection('p01'); });
  expect(second).toMatchObject({ ok: false });
  expect(screen.getByRole('button', { name: 'Programando…' })).toBeDisabled();
  expect(dock.props!.snapshot!.pending).toBe(true);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
  await act(async () => resolve(json(inspection, 201)));
  await expect(firstCall).resolves.toEqual({ ok: true });
  expect(screen.getByRole('status')).toHaveTextContent('Programada · Parcela 01');
  expect(dock.props!.snapshot).toMatchObject({ pending: false, scheduledIds: ['p01'], inspections: [{ parcelId: 'p01', createdAt: inspection.createdAt }] });
  // Con un envío en curso, la segunda llamada nunca queda colgada: resuelve en el acto.

});

it('devuelve el mensaje y el identificador cuando la API falla', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') return json({ code: 'INTERNAL_ERROR', message: 'Error', requestId: 'body-id' }, 500);
    return String(url).endsWith('/scenario') ? json(scenario) : json({ inspections: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await screen.findByRole('heading', { name: scenario.name });
  let outcome: unknown;
  await act(async () => { outcome = await dock.props!.actions.scheduleInspection('p01'); });
  expect(outcome).toMatchObject({ ok: false, requestId: 'body-id' });
  expect(screen.getByRole('alert')).toHaveTextContent('body-id');
});

it('scheduleInspection siempre resuelve, también con un envío en curso o una parcela desconocida', async () => {
  let resolve!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') return new Promise<Response>(done => { resolve = done; });
    return String(url).endsWith('/scenario') ? json(scenario) : json({ inspections: [] });
  }));
  render(<ParcelConsole mode="live" apiBaseUrl="https://api.example" />);
  await screen.findByRole('heading', { name: scenario.name });
  const { actions } = dock.props!;
  const unknown = await actions.scheduleInspection('no-existe');
  expect(unknown).toMatchObject({ ok: false, message: expect.any(String) });
  let first!: Promise<unknown>;
  act(() => { first = actions.scheduleInspection('p01'); });
  const timeout = new Promise(done => setTimeout(() => done('colgada'), 50));
  // p02 mientras p01 está en curso: resuelve de inmediato con ok:false y un mensaje.
  await expect(Promise.race([actions.scheduleInspection('p02'), timeout])).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/en envío/) });
  await act(async () => resolve(json(inspection, 201)));
  await expect(first).resolves.toEqual({ ok: true });
});
