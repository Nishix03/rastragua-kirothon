import { calculatePriority, priorityRank } from "./priority";
import type { FieldReport, Parcel, Scenario, SessionParcel, SessionScenario } from "./types";

/**
 * Catálogo sintético — semánticamente idéntico a contracts/scenario.example.json.
 * El campo `priority` y `reasons` se calculan en tiempo de inicio, no se guardan en código.
 */
const RAW_PARCELS: Array<{
  id: string;
  name: string;
  crop: string;
  observations: { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean };
}> = [
  {
    id: "p01",
    name: "Parcela 01",
    crop: "Maíz",
    observations: { standingWater: true, recentHeavyRain: true, drainageLimited: true },
  },
  {
    id: "p02",
    name: "Parcela 02",
    crop: "Hortalizas",
    observations: { standingWater: false, recentHeavyRain: true, drainageLimited: false },
  },
  {
    id: "p03",
    name: "Parcela 03",
    crop: "Camote",
    observations: { standingWater: false, recentHeavyRain: false, drainageLimited: false },
  },
];

// Ordenar: prioridad descendente, luego id ascendente (para empates deterministas)
function byPriority(a: Parcel, b: Parcel): number {
  const diff = priorityRank(b.priority) - priorityRank(a.priority);
  return diff !== 0 ? diff : a.id.localeCompare(b.id);
}

function buildParcels(): Parcel[] {
  const parcels = RAW_PARCELS.map((raw) => {
    const { priority, reasons } = calculatePriority(raw.observations);
    return { ...raw, priority, reasons };
  });
  return parcels.sort(byPriority);
}

/**
 * Escenario de una sesión: el reporte de campo más reciente de cada parcela reemplaza
 * sus observaciones del catálogo y la prioridad se recalcula con las mismas reglas.
 */
export function buildSessionScenario(reports: FieldReport[]): SessionScenario {
  const latest = new Map<string, FieldReport>();
  for (const report of reports) {
    const current = latest.get(report.parcelId);
    if (!current || report.reportedAt > current.reportedAt) latest.set(report.parcelId, report);
  }
  const parcels: SessionParcel[] = RAW_PARCELS.map((raw) => {
    const report = latest.get(raw.id);
    const observations = report ? { ...report.observations } : { ...raw.observations };
    const { priority, reasons } = calculatePriority(observations);
    return report
      ? { ...raw, observations, priority, reasons, reportedAt: report.reportedAt }
      : { ...raw, observations, priority, reasons };
  });
  return { ...SCENARIO_HEAD, parcels: parcels.sort(byPriority) };
}

const SCENARIO_HEAD = {
  scenarioId: "lluvias-lambayeque",
  name: "Lluvias intensas en Lambayeque",
  simulated: true,
} as const;

export const SCENARIO: Scenario = {
  ...SCENARIO_HEAD,
  parcels: buildParcels(),
};

/** Mapa id → parcela para lookups O(1) */
export const PARCEL_MAP = new Map<string, Parcel>(
  SCENARIO.parcels.map((p) => [p.id, p])
);
