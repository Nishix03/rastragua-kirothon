import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import FarmerReport from '../src/features/parcels/FarmerReport';
import ParcelConsole from '../src/features/parcels/ParcelConsole';
import FieldReportInvite, { refreshMessage } from '../src/features/parcels/FieldReportInvite';
import { LIVE_DEMO_SESSION } from '../src/lib/parcel-api';
import type { Observations, Parcel, Priority, Reason, Scenario } from '../src/lib/types';

/*
  Reporte del agricultor en modo live: la consola y el enlace del agricultor comparten sesión y API,
  y la consola vuelve a consultar el escenario al recuperar el foco o con «Actualizar la cola».
  La API se simula con un backend en memoria por sesión que sigue la regla de contracts/api-v1.md.
*/
const BASE = 'https://api.example';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'X-Request-Id': 'req-session' } });

function rule(o: Observations): { priority: Priority; reasons: Reason[] } {
  const reasons: Reason[] = [];
  if (o.standingWater) reasons.push('STANDING_WATER');
  if (o.recentHeavyRain) reasons.push('RECENT_HEAVY_RAIN');
  if (o.drainageLimited) reasons.push('DRAINAGE_LIMITED');
  const priority: Priority = o.standingWater || (o.recentHeavyRain && o.drainageLimited) ? 'ALTA' : o.recentHeavyRain || o.drainageLimited ? 'MEDIA' : 'BAJA';
  return { priority, reasons: reasons.length ? reasons : ['NO_SIGNALS'] };
}
const rank: Record<Priority, number> = { ALTA: 3, MEDIA: 2, BAJA: 1 };

/** Backend en memoria: reportes por sesión; el escenario de la sesión aplica el último reporte y reordena. */
function fakeBackend() {
  const reports = new Map<string, Map<string, { observations: Observations; reportedAt: string }>>();
  const calls: string[] = [];
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.href}`);
    const m = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/(scenario|inspections|reports\/([^/]+))$/);
    if (!m) return json({ code: 'NOT_FOUND', message: 'Ruta desconocida', requestId: 'req-404' }, 404);
    const [, session, kind, parcelId] = m;
    const own = reports.get(session) ?? new Map();
    reports.set(session, own);
    if (kind === 'inspections') return json({ inspections: [] });
    if (kind === 'scenario') {
      const parcels: Parcel[] = (scenario as Scenario).parcels.map(p => {
        const r = own.get(p.id);
        return r ? { ...p, observations: r.observations, reportedAt: r.reportedAt, ...rule(r.observations) } : p;
      });
      parcels.sort((a, b) => rank[b.priority] - rank[a.priority] || Number(Boolean(b.reportedAt)) - Number(Boolean(a.reportedAt)) || a.id.localeCompare(b.id));
      return json({ ...scenario, parcels });
    }
    const body = JSON.parse(String(init?.body)) as Observations;
    const observations = { standingWater: body.standingWater, recentHeavyRain: body.recentHeavyRain, drainageLimited: body.drainageLimited };
    const reportedAt = '2026-12-11T15:00:00Z';
    own.set(parcelId, { observations, reportedAt });
    return json({ parcelId, observations, reportedAt, ...rule(observations) });
  });
  vi.stubGlobal('fetch', fetcher);
  return { fetcher, calls };
}

const queueOrder = () => within(screen.getByRole('region', { name: 'Cola de parcelas' })).getAllByRole('button').map(b => b.textContent?.slice(0, 10));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('reporte del agricultor en modo live', () => {
  it('el enlace de la consola lleva su sesión y el formulario escribe en esa misma sesión y API', async () => {
    const user = userEvent.setup();
    const { calls } = fakeBackend();
    const session = LIVE_DEMO_SESSION;
    const view = render(<ParcelConsole mode="live" apiBaseUrl={BASE} />);
    const link = await screen.findByRole('link', { name: /Abrir el formulario de reporte/ });
    const href = new URL(link.getAttribute('href')!);
    expect(href.pathname).toBe('/reportar/');
    expect(href.searchParams.get('s')).toBe(session);
    view.unmount();

    // El agricultor abre el enlace (en otro dispositivo su sesión local sería otra: aquí se borra para comprobarlo).
    localStorage.clear();
    window.history.replaceState(null, '', `${href.pathname}${href.search}`);
    render(<FarmerReport mode="live" apiBaseUrl={BASE} />);
    await user.click(await screen.findByRole('button', { name: /Parcela 03/ }));
    await user.click(screen.getByRole('button', { name: 'Sí, hace más de 2 días' }));
    await user.click(screen.getByRole('button', { name: 'Casi toda' }));
    await user.click(screen.getByRole('button', { name: 'Sí, llovió fuerte' }));
    await user.click(screen.getByRole('button', { name: 'Se desbordó o se rompió' }));
    expect(screen.getByRole('button', { name: 'Enviar reporte' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: /Nombre completo/ }), 'María León');
    await user.click(screen.getByRole('button', { name: 'Enviar reporte' }));
    await screen.findByRole('heading', { name: 'Ya llegó al coordinador' });
    expect(calls).toContain(`PUT ${BASE}/v1/sessions/${session}/reports/p03`);
    expect(calls).toContain(`GET ${BASE}/v1/sessions/${session}/scenario`);
    // Ninguna llamada sale de la sesión del enlace.
    expect(calls.every(c => c.includes(`/sessions/${session}/`))).toBe(true);
  });

  it('la consola vuelve a consultar el escenario al recuperar el foco, sin recargar', async () => {
    const { fetcher } = fakeBackend();
    const session = LIVE_DEMO_SESSION;
    render(<ParcelConsole mode="live" apiBaseUrl={BASE} />);
    await screen.findByRole('heading', { name: scenario.name });
    expect(queueOrder()).toEqual(['Parcela 01', 'Parcela 02', 'Parcela 03']);

    // El agricultor reporta en otra pestaña o dispositivo.
    await fetch(`${BASE}/v1/sessions/${session}/reports/p03`, { method: 'PUT', body: JSON.stringify({ standingWater: true, recentHeavyRain: true, drainageLimited: true }) });
    const before = fetcher.mock.calls.length;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(queueOrder()).toEqual(['Parcela 03', 'Parcela 01', 'Parcela 02']));
    expect(fetcher.mock.calls.length).toBeGreaterThan(before);
    expect(within(screen.getByRole('region', { name: 'Cola de parcelas' })).getAllByRole('button')[0]).toHaveTextContent('Prioridad alta');
    expect(screen.getAllByText('Llegó un reporte de campo de Parcela 03: prioridad alta.').length).toBeGreaterThan(0);
  });

  it('«Actualizar la cola» consulta a demanda y lo anuncia', async () => {
    const user = userEvent.setup();
    const outcomes = ['same', 'error'] as const;
    const onRefresh = vi.fn(async () => outcomes[onRefresh.mock.calls.length - 1]);
    render(<FieldReportInvite sessionId="12345678-1234-4123-8123-123456789012" notice="" parcels={[]} onRefresh={onRefresh} />);
    const button = screen.getByRole('button', { name: 'Actualizar la cola' });
    await user.click(button);
    expect(await screen.findByText(refreshMessage.same)).toBeInTheDocument();
    await user.click(button);
    expect(await screen.findByText(refreshMessage.error)).toBeInTheDocument();
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(button).toHaveFocus();
  });
});
