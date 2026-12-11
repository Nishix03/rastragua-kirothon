/**
 * Aceptación preparada para los handlers de Surco y WhatsApp de la rama de Álvaro
 * (`codex/surco-voice-whatsapp`). Mientras esos handlers no estén en `main`, la suite
 * se omite. Al integrarlos se activa sola.
 *
 * Solo cubre lo que faltaba en test/unit/surco*.test.ts y whatsapp.test.ts de esa rama:
 * fallo de transcripción, continuidad por texto, contexto real de la sesión con InMemoryRepo,
 * que el chat no programa inspecciones, y fallo de entrega sin perder la inspección.
 * Usa simuladores (jest.fn) y el handler v1 real. Sin AWS ni proveedores.
 */

import fs from "fs";
import path from "path";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { buildSessionScenario } from "../../src/domain/catalog";
import { handler as v1, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

const SRC = path.resolve(__dirname, "../../src");
const SURCO = path.join(SRC, "surco/handler.ts");
const WHATSAPP = path.join(SRC, "whatsapp/handler.ts");
export const SURCO_HANDLERS_PRESENT = fs.existsSync(SURCO) && fs.existsSync(WHATSAPP);

const SESSION = "5c9e2f4a-1b3d-4e6f-8a7b-9c0d1e2f3a4b";
const OTHER = "6d0f3a5b-2c4e-4f70-9b8c-0d1e2f3a4b5c";

async function http(routeKey: string, params: Record<string, string>, body?: unknown) {
  const requestId = `req-int-${Math.random().toString(36).slice(2, 10)}`;
  const [method, template] = routeKey.split(" ");
  const rawPath = template.replace(/\{(\w+)\}/g, (_m, k: string) => params[k] ?? "");
  const event = {
    version: "2.0", routeKey, rawPath, rawQueryString: "", headers: {}, pathParameters: params,
    requestContext: { requestId, routeKey, stage: "$default", http: { method, path: rawPath } },
    isBase64Encoded: false, body: body === undefined ? undefined : JSON.stringify(body),
  } as unknown as APIGatewayProxyEventV2;
  const res = (await v1(event)) as APIGatewayProxyStructuredResultV2;
  return { status: res.statusCode, json: JSON.parse(res.body as string) };
}

function surcoEvent(route: "chat" | "transcribe", body: unknown, requestId: string) {
  return {
    routeKey: `POST /v1/surco/${route}`,
    body: JSON.stringify(body),
    requestContext: {
      requestId,
      authorizer: { jwt: { claims: { iss: "pilot", sub: "coordinador-1", surco_session_id: SESSION }, scopes: null } },
    },
  };
}

const run = SURCO_HANDLERS_PRESENT ? describe : describe.skip;

run("Aceptación preparada · Surco y WhatsApp con simuladores", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const surcoModule = () => require(SURCO);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const whatsappModule = () => require(WHATSAPP);

  let repo: InMemoryRepo;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    repo = new InMemoryRepo();
    setRepoForTesting(repo);
    process.env["INSPECTIONS_TABLE_NAME"] = "test-table";
    logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => logSpy.mockRestore());

  function surco() {
    const deps = {
      // Contexto real de la sesión: los mismos datos que sirve la API v1.
      readContext: jest.fn(async (sessionId: string) => ({
        scenario: buildSessionScenario(await repo.listReports(sessionId)),
        inspections: await repo.listBySession(sessionId),
      })),
      invokeRuntime: jest.fn().mockResolvedValue("La Parcela 03 va primero."),
      getVoiceKey: jest.fn().mockResolvedValue("fake-test-key"),
      transcribe: jest.fn().mockRejectedValue(new Error("simulador: el proveedor no transcribió")),
      synthesize: jest.fn(),
      hasSpeechVoice: () => false,
      now: () => Date.parse("2026-12-11T15:00:00Z"),
    };
    return { deps, handle: surcoModule().createSurcoHandler(deps) };
  }

  it("el chat recibe el escenario de la sesión con su reporte y nunca el contexto enviado por el navegador", async () => {
    await http("PUT /v1/sessions/{sessionId}/reports/{parcelId}", { sessionId: SESSION, parcelId: "p03" },
      { standingWater: true, recentHeavyRain: true, drainageLimited: true });
    await http("PUT /v1/sessions/{sessionId}/reports/{parcelId}", { sessionId: OTHER, parcelId: "p02" },
      { standingWater: false, recentHeavyRain: false, drainageLimited: false });
    const { deps, handle } = surco();

    const forged = { scenario: { parcels: [{ id: "p99", priority: "ALTA" }] }, inspections: [] };
    const res = await handle(surcoEvent("chat", { message: "¿Qué reviso primero?", sessionId: SESSION, context: forged }, "req-ctx"));

    expect(res.statusCode).toBe(200);
    expect(res.headers["X-Request-Id"]).toBe("req-ctx");
    expect(deps.readContext).toHaveBeenCalledWith(SESSION);
    const context = deps.invokeRuntime.mock.calls[0][2];
    const expected = (await http("GET /v1/sessions/{sessionId}/scenario", { sessionId: SESSION })).json;
    expect(context.scenario).toEqual(expected);
    expect(context.scenario.parcels.map((p: { id: string }) => p.id)).not.toContain("p99");
    // El reporte de la otra sesión (p02 en BAJA) no entra.
    expect(context.scenario.parcels.find((p: { id: string }) => p.id === "p02").priority).toBe("MEDIA");
  });

  it("el chat no programa inspecciones: solo el PUT de v1, tras la confirmación, las crea", async () => {
    const { handle } = surco();
    const res = await handle(surcoEvent("chat", { message: "Programa la inspección de la Parcela 01", sessionId: SESSION }, "req-no-write"));
    expect(res.statusCode).toBe(200);
    expect(await repo.listBySession(SESSION)).toEqual([]);

    const confirmed = await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" });
    expect(confirmed.status).toBe(201);
    const repeated = await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" });
    expect(repeated.status).toBe(200);
    expect(await repo.listBySession(SESSION)).toEqual([confirmed.json]);
  });

  it("fallo de transcripción: 502 con requestId y sin llamar al agente; después el chat por texto sigue en la misma conversación", async () => {
    const { deps, handle } = surco();
    await handle(surcoEvent("chat", { message: "Hola", sessionId: SESSION }, "req-before"));
    const audio = Buffer.from("audio-simulado").toString("base64");

    const failed = await handle(surcoEvent("transcribe", { mimeType: "audio/webm", audioBase64: audio }, "req-stt"));
    expect(failed.statusCode).toBe(502);
    expect(failed.headers["X-Request-Id"]).toBe("req-stt");
    const body = JSON.parse(failed.body);
    expect(body.requestId).toBe("req-stt");
    // [PENDIENTE] La propuesta pide TRANSCRIPTION_FAILED; la rama de Álvaro usa SURCO_PROVIDER_ERROR.
    expect(["TRANSCRIPTION_FAILED", "SURCO_PROVIDER_ERROR"]).toContain(body.code);
    expect(deps.transcribe).toHaveBeenCalledTimes(1);
    expect(deps.invokeRuntime).toHaveBeenCalledTimes(1);

    const text = await handle(surcoEvent("chat", { message: "¿Qué parcela reviso primero?", sessionId: SESSION }, "req-after"));
    expect(text.statusCode).toBe(200);
    expect(JSON.parse(text.body).text.length).toBeGreaterThan(0);
    const [before, after] = deps.invokeRuntime.mock.calls;
    expect(after[0]).toBe(before[0]); // mismo identificador de conversación
  });

  it("WhatsApp: un fallo de entrega no se reintenta y deja la inspección registrada en v1", async () => {
    const created = await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" });
    expect(created.status).toBe(201);

    const send = jest.fn().mockResolvedValue({ status: "REJECTED" });
    const deps = {
      loadTarget: jest.fn().mockResolvedValue({ sessionIds: [SESSION], phoneNumbers: ["+12025550101"] }),
      loadSender: jest.fn().mockResolvedValue(send),
      claimDelivery: jest.fn().mockResolvedValue(true),
      saveOutcome: jest.fn().mockResolvedValue(undefined),
      releaseDelivery: jest.fn(),
      now: Date.now,
      log: jest.fn(),
    };
    const notify = whatsappModule().createWhatsAppHandler(deps);
    const record = {
      eventName: "INSERT",
      dynamodb: {
        SequenceNumber: "1",
        NewImage: {
          pk: { S: `SESSION#${SESSION}` }, sk: { S: "PARCEL#p01" }, parcelId: { S: "p01" },
          status: { S: "PROGRAMADA" }, createdAt: { S: created.json.createdAt },
          expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
        },
      },
    };

    await expect(notify({ Records: [record] })).resolves.toEqual({ batchItemFailures: [] });
    expect(send).toHaveBeenCalledTimes(1);
    expect(deps.saveOutcome).toHaveBeenCalledWith(expect.stringMatching(/^INSPECTION#/), { status: "REJECTED" });
    expect(deps.releaseDelivery).not.toHaveBeenCalled();

    const after = await http("GET /v1/sessions/{sessionId}/inspections", { sessionId: SESSION });
    expect(after.json).toEqual({ inspections: [created.json] });
  });
});

describe("Estado de la integración de Surco y WhatsApp", () => {
  it("registra si los handlers están en este árbol", () => {
    expect(typeof SURCO_HANDLERS_PRESENT).toBe("boolean");
  });
});
