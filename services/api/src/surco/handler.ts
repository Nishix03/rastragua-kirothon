import { reporterAnswer, reporterScope } from "./reporters";
import { groundExplanation, isExplanation, projectInfo } from "./project-info";
import { describePlan } from "./actions";
import { requestPlan } from "./request-plan";
import { asksForecast, rainReport } from "./prediction";
import { chiclayo, location } from "../rain/forecast";
import { greeting } from "./providers";
import { conversation, weather } from "./context";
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
import { presentationAuth, presentationKey, type Presentation } from "./presentation";
import { activeWindow, quotaReader, type PresentationAccess, createDemoQuota, DemoQuotaExceeded, type ConsumeDemoQuota, type SurcoRoute } from "./demo-quota";
import {
  getElevenLabsKey, planBalanceReader, invokeRuntime, MAX_SPEECH_TEXT, SurcoUnavailable, synthesize, transcribe,
  type SurcoContext, type SurcoTurn,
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
  readContext(sessionId: string, includeReporter?: boolean): Promise<SurcoContext>;
  invokeRuntime: typeof invokeRuntime;
  getVoiceKey: typeof getElevenLabsKey;
  readBalance?: ReturnType<typeof planBalanceReader>;
  transcribe: typeof transcribe;
  synthesize: typeof synthesize;
  hasSpeechVoice(): boolean;
  now(): number;
  demo?: { allowedOrigins: readonly string[]; consumeQuota: ConsumeDemoQuota; presentation?: Presentation };
}

const routes = new Map<string, { kind: SurcoRoute | "quota"; demo: boolean }>([
  ["POST /v1/surco/chat", { kind: "chat", demo: false }],
  ["POST /v1/surco/transcribe", { kind: "transcribe", demo: false }],
  ["POST /v1/surco/speech", { kind: "speech", demo: false }],
  ["POST /v1/surco/demo/quota", { kind: "quota", demo: true }],
  ["POST /v1/surco/demo/chat", { kind: "chat", demo: true }],
  ["POST /v1/surco/demo/transcribe", { kind: "transcribe", demo: true }],
  ["POST /v1/surco/demo/speech", { kind: "speech", demo: true }],
]);
const MAX_MESSAGE = 1200;
const MAX_CHAT_ANSWER = 4000;
const MAX_AUDIO_BYTES = 1_000_000;
const MAX_DEMO_SPEECH_TEXT = MAX_SPEECH_TEXT;
const WAV_HEADER_BYTES = 44;
const WAV_SAMPLE_RATE = 16_000;
const WAV_BYTES_PER_SAMPLE = 2;
const DEMO_AUDIO_SECONDS = 15;
const MAX_DEMO_AUDIO_BYTES = WAV_HEADER_BYTES + WAV_SAMPLE_RATE * WAV_BYTES_PER_SAMPLE * DEMO_AUDIO_SECONDS;
const speechTokenTtl = 5 * 60;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_TEXT = 600;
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
  // El sessionId de Rastragua es un UUID aleatorio que ya da lectura pública de su escenario
  // (GET /v1/sessions/{sessionId}/scenario). Conversar sobre él no expone nada nuevo.
  return { id, sourceIp, allowsSession: (sessionId: string) => isValidUuidV4(sessionId) };
}

async function useDemoQuota(consume: ConsumeDemoQuota, route: SurcoRoute, ip: string, now: number, access?: PresentationAccess) {
  try {
    if (access) await consume(route, ip, now, access);
    else await consume(route, ip, now);
  } catch (error) {
    if (error instanceof DemoQuotaExceeded) {
      throw new RequestError(429, "DEMO_QUOTA_EXCEEDED", "Se alcanzó el límite diario de la demo de Surco", error.retryAfterSeconds);
    }
    throw new RequestError(503, "DEMO_QUOTA_UNAVAILABLE", "La demo de Surco está ocupada. Inténtalo en unos segundos", 5);
  }
}

