/**
 * Coherencia de los ejemplos sintéticos de contracts/surco-v1.md.
 *
 * Corre en main sin el handler de Surco: comprueba que los ejemplos respetan el
 * contrato y el escenario autorizado. La reproducción contra el handler real está
 * en surco-integration.pending.test.ts. Sin red, sin AWS y sin proveedores.
 */

import fs from "fs";
import path from "path";
import { buildSessionScenario, PARCEL_MAP } from "../../src/domain/catalog";
import { isValidUuidV4 } from "../../src/domain/validation";

const CONTRACTS = path.resolve(__dirname, "../../../../contracts");
const DIR = path.join(CONTRACTS, "examples/surco");
const load = (name: string) => JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();

const SURCO_ROUTES = ["chat", "transcribe", "speech"].flatMap((r) => [`/v1/surco/${r}`, `/v1/surco/demo/${r}`]);
const V1_INSPECTIONS = /^\/v1\/sessions\/([^/]+)\/inspections(\/p\d\d)?$/;

// Tabla de errores de contracts/surco-v1.md.
const ERROR_STATUS: Record<string, number> = {
  INVALID_BODY: 400, INVALID_MESSAGE: 400, INVALID_SESSION: 400, INVALID_AUDIO: 400, INVALID_SPEECH: 400,
  INVALID_DEMO_CLIENT: 400, UNAUTHORIZED: 401, SESSION_FORBIDDEN: 403, DEMO_ORIGIN_FORBIDDEN: 403,
  INVALID_SPEECH_TOKEN: 403, NOT_FOUND: 404, PAYLOAD_TOO_LARGE: 413, INVALID_AUDIO_TYPE: 415,
  INVALID_AUDIO_FORMAT: 415, DEMO_QUOTA_EXCEEDED: 429, SURCO_PROVIDER_ERROR: 502, SURCO_UNAVAILABLE: 503,
  DEMO_QUOTA_UNAVAILABLE: 503,
};

/** Pares petición/respuesta a cualquier profundidad: principal, reintento, alterada o consulta posterior. */
function exchanges(node: any, out: Array<{ request: any; response: any }> = []) {
  if (node && typeof node === "object") {
    if (node.request && node.response) out.push({ request: node.request, response: node.response });
    for (const v of Object.values(node)) if (v && typeof v === "object") exchanges(v, out);
  }
  return out;
}
const isDemo = (p: string) => p.startsWith("/v1/surco/demo/");
const isChat = (p: string) => /\/v1\/surco\/(demo\/)?chat$/.test(p);

