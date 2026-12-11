import type { Observations, Priority, ReasonCode } from "./types";

/**
 * Calcula prioridad y razones a partir de las tres observaciones del escenario.
 *
 * Reglas (deterministas, simuladas):
 *   ALTA  — standingWater=true  O  (recentHeavyRain=true AND drainageLimited=true)
 *   MEDIA — recentHeavyRain=true  O  drainageLimited=true  (pero no ALTA)
 *   BAJA  — el resto
 *
 * reasons — códigos de observaciones verdaderas en el orden fijo:
 *   STANDING_WATER → RECENT_HEAVY_RAIN → DRAINAGE_LIMITED
 *   Si todos son falsos: ["NO_SIGNALS"]
 */
export function calculatePriority(obs: Observations): {
  priority: Priority;
  reasons: ReasonCode[];
} {
  const { standingWater, recentHeavyRain, drainageLimited } = obs;

  // Razones
  const reasons: ReasonCode[] = [];
  if (standingWater) reasons.push("STANDING_WATER");
  if (recentHeavyRain) reasons.push("RECENT_HEAVY_RAIN");
  if (drainageLimited) reasons.push("DRAINAGE_LIMITED");
  if (reasons.length === 0) reasons.push("NO_SIGNALS");

  // Prioridad
  let priority: Priority;
  if (standingWater || (recentHeavyRain && drainageLimited)) {
    priority = "ALTA";
  } else if (recentHeavyRain || drainageLimited) {
    priority = "MEDIA";
  } else {
    priority = "BAJA";
  }

  return { priority, reasons };
}

/** Valor numérico para ordenar descendente */
export function priorityRank(p: Priority): number {
  return p === "ALTA" ? 3 : p === "MEDIA" ? 2 : 1;
}
