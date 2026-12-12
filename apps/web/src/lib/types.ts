export interface Reporter { name: string; id: string }
export type Priority = 'ALTA' | 'MEDIA' | 'BAJA';
export type Reason = 'STANDING_WATER' | 'RECENT_HEAVY_RAIN' | 'DRAINAGE_LIMITED' | 'NO_SIGNALS';

export interface Observations { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean }
export type WaterDays = 'none' | 'lt1' | '1to2' | 'gt2';
export type DrainageState = 'ok' | 'slow' | 'broken';
export type AffectedShare = 'none' | 'lt50' | 'gte50' | 'almostAll';
/** Detalle opcional del reporte de campo (ver contracts/api-v1.md). */
export interface ReportDetails { waterDays: WaterDays; drainage: DrainageState; affected: AffectedShare }
export interface ReportInput { observations: Observations; reporter?: Reporter; details?: ReportDetails }
export interface Parcel {
  id: string;
  name: string;
  crop: string;
  observations: Observations;
  priority: Priority;
  reasons: Reason[];
  /** Hora del último reporte de campo de la sesión (solo en el escenario de una sesión). */
  reportedAt?: string;
  reporter?: Reporter;
  details?: ReportDetails;
}
export interface FieldReport {
  parcelId: string;
  observations: Observations;
  reporter?: Reporter;
  details?: ReportDetails;
  reportedAt: string;
  priority: Priority;
  reasons: Reason[];
}
export interface Scenario {
  scenarioId: string;
  name: string;
  simulated: boolean;
  parcels: Parcel[];
}
export interface Inspection {
  parcelId: string;
  status: 'PROGRAMADA';
  createdAt: string;
}
export class ApiError extends Error {
  constructor(public readonly code: string, message: string, public readonly status?: number, public readonly requestId?: string) {
    super(message);
    this.name = 'ApiError';
  }
}
