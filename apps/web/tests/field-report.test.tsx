import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import FarmerReport, { sessionFromLocation } from '../src/features/parcels/FarmerReport';
import ParcelConsole from '../src/features/parcels/ParcelConsole';
import { reportUrl } from '../src/features/parcels/FieldReportInvite';
import { createFixtureApi, createLiveApi, getSessionId } from '../src/lib/parcel-api';

const session = '12345678-1234-4123-8123-123456789012';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'X-Request-Id': 'req-report' } });
const yes = { standingWater: true, recentHeavyRain: true, drainageLimited: true };

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('adaptador de reportes', () => {
  it('live: lee el escenario de la sesión y envía el reporte como JSON con PUT', async () => {
    const report = { parcelId: 'p03', observations: yes, reportedAt: '2026-12-11T15:00:00Z', priority: 'ALTA', reasons: ['STANDING_WATER'] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(scenario)).mockResolvedValueOnce(json(report));
    const api = createLiveApi('https://api.example', fetcher);
    await api.getScenario(session);
    expect(await api.submitReport(session, 'p03', yes)).toEqual({ data: report, requestId: 'req-report' });
    expect(fetcher.mock.calls).toEqual([
      [`https://api.example/v1/sessions/${session}/scenario`, { method: 'GET' }],
      [`https://api.example/v1/sessions/${session}/reports/p03`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(yes) }],
    ]);
  });

  it('fixture: aplica el último reporte, recalcula y reordena solo esa sesión', async () => {
    const api = createFixtureApi();
    await api.submitReport(session, 'p03', yes);
    const { data } = await api.getScenario(session);
    expect(data.parcels.map(p => `${p.id}:${p.priority}`)).toEqual(['p01:ALTA', 'p03:ALTA', 'p02:MEDIA']);
    expect(data.parcels.find(p => p.id === 'p03')?.reportedAt).toBeTruthy();
    expect((await api.getScenario()).data).toEqual(scenario);
    await expect(api.submitReport(session, 'zz99', yes)).rejects.toMatchObject({ status: 404 });
  });
});

describe('formulario del agricultor', () => {
  it('toma la sesión del enlace del QR y, sin ella, usa la del dispositivo', () => {
    expect(sessionFromLocation(`?s=${session}`)).toEqual({ sessionId: session, shared: true });
    const own = sessionFromLocation('?s=no-es-uuid');
    expect(own).toEqual({ sessionId: getSessionId(), shared: false });
    expect(reportUrl('https://demo.example', session)).toBe(`https://demo.example/reportar/?s=${session}`);
  });

  it('pide las tres respuestas, envía y muestra la prioridad resultante', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/reportar?s=${session}`);
    render(<FarmerReport mode="fixture" apiBaseUrl="" />);
    await user.click(await screen.findByRole('button', { name: /Parcela 03/ }));
    const send = screen.getByRole('button', { name: 'Enviar reporte' });
    expect(send).toBeDisabled();
    for (const question of ['¿Hay agua acumulada', '¿Llovió fuerte', '¿El canal o el dren']) {
      const group = screen.getByRole('group', { name: new RegExp(question.replace('?', '\\?')) });
      await user.click(within(group).getByRole('button', { name: question.startsWith('¿Llovió') ? 'Sí' : 'No' }));
    }
    expect(send).toBeEnabled();
    await user.click(send);
    expect(await screen.findByText('Prioridad media')).toBeVisible();
    const stored = await createFixtureApi().getScenario(session);
    expect(stored.data.parcels.find(p => p.id === 'p03')).toMatchObject({ priority: 'MEDIA', reasons: ['RECENT_HEAVY_RAIN'] });
  });
});

describe('consola con reportes de campo', () => {
  it('muestra el QR de la sesión y marca la parcela reportada', async () => {
    await createFixtureApi().submitReport(getSessionId(), 'p03', yes);
    render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
    await screen.findByRole('heading', { name: scenario.name });
    expect(screen.getByRole('heading', { name: 'El agricultor reporta su parcela desde el celular' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Abrir el formulario de reporte/ })).toHaveAttribute('href', expect.stringContaining(`/reportar/?s=${getSessionId()}`));
    await waitFor(() => expect(screen.getByRole('img', { name: /Código QR/ })).toBeVisible());
    const queue = screen.getByRole('region', { name: 'Cola de parcelas' });
    expect(within(queue).getByRole('button', { name: /^Parcela 03/ })).toHaveTextContent('Reportada');
  });
});
