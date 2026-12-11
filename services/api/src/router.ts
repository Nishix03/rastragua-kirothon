import type { InspectionRepository, ReportRepository } from "./domain/types";
import { buildSessionScenario, PARCEL_MAP, SCENARIO } from "./domain/catalog";
import { calculatePriority } from "./domain/priority";
import { isValidUuidV4, parseReportBody } from "./domain/validation";

// ─── Tipos de entrada / salida ────────────────────────────────────────────────

export interface RouterRequest {
  method: string;
  routeKey: string;         // e.g. "GET /v1/scenario"
  pathParameters?: Record<string, string | undefined>;
  body?: string | null;
  requestId: string;
}

export interface RouterResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  errorCode?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function json(statusCode: number, payload: unknown, requestId: string): RouterResponse {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
    body: JSON.stringify(payload),
  };
}

function failure(statusCode: number, code: string, message: string, requestId: string): RouterResponse {
  return { ...json(statusCode, { code, message, requestId }, requestId), errorCode: code };
}

// ─── Router ───────────────────────────────────────────────────────────────────

export async function route(
  req: RouterRequest,
  repo: InspectionRepository,
  reports?: ReportRepository
): Promise<RouterResponse> {
  const { routeKey, pathParameters = {}, body, requestId } = req;

  // ── GET /health ──────────────────────────────────────────────────────────
  if (routeKey === "GET /health") {
    return json(200, { status: "ok" }, requestId);
  }

  // ── GET /v1/scenario ────────────────────────────────────────────────────
  if (routeKey === "GET /v1/scenario") {
    return json(200, SCENARIO, requestId);
  }

  // ── GET /v1/sessions/{sessionId}/inspections ─────────────────────────────
  if (routeKey === "GET /v1/sessions/{sessionId}/inspections") {
    const sessionId = pathParameters["sessionId"] ?? "";

    if (!isValidUuidV4(sessionId)) {
      return failure(400, "INVALID_SESSION", "Sesión de demo inválida", requestId);
    }

    const inspections = await repo.listBySession(sessionId.toLowerCase());
    return json(200, { inspections }, requestId);
  }

  // ── PUT /v1/sessions/{sessionId}/inspections/{parcelId} ──────────────────
  if (routeKey === "PUT /v1/sessions/{sessionId}/inspections/{parcelId}") {
    const sessionId = pathParameters["sessionId"] ?? "";
    const parcelId = pathParameters["parcelId"] ?? "";

    // Rechaza cuerpo inesperado
    if (body) {
      return failure(400, "UNEXPECTED_BODY", "El cuerpo de la petición debe estar vacío", requestId);
    }

    if (!isValidUuidV4(sessionId)) {
      return failure(400, "INVALID_SESSION", "Sesión de demo inválida", requestId);
    }

    if (!PARCEL_MAP.has(parcelId)) {
      return failure(404, "PARCEL_NOT_FOUND", `Parcela desconocida: ${parcelId}`, requestId);
    }

    const { inspection, created } = await repo.upsert(sessionId.toLowerCase(), parcelId);
    return json(created ? 201 : 200, inspection, requestId);
  }

  // ── GET /v1/sessions/{sessionId}/scenario ────────────────────────────────
  // Escenario con los reportes de campo de la sesión aplicados.
  if (routeKey === "GET /v1/sessions/{sessionId}/scenario") {
    const sessionId = pathParameters["sessionId"] ?? "";
    if (!isValidUuidV4(sessionId)) {
      return failure(400, "INVALID_SESSION", "Sesión de demo inválida", requestId);
    }
    if (!reports) throw new Error("Repositorio de reportes no configurado");
    const list = await reports.listReports(sessionId.toLowerCase());
    return json(200, buildSessionScenario(list), requestId);
  }

  // ── PUT /v1/sessions/{sessionId}/reports/{parcelId} ──────────────────────
  // El agricultor reporta las tres observaciones de su parcela. El último reporte manda.
  if (routeKey === "PUT /v1/sessions/{sessionId}/reports/{parcelId}") {
    const sessionId = pathParameters["sessionId"] ?? "";
    const parcelId = pathParameters["parcelId"] ?? "";

    if (!isValidUuidV4(sessionId)) {
      return failure(400, "INVALID_SESSION", "Sesión de demo inválida", requestId);
    }
    if (!PARCEL_MAP.has(parcelId)) {
      return failure(404, "PARCEL_NOT_FOUND", `Parcela desconocida: ${parcelId}`, requestId);
    }
    const input = parseReportBody(body);
    if (!input) {
      return failure(
        400,
        "INVALID_REPORT",
        "El reporte debe indicar standingWater, recentHeavyRain y drainageLimited como verdadero o falso, y un detalle coherente si se envía",
        requestId
      );
    }
    if (!reports) throw new Error("Repositorio de reportes no configurado");

    const report = await reports.saveReport(sessionId.toLowerCase(), parcelId, input);
    const { priority, reasons } = calculatePriority(report.observations);
    return json(200, { ...report, priority, reasons }, requestId);
  }

  // ── Ruta no encontrada ───────────────────────────────────────────────────
  return failure(404, "NOT_FOUND", "Ruta no encontrada", requestId);
}
