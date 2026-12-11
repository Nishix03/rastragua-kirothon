import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type {
  APIGatewayEventRequestContextIAMAuthorizer,
  APIGatewayEventRequestContextJWTAuthorizer,
  APIGatewayProxyResultV2,
} from "aws-lambda";
import { buildSessionScenario } from "../domain/catalog";
import { isValidUuidV4 } from "../domain/validation";
import { DynamoRepo } from "../infra/DynamoRepo";
import { createDemoQuota, DemoQuotaExceeded, type ConsumeDemoQuota, type SurcoRoute } from "./demo-quota";
import {
  getElevenLabsKey, invokeRuntime, MAX_SPEECH_TEXT, SurcoUnavailable, synthesize, transcribe,
  type SurcoContext,
} from "./providers";

export interface SurcoEvent {
  routeKey: string;
  body?: string;
  headers?: Record<string, string | undefined>;
  isBase64Encoded?: boolean;
  requestContext: {
    requestId: string;
    authorizer?: Partial<APIGatewayEventRequestContextIAMAuthorizer & APIGatewayEventRequestContextJWTAuthorizer>;
    http?: { sourceIp?: string };
  };
}

interface SurcoDependencies {
  readContext(sessionId: string): Promise<SurcoContext>;
  invokeRuntime: typeof invokeRuntime;
  getVoiceKey: typeof getElevenLabsKey;
  transcribe: typeof transcribe;
  synthesize: typeof synthesize;
  hasSpeechVoice(): boolean;
  now(): number;
  demo?: { allowedOrigins: readonly string[]; consumeQuota: ConsumeDemoQuota };
}

const routes = new Map<string, { kind: SurcoRoute; demo: boolean }>([
  ["POST /v1/surco/chat", { kind: "chat", demo: false }],
  ["POST /v1/surco/transcribe", { kind: "transcribe", demo: false }],
  ["POST /v1/surco/speech", { kind: "speech", demo: false }],
  ["POST /v1/surco/demo/chat", { kind: "chat", demo: true }],
  ["POST /v1/surco/demo/transcribe", { kind: "transcribe", demo: true }],
  ["POST /v1/surco/demo/speech", { kind: "speech", demo: true }],
]);
const MAX_MESSAGE = 1200;
const MAX_CHAT_ANSWER = 4000;
const MAX_AUDIO_BYTES = 1_000_000;
const MAX_DEMO_SPEECH_TEXT = 1000;
const WAV_HEADER_BYTES = 44;
const WAV_SAMPLE_RATE = 16_000;
const WAV_BYTES_PER_SAMPLE = 2;
const DEMO_AUDIO_SECONDS = 15;
const MAX_DEMO_AUDIO_BYTES = WAV_HEADER_BYTES + WAV_SAMPLE_RATE * WAV_BYTES_PER_SAMPLE * DEMO_AUDIO_SECONDS;
const speechTokenTtl = 5 * 60;
const formats = new Map([
  ["audio/webm", "webm"],
  ["audio/ogg", "ogg"],
  ["audio/mp4", "m4a"],
  ["audio/x-m4a", "m4a"],
  ["audio/mpeg", "mp3"],
  ["audio/wav", "wav"],
  ["audio/x-wav", "wav"],
  ["audio/aac", "aac"],
]);

class RequestError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

function payload(event: SurcoEvent, maxBytes: number): Record<string, unknown> {
  const raw = event.body ?? "";
  if (Buffer.byteLength(raw) > (event.isBase64Encoded ? Math.ceil(maxBytes / 3) * 4 : maxBytes)) {
    throw new RequestError(413, "PAYLOAD_TOO_LARGE", "El cuerpo de la solicitud excede el límite");
  }
  const decoded = event.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw;
  if (Buffer.byteLength(decoded) > maxBytes) {
    throw new RequestError(413, "PAYLOAD_TOO_LARGE", "El cuerpo de la solicitud excede el límite");
  }
  try {
    const body: unknown = JSON.parse(decoded);
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // El detalle de parseo puede incluir partes del cuerpo recibido.
  }
  throw new RequestError(400, "INVALID_BODY", "El cuerpo debe ser un objeto JSON válido");
}

