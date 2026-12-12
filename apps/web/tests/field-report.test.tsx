import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import FarmerReport, { sessionFromLocation } from '../src/features/parcels/FarmerReport';
import ParcelConsole from '../src/features/parcels/ParcelConsole';
import { reportUrl } from '../src/features/parcels/FieldReportInvite';
import { OUTBOX_KEY, readOutbox } from '../src/features/parcels/field-report';
import { createFixtureApi, createLiveApi, getSessionId } from '../src/lib/parcel-api';
import type { ReportInput } from '../src/lib/types';

const session = '12345678-1234-4123-8123-123456789012';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'X-Request-Id': 'req-report' } });
const yes = { standingWater: true, recentHeavyRain: true, drainageLimited: true };
const worst: ReportInput = { observations: yes, details: { waterDays: 'gt2', drainage: 'broken', affected: 'almostAll' } };

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

async function answerWorst(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Parcela 03/ }));
  await user.click(screen.getByRole('button', { name: 'Sí, hace más de 2 días' }));
  await user.click(screen.getByRole('button', { name: 'Casi toda' }));
  await user.click(screen.getByRole('button', { name: 'Sí, llovió fuerte' }));
  await user.click(screen.getByRole('button', { name: 'Se desbordó o se rompió' }));
}

describe('adaptador de reportes', () => {
  it('conserva el reporte si la versión anterior de la API rechaza la identidad', async () => {
    const reporter = { name: 'Ana León', id: crypto.randomUUID() };
    const report = { parcelId: 'p03', observations: yes, reportedAt: '2026-12-11T15:00:00Z', priority: 'ALTA', reasons: [] };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'INVALID_REPORT' }), { status: 400 }))
      .mockResolvedValueOnce(json(report));
    const api = createLiveApi('https://api.example', fetcher);
    const result = await api.submitReport(session, 'p03', { ...worst, reporter });
    expect(result.data.reporter).toBeUndefined();
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).reporter).toEqual(reporter);
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ ...yes, details: worst.details });
  });

  it('usa solo las tres señales cuando Lambda rechaza identidad y detalle', async () => {
    const reporter = { name: 'Ana León', id: crypto.randomUUID() };
    const basic = { parcelId: 'p03', observations: yes, reportedAt: '2026-12-11T15:00:00Z', priority: 'ALTA', reasons: [] };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ code: 'INVALID_REPORT' }, 400))
      .mockResolvedValueOnce(json({ code: 'INVALID_REPORT' }, 400))
      .mockResolvedValueOnce(json(basic));
    const api = createLiveApi('https://api.example', fetcher);
    expect((await api.submitReport(session, 'p03', { ...worst, reporter })).data).toEqual(basic);
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { ...yes, details: worst.details, reporter }, { ...yes, details: worst.details }, yes,
    ]);
  });

  it.each([[400, 'INVALID_SESSION'], [429, 'LIMIT'], [500, 'INVALID_REPORT']] as const)(
    'no reduce el reporte ante %i %s', async (status, code) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ code }, status));
      await expect(createLiveApi('https://api.example', fetcher).submitReport(session, 'p03', worst))
        .rejects.toMatchObject({ status, code });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it('live: lee el escenario de la sesión y envía observaciones y detalle como JSON', async () => {
    const report = { parcelId: 'p03', observations: yes, details: worst.details, reportedAt: '2026-12-11T15:00:00Z', priority: 'ALTA', reasons: ['STANDING_WATER'] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(scenario)).mockResolvedValueOnce(json(report));
    const api = createLiveApi('https://api.example', fetcher);
    await api.getScenario(session);
    expect(await api.submitReport(session, 'p03', worst)).toEqual({ data: report, requestId: 'req-report' });
    expect(fetcher.mock.calls).toEqual([
      [`https://api.example/v1/sessions/${session}/scenario`, { method: 'GET' }],
      [`https://api.example/v1/sessions/${session}/reports/p03`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...yes, details: worst.details }) }],
    ]);
  });

  it('fixture: aplica el último reporte, ordena por gravedad dentro de la prioridad y aísla la sesión', async () => {
    const api = createFixtureApi();
    await api.submitReport(session, 'p03', worst);
    const { data } = await api.getScenario(session);
    // p03 (agua más de 2 días) pasa delante de p01 (ALTA sin detalle).
    expect(data.parcels.map(p => `${p.id}:${p.priority}`)).toEqual(['p03:ALTA', 'p01:ALTA', 'p02:MEDIA']);
    expect(data.parcels[0]).toMatchObject({ details: worst.details, reportedAt: expect.any(String) });
    expect((await api.getScenario()).data).toEqual(scenario);
    await expect(api.submitReport(session, 'zz99', worst)).rejects.toMatchObject({ status: 404 });
  });
});

