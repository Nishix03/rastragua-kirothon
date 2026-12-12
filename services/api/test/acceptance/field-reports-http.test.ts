/**
 * Reportes de campo por HTTP real, sin navegador.
 *
 * Un servidor node:http de prueba envuelve el handler Lambda real con InMemoryRepo.
 * Dos clientes con agentes y conexiones propios hacen de dispositivos distintos:
 * el del agricultor envía el reporte y el de la consola lee la misma sesión.
 * Solo añade lo que aporta el paso por HTTP. Las reglas ya están cubiertas en
 * field-reports-contract.test.ts. Sin AWS.
 */

import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { handler, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixture = require(path.resolve(__dirname, "../../../../contracts/scenario.example.json"));

const SESSION = "7e1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b";
const OTHER = "9f8e7d6c-5b4a-4392-a1b0-c9d8e7f6a5b4";

const ROUTES = [
  "GET /v1/sessions/{sessionId}/scenario",
  "GET /v1/sessions/{sessionId}/inspections",
  "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
  "PUT /v1/sessions/{sessionId}/reports/{parcelId}",
];

/** Traduce la petición a un evento de API Gateway HTTP API v2, como hace el gateway. */
function toEvent(method: string, url: string, body: string, requestId: string): APIGatewayProxyEventV2 {
  const rawPath = new URL(url, "http://local").pathname;
  let routeKey = "$default";
  let pathParameters: Record<string, string> = {};
  for (const route of ROUTES) {
    const [m, template] = route.split(" ");
    const names: string[] = [];
    const re = new RegExp(`^${template.replace(/\{(\w+)\}/g, (_x, n: string) => { names.push(n); return "([^/]+)"; })}$`);
    const match = m === method ? re.exec(rawPath) : null;
    if (match) {
      routeKey = route;
      pathParameters = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(match[i + 1])]));
      break;
    }
  }
  return {
    version: "2.0", routeKey, rawPath, rawQueryString: "", headers: {}, pathParameters,
    requestContext: { requestId, routeKey, stage: "$default", http: { method, path: rawPath } },
    isBase64Encoded: false, body: body || undefined,
  } as unknown as APIGatewayProxyEventV2;
}

interface Client {
  name: string;
  agent: http.Agent;
  sockets: Set<string>;
  request(method: string, p: string, body?: unknown): Promise<{ status: number; requestId: string; json: any }>;
}

function client(name: string, port: number): Client {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const sockets = new Set<string>();
  return {
    name, agent, sockets,
    request(method, p, body) {
      const payload = body === undefined ? "" : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = http.request({
          host: "127.0.0.1", port, path: p, method, agent,
          headers: { "User-Agent": name, ...(payload && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }) },
        }, (res) => {
          sockets.add(`${res.socket.localAddress}:${res.socket.localPort}`);
          let data = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (data += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, requestId: String(res.headers["x-request-id"] ?? ""), json: data ? JSON.parse(data) : undefined }));
        });
        req.on("error", reject);
        req.end(payload);
      });
    },
  };
}