function principal(event: SurcoEvent) {
  const auth = event.requestContext.authorizer;
  const iamArn = auth?.iam?.userArn;
  if (iamArn) return { id: JSON.stringify(["iam", iamArn]), allowsSession: (_sessionId: string) => true };

  const claims = auth?.jwt?.claims;
  if (typeof claims?.iss === "string" && claims.iss && typeof claims.sub === "string" && claims.sub) {
    const scope = claims["surco_session_id"] ?? claims["custom:surco_session_id"];
    return {
      id: JSON.stringify(["jwt", claims.iss, claims.sub]),
      allowsSession: (sessionId: string) => typeof scope === "string" && scope.toLowerCase() === sessionId,
    };
  }
  throw new RequestError(401, "UNAUTHORIZED", "Se requiere autenticación para usar Surco");
}

function demoPrincipal(event: SurcoEvent, allowedOrigins: readonly string[]) {
  const header = (name: string) => Object.entries(event.headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
  const origin = header("origin");
  if (!origin || !allowedOrigins.includes(origin)) {
    throw new RequestError(403, "DEMO_ORIGIN_FORBIDDEN", "La demo de Surco se abre desde la web de Rastragua");
  }
  const clientId = header("x-surco-client");
  const sourceIp = event.requestContext.http?.sourceIp;
  if (!clientId || !isValidUuidV4(clientId) || !sourceIp || !isIP(sourceIp)) {
    throw new RequestError(400, "INVALID_DEMO_CLIENT", "Falta un identificador válido del navegador");
  }
  const id = createHash("sha256").update(JSON.stringify(["surco-demo", sourceIp, clientId.toLowerCase()])).digest("hex");
  return { id, sourceIp, allowsSession: () => false };
}

async function useDemoQuota(consume: ConsumeDemoQuota, route: SurcoRoute, ip: string, now: number) {
  try {
    await consume(route, ip, now);
  } catch (error) {
    if (error instanceof DemoQuotaExceeded) {
      throw new RequestError(429, "DEMO_QUOTA_EXCEEDED", "Se alcanzó el límite diario de la demo de Surco", error.retryAfterSeconds);
    }
    throw new RequestError(503, "DEMO_QUOTA_UNAVAILABLE", "La demo de Surco está ocupada. Inténtalo en unos segundos", 5);
  }
}

function signSpeech(key: string, callerId: string, text: string, expiresAt: number): Buffer {
  return createHmac("sha256", key)
    .update(JSON.stringify(["rastragua-surco-speech-v1", callerId, text, expiresAt]))
    .digest();
}

function issueSpeechToken(key: string, callerId: string, text: string, now: number): string {
  const expiresAt = Math.floor(now / 1000) + speechTokenTtl;
  return `${expiresAt}.${signSpeech(key, callerId, text, expiresAt).toString("hex")}`;
}

function readSpeechToken(token: string) {
  const match = /^(\d{10})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return undefined;
  return { expiresAt: Number(match[1]), signature: Buffer.from(match[2], "hex") };
}

function isDemoWav(audio: Buffer): boolean {
  const payloadBytes = audio.length - WAV_HEADER_BYTES;
  return payloadBytes > 0 && payloadBytes % WAV_BYTES_PER_SAMPLE === 0
    && audio.toString("latin1", 0, 4) === "RIFF"
    && audio.readUInt32LE(4) === audio.length - 8
    && audio.toString("latin1", 8, 16) === "WAVEfmt " && audio.readUInt32LE(16) === 16
    && audio.readUInt16LE(20) === 1 && audio.readUInt16LE(22) === 1
    && audio.readUInt32LE(24) === WAV_SAMPLE_RATE
    && audio.readUInt32LE(28) === WAV_SAMPLE_RATE * WAV_BYTES_PER_SAMPLE
    && audio.readUInt16LE(32) === WAV_BYTES_PER_SAMPLE && audio.readUInt16LE(34) === 16
    && audio.toString("latin1", 36, 40) === "data" && audio.readUInt32LE(40) === payloadBytes;
}

function readAudio(body: Record<string, unknown>, demo: boolean, maxBytes: number) {
  const mimeType = typeof body.mimeType === "string" ? body.mimeType.split(";")[0].trim().toLowerCase() : "";
  const extension = formats.get(mimeType);
  if (!extension || (demo && mimeType !== "audio/wav")) {
    throw new RequestError(415, "INVALID_AUDIO_TYPE", "El tipo de audio no es compatible");
  }
  const encoded = body.audioBase64;
  if (typeof encoded !== "string" || !encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new RequestError(400, "INVALID_AUDIO", "El audio debe codificarse en Base64");
  }
  const tooLarge = demo ? "El audio supera 15 segundos" : "El audio supera 1 MB";
  if (encoded.length > Math.ceil(maxBytes / 3) * 4) throw new RequestError(413, "PAYLOAD_TOO_LARGE", tooLarge);
  const audio = Buffer.from(encoded, "base64");
  if (audio.length > maxBytes) throw new RequestError(413, "PAYLOAD_TOO_LARGE", tooLarge);
  if (!audio.length || audio.toString("base64") !== encoded) {
    throw new RequestError(400, "INVALID_AUDIO", "El audio debe codificarse en Base64");
  }
  if (demo && !isDemoWav(audio)) {
    throw new RequestError(415, "INVALID_AUDIO_FORMAT", "Usa audio WAV PCM de 16 bits, mono y a 16 kHz");
  }
  return { audio, mimeType, extension };
}

export function createSurcoHandler(deps: SurcoDependencies) {
  return async (event: SurcoEvent): Promise<Exclude<APIGatewayProxyResultV2, string>> => {
    const { routeKey } = event;
    const { requestId } = event.requestContext;
    const headers = { "Cache-Control": "no-store", "X-Request-Id": requestId };
    function json(statusCode: number, body: object, retryAfter?: number) {
      return {
        statusCode,
        headers: { ...headers, "Content-Type": "application/json; charset=utf-8", ...(retryAfter && { "Retry-After": String(retryAfter) }) },
        body: JSON.stringify(body),
      };
    }

    try {
      const route = routes.get(routeKey);
      if (!route) throw new RequestError(404, "NOT_FOUND", "Ruta no encontrada");
      if (route.demo && !deps.demo) throw new SurcoUnavailable();
      const demo = route.demo ? deps.demo : undefined;
      const browser = demo && demoPrincipal(event, demo.allowedOrigins);
      const caller = browser ?? principal(event);
      const maxAudioBytes = route.demo ? MAX_DEMO_AUDIO_BYTES : MAX_AUDIO_BYTES;
      const maxSpeechText = route.demo ? MAX_DEMO_SPEECH_TEXT : MAX_SPEECH_TEXT;
      const body = payload(event, route.kind === "transcribe" ? Math.ceil(maxAudioBytes / 3) * 4 + 1024 : 16 * 1024);
      if (browser && body.sessionId !== undefined) {
        throw new RequestError(403, "SESSION_FORBIDDEN", "La demo de Surco usa el escenario público");
      }
      const takeQuota = () => demo && browser && useDemoQuota(demo.consumeQuota, route.kind, browser.sourceIp, deps.now());

      if (route.kind === "chat") {
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!message || message.length > MAX_MESSAGE) {
          throw new RequestError(400, "INVALID_MESSAGE", "La pregunta debe contener entre 1 y 1200 caracteres");
        }
        let sessionId: string | undefined;
        if (body.sessionId !== undefined) {
          if (typeof body.sessionId !== "string" || !isValidUuidV4(body.sessionId)) {
            throw new RequestError(400, "INVALID_SESSION", "Sesión de demo inválida");
          }
          sessionId = body.sessionId.toLowerCase();
          if (!caller.allowsSession(sessionId)) {
            throw new RequestError(403, "SESSION_FORBIDDEN", "La sesión no está habilitada para este usuario");
          }
        }

        await takeQuota();
        const runtimeSessionId = createHash("sha256").update(JSON.stringify([caller.id, sessionId ?? null])).digest("hex");
        const keyPromise = deps.hasSpeechVoice() ? deps.getVoiceKey().catch(() => undefined) : undefined;
        const context = sessionId
          ? await deps.readContext(sessionId)
          : { scenario: buildSessionScenario([]), inspections: [] };
        const text = (await deps.invokeRuntime(runtimeSessionId, message, context)).trim();
        if (!text || text.length > MAX_CHAT_ANSWER) throw new Error("Respuesta de Surco fuera del límite");
        const key = text.length <= maxSpeechText ? await keyPromise : undefined;
        const speechToken = key ? issueSpeechToken(key, caller.id, text, deps.now()) : undefined;
        return json(200, { text, speechToken });
      }

      if (route.kind === "transcribe") {
        const { audio, mimeType, extension } = readAudio(body, route.demo, maxAudioBytes);
        await takeQuota();
        const key = await deps.getVoiceKey();
        const text = await deps.transcribe(key, audio, mimeType, extension);
        return json(200, { text });
      }

      const { text, speechToken } = body;
      if (typeof text !== "string" || !text.trim() || text.length > maxSpeechText || typeof speechToken !== "string") {
        throw new RequestError(400, "INVALID_SPEECH", "Se requiere el texto de Surco y su token de voz");
      }
      const token = readSpeechToken(speechToken);
      const invalidSpeechToken = new RequestError(403, "INVALID_SPEECH_TOKEN", "El permiso de voz no es válido o ha vencido");
      if (route.demo && (!token || token.expiresAt <= Math.floor(deps.now() / 1000))) throw invalidSpeechToken;
      const key = await deps.getVoiceKey();
      if (!token || token.expiresAt <= Math.floor(deps.now() / 1000)
        || !timingSafeEqual(token.signature, signSpeech(key, caller.id, text, token.expiresAt))) {
        throw invalidSpeechToken;
      }
      await takeQuota();
      const audio = await deps.synthesize(key, text);
      return { statusCode: 200, headers: { ...headers, "Content-Type": "audio/mpeg" }, body: audio.toString("base64"), isBase64Encoded: true };
    } catch (error) {
      if (error instanceof RequestError) return json(error.statusCode, { code: error.code, message: error.message, requestId }, error.retryAfter);
      if (error instanceof SurcoUnavailable) {
        return json(503, { code: "SURCO_UNAVAILABLE", message: "El servicio de Surco aún no está disponible", requestId });
      }
      return json(502, { code: "SURCO_PROVIDER_ERROR", message: "Surco no pudo completar la solicitud", requestId });
    }
  };
}