/** Últimos turnos de la conversación del propio navegador. Solo texto: el contexto lo arma el servidor. */
function readHistory(value: unknown): SurcoTurn[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_HISTORY_TURNS) {
    throw new RequestError(400, "INVALID_HISTORY", "El historial debe tener como máximo 6 turnos");
  }
  return value.map(turn => {
    const entry = turn as Record<string, unknown> | null;
    const role = entry?.role;
    const text = typeof entry?.text === "string" ? entry.text.trim() : "";
    if ((role !== "user" && role !== "assistant") || !text || text.length > MAX_HISTORY_TEXT ||
      Object.keys(entry ?? {}).length !== 2) {
      throw new RequestError(400, "INVALID_HISTORY", "Cada turno lleva role (user o assistant) y text de hasta 600 caracteres");
    }
    return { role, text };
  });
}

/** Texto para la interfaz y la voz: sin marcas de Markdown que se leerían literales. */
export function plainText(value: string): string {
  // Nova puede anteponer anotaciones de herramienta incluso al pedir aclaraciones.
  // Descartarlas antes de mostrar el texto, guardarlo en Memory o firmarlo para voz.
  return value
    .replace(/<thinking\b[^>]*>[\s\S]*?(?:<\/thinking\s*>|$)/gi, "")
    .replace(/\*\*(.+?)\*\*/gs, "$1")
    .replace(/__(.+?)__/gs, "$1")
    .replace(/(^|\s)\*(\S[^*\n]*?)\*(?=\s|[.,;:!?]|$)/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
      const body = payload(event, route.kind === "transcribe" ? Math.ceil(maxAudioBytes / 3) * 4 + 1024 : 32 * 1024);
      const config = demo?.presentation;
      const now = deps.now();
      const authorization = Object.entries(event.headers ?? {}).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
      const password = route.kind === 'quota' ? body.password : undefined;
      const auth = config && browser
        ? await presentationAuth(config, now, caller.id, authorization, password).catch(() => { throw new SurcoUnavailable(); })
        : { presenter: false };
      const access = activeWindow(now, config?.window) ? { ...config.window, presenter: auth.presenter } : undefined;
      if ((password !== undefined || (authorization && access)) && !auth.presenter) {
        throw new RequestError(401, "PRESENTER_DENIED", "Acceso de presentador inválido o fuera de horario");
      }
      const kind = route.kind;
      if (kind === 'quota') {
        if (!config || !browser) throw new SurcoUnavailable();
        const [quotas, elevenLabs] = await Promise.all([
          config.read(browser.sourceIp, now, access).catch(() => { throw new SurcoUnavailable(); }),
          auth.presenter ? deps.readBalance?.().catch(() => ({ status: 'unavailable' })) : undefined,
        ]);
        const checked = deps.now();
        if (auth.presenter && !activeWindow(checked, config.window)) {
          throw new RequestError(401, "PRESENTER_DENIED", "Terminó el evento");
        }
        return json(200, { now: checked, active: !!access, start: config.window?.start, end: config.window?.end, ...auth, quotas, elevenLabs });
      }
      const takeQuota = () => demo && browser && useDemoQuota(demo.consumeQuota, kind, browser.sourceIp, deps.now(), access);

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

        if (body.forecast !== undefined && (body.forecast !== true || !asksForecast(message))) {
          throw new RequestError(400, "INVALID_MESSAGE", "Pide un pronóstico de lluvia explícitamente");
        }
        const history = readHistory(body.history);
        await takeQuota();
        const runtimeSessionId = createHash("sha256").update(JSON.stringify([caller.id, sessionId ?? null])).digest("hex");
        const keyPromise = deps.hasSpeechVoice() ? deps.getVoiceKey().catch(() => undefined) : undefined;
        // Solo esta rama lee nombres. Nunca pasan al runtime ni a la memoria de conversación.
        const scope = reporterScope(message);
        const info = scope
          ? sessionId
            ? reporterAnswer(scope, (await deps.readContext(sessionId, true)).scenario.parcels,
                typeof body.selectedId === "string" ? body.selectedId : undefined)
            : "Abre la consola de la sesión donde se registraron los reportes."
          : projectInfo(message, deps.now());
        if (info) {
          const key = await keyPromise;
          const speechToken = key && info.length <= maxSpeechText
            ? issueSpeechToken(key, caller.id, info, deps.now()) : undefined;
          return json(200, { text: info, projectInfo: true, speechToken });
        }
        if (body.forecast === true) {
          const context = sessionId ? await deps.readContext(sessionId) : undefined;
          const report = await rainReport(message, context?.scenario ?? null, new AbortController().signal, location(body.point) ?? chiclayo);
          const key = await keyPromise;
          const speechToken = key && report.weatherAt && report.text.length <= maxSpeechText
            ? issueSpeechToken(key, caller.id, report.text, deps.now()) : undefined;
          return json(200, { ...report, forecast: true, speechToken });
        }
        const memory = conversation(runtimeSessionId);
        const hello = await greeting(message).catch(() => undefined);
        if (hello) {
          const [key,saved] = await Promise.all([keyPromise,memory.save(message,hello)]);
          return json(200,{text:hello, speechToken:key ? issueSpeechToken(key, caller.id, hello, deps.now()) : undefined, memory:saved});
        }
        const [context, stored, forecast] = await Promise.all([
          sessionId ? deps.readContext(sessionId) : { scenario: buildSessionScenario([]), inspections: [] },
          history.length < 6 ? memory.recall() : [],
          weather(message, history, body.point),
        ]);
        const turns = stored.length > history.length ? stored : history;
        const selectedId = body.selectedId;
        const selection = typeof selectedId === "string" && /^p0[1-3]$/.test(selectedId)
          ? { ...context, selectedId } : context;
        const readOnly = isExplanation(message);
        const enriched = { ...selection, ...(forecast ? { weather: forecast } : {}), ...(readOnly ? { readOnly: true } : {}) };
        const plan = requestPlan(message, context, typeof selectedId === "string" ? selectedId : undefined);
        const result = (readOnly ? undefined : plan.clarification) ?? await deps.invokeRuntime(runtimeSessionId, message, enriched, turns);
        const actions = !readOnly && typeof result !== "string" && !asksForecast(message)
          ? plan.reconcile(result.suggestedActions) : [];
        const reply = typeof result === "string" ? plainText(result) : describePlan(actions);
        const response = readOnly ? groundExplanation(message, turns, reply) : reply;
        const text = route.demo && response.length > maxSpeechText
          ? response.slice(0, maxSpeechText - 1).replace(/\s+\S*$/, "").trimEnd() + "…"
          : response;
        if (!text || text.length > MAX_CHAT_ANSWER) throw new Error("Respuesta de Surco fuera del límite");
        const key = text.length <= maxSpeechText ? await keyPromise : undefined;
        const speechToken = key ? issueSpeechToken(key, caller.id, text, deps.now()) : undefined;
        const saved = await memory.save(message, text);
        return json(200, { text, speechToken, ...(saved ? { memory: true, recalled: stored.length } : {}),
          ...(actions.length ? { suggestedActions: actions } : {}),
          ...(actions.length === 1 && actions[0].type === 'SCHEDULE_INSPECTION' ? { suggestedAction: actions[0] } : {}),
          ...(forecast?.current ? { weatherAt: forecast.current.time, weatherPlace: forecast.location } : {}) });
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
const start = Number(process.env.SURCO_PRESENTATION_START);
const end = Number(process.env.SURCO_PRESENTATION_END);
const handleSurco = createSurcoHandler({
  async readContext(sessionId, includeReporter = false) {
    const tableName = process.env.INSPECTIONS_TABLE_NAME;
    if (!tableName) throw new SurcoUnavailable();
    repo ??= new DynamoRepo(tableName);
    const [reports, inspections] = await Promise.all([repo.listReports(sessionId), repo.listBySession(sessionId)]);
    // El modelo solo recibe datos agrícolas de la sesión.
    return { scenario: buildSessionScenario(includeReporter ? reports : reports.map(({ reporter: _person, ...report }) => report)), inspections };
  },
  invokeRuntime,
  getVoiceKey: getElevenLabsKey,
  readBalance: planBalanceReader(getElevenLabsKey),
  transcribe,
  synthesize,
  hasSpeechVoice: () => Boolean(process.env.ELEVENLABS_VOICE_ID),
  now: Date.now,
  demo: demoQuotaTable && allowedDemoOrigins.length
    ? { allowedOrigins: allowedDemoOrigins, consumeQuota: createDemoQuota(demoQuotaTable),
      presentation: {
        window: start > 0 && end > start ? { start, end } : undefined,
        read: quotaReader(demoQuotaTable),
        key: presentationKey(process.env.SURCO_PRESENTATION_SECRET_ARN),
      },
    }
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
