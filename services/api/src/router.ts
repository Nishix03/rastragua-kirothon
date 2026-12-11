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

function errorBody(code: string, message: string, requestId: string) {
  return { code, message, requestId };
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
      return json(
        400,
        errorBody("INVALID_SESSION", "Sesión de demo inválida", requestId),
        requestId
      );
    }

    const inspections = await repo.listBySession(sessionId);
    return json(200, { inspections }, requestId);
  }

  // ── PUT /v1/sessions/{sessionId}/inspections/{parcelId} ──────────────────
  if (routeKey === "PUT /v1/sessions/{sessionId}/inspections/{parcelId}") {
    const sessionId = pathParameters["sessionId"] ?? "";
    const parcelId = pathParameters["parcelId"] ?? "";

    // Rechaza cuerpo inesperado
    if (body && body.trim() !== "" && body.trim() !== "{}") {
      return json(
        400,
        errorBody("UNEXPECTED_BODY", "El cuerpo de la petición debe estar vacío", requestId),
        requestId
      );
    }

    if (!isValidUuidV4(sessionId)) {
      return json(
        400,
        errorBody("INVALID_SESSION", "Sesión de demo inválida", requestId),
        requestId
      );
    }

    if (!PARCEL_MAP.has(parcelId)) {
      return json(
        404,
        errorBody("PARCEL_NOT_FOUND", `Parcela desconocida: ${parcelId}`, requestId),
        requestId
      );
    }

    const { inspection, created } = await repo.upsert(sessionId, parcelId);
    return json(created ? 201 : 200, inspection, requestId);
  }

  // ── Ruta no encontrada ───────────────────────────────────────────────────
  return json(
    404,
    errorBody("NOT_FOUND", "Ruta no encontrada", requestId),
    requestId
  );
}