describe("Reportes de campo por HTTP · dos clientes independientes", () => {
  let server: http.Server;
  let farmer: Client;
  let consoleClient: Client;
  let third: Client;
  let counter = 0;
  const seenBy = new Map<string, string>();
  let logSpy: jest.SpyInstance;

  beforeAll(async () => {
    logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    setRepoForTesting(new InMemoryRepo());
    process.env["INSPECTIONS_TABLE_NAME"] = "test-table";
    server = http.createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        const requestId = `http-${++counter}`;
        seenBy.set(requestId, String(req.headers["user-agent"]));
        const result = (await handler(toEvent(req.method ?? "GET", req.url ?? "/", body, requestId))) as APIGatewayProxyStructuredResultV2;
        res.writeHead(result.statusCode ?? 500, result.headers as http.OutgoingHttpHeaders);
        res.end(result.body ?? "");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    farmer = client("celular-agricultor", port);
    consoleClient = client("consola-coordinador", port);
    third = client("otra-sesion", port);
  });

  afterAll(async () => {
    for (const c of [farmer, consoleClient, third]) c.agent.destroy();
    await new Promise((r) => server.close(r));
    logSpy.mockRestore();
  });

  it("el reporte enviado por un cliente se ve en la consola del otro: prioridad, razones y orden", async () => {
    const before = await consoleClient.request("GET", `/v1/sessions/${SESSION}/scenario`);
    expect(before.status).toBe(200);
    expect(before.json).toEqual(fixture);

    const sent = await farmer.request("PUT", `/v1/sessions/${SESSION}/reports/p03`, {
      standingWater: true, recentHeavyRain: true, drainageLimited: false,
    });
    expect(sent.status).toBe(200);
    expect(sent.json).toMatchObject({ parcelId: "p03", priority: "ALTA", reasons: ["STANDING_WATER", "RECENT_HEAVY_RAIN"] });

    const after = await consoleClient.request("GET", `/v1/sessions/${SESSION}/scenario`);
    expect(after.status).toBe(200);
    expect(after.json.parcels.map((p: { id: string; priority: string }) => `${p.id}:${p.priority}`))
      .toEqual(["p01:ALTA", "p03:ALTA", "p02:MEDIA"]);
    expect(after.json.parcels.find((p: { id: string }) => p.id === "p03")).toMatchObject({
      observations: { standingWater: true, recentHeavyRain: true, drainageLimited: false },
      reasons: ["STANDING_WATER", "RECENT_HEAVY_RAIN"],
      reportedAt: sent.json.reportedAt,
    });

    // Fueron dos clientes reales: conexiones distintas, cada respuesta con su propio X-Request-Id.
    expect([...farmer.sockets].some((s) => consoleClient.sockets.has(s))).toBe(false);
    expect(seenBy.get(sent.requestId)).toBe("celular-agricultor");
    expect(seenBy.get(after.requestId)).toBe("consola-coordinador");
    expect(new Set([before.requestId, sent.requestId, after.requestId]).size).toBe(3);
  });

  it("un cliente con otra sesión ve el escenario original y una cola vacía", async () => {
    const other = await third.request("GET", `/v1/sessions/${OTHER}/scenario`);
    expect(other.status).toBe(200);
    expect(other.json).toEqual(fixture);
    const queue = await third.request("GET", `/v1/sessions/${OTHER}/inspections`);
    expect(queue.json).toEqual({ inspections: [] });
  });

  it("programar dos veces desde la consola deja una sola inspección, visible también desde el otro cliente", async () => {
    const first = await consoleClient.request("PUT", `/v1/sessions/${SESSION}/inspections/p03`);
    expect(first.status).toBe(201);
    const again = await consoleClient.request("PUT", `/v1/sessions/${SESSION}/inspections/p03`);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);

    const fromFarmer = await farmer.request("GET", `/v1/sessions/${SESSION}/inspections`);
    expect(fromFarmer.json).toEqual({ inspections: [first.json] });
    const fromOther = await third.request("GET", `/v1/sessions/${OTHER}/inspections`);
    expect(fromOther.json).toEqual({ inspections: [] });
  });

  it("un error por HTTP llega con X-Request-Id igual al requestId del cuerpo", async () => {
    const bad = await farmer.request("PUT", `/v1/sessions/${SESSION}/reports/p03`, { standingWater: "sí" });
    expect(bad.status).toBe(400);
    expect(bad.json).toEqual({ code: "INVALID_REPORT", message: expect.any(String), requestId: bad.requestId });
    // El reporte válido anterior sigue mandando para la consola.
    const still = await consoleClient.request("GET", `/v1/sessions/${SESSION}/scenario`);
    expect(still.json.parcels.find((p: { id: string }) => p.id === "p03").priority).toBe("ALTA");
  });
});
