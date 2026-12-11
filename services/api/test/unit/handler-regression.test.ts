import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { handler } from "../../src/handler";
import { route } from "../../src/router";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

const sessionId = "550e8400-e29b-4d26-a716-446655440000";
const listRoute = "GET /v1/sessions/{sessionId}/inspections";
const putRoute = "PUT /v1/sessions/{sessionId}/inspections/{parcelId}";

function event(routeKey: string): APIGatewayProxyEventV2 {
  return { routeKey, requestContext: { requestId: "req-regression" } } as APIGatewayProxyEventV2;
}

it("health y escenario responden sin configurar DynamoDB", async () => {
  const configuredTable = process.env.INSPECTIONS_TABLE_NAME;
  delete process.env.INSPECTIONS_TABLE_NAME;
  try {
    const health = await handler(event("GET /health"));
    expect(health).toMatchObject({ statusCode: 200, body: '{"status":"ok"}' });
    const scenario = await handler(event("GET /v1/scenario"));
    expect(scenario).toMatchObject({ statusCode: 200 });
  } finally {
    if (configuredTable !== undefined) process.env.INSPECTIONS_TABLE_NAME = configuredTable;
  }
});

it.each(["{}", " "])("rechaza un PUT con cuerpo %j sin escribir la inspección", async (body) => {
  const repo = new InMemoryRepo();
  const request = { method: "PUT", routeKey: putRoute, pathParameters: { sessionId, parcelId: "p01" }, requestId: "req-body" };
  const response = await route({ ...request, body }, repo);
  expect(response.statusCode).toBe(400);
  expect(JSON.parse(response.body).code).toBe("UNEXPECTED_BODY");
  expect(await repo.listBySession(sessionId)).toEqual([]);
});

it("mantiene una sola inspección entre representaciones del mismo UUID", async () => {
  const repo = new InMemoryRepo();
  const put = (id: string) => route({
    method: "PUT", routeKey: putRoute, pathParameters: { sessionId: id, parcelId: "p01" }, requestId: "req-case",
  }, repo);

  const first = await put(sessionId);
  const repeat = await put(sessionId.toUpperCase());
  expect(first.statusCode).toBe(201);
  expect(repeat.statusCode).toBe(200);
  expect(repeat.body).toBe(first.body);
  const list = await route({
    method: "GET", routeKey: listRoute, pathParameters: { sessionId: sessionId.toUpperCase() }, requestId: "req-case",
  }, repo);
  expect(JSON.parse(list.body)).toEqual({ inspections: [JSON.parse(first.body)] });
});

it("conserva el ID y no registra la URL de una ruta sin plantilla", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    const input = event("unmatched");
    Object.assign(input, { routeKey: undefined });
    Object.assign(input.requestContext, { http: { method: "GET", path: "/v1/sessions/" + sessionId } });
    const response = await handler(input);
    expect(response).toMatchObject({ statusCode: 404, headers: { "X-Request-Id": "req-regression" } });
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ route: "unmatched", requestId: "req-regression" });
    expect(log.mock.calls[0][0]).not.toContain(sessionId);
  } finally {
    log.mockRestore();
  }
});

it.each([
  [listRoute, { sessionId: "sesion-invalida" }, 400, "INVALID_SESSION"],
  [putRoute, { sessionId, parcelId: "p99" }, 404, "PARCEL_NOT_FOUND"],
])("registra el código de rechazo de %s sin datos de entrada", async (routeKey, pathParameters, statusCode, errorCode) => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    const result = await handler({ ...event(routeKey), pathParameters });
    expect(result).toMatchObject({ statusCode, headers: { "X-Request-Id": "req-regression" } });
    expect(typeof result === "object" && JSON.parse(result.body ?? "")).toMatchObject({
      code: errorCode, requestId: "req-regression",
    });
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      route: routeKey, requestId: "req-regression", statusCode, errorCode,
    });
    expect(log.mock.calls[0][0]).not.toContain(pathParameters.sessionId);
  } finally {
    log.mockRestore();
  }
});