let repo: DynamoRepo | undefined;
const demoQuotaTable = process.env.SURCO_DEMO_QUOTA_TABLE;
const allowedDemoOrigins = (process.env.SURCO_DEMO_ORIGINS ?? "").split(",").map(value => value.trim()).filter(Boolean);
const handleSurco = createSurcoHandler({
  async readContext(sessionId) {
    const tableName = process.env.INSPECTIONS_TABLE_NAME;
    if (!tableName) throw new SurcoUnavailable();
    repo ??= new DynamoRepo(tableName);
    const [reports, inspections] = await Promise.all([repo.listReports(sessionId), repo.listBySession(sessionId)]);
    return { scenario: buildSessionScenario(reports), inspections };
  },
  invokeRuntime,
  getVoiceKey: getElevenLabsKey,
  transcribe,
  synthesize,
  hasSpeechVoice: () => Boolean(process.env.ELEVENLABS_VOICE_ID),
  now: Date.now,
  demo: demoQuotaTable && allowedDemoOrigins.length
    ? { allowedOrigins: allowedDemoOrigins, consumeQuota: createDemoQuota(demoQuotaTable) }
    : undefined,
});

export async function handler(event: SurcoEvent) {
  const start = Date.now();
  const result = await handleSurco(event);
  console.log(JSON.stringify({
    requestId: event.requestContext.requestId,
    route: routes.has(event.routeKey) ? event.routeKey : "unmatched",
    statusCode: result.statusCode,
    durationMs: Date.now() - start,
  }));
  return result;
}
