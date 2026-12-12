import scenario from '@contracts/scenario.example.json';
import { ApiError, type FieldReport, type Inspection, type Observations, type Parcel, type Priority, type Reason, type ReportInput, type Scenario } from './types';

export interface ApiResult<T> { data: T; requestId?: string }
export interface ParcelApi {
  /** Con sessionId devuelve el escenario de esa sesión, con los reportes de campo aplicados. */
  getScenario(sessionId?: string): Promise<ApiResult<Scenario>>;
  getInspections(sessionId: string): Promise<ApiResult<Inspection[]>>;
  scheduleInspection(sessionId: string, parcelId: string): Promise<ApiResult<Inspection>>;
  submitReport(sessionId: string, parcelId: string, input: ReportInput): Promise<ApiResult<FieldReport>>;
}
export const isSessionId = (value: string | null | undefined): value is string => typeof value === 'string' && uuidV4.test(value);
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
function isFieldReport(value: unknown): value is FieldReport {
  return record(value) && typeof value.parcelId === 'string' && typeof value.reportedAt === 'string'
    && record(value.observations) && ['standingWater', 'recentHeavyRain', 'drainageLimited'].every(key => typeof (value.observations as Record<string, unknown>)[key] === 'boolean')
    && ['ALTA', 'MEDIA', 'BAJA'].includes(String(value.priority)) && Array.isArray(value.reasons);
}
export function createLiveApi(baseUrl: string, fetcher: typeof fetch = fetch): ParcelApi {
  const base = baseUrl.trim().replace(/\/+$/, '');
  async function request<T>(path: string, valid: (value: unknown) => value is T, method = 'GET', payload?: unknown): Promise<ApiResult<T>> {
    if (!base) throw new ApiError('CONFIGURATION', 'Falta configurar PUBLIC_API_BASE_URL. Indica la URL de la API y vuelve a intentar.');
    let response: Response;
    const init: RequestInit = payload === undefined ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
    try { response = await fetcher(`${base}/v1${path}`, init); }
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
    getScenario: id => request(id ? `/sessions/${encodeURIComponent(id)}/scenario` : '/scenario', isScenario),
    submitReport: async (id, parcelId, input) => {
      const url = `/sessions/${encodeURIComponent(id)}/reports/${encodeURIComponent(parcelId)}`;
      const payload = { ...input.observations, details: input.details };
      // Hay tres versiones de Lambda. Preservar tanto detalle como acepte la sesión.
      const formats = [
        ...(input.reporter ? [{ ...payload, reporter: input.reporter }] : []),
        ...(input.details ? [payload] : []),
      ];
      for (const body of formats) {
        try {
          return await request(url, isFieldReport, 'PUT', body);
        } catch (error) {
          // Nunca repetir un envío con resultado incierto (red, 5xx o respuesta dañada).
          if (!(error instanceof ApiError) || error.status !== 400 || error.code !== 'INVALID_REPORT') throw error;
        }
      }
      return request(url, isFieldReport, 'PUT', input.observations);
    },
    getInspections: async id => {
      const result = await request(path(id), (v): v is { inspections: Inspection[] } => record(v) && Array.isArray(v.inspections) && v.inspections.every(isInspection));
      return { ...result, data: result.data.inspections };
    },
    scheduleInspection: (id, parcelId) => request(`${path(id)}/${encodeURIComponent(parcelId)}`, isInspection, 'PUT'),
  };
}
const rank: Record<Priority, number> = { ALTA: 3, MEDIA: 2, BAJA: 1 };
/**
 * Solo para el modo fixture (sin API): replica la regla del contrato para aplicar reportes locales.
 * En modo live la prioridad siempre llega calculada por la API.
 */
function fixtureRule(o: Observations): { priority: Priority; reasons: Reason[] } {
  const reasons: Reason[] = [];
  if (o.standingWater) reasons.push('STANDING_WATER');
  if (o.recentHeavyRain) reasons.push('RECENT_HEAVY_RAIN');
  if (o.drainageLimited) reasons.push('DRAINAGE_LIMITED');
  const priority: Priority = o.standingWater || (o.recentHeavyRain && o.drainageLimited) ? 'ALTA'
    : o.recentHeavyRain || o.drainageLimited ? 'MEDIA' : 'BAJA';
  return { priority, reasons: reasons.length ? reasons : ['NO_SIGNALS'] };
}
/** Solo fixture: misma gravedad que la API para desempatar dentro de una prioridad. */
function fixtureSeverity(p: Parcel): number {
  const d = p.details;
  const water = d ? { none: 0, lt1: 1, '1to2': 2, gt2: 3 }[d.waterDays] : p.observations.standingWater ? 2 : 0;
  const drainage = d ? { ok: 0, slow: 1, broken: 2 }[d.drainage] : p.observations.drainageLimited ? 1 : 0;
  const affected = d ? { none: 0, lt50: 1, gte50: 2, almostAll: 3 }[d.affected] : 0;
  return water * 3 + affected * 2 + drainage * 2 + (p.observations.recentHeavyRain ? 1 : 0);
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
  const reportsKey = (sessionId: string) => `rastragua.reports.${sessionId}`;
  function readReports(sessionId: string): FieldReport[] {
    if (!uuidV4.test(sessionId)) throw new ApiError('INVALID_SESSION', 'Sesión de demo inválida. Recarga la página y vuelve a intentar.', 400);
    try {
      const raw = storage.getItem(reportsKey(sessionId));
      const data: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(data) || !data.every(isFieldReport)) throw new Error('Invalid storage');
      return data.filter(item => Date.parse(item.reportedAt) + INSPECTION_TTL_MS > now());
    } catch (error) { if (error instanceof ApiError) throw error; throw storageError(); }
  }
  return {
    getScenario: async id => {
      const base = structuredClone(scenario) as Scenario;
      if (!id) return { data: base };
      const reports = new Map(readReports(id).map(r => [r.parcelId, r]));
      const parcels: Parcel[] = base.parcels.map(p => {
        const r = reports.get(p.id);
        if (!r) return p;
        const parcel: Parcel = { ...p, observations: { ...r.observations }, priority: r.priority, reasons: [...r.reasons], reportedAt: r.reportedAt };
        if (r.reporter) parcel.reporter = { ...r.reporter };
        if (r.details) parcel.details = { ...r.details };
        return parcel;
      });
      parcels.sort((a, b) => rank[b.priority] - rank[a.priority] || fixtureSeverity(b) - fixtureSeverity(a) || a.id.localeCompare(b.id));
      return { data: { ...base, parcels } };
    },
    submitReport: async (id, parcelId, input) => {
      if (!scenario.parcels.some(p => p.id === parcelId)) throw new ApiError('PARCEL_NOT_FOUND', 'Parcela desconocida. Recarga el escenario y vuelve a intentar.', 404);
      const report: FieldReport = { parcelId, observations: { ...input.observations }, reportedAt: new Date(now()).toISOString(), ...fixtureRule(input.observations) };
      if (input.reporter) report.reporter = { ...input.reporter };
      if (input.details) report.details = { ...input.details };
      const reports = readReports(id).filter(r => r.parcelId !== parcelId);
      try { storage.setItem(reportsKey(id), JSON.stringify([...reports, report])); }
      catch { throw storageError(); }
      return { data: report };
    },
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
