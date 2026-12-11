/**
 * Aceptación de reportes de campo al nivel del handler Lambda real.
 *
 * Complementa test/unit/field-reports.test.ts (router) y api-contract.test.ts (v1).
 * Modo: handler con InMemoryRepo inyectado mediante setRepoForTesting. Sin AWS.
 */

import path from "path";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { handler, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixture = require(path.resolve(__dirname, "../../../../contracts/scenario.example.json"));

const SESSION_A = "3f2b8c1e-7d4a-4e9b-9c21-5a6f0e8d1b2c";
const SESSION_B = "8a1d4f6e-2b3c-4d5e-8f90-1a2b3c4d5e6f";

const REPORT = "PUT /v1/sessions/{sessionId}/reports/{parcelId}";
const SESSION_SCENARIO = "GET /v1/sessions/{sessionId}/scenario";
const INSPECTIONS = "GET /v1/sessions/{sessionId}/inspections";
const INSPECTION = "PUT /v1/sessions/{sessionId}/inspections/{parcelId}";

let counter = 0;

async function call(
  routeKey: string,
  params: Record<string, string>,
  body?: unknown
): Promise<{ status: number; headers: Record<string, string>; json: any; requestId: string }> {
  const requestId = `req-fr-${++counter}`;
  const [method] = routeKey.split(" ");
  const rawPath = routeKey
    .split(" ")[1]
    .replace(/\{(\w+)\}/g, (_m, key: string) => params[key] ?? "");
  const event = {
    version: "2.0",
    routeKey,
    rawPath,
    rawQueryString: "",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    pathParameters: params,
    requestContext: {
      accountId: "123456789012",
      apiId: "test-api",
      domainName: "test.execute-api.us-east-1.amazonaws.com",
      domainPrefix: "test",
      http: { method, path: rawPath, protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: "acceptance" },
      requestId,
      routeKey,
      stage: "$default",
      time: "11/Dec/2026:15:00:00 +0000",
      timeEpoch: 1797087600000,
    },
    isBase64Encoded: false,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  } as unknown as APIGatewayProxyEventV2;

  const result = (await handler(event)) as APIGatewayProxyStructuredResultV2;
  return {
    status: result.statusCode ?? 0,
    headers: (result.headers ?? {}) as Record<string, string>,
    json: result.body ? JSON.parse(result.body) : undefined,
    requestId,
  };
}

const order = (scenario: { parcels: Array<{ id: string; priority: string }> }) =>
  scenario.parcels.map((p) => `${p.id}:${p.priority}`);
const parcel = (scenario: { parcels: Array<{ id: string }> }, id: string) =>
  scenario.parcels.find((p) => p.id === id) as any;

describe("Aceptación de reportes de campo · handler + InMemoryRepo", () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    setRepoForTesting(new InMemoryRepo());
    process.env["INSPECTIONS_TABLE_NAME"] = "test-table";
    logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => logSpy.mockRestore());

  it("sin reportes, el escenario de la sesión coincide con el fixture del contrato", async () => {
    const res = await call(SESSION_SCENARIO, { sessionId: SESSION_A });
    expect(res.status).toBe(200);
    expect(res.json).toEqual(fixture);
    expect(order(res.json)).toEqual(["p01:ALTA", "p02:MEDIA", "p03:BAJA"]);
  });

  it("dos reportes válidos de la misma parcela: manda el último, recalcula y reordena", async () => {
    const first = await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: false, recentHeavyRain: true, drainageLimited: false,
    });
    expect(first.status).toBe(200);
    expect(first.headers["X-Request-Id"]).toBe(first.requestId);
    expect(first.json).toMatchObject({ parcelId: "p03", priority: "MEDIA", reasons: ["RECENT_HEAVY_RAIN"] });

    const afterFirst = (await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json;
    // Empate MEDIA: p02 antes que p03 por id ascendente.
    expect(order(afterFirst)).toEqual(["p01:ALTA", "p02:MEDIA", "p03:MEDIA"]);

    const second = await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: true, recentHeavyRain: false, drainageLimited: false,
    });
    expect(second.status).toBe(200);
    expect(second.json).toMatchObject({
      parcelId: "p03",
      observations: { standingWater: true, recentHeavyRain: false, drainageLimited: false },
      priority: "ALTA",
      reasons: ["STANDING_WATER"],
    });
    expect(Number.isFinite(Date.parse(second.json.reportedAt))).toBe(true);

    const afterSecond = (await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json;
    expect(order(afterSecond)).toEqual(["p01:ALTA", "p03:ALTA", "p02:MEDIA"]);
    expect(parcel(afterSecond, "p03")).toMatchObject({
      observations: { standingWater: true, recentHeavyRain: false, drainageLimited: false },
      priority: "ALTA",
      reasons: ["STANDING_WATER"],
      reportedAt: second.json.reportedAt,
    });
    expect(parcel(afterSecond, "p02")).not.toHaveProperty("reportedAt");
  });

  it("un reporte inválido posterior devuelve 400 INVALID_REPORT y conserva el último válido", async () => {
    const valid = await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: true, recentHeavyRain: false, drainageLimited: false,
    });
    const before = (await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json;

    const invalid = await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: false, recentHeavyRain: "sí", drainageLimited: false,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.json).toMatchObject({ code: "INVALID_REPORT", requestId: invalid.requestId });
    expect(invalid.headers["X-Request-Id"]).toBe(invalid.json.requestId);

    const after = (await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json;
    expect(after).toEqual(before);
    expect(parcel(after, "p03")).toMatchObject({ priority: "ALTA", reportedAt: valid.json.reportedAt });
  });

  it("la sesión B conserva el escenario inicial aunque A haya reportado", async () => {
    await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: true, recentHeavyRain: true, drainageLimited: true,
    });
    await call(REPORT, { sessionId: SESSION_A, parcelId: "p01" }, {
      standingWater: false, recentHeavyRain: false, drainageLimited: false,
    });

    const a = (await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json;
    expect(order(a)).toEqual(["p03:ALTA", "p02:MEDIA", "p01:BAJA"]);

    const b = await call(SESSION_SCENARIO, { sessionId: SESSION_B });
    expect(b.status).toBe(200);
    expect(b.json).toEqual(fixture);
    expect(b.json.parcels.some((p: object) => "reportedAt" in p)).toBe(false);
  });

  it("tras un reporte, programar en A: 201, reintento 200 con el mismo createdAt y una sola fila; B vacía", async () => {
    await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, {
      standingWater: true, recentHeavyRain: false, drainageLimited: false,
    });

    const created = await call(INSPECTION, { sessionId: SESSION_A, parcelId: "p03" });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ parcelId: "p03", status: "PROGRAMADA" });

    const repeated = await call(INSPECTION, { sessionId: SESSION_A, parcelId: "p03" });
    expect(repeated.status).toBe(200);
    expect(repeated.json).toEqual(created.json);

    const listA = await call(INSPECTIONS, { sessionId: SESSION_A });
    expect(listA.json).toEqual({ inspections: [created.json] });

    const listB = await call(INSPECTIONS, { sessionId: SESSION_B });
    expect(listB.status).toBe(200);
    expect(listB.json).toEqual({ inspections: [] });

    // El reporte sigue aplicado: la inspección no altera el escenario de la sesión.
    expect(parcel((await call(SESSION_SCENARIO, { sessionId: SESSION_A })).json, "p03").priority).toBe("ALTA");
  });

  it("misma prioridad, distinta gravedad por details: devuelve ambos detalles y ordena primero la más grave", async () => {
    // Ambas quedan ALTA solo por agua acumulada. Los detalles usan valores de contracts/api-v1.md
    // y son coherentes con los booleanos (waterDays ≠ none ⇔ standingWater, drainage = ok ⇔ !drainageLimited).
    const observations = { standingWater: true, recentHeavyRain: false, drainageLimited: false };
    const mild = { waterDays: "lt1", drainage: "ok", affected: "lt50" };
    const severe = { waterDays: "gt2", drainage: "ok", affected: "almostAll" };

    // La más grave es p03: si el orden fuera solo por id, p02 iría antes.
    const r02 = await call(REPORT, { sessionId: SESSION_A, parcelId: "p02" }, { ...observations, details: mild });
    const r03 = await call(REPORT, { sessionId: SESSION_A, parcelId: "p03" }, { ...observations, details: severe });
    expect(r02.status).toBe(200);
    expect(r03.status).toBe(200);
    expect(r02.json).toMatchObject({ priority: "ALTA", reasons: ["STANDING_WATER"], details: mild });
    expect(r03.json).toMatchObject({ priority: "ALTA", reasons: ["STANDING_WATER"], details: severe });

    const res = await call(SESSION_SCENARIO, { sessionId: SESSION_A });
    expect(res.status).toBe(200);
    expect(res.headers["X-Request-Id"]).toBe(res.requestId);
    const scenario = res.json;
    expect(parcel(scenario, "p02")).toMatchObject({ priority: "ALTA", reasons: ["STANDING_WATER"], details: mild });
    expect(parcel(scenario, "p03")).toMatchObject({ priority: "ALTA", reasons: ["STANDING_WATER"], details: severe });

    const ids = scenario.parcels.map((p: { id: string }) => p.id);
    expect(ids.indexOf("p03")).toBeLessThan(ids.indexOf("p02"));
    expect(scenario.parcels.every((p: { priority: string }) => p.priority === "ALTA")).toBe(true);
    // p01 (catálogo, sin detalle) también es ALTA y queda entre ambas por su gravedad estimada.
    expect(ids).toEqual(["p03", "p01", "p02"]);
    expect(parcel(scenario, "p01")).not.toHaveProperty("details");
  });

  it.each([
    ["reporte con sesión inválida", REPORT, { sessionId: "no-es-uuid", parcelId: "p03" }, { standingWater: true, recentHeavyRain: true, drainageLimited: true }, 400, "INVALID_SESSION"],
    ["reporte de parcela desconocida", REPORT, { sessionId: SESSION_A, parcelId: "zz99" }, { standingWater: true, recentHeavyRain: true, drainageLimited: true }, 404, "PARCEL_NOT_FOUND"],
    ["reporte sin cuerpo", REPORT, { sessionId: SESSION_A, parcelId: "p03" }, undefined, 400, "INVALID_REPORT"],
    ["escenario de sesión inválida", SESSION_SCENARIO, { sessionId: "123" }, undefined, 400, "INVALID_SESSION"],
  ])("%s: X-Request-Id coincide con requestId del cuerpo", async (_label, routeKey, params, body, status, code) => {
    const res = await call(routeKey, params, body);
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ code, message: expect.any(String), requestId: res.requestId });
    expect(res.headers["X-Request-Id"]).toBe(res.requestId);
  });
});
