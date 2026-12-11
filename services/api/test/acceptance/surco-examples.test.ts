/**
 * Coherencia de los ejemplos sintéticos de contracts/surco-v1.propuesta.md.
 *
 * No prueba una implementación de Surco (todavía no existe): comprueba que los
 * ejemplos que usarán frontend y backend respetan el escenario autorizado y las
 * reglas de la propuesta. Sin red, sin AWS y sin proveedores.
 */

import fs from "fs";
import path from "path";
import { buildSessionScenario, PARCEL_MAP } from "../../src/domain/catalog";
import { isValidUuidV4 } from "../../src/domain/validation";

const DIR = path.resolve(__dirname, "../../../../contracts/examples/surco");
const load = (name: string) => JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));

const ERROR_STATUS: Record<string, number> = {
  INVALID_SESSION: 400,
  INVALID_MESSAGE: 400,
  INVALID_AUDIO: 400,
  PARCEL_NOT_FOUND: 404,
  AUDIO_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  QUOTA_EXCEEDED: 429,
  PROVIDER_ERROR: 502,
  TRANSCRIPTION_FAILED: 502,
  PROVIDER_TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

const sessionOf = (p: string) => p.split("/")[3];

/** Todos los objetos bajo la clave `key` a cualquier profundidad (respuesta principal, reintento, consulta posterior). */
function collect(node: any, key: "request" | "response", out: Array<{ value: any; parent: any }> = []) {
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === key && v && typeof v === "object") out.push({ value: v, parent: node });
      collect(v, key, out);
    }
  }
  return out;
}

