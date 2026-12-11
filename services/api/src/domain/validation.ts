import type { Observations } from "./types";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuidV4(value: string): boolean {
  return UUID_V4.test(value);
}

const REPORT_KEYS = ["standingWater", "recentHeavyRain", "drainageLimited"] as const;
const MAX_REPORT_BODY = 512;

/**
 * Cuerpo de un reporte de campo: un objeto JSON con exactamente las tres
 * observaciones booleanas. Devuelve null si falta, sobra o no es booleana alguna.
 */
export function parseReportBody(body: string | null | undefined): Observations | null {
  if (!body || body.length > MAX_REPORT_BODY) return null;
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== REPORT_KEYS.length || !REPORT_KEYS.every((key) => typeof record[key] === "boolean")) {
    return null;
  }
  return {
    standingWater: record["standingWater"] as boolean,
    recentHeavyRain: record["recentHeavyRain"] as boolean,
    drainageLimited: record["drainageLimited"] as boolean,
  };
}
