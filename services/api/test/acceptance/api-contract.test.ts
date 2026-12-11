/**
 * Prueba de aceptación del contrato HTTP v1 de Rastragua.
 *
 * Invoca el handler real con eventos de API Gateway HTTP API v2.
 * Usa InMemoryRepo inyectado — sin AWS, todo en local.
 */

import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { handler, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixtureScenario = require(
  require("path").resolve(__dirname, "../../../../contracts/scenario.example.json")
) as {
  scenarioId: string;
  name: string;
  simulated: boolean;
  parcels: Array<{
    id: string;
    name: string;
    crop: string;
    observations: { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean };
    priority: string;
    reasons: string[];
  }>;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeEvent(overrides: Partial<APIGatewayProxyEventV2>): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: "GET /health",
    rawPath: "/health",
    rawQueryString: "",
    headers: {},
    requestContext: {
      accountId: "123456789012",
      apiId: "test-api",
      domainName: "test.execute-api.us-east-1.amazonaws.com",
      domainPrefix: "test",
      http: {
        method: "GET",
        path: "/health",
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "test-agent",
      },
      requestId: "test-request-001",
      routeKey: "GET /health",
      stage: "$default",
      time: "01/Jan/2026:00:00:00 +0000",
      timeEpoch: 1735689600000,
    },
    isBase64Encoded: false,
    body: undefined,
    ...overrides,
  } as APIGatewayProxyEventV2;
}

