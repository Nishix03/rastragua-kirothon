import type { InspectionRepository } from "./domain/types";
import { PARCEL_MAP, SCENARIO } from "./domain/catalog";
import { isValidUuidV4 } from "./domain/validation";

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
  repo: InspectionRepository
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

  // ── Ruta no encontrada ───────────────────────────────────────────────────
  return failure(404, "NOT_FOUND", "Ruta no encontrada", requestId);
}
