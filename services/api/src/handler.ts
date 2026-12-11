import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { route } from "./router";
import type { InspectionRepository, ReportRepository } from "./domain/types";
import { DynamoRepo } from "./infra/DynamoRepo";

// ─── Repositorio singleton (reutilizado entre invocaciones tibias) ────────────

type Repo = InspectionRepository & ReportRepository;
let _repo: Repo | undefined;

function getRepo(): Repo {
  if (!_repo) {
    const table = process.env["INSPECTIONS_TABLE_NAME"];
    if (!table) {
      throw new Error("INSPECTIONS_TABLE_NAME no está configurada");
    }
    _repo = new DynamoRepo(table);
  }
  return _repo;
}

/** Permite inyectar un repositorio alternativo en pruebas */
export function setRepoForTesting(repo: Repo): void {
  _repo = repo;
}

// ─── Handler Lambda ───────────────────────────────────────────────────────────

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyResultV2> {
  const start = Date.now();
  const requestId = event.requestContext?.requestId ?? "local";
  const routeKey = event.routeKey ?? "unmatched";

  let statusCode = 500;
  let responseBody = "";
  let errorCode: string | undefined;

  try {
    const response = await route(
      {
        method: event.requestContext?.http?.method ?? "GET",
        routeKey,
        pathParameters: (event.pathParameters ?? {}) as Record<string, string | undefined>,
        body: event.body && event.isBase64Encoded
          ? Buffer.from(event.body, "base64").toString("utf8")
          : event.body ?? null,
        requestId,
      },
      {
        listBySession: (sessionId) => getRepo().listBySession(sessionId),
        upsert: (sessionId, parcelId) => getRepo().upsert(sessionId, parcelId),
      },
      {
        listReports: (sessionId) => getRepo().listReports(sessionId),
        saveReport: (sessionId, parcelId, observations) => getRepo().saveReport(sessionId, parcelId, observations),
      }
    );

    statusCode = response.statusCode;
    errorCode = response.errorCode;
    responseBody = response.body;

    return {
      statusCode,
      headers: response.headers,
      body: responseBody,
    };
  } catch {
    statusCode = 500;
    errorCode = "INTERNAL_ERROR";
    responseBody = JSON.stringify({
      code: errorCode,
      message: "Error interno del servidor",
      requestId,
    });

    return {
      statusCode,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
      body: responseBody,
    };
  } finally {
    const durationMs = Date.now() - start;
    // Log JSON estructurado — sin sesiones, URLs completas, cuerpos ni credenciales
    const log: Record<string, unknown> = {
      requestId,
      route: routeKey,
      statusCode,
      durationMs,
    };
    if (errorCode) log["errorCode"] = errorCode;
    console.log(JSON.stringify(log));
  }
}