// Ayudante de tipo para resultado del handler
function getResult(result: APIGatewayProxyResultV2): {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
} {
  if (typeof result === "string") {
    return { statusCode: 200, body: result };
  }
  return {
    statusCode: result.statusCode || 200,
    headers: result.headers as Record<string, string> | undefined,
    body: result.body || "",
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Contrato HTTP v1 — Rastragua", () => {
  const VALID_SESSION_1 = "550e8400-e29b-4d26-a716-446655440000";
  const VALID_SESSION_2 = "661f9511-f30c-4e37-b827-557766551111";
  const KNOWN_PARCEL = "p01";
  const UNKNOWN_PARCEL = "zz99";
  const INVALID_SESSION = "not-a-uuid";
  const REQUEST_ID_1 = "req-acceptance-001";
  const REQUEST_ID_2 = "req-acceptance-002";

  beforeEach(() => {
    // Inyectar repo fresco por cada caso
    const repo = new InMemoryRepo();
    setRepoForTesting(repo);
    process.env["INSPECTIONS_TABLE_NAME"] = "test-table";
  });

  describe("GET /v1/scenario", () => {
    it("devuelve 200 y coincide con el fixture del contrato", async () => {
      const event = makeEvent({
        routeKey: "GET /v1/scenario",
        rawPath: "/v1/scenario",
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/scenario",
          http: { ...makeEvent({}).requestContext.http, path: "/v1/scenario" },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(200);

      const body = JSON.parse(res.body);
      expect(body.scenarioId).toBe(fixtureScenario.scenarioId);
      expect(body.name).toBe(fixtureScenario.name);
      expect(body.simulated).toBe(true);
      expect(Array.isArray(body.parcels)).toBe(true);
    });

    it("el orden de prioridad coincide con el fixture", async () => {
      const event = makeEvent({
        routeKey: "GET /v1/scenario",
        rawPath: "/v1/scenario",
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/scenario",
          http: { ...makeEvent({}).requestContext.http, path: "/v1/scenario" },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      const body = JSON.parse(res.body);

      // Verificar orden: primera ALTA, última BAJA
      expect(body.parcels[0].priority).toBe("ALTA");
      expect(body.parcels[body.parcels.length - 1].priority).toBe("BAJA");

      // Verificar que cada parcela del fixture tiene la misma prioridad
      for (const fixtureParcela of fixtureScenario.parcels) {
        const catalogParcela = body.parcels.find((p: { id: string }) => p.id === fixtureParcela.id);
        expect(catalogParcela).toBeDefined();
        expect(catalogParcela.priority).toBe(fixtureParcela.priority);
      }
    });

    it("los códigos de reasons coinciden con el fixture", async () => {
      const event = makeEvent({
        routeKey: "GET /v1/scenario",
        rawPath: "/v1/scenario",
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/scenario",
          http: { ...makeEvent({}).requestContext.http, path: "/v1/scenario" },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      const body = JSON.parse(res.body);

      for (const fixtureParcela of fixtureScenario.parcels) {
        const catalogParcela = body.parcels.find((p: { id: string }) => p.id === fixtureParcela.id);
        expect(catalogParcela.reasons).toEqual(fixtureParcela.reasons);
      }
    });
  });

  describe("GET /v1/sessions/{sessionId}/inspections", () => {
    it("una sesión UUID v4 nueva devuelve 200 con cola vacía", async () => {
      const event = makeEvent({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections`,
        pathParameters: { sessionId: VALID_SESSION_1 },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/sessions/{sessionId}/inspections",
          http: {
            ...makeEvent({}).requestContext.http,
            path: `/v1/sessions/${VALID_SESSION_1}/inspections`,
          },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(200);

      const body = JSON.parse(res.body);
      expect(body).toEqual({ inspections: [] });
    });
  });

  describe("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", () => {
    it("el primer PUT sin cuerpo devuelve 201 y una inspección PROGRAMADA", async () => {
      const event = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: KNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(201);

      const body = JSON.parse(res.body);
      expect(body.parcelId).toBe(KNOWN_PARCEL);
      expect(body.status).toBe("PROGRAMADA");
      expect(typeof body.createdAt).toBe("string");
    });

    it("repetir el mismo PUT devuelve 200 con el mismo createdAt", async () => {
      const event1 = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: KNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_1,
        },
      });

      const result1 = await handler(event1);
      const res1 = getResult(result1);
      const body1 = JSON.parse(res1.body);

      const event2 = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: KNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_2,
        },
      });

      const result2 = await handler(event2);
      const res2 = getResult(result2);
      expect(res2.statusCode).toBe(200);

      const body2 = JSON.parse(res2.body);
      expect(body2.createdAt).toBe(body1.createdAt);
    });
  });

  describe("Lectura y aislamiento", () => {
    it("el siguiente GET devuelve exactamente una inspección", async () => {
      // Alta
      const putEvent = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: KNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_1,
        },
      });
      await handler(putEvent);

      // Lectura
      const getEvent = makeEvent({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections`,
        pathParameters: { sessionId: VALID_SESSION_1 },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/sessions/{sessionId}/inspections",
          http: {
            ...makeEvent({}).requestContext.http,
            path: `/v1/sessions/${VALID_SESSION_1}/inspections`,
          },
          requestId: REQUEST_ID_2,
        },
      });

      const result = await handler(getEvent);
      const res = getResult(result);
      expect(res.statusCode).toBe(200);

      const body = JSON.parse(res.body);
      expect(body.inspections).toHaveLength(1);
      expect(body.inspections[0].parcelId).toBe(KNOWN_PARCEL);
    });

    it("un segundo UUID v4 sigue teniendo la cola vacía", async () => {
      // Alta en sesión 1
      const putEvent = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: KNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${KNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_1,
        },
      });
      await handler(putEvent);

      // Lectura en sesión 2
      const getEvent = makeEvent({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        rawPath: `/v1/sessions/${VALID_SESSION_2}/inspections`,
        pathParameters: { sessionId: VALID_SESSION_2 },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/sessions/{sessionId}/inspections",
          http: {
            ...makeEvent({}).requestContext.http,
            path: `/v1/sessions/${VALID_SESSION_2}/inspections`,
          },
          requestId: REQUEST_ID_2,
        },
      });

      const result = await handler(getEvent);
      const res = getResult(result);
      expect(res.statusCode).toBe(200);

      const body = JSON.parse(res.body);
      expect(body.inspections).toHaveLength(0);
    });
  });

  describe("Validación y códigos de error", () => {
    it("un UUID inválido devuelve 400 con código INVALID_SESSION", async () => {
      const event = makeEvent({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        rawPath: `/v1/sessions/${INVALID_SESSION}/inspections`,
        pathParameters: { sessionId: INVALID_SESSION },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/sessions/{sessionId}/inspections",
          http: {
            ...makeEvent({}).requestContext.http,
            path: `/v1/sessions/${INVALID_SESSION}/inspections`,
          },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(400);

      const body = JSON.parse(res.body);
      expect(body.code).toBe("INVALID_SESSION");
      expect(body.message).toContain("inválida");
    });

    it("una parcela desconocida devuelve 404 con código PARCEL_NOT_FOUND", async () => {
      const event = makeEvent({
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        rawPath: `/v1/sessions/${VALID_SESSION_1}/inspections/${UNKNOWN_PARCEL}`,
        pathParameters: { sessionId: VALID_SESSION_1, parcelId: UNKNOWN_PARCEL },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
          http: {
            ...makeEvent({}).requestContext.http,
            method: "PUT",
            path: `/v1/sessions/${VALID_SESSION_1}/inspections/${UNKNOWN_PARCEL}`,
          },
          requestId: REQUEST_ID_1,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(404);

      const body = JSON.parse(res.body);
      expect(body.code).toBe("PARCEL_NOT_FOUND");
      expect(body.message).toContain("desconocida");
    });
  });

  describe("X-Request-Id", () => {
    it("coincide con requestContext.requestId en una respuesta exitosa", async () => {
      const testRequestId = "test-custom-req-id-001";
      const event = makeEvent({
        routeKey: "GET /v1/scenario",
        rawPath: "/v1/scenario",
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/scenario",
          http: { ...makeEvent({}).requestContext.http, path: "/v1/scenario" },
          requestId: testRequestId,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(200);
      expect(res.headers?.["X-Request-Id"]).toBe(testRequestId);
    });

    it("coincide con requestContext.requestId en una respuesta de error", async () => {
      const testRequestId = "test-error-req-id-002";
      const event = makeEvent({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        rawPath: `/v1/sessions/${INVALID_SESSION}/inspections`,
        pathParameters: { sessionId: INVALID_SESSION },
        requestContext: {
          ...makeEvent({}).requestContext,
          routeKey: "GET /v1/sessions/{sessionId}/inspections",
          http: {
            ...makeEvent({}).requestContext.http,
            path: `/v1/sessions/${INVALID_SESSION}/inspections`,
          },
          requestId: testRequestId,
        },
      });

      const result = await handler(event);
      const res = getResult(result);
      expect(res.statusCode).toBe(400);
      expect(res.headers?.["X-Request-Id"]).toBe(testRequestId);

      const body = JSON.parse(res.body);
      expect(body.requestId).toBe(testRequestId);
    });
  });
});