describe("Ejemplos sintéticos de Surco v1 (propuesta)", () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();

  it("están los nueve ejemplos de la propuesta", () => {
    expect(files).toEqual([
      "chat-missing-context.json",
      "chat-parcel-question.json",
      "chat-provider-error.json",
      "chat-quota-exceeded.json",
      "chat-text-after-transcription-failure.json",
      "transcription-failed.json",
      "transcription-invalid-audio.json",
      "whatsapp-delivery-failed.json",
      "whatsapp-inspection-scheduled.json",
    ]);
  });

  it.each(files)("%s usa sesiones UUID v4 en todas sus peticiones", (file) => {
    const requests = collect(load(file), "request");
    expect(requests.length).toBeGreaterThan(0);
    for (const { value } of requests) expect(isValidUuidV4(sessionOf(value.path))).toBe(true);
  });

  it.each(files)("%s: cada respuesta HTTP lleva X-Request-Id no vacío y coherente con el cuerpo", (file) => {
    const ex = load(file);
    const responses = collect(ex, "response");
    expect(responses.length).toBeGreaterThan(0);
    for (const { value: res, parent } of responses) {
      const header = res.headers?.["X-Request-Id"];
      expect(typeof header).toBe("string");
      expect(header.trim().length).toBeGreaterThan(0);

      const route: string = parent.request?.path ?? "";
      const requiresBodyId = res.status >= 400 || route.includes("/assistant/");
      if (requiresBodyId) {
        expect(res.body.requestId).toBe(header);
      } else {
        // Respuestas del contrato v1 (inspecciones): se conserva su forma, sin requestId en el cuerpo.
        expect(JSON.stringify(res.body)).not.toContain('"requestId"');
      }
    }
  });

  it.each(files.filter((f) => load(f).response?.status >= 400))(
    "%s usa el formato de error de v1 y el HTTP de la tabla",
    (file) => {
      const { response } = load(file);
      expect(Object.keys(response.body).sort()).toEqual(["code", "message", "requestId"]);
      expect(ERROR_STATUS[response.body.code]).toBe(response.status);
      expect(response.body.message.length).toBeGreaterThan(0);
    }
  );

  it("el inventario de la propuesta enlaza cada ejemplo", () => {
    const proposal = fs.readFileSync(path.resolve(DIR, "../../surco-v1.propuesta.md"), "utf8");
    for (const file of files) expect(proposal).toContain(`(examples/surco/${file})`);
  });

  const groundedChats = files.filter((f) => load(f).response?.body?.reply?.grounded === true);

  it("hay al menos dos respuestas de chat con contexto", () => {
    expect(groundedChats).toEqual(["chat-parcel-question.json", "chat-text-after-transcription-failure.json"]);
  });

  it.each(groundedChats)("%s cita solo parcelas del escenario y repite su prioridad real", (file) => {
    const { request, response } = load(file);
    const scenario = buildSessionScenario([]);
    expect(response.body.scenarioId).toBe(scenario.scenarioId);
    expect(request.body.message.trim().length).toBeGreaterThan(0);
    expect(request.body.message.length).toBeLessThanOrEqual(500);

    const { reply, grounding } = response.body;
    expect(reply.citations.length).toBeGreaterThan(0);
    expect(Object.keys(grounding).sort()).toEqual([...reply.citations].sort());
    for (const id of reply.citations) {
      expect(PARCEL_MAP.has(id)).toBe(true);
      const real = scenario.parcels.find((p) => p.id === id)!;
      expect(grounding[id]).toEqual({ priority: real.priority, reasons: real.reasons });
    }
  });

  it("el contexto del agente lista exactamente las parcelas del escenario", () => {
    const { agentContext } = load("chat-parcel-question.json");
    const scenario = buildSessionScenario([]);
    expect([...agentContext.parcelIds].sort()).toEqual(scenario.parcels.map((p) => p.id).sort());
  });

  it.each(groundedChats)("%s: la inspección sugerida exige confirmación y usa el endpoint existente", (file) => {
    const { response } = load(file);
    expect(response.body.suggestedAction).toEqual({
      type: "SCHEDULE_INSPECTION",
      parcelId: expect.any(String),
      requiresConfirmation: true,
      confirmWith: "PUT /v1/sessions/{sessionId}/inspections/{parcelId}",
    });
    expect(response.body.reply.citations).toContain(response.body.suggestedAction.parcelId);
  });

  it("continuidad por texto: sigue al fallo de transcripción en la misma sesión y conversación", () => {
    const after = load("chat-text-after-transcription-failure.json");
    const failed = load(after.after);
    expect(failed.response.body.code).toBe("TRANSCRIPTION_FAILED");
    expect(sessionOf(after.request.path)).toBe(sessionOf(failed.request.path));
    expect(`${after.request.method} ${after.request.path.replace(/sessions\/[^/]+/, "sessions/{sessionId}")}`)
      .toBe(failed.fallback.route);
    expect(after.response.status).toBe(200);
    expect(after.response.body.conversationId).toBe(after.request.body.conversationId);
    expect(after.response.body.requestId).not.toBe(failed.response.body.requestId);
  });

  it("falta de contexto: 200 sin citas ni acción sugerida", () => {
    const { response } = load("chat-missing-context.json");
    expect(response.status).toBe(200);
    expect(response.body.reply).toMatchObject({ grounded: false, reason: "MISSING_CONTEXT", citations: [] });
    expect(response.body).not.toHaveProperty("suggestedAction");
  });

  it("límite de uso: 429 QUOTA_EXCEEDED con Retry-After en segundos", () => {
    const { response } = load("chat-quota-exceeded.json");
    expect(response.body.code).toBe("QUOTA_EXCEEDED");
    expect(Number(response.headers["Retry-After"])).toBeGreaterThan(0);
  });

  it("fallo de transcripción: la continuidad es por la ruta de chat de texto", () => {
    const { fallback } = load("transcription-failed.json");
    expect(fallback.route).toBe("POST /v1/sessions/{sessionId}/assistant/messages");
  });

  it("WhatsApp: inspección nueva emite un evento y la repetición ninguno, con el mismo createdAt", () => {
    const ex = load("whatsapp-inspection-scheduled.json");
    expect(ex.response.status).toBe(201);
    expect(ex.repeat.response.status).toBe(200);
    expect(ex.repeat.response.body).toEqual(ex.response.body);
    expect(ex.repeat.eventsEmitted).toBe(0);
    const session = sessionOf(ex.request.path);
    expect(ex.event.idempotencyKey).toBe(`${session}#${ex.response.body.parcelId}#${ex.response.body.createdAt}`);
  });

  it("WhatsApp: un fallo de entrega deja la inspección registrada", () => {
    const ex = load("whatsapp-delivery-failed.json");
    expect(ex.event.delivery.states.slice(-1)[0]).toBe("FALLIDO");
    expect(ex.afterFailure.response.body.inspections).toEqual([
      { parcelId: ex.event.parcelId, status: "PROGRAMADA", createdAt: ex.event.createdAt },
    ]);
  });
});
