export type Priority = 'ALTA' | 'MEDIA' | 'BAJA';
export type Reason = 'STANDING_WATER' | 'RECENT_HEAVY_RAIN' | 'DRAINAGE_LIMITED' | 'NO_SIGNALS';

export interface Observations { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean }
export interface Parcel {
  id: string;
  name: string;
  crop: string;
  observations: Observations;
  priority: Priority;
  reasons: Reason[];
  /** Hora del último reporte de campo de la sesión (solo en el escenario de una sesión). */
  reportedAt?: string;
}
export interface FieldReport {
  parcelId: string;
  observations: Observations;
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
