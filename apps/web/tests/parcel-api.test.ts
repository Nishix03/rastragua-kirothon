import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import { createFixtureApi, createLiveApi, getSessionId, INSPECTION_TTL_MS, SESSION_KEY } from '../src/lib/parcel-api';
import { ApiError } from '../src/lib/types';

const session = '12345678-1234-4123-8123-123456789012';
const otherSession = '12345678-1234-4123-8123-123456789013';
const inspection = { parcelId: 'p01', status: 'PROGRAMADA', createdAt: '2026-12-11T15:00:00Z' };
const json = (body: unknown, status = 200, headers = { 'X-Request-Id': 'header-id' }) => new Response(JSON.stringify(body), { status, headers });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('adaptador live', () => {
  it('consulta el escenario y la cola por las rutas del contrato y conserva el orden', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(scenario)).mockResolvedValueOnce(json({ inspections: [inspection] }));
    const api = createLiveApi('https://api.example/', fetcher);
    expect(await api.getScenario()).toEqual({ data: scenario, requestId: 'header-id' });
    expect(await api.getInspections(session)).toEqual({ data: [inspection], requestId: 'header-id' });
    expect(fetcher.mock.calls).toEqual([
      ['https://api.example/v1/scenario', { method: 'GET' }],
      [`https://api.example/v1/sessions/${session}/inspections`, { method: 'GET' }],
    ]);
  });

  it('acepta 201 y 200 repetido, envía PUT sin cuerpo y conserva createdAt', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(inspection, 201)).mockResolvedValueOnce(json(inspection, 200));
    const api = createLiveApi('https://api.example', fetcher);
    const first = await api.scheduleInspection(session, 'p01');
    expect(await api.scheduleInspection(session, 'p01')).toEqual(first);
    expect(fetcher).toHaveBeenNthCalledWith(1, `https://api.example/v1/sessions/${session}/inspections/p01`, { method: 'PUT' });
    expect(fetcher).toHaveBeenNthCalledWith(2, `https://api.example/v1/sessions/${session}/inspections/p01`, { method: 'PUT' });
  });

  it.each([[400, 'INVALID_SESSION'], [404, 'NOT_FOUND'], [429, 'TOO_MANY_REQUESTS'], [500, 'INTERNAL_ERROR'], [503, 'UNAVAILABLE']])('rechaza %s y lee el requestId del cuerpo', async (status, code) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ code, message: 'Solicitud rechazada', requestId: 'body-id' }, status));
    await expect(createLiveApi('https://api.example', fetcher).scheduleInspection(session, 'p01')).rejects.toMatchObject({ code, status, requestId: 'body-id' });
  });

  it('usa X-Request-Id cuando el gateway no devuelve JSON', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('Too many requests', { status: 429, headers: { 'X-Request-Id': 'gateway-id' } }));
    await expect(createLiveApi('https://api.example', fetcher).getScenario()).rejects.toMatchObject({ status: 429, requestId: 'gateway-id' });
  });

  it('convierte el fallo de red en error accionable', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(createLiveApi('https://api.example', fetcher).getScenario()).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringContaining('conexión') });
  });

  it('rechaza configuración vacía antes de hacer fetch', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(createLiveApi('', fetcher).getScenario()).rejects.toMatchObject({ code: 'CONFIGURATION' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rechaza una respuesta de éxito incompleta y conserva su identificador', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ status: 'PROGRAMADA' }, 201));
    await expect(createLiveApi('https://api.example', fetcher).scheduleInspection(session, 'p01')).rejects.toMatchObject({ code: 'INVALID_RESPONSE', requestId: 'header-id' });
  });
});

describe('adaptador fixture y sesión', () => {
  it('usa el escenario compartido y no comparte mutaciones con el catálogo', async () => {
    const api = createFixtureApi();
    const result = await api.getScenario();
    expect(result.data).toEqual(scenario);
    result.data.parcels.reverse();
    expect((await api.getScenario()).data).toEqual(scenario);
  });

  it('guarda UUID v4 y lo reutiliza tras recarga', () => {
    const id = getSessionId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(localStorage.getItem(SESSION_KEY)).toBe(id);
    expect(getSessionId()).toBe(id);
    localStorage.setItem(SESSION_KEY, 'invalid');
    expect(getSessionId()).not.toBe('invalid');
  });

  it('repite la misma inspección sin duplicar, la recupera y aísla sesiones', async () => {
    const api = createFixtureApi();
    const first = await api.scheduleInspection(session, 'p01');
    expect(await api.scheduleInspection(session, 'p01')).toEqual(first);
    expect((await createFixtureApi().getInspections(session)).data).toEqual([first.data]);
    expect((await api.getInspections(otherSession)).data).toEqual([]);
    await api.scheduleInspection(otherSession, 'p02');
    expect((await api.getInspections(session)).data).toEqual([first.data]);
    expect((await api.getInspections(otherSession)).data.map(i => i.parcelId)).toEqual(['p02']);
  });

  it('expira exactamente a las 24 horas y permite crear de nuevo', async () => {
    let now = Date.parse('2026-12-11T15:00:00Z');
    const api = createFixtureApi(localStorage, () => now);
    const first = await api.scheduleInspection(session, 'p01');
    now += INSPECTION_TTL_MS - 1;
    expect((await api.getInspections(session)).data).toHaveLength(1);
    now += 1;
    expect((await api.getInspections(session)).data).toEqual([]);
    const renewed = await api.scheduleInspection(session, 'p01');
    expect(renewed.data.createdAt).not.toBe(first.data.createdAt);
    expect((await api.getInspections(session)).data).toEqual([renewed.data]);
  });

  it('rechaza parcela desconocida y sesión inválida', async () => {
    const api = createFixtureApi();
    await expect(api.scheduleInspection(session, 'unknown')).rejects.toMatchObject({ status: 404 });
    await expect(api.getInspections('invalid')).rejects.toMatchObject({ status: 400 });
  });

  it('no confirma cuando el almacenamiento falla', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await expect(createFixtureApi().scheduleInspection(session, 'p01')).rejects.toBeInstanceOf(ApiError);
    expect(() => getSessionId()).toThrow(ApiError);
  });
});
