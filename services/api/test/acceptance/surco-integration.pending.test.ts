/**
 * Aceptación de las rutas de Surco y de WhatsApp sobre los handlers reales de Álvaro
 * (`codex/surco-voice-whatsapp`), con proveedores simulados (jest.fn). Sin AWS ni red.
 *
 * Mientras `src/surco/handler.ts` y `src/whatsapp/handler.ts` no estén en `main`,
 * la suite se omite. Al integrarlos se activa sola.
 *
 * 1. Reproduce cada ejemplo de contracts/examples/surco/ y exige su estado, su código,
 *    su X-Request-Id y los campos implementados. Los campos de `pendingFields`, si
 *    aparecen, deben coincidir con el ejemplo.
 * 2. Casos de integración con el handler v1 real e InMemoryRepo: contexto de la sesión,
 *    chat sin escritura, continuidad por texto y fallo de entrega.
 */

import fs from "fs";
import path from "path";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { buildSessionScenario } from "../../src/domain/catalog";
import { handler as v1, setRepoForTesting } from "../../src/handler";
import { InMemoryRepo } from "../../src/infra/InMemoryRepo";

const SRC = path.resolve(__dirname, "../../src");
const SURCO = path.join(SRC, "surco/handler.ts");
const QUOTA = path.join(SRC, "surco/demo-quota.ts");
const WHATSAPP = path.join(SRC, "whatsapp/handler.ts");
export const SURCO_HANDLERS_PRESENT = fs.existsSync(SURCO) && fs.existsSync(WHATSAPP);

const DIR = path.resolve(__dirname, "../../../../contracts/examples/surco");
const load = (name: string) => JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));
const EXAMPLES = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
const SURCO_EXAMPLES = EXAMPLES.filter((f) => !f.startsWith("whatsapp-"));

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

/** Evento de Surco a partir de la petición de un ejemplo. */
function eventFrom(ex: any, request: any, requestId: string) {
  const auth = ex.auth.type === "jwt"
    ? { jwt: { claims: { ...ex.auth.claims }, scopes: null } }
    : undefined;
  return {
    routeKey: `${request.method} ${request.path}`,
    body: JSON.stringify(request.body),
    headers: request.headers,
    requestContext: { requestId, authorizer: auth, http: ex.auth.sourceIp ? { sourceIp: ex.auth.sourceIp } : undefined },
  };
}

const run = SURCO_HANDLERS_PRESENT ? describe : describe.skip;