describe("Ejemplos sintéticos de Surco v1", () => {
  it("están los once ejemplos y todos figuran en surco-v1.md", () => {
    expect(files).toEqual([
      "chat-missing-context.json",
      "chat-parcel-question.json",
      "chat-provider-error.json",
      "chat-quota-exceeded.json",
      "chat-text-after-transcription-failure.json",
      "demo-transcription-invalid-format.json",
      "speech-from-chat.json",
      "transcription-failed.json",
      "transcription-invalid-audio.json",
      "whatsapp-delivery-failed.json",
      "whatsapp-inspection-scheduled.json",
    ]);
    const contract = fs.readFileSync(path.join(CONTRACTS, "surco-v1.md"), "utf8");
    for (const file of files) expect(contract).toContain(`(examples/surco/${file})`);
  });

  it.each(files)("%s declara su estado de implementación", (file) => {
    const { implementation, response } = load(file);
    expect(["IMPLEMENTADO", "PARCIAL"]).toContain(implementation.status);
    if (implementation.status === "PARCIAL") {
      expect(implementation.pendingFields.length).toBeGreaterThan(0);
      for (const field of implementation.pendingFields) expect(response.body).toHaveProperty(field);
    }
  });

  it.each(files)("%s usa solo rutas del contrato y sesiones UUID v4", (file) => {
    const ex = load(file);
    for (const { request } of exchanges(ex)) {
      const v1 = V1_INSPECTIONS.exec(request.path);
      if (v1) {
        expect(isValidUuidV4(v1[1])).toBe(true);
        continue;
      }
      expect(SURCO_ROUTES).toContain(request.path);
      expect(request.method).toBe("POST");
      if (isDemo(request.path)) {
        expect(request.body).not.toHaveProperty("sessionId");
        expect(isValidUuidV4(request.headers["X-Surco-Client"])).toBe(true);
        expect(request.headers.Origin).toBe(ex.auth.origin);
      } else if (request.body.sessionId !== undefined) {
        expect(isValidUuidV4(request.body.sessionId)).toBe(true);
        expect(request.body.sessionId).toBe(ex.auth.claims.surco_session_id);
      }
    }
  });

  it.each(files)("%s: cada respuesta lleva X-Request-Id no vacío y los errores lo repiten en el cuerpo", (file) => {
    const pairs = exchanges(load(file));
    expect(pairs.length).toBeGreaterThan(0);
    for (const { response } of pairs) {
      const id = response.headers["X-Request-Id"];
      expect(typeof id).toBe("string");
      expect(id.trim().length).toBeGreaterThan(0);
      if (response.status >= 400) {
        expect(Object.keys(response.body).sort()).toEqual(["code", "message", "requestId"]);
        expect(response.body.requestId).toBe(id);
        expect(ERROR_STATUS[response.body.code]).toBe(response.status);
      } else if (response.body) {
        expect(JSON.stringify(response.body)).not.toContain('"requestId"');
      }
    }
  });

  const chats = files.filter((f) => isChat(load(f).request?.path ?? "") && load(f).response.status === 200);

  it("hay tres respuestas de chat con éxito", () => {
    expect(chats).toEqual(["chat-missing-context.json", "chat-parcel-question.json", "chat-text-after-transcription-failure.json"]);
  });

  it.each(chats)("%s: texto, speechToken y contexto coherentes con el escenario", (file) => {
    const ex = load(file);
    const { body } = ex.response;
    expect(body.text.length).toBeGreaterThan(0);
    expect(body.text.length).toBeLessThanOrEqual(4000);
    expect(ex.request.body.message.trim().length).toBeGreaterThan(0);
    expect(ex.request.body.message.length).toBeLessThanOrEqual(1200);
    expect(body.speechToken).toMatch(/^\d{10}\.[0-9a-f]{64}$/);
    expect(Number(body.speechToken.split(".")[0])).toBe(Date.parse(ex.simulated.now) / 1000 + 300);

    const scenario = buildSessionScenario([]);
    if (body.grounded) {
      expect(body.citations.length).toBeGreaterThan(0);
      expect(Object.keys(ex.expectedGrounding).sort()).toEqual([...body.citations].sort());
      for (const id of body.citations) {
        expect(PARCEL_MAP.has(id)).toBe(true);
        const real = scenario.parcels.find((p) => p.id === id)!;
        expect(ex.expectedGrounding[id]).toEqual({ priority: real.priority, reasons: real.reasons });
      }
      expect(body.suggestedAction).toEqual({
        type: "SCHEDULE_INSPECTION", parcelId: expect.any(String), requiresConfirmation: true,
        confirmWith: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
      });
      expect(body.citations).toContain(body.suggestedAction.parcelId);
    } else {
      expect(body).toMatchObject({ grounded: false, reason: "MISSING_CONTEXT", citations: [] });
      expect(body).not.toHaveProperty("suggestedAction");
    }
  });

  it("el contexto del agente es el escenario de la sesión con todas sus parcelas", () => {
    const { agentContext } = load("chat-parcel-question.json");
    expect(agentContext.source).toBe("GET /v1/sessions/{sessionId}/scenario");
    expect([...agentContext.parcelIds].sort()).toEqual(buildSessionScenario([]).parcels.map((p) => p.id).sort());
  });

  it("cuota agotada: Retry-After son los segundos hasta la medianoche UTC", () => {
    const ex = load("chat-quota-exceeded.json");
    const now = Date.parse(ex.simulated.now) / 1000;
    expect(Number(ex.response.headers["Retry-After"])).toBe((Math.floor(now / 86400) + 1) * 86400 - now);
  });

  it("voz: usa el texto y el token exactos del chat; con otro texto da 403", () => {
    const speech = load("speech-from-chat.json");
    const chat = load(speech.after);
    expect(speech.request.body).toEqual({ text: chat.response.body.text, speechToken: chat.response.body.speechToken });
    expect(speech.response.headers["Content-Type"]).toBe("audio/mpeg");
    expect(Buffer.from(speech.response.bodyBase64, "base64").toString()).toBe(speech.simulated.audio);
    expect(speech.tampered.request.body.text).not.toBe(chat.response.body.text);
    expect(speech.tampered.response.body.code).toBe("INVALID_SPEECH_TOKEN");
  });

  it("continuidad por texto: sigue al fallo de transcripción con la misma sesión", () => {
    const failed = load("transcription-failed.json");
    const next = load(failed.fallback.next);
    expect(next.after).toBe("transcription-failed.json");
    expect(`${next.request.method} ${next.request.path}`).toBe(failed.fallback.route);
    expect(next.auth).toEqual(failed.auth);
    expect(next.response.status).toBe(200);
  });

  it("WhatsApp: un aviso para la inspección nueva, ninguno al repetir el PUT o el stream", () => {
    const ex = load("whatsapp-inspection-scheduled.json");
    const session = V1_INSPECTIONS.exec(ex.request.path)![1];
    expect(ex.consent.enabled).toBe(true);
    expect(ex.consent.sessionIds).toContain(session);
    expect(ex.response.status).toBe(201);
    expect(ex.streamRecord.createdAt).toBe(ex.response.body.createdAt);
    expect(ex.delivery.sends).toBe(1);
    expect(ex.repeat.response.status).toBe(200);
    expect(ex.repeat.response.body).toEqual(ex.response.body);
    expect(ex.repeat.streamReplaySends).toBe(0);
  });

  it("WhatsApp: el fallo de entrega se guarda sin reintento y la inspección sigue registrada", () => {
    const ex = load("whatsapp-delivery-failed.json");
    expect(ex.delivery.states.slice(-1)[0]).toBe("REJECTED");
    expect(ex.delivery.streamRetry).toBe(false);
    expect(ex.afterFailure.response.body.inspections).toEqual([
      { parcelId: ex.streamRecord.keys.sk.replace("PARCEL#", ""), status: "PROGRAMADA", createdAt: ex.streamRecord.createdAt },
    ]);
  });
});