describe('formulario del agricultor', () => {
  it('toma la sesión del enlace del QR y, sin ella, usa la del dispositivo', () => {
    expect(sessionFromLocation(`?s=${session}`)).toEqual({ sessionId: session, shared: true });
    expect(sessionFromLocation('?s=no-es-uuid')).toEqual({ sessionId: getSessionId(), shared: false });
    expect(reportUrl('https://demo.example', session)).toBe(`https://demo.example/reportar/?s=${session}`);
  });

  it('una pregunta por pantalla, revisión, envío y qué hacer ahora con constancia', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/reportar/?s=${session}`);
    render(<FarmerReport mode="fixture" apiBaseUrl="" />);
    await answerWorst(user);

    expect(screen.getByRole('heading', { name: 'Parcela 03 · Camote' })).toBeVisible();
    const summary = screen.getByRole('list');
    expect(within(summary).getByRole('button', { name: /Sí, hace más de 2 días, cambiar/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar reporte' })).toBeDisabled();
    const worker = screen.getByRole('textbox', { name: /Nombre completo/ });
    await user.type(worker, 'María');
    expect(screen.getByRole('button', { name: 'Enviar reporte' })).toBeDisabled();
    await user.type(worker, ' León');
    await user.click(screen.getByRole('button', { name: 'Enviar reporte' }));

    expect(await screen.findByText('Prioridad alta')).toBeVisible();
    const advice = screen.getByRole('region', { name: 'Qué hacer ahora' });
    expect(advice).toHaveTextContent('Saca el agua hoy mismo');
    expect(advice).toHaveTextContent('Coordina la limpieza del canal o dren');
    expect(advice).toHaveTextContent('Avisa a tu Agencia Agraria para el seguro');
    expect(within(advice).getAllByRole('link', { name: /Fuente:/ }).length).toBeGreaterThan(2);
    const share = screen.getByRole('link', { name: /Compartir por WhatsApp/ });
    expect(share.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(share.getAttribute('href')!)).toContain('agua hace más de 2 días');
    expect(screen.getByText(/^P03-\d{4}$/)).toBeVisible();

    const stored = await createFixtureApi().getScenario(session);
    expect(stored.data.parcels.find(p => p.id === 'p03')).toMatchObject({ priority: 'ALTA', details: worst.details });
  });

  it('permite volver a una pregunta desde la revisión y corregir la respuesta', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/reportar/?s=${session}`);
    render(<FarmerReport mode="fixture" apiBaseUrl="" />);
    await answerWorst(user);
    await user.click(screen.getByRole('button', { name: /Casi toda, cambiar/ }));
    expect(screen.getByRole('heading', { name: '¿Qué parte de tu parcela está afectada?' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Menos de la mitad' }));
    expect(screen.getByRole('button', { name: /Menos de la mitad, cambiar/ })).toBeVisible();
  });

  it('sin señal guarda el reporte en el celular y lo envía solo al volver la conexión', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/reportar/?s=${session}`);
    let online = false;
    const report = { parcelId: 'p03', observations: yes, details: worst.details, reportedAt: '2026-12-11T15:00:00Z', priority: 'ALTA', reasons: ['STANDING_WATER'] };
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      if (init?.method === 'PUT') { if (!online) throw new TypeError('Failed to fetch'); return json(report); }
      return json(scenario);
    }));
    render(<FarmerReport mode="live" apiBaseUrl="https://api.example" />);
    await answerWorst(user);
    expect(screen.getByRole('button', { name: 'Enviar reporte' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: /Nombre completo/ }), 'María León');
    await user.click(screen.getByRole('button', { name: 'Enviar reporte' }));

    expect(await screen.findByText(/Sin señal: tu reporte está guardado/)).toBeVisible();
    expect(readOutbox(localStorage)).toHaveLength(1);

    online = true;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(await screen.findByText('Ya llegó al coordinador')).toBeVisible();
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!)).toEqual([]);
  });
});

describe('consola con reportes de campo', () => {
  it('muestra el QR, el resumen, el padrón y el detalle del reporte en la ficha', async () => {
    const user = userEvent.setup();
    await createFixtureApi().submitReport(getSessionId(), 'p03', worst);
    render(<ParcelConsole mode="fixture" apiBaseUrl="" />);
    await screen.findByRole('heading', { name: scenario.name });
    expect(screen.getByRole('heading', { name: 'El agricultor reporta su parcela desde el celular' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Abrir el formulario de reporte/ })).toHaveAttribute('href', expect.stringContaining(`/reportar/?s=${getSessionId()}`));
    // Esperar la importación diferida de qrcode antes de comprobar el SVG generado.
    await act(async () => { await vi.dynamicImportSettled(); });
    await waitFor(() => expect(screen.getByRole('img', { name: /Código QR/ })).toBeVisible());
    expect(screen.getByText(/1 parcela reportada/)).toHaveTextContent('1 en prioridad alta');
    expect(screen.getByRole('button', { name: 'Descargar padrón preliminar (CSV)' })).toBeEnabled();

    const queue = screen.getByRole('region', { name: 'Cola de parcelas' });
    const reported = within(queue).getByRole('button', { name: /^Parcela 03/ });
    expect(reported).toHaveTextContent('Reportada');
    await user.click(reported);
    expect(screen.getByText('agua hace más de 2 días · casi toda afectada · canal o dren desbordado o roto')).toBeVisible();
  });
});
