import { calculatePriority, priorityRank } from "./priority";
import type { Parcel, Scenario } from "./types";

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

function buildParcels(): Parcel[] {
  const parcels = RAW_PARCELS.map((raw) => {
    const { priority, reasons } = calculatePriority(raw.observations);
    return { ...raw, priority, reasons };
  });

  // Ordenar: prioridad descendente, luego id ascendente (para empates deterministas)
  return parcels.sort((a, b) => {
    const diff = priorityRank(b.priority) - priorityRank(a.priority);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

export const SCENARIO: Scenario = {
  scenarioId: "lluvias-lambayeque",
  name: "Lluvias intensas en Lambayeque",
  simulated: true,
  parcels: buildParcels(),
};

/** Mapa id → parcela para lookups O(1) */
export const PARCEL_MAP = new Map<string, Parcel>(
  SCENARIO.parcels.map((p) => [p.id, p])
);
