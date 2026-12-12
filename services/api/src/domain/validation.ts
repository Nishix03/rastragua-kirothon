import type { AffectedShare, DrainageState, ReportDetails, ReportInput, WaterDays } from "./types";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuidV4(value: string): boolean {
  return UUID_V4.test(value);
}

const REPORT_KEYS = ["standingWater", "recentHeavyRain", "drainageLimited"] as const;
const DETAIL_KEYS = ["waterDays", "drainage", "affected"] as const;
const WATER_DAYS: readonly WaterDays[] = ["none", "lt1", "1to2", "gt2"];
const DRAINAGE: readonly DrainageState[] = ["ok", "slow", "broken"];
const AFFECTED: readonly AffectedShare[] = ["none", "lt50", "gte50", "almostAll"];
const MAX_REPORT_BODY = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDetails(value: unknown): ReportDetails | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== DETAIL_KEYS.length || !DETAIL_KEYS.every((key) => key in value)) return null;
  const { waterDays, drainage, affected } = value;
  if (!WATER_DAYS.includes(waterDays as WaterDays)) return null;
  if (!DRAINAGE.includes(drainage as DrainageState)) return null;
  if (!AFFECTED.includes(affected as AffectedShare)) return null;
  return { waterDays: waterDays as WaterDays, drainage: drainage as DrainageState, affected: affected as AffectedShare };
}

/**
 * Cuerpo de un reporte de campo: las tres observaciones booleanas y, opcionalmente,
 * `details` con la duración del agua, el estado del canal o dren y la parte afectada.
 * El detalle debe coincidir con los booleanos. Devuelve null ante cualquier incoherencia.
 */
export function parseReportBody(body: string | null | undefined): ReportInput | null {
  if (!body || body.length > MAX_REPORT_BODY) return null;
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  const hasDetails = "details" in value;
  let reporter: ReportInput["reporter"];
  if ("reporter" in value) {
    const person = value["reporter"];
    if (!isRecord(person) || Object.keys(person).length !== 2) return null;
    const { name, id } = person;
    if (typeof id !== "string" || !isValidUuidV4(id) || typeof name !== "string") return null;
    const fullName = name.normalize("NFC").trim().replace(/ +/g, " ");
    if (fullName.length > 80 || !/^\p{L}[\p{L}\p{M}.’'-]*(?: \p{L}[\p{L}\p{M}.’'-]*)+$/u.test(fullName)) return null;
    reporter = { name: fullName, id };
  }
  if (keys.length !== REPORT_KEYS.length + Number(hasDetails) + Number(!!reporter)) return null;
  if (!REPORT_KEYS.every((key) => typeof value[key] === "boolean")) return null;

  const observations = {
    standingWater: value["standingWater"] as boolean,
    recentHeavyRain: value["recentHeavyRain"] as boolean,
    drainageLimited: value["drainageLimited"] as boolean,
  };
  const input: ReportInput = { observations };
  if (reporter) input.reporter = reporter;
  if (!hasDetails) return input;

  const details = parseDetails(value["details"]);
  if (!details) return null;
  if (observations.standingWater !== (details.waterDays !== "none")) return null;
  if (observations.drainageLimited !== (details.drainage !== "ok")) return null;
  return { ...input, details };
}
