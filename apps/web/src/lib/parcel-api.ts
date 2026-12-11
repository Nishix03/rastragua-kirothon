import scenario from '@contracts/scenario.example.json';
import { ApiError, type Inspection, type Scenario } from './types';

export interface ApiResult<T> { data: T; requestId?: string }
export interface ParcelApi {
  getScenario(): Promise<ApiResult<Scenario>>;
  getInspections(sessionId: string): Promise<ApiResult<Inspection[]>>;
  scheduleInspection(sessionId: string, parcelId: string): Promise<ApiResult<Inspection>>;
}
export const SESSION_KEY = 'rastragua.sessionId';
export const INSPECTION_TTL_MS = 24 * 60 * 60 * 1000;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const inspectionStorageKey = (sessionId: string) => `rastragua.inspections.${sessionId}`;

function storageError(): ApiError {
  return new ApiError('STORAGE_UNAVAILABLE', 'No se pudo acceder al almacenamiento del navegador. Habilita el almacenamiento local y vuelve a intentar.');
}
export function getSessionId(storage: Storage = window.localStorage): string {
  try {
    const existing = storage.getItem(SESSION_KEY);
    if (existing && uuidV4.test(existing)) return existing;
    const sessionId = crypto.randomUUID();
    storage.setItem(SESSION_KEY, sessionId);
    return sessionId;
  } catch { throw storageError(); }
}
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }
function isInspection(value: unknown): value is Inspection {
  return record(value) && typeof value.parcelId === 'string' && value.status === 'PROGRAMADA'
    && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt));
}
function isScenario(value: unknown): value is Scenario {
  return record(value) && typeof value.scenarioId === 'string' && typeof value.name === 'string'
    && typeof value.simulated === 'boolean' && Array.isArray(value.parcels) && value.parcels.every((p: unknown) =>
      record(p) && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.crop === 'string'
      && ['ALTA', 'MEDIA', 'BAJA'].includes(String(p.priority)) && record(p.observations)
      && ['standingWater', 'recentHeavyRain', 'drainageLimited'].every(key => typeof (p.observations as Record<string, unknown>)[key] === 'boolean')
      && Array.isArray(p.reasons) && p.reasons.every(reason => ['STANDING_WATER', 'RECENT_HEAVY_RAIN', 'DRAINAGE_LIMITED', 'NO_SIGNALS'].includes(String(reason))));
}
export function createLiveApi(baseUrl: string, fetcher: typeof fetch = fetch): ParcelApi {
  const base = baseUrl.trim().replace(/\/+$/, '');
  async function request<T>(path: string, valid: (value: unknown) => value is T, method = 'GET'): Promise<ApiResult<T>> {
    if (!base) throw new ApiError('CONFIGURATION', 'Falta configurar PUBLIC_API_BASE_URL. Indica la URL de la API y vuelve a intentar.');
    let response: Response;
    try { response = await fetcher(`${base}/v1${path}`, { method }); }
    catch { throw new ApiError('NETWORK', 'No se pudo conectar con la API. Comprueba tu conexión y vuelve a intentar.'); }
    const headerId = response.headers.get('X-Request-Id') ?? undefined;
    let body: unknown;
    try { body = await response.json(); } catch { body = undefined; }
    if (!response.ok) {
      const requestId = record(body) && typeof body.requestId === 'string' ? body.requestId : headerId;
      const code = record(body) && typeof body.code === 'string' ? body.code : `HTTP_${response.status}`;
      const message = response.status === 429 ? 'Hay demasiadas solicitudes. Espera unos momentos y vuelve a intentar.'
        : response.status >= 500 ? 'La API no está disponible. Espera unos momentos y vuelve a intentar.'
          : record(body) && typeof body.message === 'string' ? `${body.message}. Revisa la solicitud y vuelve a intentar.`
            : 'No se pudo completar la solicitud. Vuelve a intentar.';
      throw new ApiError(code, message, response.status, requestId);
    }
    if (!valid(body)) throw new ApiError('INVALID_RESPONSE', 'La API devolvió una respuesta no válida. Vuelve a intentar.', response.status, headerId);
    return { data: body, requestId: headerId };
  }
  const path = (id: string) => `/sessions/${encodeURIComponent(id)}/inspections`;
  return {
    getScenario: () => request('/scenario', isScenario),
    getInspections: async id => {
      const result = await request(path(id), (v): v is { inspections: Inspection[] } => record(v) && Array.isArray(v.inspections) && v.inspections.every(isInspection));
      return { ...result, data: result.data.inspections };
    },
    scheduleInspection: (id, parcelId) => request(`${path(id)}/${encodeURIComponent(parcelId)}`, isInspection, 'PUT'),
  };
}
export function createFixtureApi(storage: Storage = window.localStorage, now: () => number = Date.now): ParcelApi {
  function read(sessionId: string): Inspection[] {
    if (!uuidV4.test(sessionId)) throw new ApiError('INVALID_SESSION', 'Sesión de demo inválida. Recarga la página y vuelve a intentar.', 400);
    try {
      const raw = storage.getItem(inspectionStorageKey(sessionId));
      const data: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(data) || !data.every(isInspection)) throw new Error('Invalid storage');
      return data.filter(item => Date.parse(item.createdAt) + INSPECTION_TTL_MS > now());
    } catch { throw storageError(); }
  }
  return {
    getScenario: async () => ({ data: structuredClone(scenario) as Scenario }),
    getInspections: async id => ({ data: read(id) }),
    scheduleInspection: async (id, parcelId) => {
      if (!scenario.parcels.some(p => p.id === parcelId)) throw new ApiError('NOT_FOUND', 'Parcela desconocida. Recarga el escenario y vuelve a intentar.', 404);
      const inspections = read(id);
      const existing = inspections.find(item => item.parcelId === parcelId);
      if (existing) return { data: existing };
      const inspection: Inspection = { parcelId, status: 'PROGRAMADA', createdAt: new Date(now()).toISOString() };
      try { storage.setItem(inspectionStorageKey(id), JSON.stringify([...inspections, inspection])); }
      catch { throw storageError(); }
      return { data: inspection };
    },
  };
}
export function asApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError('UNEXPECTED', 'No se pudo completar la operación. Comprueba el almacenamiento del navegador y vuelve a intentar.');
}