run("Aceptación de Surco y WhatsApp sobre los handlers reales", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const surcoModule = () => require(SURCO);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const quotaModule = () => require(QUOTA);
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

  /** Simuladores configurados por el bloque `simulated` del ejemplo. */
  function surcoFor(ex: any, answer?: string) {
    const sim = ex.simulated ?? {};
    const consumeQuota = sim.quotaExhausted
      ? jest.fn().mockImplementation(async (_route: string, _ip: string, nowMs: number) => {
          const now = Math.floor(nowMs / 1000);
          throw new (quotaModule().DemoQuotaExceeded)((Math.floor(now / 86400) + 1) * 86400 - now);
        })
      : jest.fn().mockResolvedValue(undefined);
    const deps = {
      readContext: jest.fn(async (sessionId: string) => ({
        scenario: buildSessionScenario(await repo.listReports(sessionId)),
        inspections: await repo.listBySession(sessionId),
      })),
      invokeRuntime: sim.agentFails ? jest.fn().mockRejectedValue(new Error("simulador: AgentCore")) : jest.fn().mockResolvedValue(answer ?? "Respuesta simulada."),
      getVoiceKey: jest.fn().mockResolvedValue(sim.voiceKey ?? "fake-test-key"),
      transcribe: sim.transcriptionFails ? jest.fn().mockRejectedValue(new Error("simulador: ElevenLabs")) : jest.fn().mockResolvedValue("Texto simulado"),
      synthesize: jest.fn().mockResolvedValue(Buffer.from(sim.audio ?? "ID3")),
      hasSpeechVoice: () => true,
      now: () => Date.parse(sim.now ?? "2026-12-11T15:00:00Z"),
      demo: { allowedOrigins: [ex.auth.origin ?? "https://rastragua.example"], consumeQuota },
    };
    return { deps, handle: surcoModule().createSurcoHandler(deps) };
  }

  async function replay(ex: any, request: any, expected: any, answer?: string) {
    const { deps, handle } = surcoFor(ex, answer);
    const res = await handle(eventFrom(ex, request, expected.headers["X-Request-Id"]));
    expect(res.statusCode).toBe(expected.status);
    expect(res.headers["X-Request-Id"]).toBe(expected.headers["X-Request-Id"]);
    expect(res.headers["Content-Type"]).toBe(expected.headers["Content-Type"]);
    if (expected.headers["Retry-After"]) expect(res.headers["Retry-After"]).toBe(expected.headers["Retry-After"]);
    return { res, deps };
  }

  describe("Ejemplos del contrato", () => {
    it.each(SURCO_EXAMPLES)("%s", async (file) => {
      const ex = load(file);
      const chatAnswer = ex.response.body?.text ?? load(ex.after ?? file).response?.body?.text;
      const { res, deps } = await replay(ex, ex.request, ex.response, chatAnswer);

      if (ex.response.status >= 400) {
        expect(JSON.parse(res.body)).toEqual(ex.response.body);
      } else if (ex.response.headers["Content-Type"] === "audio/mpeg") {
        expect(res.isBase64Encoded).toBe(true);
        expect(res.body).toBe(ex.response.bodyBase64);
      } else {
        const body = JSON.parse(res.body);
        const pending: string[] = ex.implementation.pendingFields ?? [];
        for (const [key, value] of Object.entries(ex.response.body)) {
          if (pending.includes(key) && !(key in body)) continue; // Pendiente de Álvaro: se exige cuando aparezca.
          expect(body[key]).toEqual(value);
        }
        if (ex.request.body.sessionId) expect(deps.readContext).toHaveBeenCalledWith(ex.request.body.sessionId);
      }
      if (ex.tampered) await replay(ex, ex.tampered.request, ex.tampered.response).then(({ res: t }) =>
        expect(JSON.parse(t.body)).toEqual(ex.tampered.response.body));
      // Ningún rechazo previo a la cuota la consume ni llama al proveedor.
      if (file.startsWith("demo-") || file === "transcription-invalid-audio.json") {
        expect(deps.transcribe).not.toHaveBeenCalled();
        expect(deps.demo.consumeQuota).not.toHaveBeenCalled();
      }
    });

    it.each(SURCO_EXAMPLES.filter((f) => load(f).implementation.status === "PARCIAL"))(
      "%s: los campos marcados como pendientes siguen ausentes (si aparecen, el ejemplo pasa a IMPLEMENTADO)",
      async (file) => {
        const ex = load(file);
        const { handle } = surcoFor(ex, ex.response.body.text);
        const body = JSON.parse((await handle(eventFrom(ex, ex.request, "req-gap"))).body);
        const missing = ex.implementation.pendingFields.filter((f: string) => !(f in body));
        expect(missing).toEqual(ex.implementation.pendingFields);
      }
    );

    function whatsappDeps(consent: any, outcome: any) {
      const claims = new Set<string>();
      const send = jest.fn().mockResolvedValue(outcome);
      const deps = {
        loadTarget: jest.fn().mockResolvedValue({ sessionIds: consent.sessionIds, phoneNumbers: consent.phoneNumbers }),
        loadSender: jest.fn().mockResolvedValue(send),
        claimDelivery: jest.fn(async (key: string) => (claims.has(key) ? false : (claims.add(key), true))),
        saveOutcome: jest.fn().mockResolvedValue(undefined),
        releaseDelivery: jest.fn(),
        now: () => Date.parse("2026-12-11T15:10:00Z"),
        log: jest.fn(),
      };
      return { deps, send, notify: whatsappModule().createWhatsAppHandler(deps) };
    }
    const streamRecord = (r: any, seq: string) => ({
      eventName: r.eventName,
      dynamodb: {
        SequenceNumber: seq,
        NewImage: {
          pk: { S: r.keys.pk }, sk: { S: r.keys.sk }, parcelId: { S: r.keys.sk.replace("PARCEL#", "") },
          status: { S: r.status }, createdAt: { S: r.createdAt },
          expiresAt: { N: String(Math.floor(Date.parse(r.createdAt) / 1000) + 86400) },
        },
      },
    });

    it("whatsapp-inspection-scheduled.json: un aviso y ninguno al repetir el stream", async () => {
      const ex = load("whatsapp-inspection-scheduled.json");
      const { deps, send, notify } = whatsappDeps(ex.consent, { status: "ACCEPTED", messageId: "msg-1" });
      await notify({ Records: [streamRecord(ex.streamRecord, "1")] });
      await notify({ Records: [streamRecord(ex.streamRecord, "1")] });
      expect(send).toHaveBeenCalledTimes(ex.delivery.sends + ex.repeat.streamReplaySends);
      expect(deps.saveOutcome).toHaveBeenCalledWith(expect.stringMatching(/^INSPECTION#[0-9a-f]{64}$/), { status: "ACCEPTED", messageId: "msg-1" });
    });

    it("whatsapp-delivery-failed.json: REJECTED sin reintento", async () => {
      const ex = load("whatsapp-delivery-failed.json");
      const { deps, notify } = whatsappDeps(ex.consent, { status: ex.delivery.providerResult });
      await expect(notify({ Records: [streamRecord(ex.streamRecord, "1")] })).resolves.toEqual({ batchItemFailures: [] });
      expect(deps.saveOutcome).toHaveBeenCalledWith(expect.any(String), { status: "REJECTED" });
      expect(deps.releaseDelivery).not.toHaveBeenCalled();
    });
  });

  describe("Integración con la API v1 e InMemoryRepo", () => {
    const jwtEvent = (route: "chat" | "transcribe", body: unknown, requestId: string) => ({
      routeKey: `POST /v1/surco/${route}`,
      body: JSON.stringify(body),
      requestContext: { requestId, authorizer: { jwt: { claims: { iss: "pilot", sub: "coordinador-1", surco_session_id: SESSION }, scopes: null } } },
    });
    const sessionEx = { auth: { type: "jwt" }, simulated: { transcriptionFails: true } };

    it("el chat recibe el escenario de la sesión con su reporte y nunca el contexto enviado por el navegador", async () => {
      await http("PUT /v1/sessions/{sessionId}/reports/{parcelId}", { sessionId: SESSION, parcelId: "p03" },
        { standingWater: true, recentHeavyRain: true, drainageLimited: true });
      await http("PUT /v1/sessions/{sessionId}/reports/{parcelId}", { sessionId: OTHER, parcelId: "p02" },
        { standingWater: false, recentHeavyRain: false, drainageLimited: false });
      const { deps, handle } = surcoFor(sessionEx);
      const forged = { scenario: { parcels: [{ id: "p99", priority: "ALTA" }] }, inspections: [] };
      const res = await handle(jwtEvent("chat", { message: "¿Qué reviso primero?", sessionId: SESSION, context: forged }, "req-ctx"));
      expect(res.statusCode).toBe(200);
      const context = deps.invokeRuntime.mock.calls[0][2];
      expect(context.scenario).toEqual((await http("GET /v1/sessions/{sessionId}/scenario", { sessionId: SESSION })).json);
      expect(context.scenario.parcels.map((p: { id: string }) => p.id)).not.toContain("p99");
      expect(context.scenario.parcels.find((p: { id: string }) => p.id === "p02").priority).toBe("MEDIA");
    });

    it("el chat no programa inspecciones: solo el PUT de v1, tras la confirmación, las crea", async () => {
      const { handle } = surcoFor(sessionEx);
      expect((await handle(jwtEvent("chat", { message: "Programa la Parcela 01", sessionId: SESSION }, "req-nw"))).statusCode).toBe(200);
      expect(await repo.listBySession(SESSION)).toEqual([]);
      const confirmed = await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" });
      expect(confirmed.status).toBe(201);
      expect((await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" })).status).toBe(200);
      expect(await repo.listBySession(SESSION)).toEqual([confirmed.json]);
    });

    it("tras el fallo de transcripción, el chat por texto sigue en la misma conversación", async () => {
      const { deps, handle } = surcoFor(sessionEx);
      await handle(jwtEvent("chat", { message: "Hola", sessionId: SESSION }, "req-a"));
      const failed = await handle(jwtEvent("transcribe", { mimeType: "audio/webm", audioBase64: "YXVkaW8tc2ltdWxhZG8=" }, "req-stt"));
      expect(failed.statusCode).toBe(502);
      expect(deps.invokeRuntime).toHaveBeenCalledTimes(1);
      expect((await handle(jwtEvent("chat", { message: "¿Qué reviso primero?", sessionId: SESSION }, "req-b"))).statusCode).toBe(200);
      const [before, after] = deps.invokeRuntime.mock.calls;
      expect(after[0]).toBe(before[0]);
    });

    it("un fallo de entrega de WhatsApp deja la inspección registrada en v1", async () => {
      const created = await http("PUT /v1/sessions/{sessionId}/inspections/{parcelId}", { sessionId: SESSION, parcelId: "p01" });
      const send = jest.fn().mockResolvedValue({ status: "REJECTED" });
      const notify = whatsappModule().createWhatsAppHandler({
        loadTarget: jest.fn().mockResolvedValue({ sessionIds: [SESSION], phoneNumbers: ["+12025550101"] }),
        loadSender: jest.fn().mockResolvedValue(send),
        claimDelivery: jest.fn().mockResolvedValue(true),
        saveOutcome: jest.fn().mockResolvedValue(undefined),
        releaseDelivery: jest.fn(), now: Date.now, log: jest.fn(),
      });
      await notify({ Records: [{ eventName: "INSERT", dynamodb: { SequenceNumber: "1", NewImage: {
        pk: { S: `SESSION#${SESSION}` }, sk: { S: "PARCEL#p01" }, parcelId: { S: "p01" }, status: { S: "PROGRAMADA" },
        createdAt: { S: created.json.createdAt }, expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
      } } }] });
      expect(send).toHaveBeenCalledTimes(1);
      expect((await http("GET /v1/sessions/{sessionId}/inspections", { sessionId: SESSION })).json).toEqual({ inspections: [created.json] });
    });
  });
});

describe("Estado de la integración de Surco y WhatsApp", () => {
  it("registra si los handlers están en este árbol", () => {
    expect(typeof SURCO_HANDLERS_PRESENT).toBe("boolean");
  });
});
