import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { route, RouterRequest } from "../../src/router";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";
import { buildSessionScenario, SCENARIO } from "../../src/domain/catalog";

const SESSION = "550e8400-e29b-4d26-a716-446655440000";
const OTHER = "661f9511-f30c-4e37-b827-557766551111";
const ALL_TRUE = { standingWater: true, recentHeavyRain: true, drainageLimited: true };
const ALL_FALSE = { standingWater: false, recentHeavyRain: false, drainageLimited: false };

function report(parcelId: string, body: unknown, sessionId = SESSION): RouterRequest {
  return {
    method: "PUT",
    routeKey: "PUT /v1/sessions/{sessionId}/reports/{parcelId}",
    pathParameters: { sessionId, parcelId },
    body: typeof body === "string" ? body : JSON.stringify(body),
    requestId: "req-report",
  };
}
function sessionScenario(sessionId = SESSION): RouterRequest {
  return {
    method: "GET",
    routeKey: "GET /v1/sessions/{sessionId}/scenario",
    pathParameters: { sessionId },
    body: null,
    requestId: "req-scenario",
  };
}

describe("PUT /v1/sessions/{sessionId}/reports/{parcelId}", () => {
  it("solo muestra al cosechador del último reporte en su sesión", async () => {
    const repo = new InMemoryRepo();
    const reporter = { name: "María León", id: "14a3d72f-eaec-4e30-95af-ec26452fa820" };
    for (const bad of [null, { ...reporter, id: "123" }, { ...reporter, name: "Ana" }, { ...reporter, extra: true }]) {
      expect((await route(report("p03", { ...ALL_TRUE, reporter: bad }), repo, repo)).statusCode).toBe(400);
    }
    const saved = await route(report("p03", { ...ALL_TRUE, reporter }), repo, repo);
    expect(JSON.parse(saved.body).reporter).toEqual(reporter);
    expect((await route(sessionScenario(), repo, repo)).body).toContain(reporter.id);
    expect((await route(sessionScenario(OTHER), repo, repo)).body).not.toContain(reporter.name);
    await route(report("p03", ALL_FALSE), repo, repo);
    expect((await route(sessionScenario(), repo, repo)).body).not.toContain(reporter.id);
  });

  it("guarda el reporte y devuelve la prioridad recalculada", async () => {
    const repo = new InMemoryRepo();
    const res = await route(report("p03", ALL_TRUE), repo, repo);
    expect(res.statusCode).toBe(200);
    expect(res.headers["X-Request-Id"]).toBe("req-report");
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({
      parcelId: "p03",
      observations: ALL_TRUE,
      priority: "ALTA",
      reasons: ["STANDING_WATER", "RECENT_HEAVY_RAIN", "DRAINAGE_LIMITED"],
    });
    expect(Number.isFinite(Date.parse(body.reportedAt))).toBe(true);
  });

  it.each([
    ["sin cuerpo", null],
    ["JSON inválido", "{"],
    ["falta una observación", JSON.stringify({ standingWater: true, recentHeavyRain: true })],
    ["valor no booleano", JSON.stringify({ ...ALL_TRUE, drainageLimited: "sí" })],
    ["clave extra", JSON.stringify({ ...ALL_TRUE, note: "x" })],
    ["arreglo", JSON.stringify([true, true, true])],
  ])("rechaza %s con 400 INVALID_REPORT", async (_label, body) => {
    const repo = new InMemoryRepo();
    const res = await route({ ...report("p01", ALL_TRUE), body: body as string | null }, repo, repo);
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toMatchObject({ code: "INVALID_REPORT", requestId: "req-report" });
  });

  it("rechaza sesión inválida con 400 y parcela desconocida con 404", async () => {
    const repo = new InMemoryRepo();
    expect((await route(report("p01", ALL_TRUE, "no-uuid"), repo, repo)).statusCode).toBe(400);
    const unknown = await route(report("zz99", ALL_TRUE), repo, repo);
    expect(unknown.statusCode).toBe(404);
    expect(JSON.parse(unknown.body).code).toBe("PARCEL_NOT_FOUND");
  });
});

