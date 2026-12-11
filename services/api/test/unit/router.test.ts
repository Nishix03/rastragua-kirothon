import { route, RouterRequest } from "../../src/router";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

const VALID_SESSION = "550e8400-e29b-4d26-a716-446655440000";
const VALID_SESSION_2 = "661f9511-f30c-4e37-b827-557766551111";
const KNOWN_PARCEL = "p01";
const UNKNOWN_PARCEL = "zz99";
const INVALID_SESSION = "not-a-uuid";
const REQUEST_ID = "test-req-001";

function req(overrides: Partial<RouterRequest>): RouterRequest {
  return {
    method: "GET",
    routeKey: "GET /health",
    pathParameters: {},
    body: null,
    requestId: REQUEST_ID,
    ...overrides,
  };
}

describe("GET /health", () => {
  it("devuelve 200 y {status: ok}", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /health" }), repo);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: "ok" });
  });

  it("incluye X-Request-Id en las cabeceras", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /health" }), repo);
    expect(res.headers["X-Request-Id"]).toBe(REQUEST_ID);
  });
});

describe("GET /v1/scenario", () => {
  it("devuelve 200 con scenarioId, name, simulated y parcels", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/scenario" }), repo);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveProperty("scenarioId");
    expect(body).toHaveProperty("name");
    expect(body).toHaveProperty("simulated", true);
    expect(Array.isArray(body.parcels)).toBe(true);
  });

  it("cada parcela tiene las claves exactas del contrato", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/scenario" }), repo);
    const { parcels } = JSON.parse(res.body);
    for (const p of parcels) {
      expect(p).toHaveProperty("id");
      expect(p).toHaveProperty("name");
      expect(p).toHaveProperty("crop");
      expect(p).toHaveProperty("observations");
      expect(p).toHaveProperty("priority");
      expect(p).toHaveProperty("reasons");
    }
  });

  it("el primer elemento tiene prioridad ALTA", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/scenario" }), repo);
    const { parcels } = JSON.parse(res.body);
    expect(parcels[0].priority).toBe("ALTA");
  });

  it("el último elemento tiene prioridad BAJA", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/scenario" }), repo);
    const { parcels } = JSON.parse(res.body);
    expect(parcels[parcels.length - 1].priority).toBe("BAJA");
  });

  it("reasons contiene al menos un elemento por parcela", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/scenario" }), repo);
    const { parcels } = JSON.parse(res.body);
    for (const p of parcels) {
      expect(p.reasons.length).toBeGreaterThan(0);
    }
  });
});

describe("GET /v1/sessions/{sessionId}/inspections", () => {
  it("devuelve cola vacía para una sesión nueva", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        pathParameters: { sessionId: VALID_SESSION },
      }),
      repo
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ inspections: [] });
  });

  it("devuelve 400 con INVALID_SESSION para UUID inválido", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        pathParameters: { sessionId: INVALID_SESSION },
      }),
      repo
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe("INVALID_SESSION");
  });
});

describe("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", () => {
  it("primer alta devuelve 201 con la inspección", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.parcelId).toBe(KNOWN_PARCEL);
    expect(body.status).toBe("PROGRAMADA");
    expect(typeof body.createdAt).toBe("string");
  });

  it("reintento devuelve 200 y conserva el mismo createdAt", async () => {
    const repo = new InMemoryRepo();
    const r = req({
      method: "PUT",
      routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
      pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
    });
    const first = await route(r, repo);
    const second = await route(r, repo);

    expect(second.statusCode).toBe(200);
    expect(JSON.parse(second.body).createdAt).toBe(JSON.parse(first.body).createdAt);
  });

  it("la lectura devuelve exactamente una fila tras el alta", async () => {
    const repo = new InMemoryRepo();
    await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    const list = await route(
      req({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        pathParameters: { sessionId: VALID_SESSION },
      }),
      repo
    );
    expect(JSON.parse(list.body).inspections).toHaveLength(1);
  });

  it("aislamiento: una segunda sesión tiene cola vacía", async () => {
    const repo = new InMemoryRepo();
    await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    const list = await route(
      req({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        pathParameters: { sessionId: VALID_SESSION_2 },
      }),
      repo
    );
    expect(JSON.parse(list.body).inspections).toHaveLength(0);
  });

  it("devuelve 400 para UUID de sesión inválido", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: INVALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe("INVALID_SESSION");
  });

  it("devuelve 404 para parcela desconocida", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: UNKNOWN_PARCEL },
      }),
      repo
    );
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).code).toBe("PARCEL_NOT_FOUND");
  });

  it("devuelve 400 cuando se envía cuerpo inesperado", async () => {
    const repo = new InMemoryRepo();
    const res = await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
        body: '{"extra":"field"}',
      }),
      repo
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe("UNEXPECTED_BODY");
  });
});

describe("Vencimiento de datos en InMemoryRepo", () => {
  it("un registro vencido se trata como inexistente — nueva alta devuelve 201", async () => {
    const repo = new InMemoryRepo();
    await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    repo.expireForTest(VALID_SESSION, KNOWN_PARCEL);

    const res = await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    expect(res.statusCode).toBe(201);
  });

  it("un registro vencido no aparece en la lectura", async () => {
    const repo = new InMemoryRepo();
    await route(
      req({
        method: "PUT",
        routeKey: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
        pathParameters: { sessionId: VALID_SESSION, parcelId: KNOWN_PARCEL },
      }),
      repo
    );
    repo.expireForTest(VALID_SESSION, KNOWN_PARCEL);

    const list = await route(
      req({
        routeKey: "GET /v1/sessions/{sessionId}/inspections",
        pathParameters: { sessionId: VALID_SESSION },
      }),
      repo
    );
    expect(JSON.parse(list.body).inspections).toHaveLength(0);
  });
});

describe("Ruta desconocida", () => {
  it("devuelve 404 con NOT_FOUND", async () => {
    const repo = new InMemoryRepo();
    const res = await route(req({ routeKey: "GET /v1/unknown" }), repo);
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).code).toBe("NOT_FOUND");
  });
});
