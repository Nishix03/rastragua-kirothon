export type Priority = 'ALTA' | 'MEDIA' | 'BAJA';
export type Reason = 'STANDING_WATER' | 'RECENT_HEAVY_RAIN' | 'DRAINAGE_LIMITED' | 'NO_SIGNALS';

export interface Parcel {
  id: string;
  name: string;
  crop: string;
  observations: { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean };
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