describe("GET /v1/sessions/{sessionId}/scenario", () => {
  it("sin reportes coincide con el escenario del catálogo", async () => {
    const repo = new InMemoryRepo();
    const res = await route(sessionScenario(), repo, repo);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual(SCENARIO);
  });

  it("aplica el último reporte, reordena la cola y marca reportedAt", async () => {
    const repo = new InMemoryRepo();
    await route(report("p01", ALL_FALSE), repo, repo);
    await route(report("p03", { ...ALL_FALSE, recentHeavyRain: true }), repo, repo);
    await route(report("p03", ALL_TRUE), repo, repo);

    const body = JSON.parse((await route(sessionScenario(), repo, repo)).body);
    expect(body.simulated).toBe(true);
    expect(body.parcels.map((p: { id: string; priority: string }) => `${p.id}:${p.priority}`))
      .toEqual(["p03:ALTA", "p02:MEDIA", "p01:BAJA"]);
    const p03 = body.parcels.find((p: { id: string }) => p.id === "p03");
    expect(p03.observations).toEqual(ALL_TRUE);
    expect(typeof p03.reportedAt).toBe("string");
    expect(body.parcels.find((p: { id: string }) => p.id === "p02")).not.toHaveProperty("reportedAt");
  });

  it("aísla los reportes por sesión y no los mezcla con las inspecciones", async () => {
    const repo = new InMemoryRepo();
    await route(report("p03", ALL_TRUE), repo, repo);

    const other = JSON.parse((await route(sessionScenario(OTHER), repo, repo)).body);
    expect(other).toEqual(SCENARIO);
    const inspections = await route({ ...sessionScenario(), routeKey: "GET /v1/sessions/{sessionId}/inspections" }, repo, repo);
    expect(JSON.parse(inspections.body)).toEqual({ inspections: [] });
  });

  it("rechaza sesión inválida con 400", async () => {
    const repo = new InMemoryRepo();
    expect((await route(sessionScenario("abc"), repo, repo)).statusCode).toBe(400);
  });
});

describe("detalle del reporte", () => {
  const WORST = { waterDays: "gt2", drainage: "broken", affected: "almostAll" };

  it("acepta el detalle coherente, lo devuelve y lo aplica al escenario", async () => {
    const repo = new InMemoryRepo();
    const res = await route(report("p03", { ...ALL_TRUE, details: WORST }), repo, repo);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ parcelId: "p03", details: WORST, priority: "ALTA" });
    const body = JSON.parse((await route(sessionScenario(), repo, repo)).body);
    expect(body.parcels.find((p: { id: string }) => p.id === "p03").details).toEqual(WORST);
  });

  it("dentro de la misma prioridad ordena primero la parcela más grave", async () => {
    const repo = new InMemoryRepo();
    // p01 sigue en ALTA con agua de menos de un día; p03 pasa a ALTA con agua de más de dos días.
    await route(report("p01", { ...ALL_TRUE, details: { waterDays: "lt1", drainage: "slow", affected: "lt50" } }), repo, repo);
    await route(report("p03", { ...ALL_TRUE, details: WORST }), repo, repo);
    const body = JSON.parse((await route(sessionScenario(), repo, repo)).body);
    expect(body.parcels.map((p: { id: string }) => p.id)).toEqual(["p03", "p01", "p02"]);
  });

  it.each([
    ["agua sin duración coherente", { ...ALL_TRUE, details: { ...WORST, waterDays: "none" } }],
    ["drenaje sin estado coherente", { ...ALL_TRUE, details: { ...WORST, drainage: "ok" } }],
    ["valor desconocido", { ...ALL_TRUE, details: { ...WORST, affected: "mucho" } }],
    ["clave extra en el detalle", { ...ALL_TRUE, details: { ...WORST, foto: "x" } }],
    ["detalle incompleto", { ...ALL_TRUE, details: { waterDays: "gt2", drainage: "broken" } }],
  ])("rechaza %s con 400 INVALID_REPORT", async (_label, body) => {
    const repo = new InMemoryRepo();
    const res = await route(report("p03", body), repo, repo);
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe("INVALID_REPORT");
  });

  it("el repositorio en memoria guarda y recupera el detalle", async () => {
    const repo = new InMemoryRepo();
    const saved = await repo.saveReport(SESSION, "p02", { observations: ALL_TRUE, details: WORST as never });
    expect(saved.details).toEqual(WORST);
    expect((await repo.listReports(SESSION))[0].details).toEqual(WORST);
  });
});

