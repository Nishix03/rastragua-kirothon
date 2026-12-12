export interface Reporter { name: string; id: string }
// ─── Tipos compartidos del dominio ───────────────────────────────────────────

export type Priority = "ALTA" | "MEDIA" | "BAJA";

export type ReasonCode =
  | "STANDING_WATER"
  | "RECENT_HEAVY_RAIN"
  | "DRAINAGE_LIMITED"
  | "NO_SIGNALS";

export interface Observations {
  standingWater: boolean;
  recentHeavyRain: boolean;
  drainageLimited: boolean;
}

export interface Parcel {
  id: string;
  name: string;
  crop: string;
  observations: Observations;
  priority: Priority;
  reasons: ReasonCode[];
}

export interface Scenario {
  scenarioId: string;
  name: string;
  simulated: boolean;
  parcels: Parcel[];
}

export interface Inspection {
  parcelId: string;
  status: "PROGRAMADA";
  createdAt: string; // ISO 8601 UTC
}

/**
 * Detalle opcional del reporte de campo. La duración del anegamiento es lo que más
 * explica la pérdida: un suelo saturado se queda sin oxígeno entre 24 y 48 horas.
 */
export type WaterDays = "none" | "lt1" | "1to2" | "gt2";
export type DrainageState = "ok" | "slow" | "broken";
export type AffectedShare = "none" | "lt50" | "gte50" | "almostAll";
export interface ReportDetails {
  waterDays: WaterDays;     // tiempo con agua acumulada
  drainage: DrainageState;  // canal o dren: funciona, lento/tapado, roto/desbordado
  affected: AffectedShare;  // parte de la parcela afectada
}

/** Parcela con las observaciones que reportó el agricultor en la sesión. */
export interface SessionParcel extends Parcel {
  reportedAt?: string; // ISO 8601 UTC; ausente si nadie reportó esa parcela
  reporter?: Reporter;
  details?: ReportDetails; // solo si el reporte incluyó el detalle
}

export interface SessionScenario extends Omit<Scenario, "parcels"> {
  parcels: SessionParcel[];
}

/** Reporte de campo: las tres respuestas del agricultor para una parcela. */
export interface FieldReport {
  parcelId: string;
  observations: Observations;
  reporter?: Reporter;
  details?: ReportDetails;
  reportedAt: string; // ISO 8601 UTC
}

export interface ReportInput {
  observations: Observations;
  reporter?: Reporter;
  details?: ReportDetails;
}

// ─── Repositorio de reportes de campo (interfaz) ─────────────────────────────

export interface ReportRepository {
  /** Reportes activos (no vencidos) de una sesión. */
  listReports(sessionId: string): Promise<FieldReport[]>;
  /** Guarda el reporte más reciente de una parcela; reemplaza al anterior. */
  saveReport(sessionId: string, parcelId: string, input: ReportInput): Promise<FieldReport>;
}

// ─── Repositorio de inspecciones (interfaz) ──────────────────────────────────

export interface InspectionRepository {
  /**
   * Devuelve las inspecciones activas de una sesión (no vencidas).
   * Implementaciones: InMemoryRepo (tests) y DynamoRepo (live).
   */
  listBySession(sessionId: string): Promise<Inspection[]>;

  /**
   * Escribe una inspección de forma idempotente.
   * - Si no existe o está vencida → crea y devuelve { inspection, created: true }.
   * - Si ya existe y está activa → devuelve la existente con { created: false }.
   */
  upsert(
    sessionId: string,
    parcelId: string
  ): Promise<{ inspection: Inspection; created: boolean }>;
}