describe("buildSessionScenario", () => {
  it("con reportes repetidos de una parcela usa el más reciente", () => {
    const scenario = buildSessionScenario([
      { parcelId: "p02", observations: ALL_TRUE, reportedAt: "2026-12-11T10:00:00.000Z" },
      { parcelId: "p02", observations: ALL_FALSE, reportedAt: "2026-12-11T11:00:00.000Z" },
    ]);
    expect(scenario.parcels.find((p) => p.id === "p02")).toMatchObject({ priority: "BAJA", reasons: ["NO_SIGNALS"] });
  });
});

describe("DynamoRepo", () => {
  const send = jest.fn();
  beforeEach(() => {
    send.mockReset();
    jest.resetModules();
  });

  it("separa reportes (REPORT#) de inspecciones (PARCEL#) en la misma partición", async () => {
    jest.doMock("@aws-sdk/lib-dynamodb", () => ({
      ...jest.requireActual("@aws-sdk/lib-dynamodb"),
      DynamoDBDocumentClient: { from: () => ({ send }) },
    }));
    const { DynamoRepo } = await import("../../src/infra/DynamoRepo");
    const lib = await import("@aws-sdk/lib-dynamodb");
    send.mockResolvedValue({ Items: [] });
    const repo = new DynamoRepo("tabla");

    await repo.saveReport(SESSION, "p03", { observations: ALL_TRUE });
    await repo.listReports(SESSION);
    await repo.listBySession(SESSION);

    const [put, reports, inspections] = send.mock.calls.map(([command]) => command);
    expect(put).toBeInstanceOf(lib.PutCommand);
    expect(put.input.Item).toMatchObject({ pk: `SESSION#${SESSION}`, sk: "REPORT#p03", ...ALL_TRUE });
    expect(typeof put.input.Item.expiresAt).toBe("number");
    expect(put.input).not.toHaveProperty("ConditionExpression");
    expect(reports).toBeInstanceOf(lib.QueryCommand);
    expect(reports.input.ExpressionAttributeValues).toEqual({ ":pk": `SESSION#${SESSION}`, ":prefix": "REPORT#" });
    expect(inspections.input.ExpressionAttributeValues).toEqual({ ":pk": `SESSION#${SESSION}`, ":prefix": "PARCEL#" });
  });

  it("guarda el detalle como atributos y lo reconstruye al leer", async () => {
    jest.doMock("@aws-sdk/lib-dynamodb", () => ({
      ...jest.requireActual("@aws-sdk/lib-dynamodb"),
      DynamoDBDocumentClient: { from: () => ({ send }) },
    }));
    const { DynamoRepo } = await import("../../src/infra/DynamoRepo");
    const details = { waterDays: "1to2", drainage: "slow", affected: "gte50" } as const;
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({
      Items: [{ parcelId: "p02", ...ALL_TRUE, ...details, reportedAt: "2026-12-11T15:00:00.000Z", expiresAt: 4102444800 }],
    });
    const repo = new DynamoRepo("tabla");
    await repo.saveReport(SESSION, "p02", { observations: ALL_TRUE, details });
    expect(send.mock.calls[0][0].input.Item).toMatchObject(details);
    expect(await repo.listReports(SESSION)).toEqual([
      { parcelId: "p02", observations: ALL_TRUE, details, reportedAt: "2026-12-11T15:00:00.000Z" },
    ]);
  });

  it("referencia los comandos importados", () => {
    expect(PutCommand).toBeDefined();
    expect(QueryCommand).toBeDefined();
  });
});
