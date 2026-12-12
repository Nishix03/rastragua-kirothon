import { projectReference } from "./project-info";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { BedrockAgentCoreClient, InvokeAgentRuntimeCommand } from "@aws-sdk/client-bedrock-agentcore";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { Inspection, SessionScenario } from "../domain/types";

export interface SurcoContext {
  scenario: SessionScenario;
  inspections: Inspection[];
}
export interface SurcoTurn { role: "user" | "assistant"; text: string }

export const MAX_SPEECH_TEXT = 1800;

export class SurcoUnavailable extends Error {}

const agentCore = new BedrockAgentCoreClient({ maxAttempts: 1 });
const secrets = new SecretsManagerClient({ maxAttempts: 2 });
const secretTtlMs = 5 * 60 * 1000;
const elevenLabsUrl = "https://api.elevenlabs.io/v1";
let cachedSecret: { arn: string; key: string; expiresAt: number } | undefined;

async function readBytes(stream: ReadableStream<Uint8Array> | null, maxSize: number): Promise<Buffer> {
  if (!stream) throw new Error("El proveedor devolvió una respuesta vacía");
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return Buffer.concat(chunks, totalBytes);
      totalBytes += chunk.value.byteLength;
      if (totalBytes > maxSize) {
        await reader.cancel().catch(() => undefined);
        throw new Error("La respuesta del proveedor excede el límite");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function invokeRuntime(runtimeSessionId: string, message: string, context: SurcoContext, history: SurcoTurn[] = []): Promise<string | { text: string; suggestedActions: unknown }> {
  const agentRuntimeArn = process.env.SURCO_RUNTIME_ARN;
  if (!agentRuntimeArn) throw new SurcoUnavailable();
  const payload = Buffer.from(JSON.stringify({
    message, context: { ...context, rastragua: projectReference(Date.now()) }, history,
  }));
  if (payload.length > 32 * 1024) throw new Error("El contexto de Surco excede el límite");

  const signal = AbortSignal.timeout(20_000);
  const result = await agentCore.send(new InvokeAgentRuntimeCommand({
    agentRuntimeArn,
    runtimeSessionId,
    contentType: "application/json",
    accept: "application/json",
    payload,
  }), { abortSignal: signal });
  if (result.statusCode !== undefined && result.statusCode !== 200) {
    throw new Error("AgentCore rechazó la solicitud");
  }
  const stream = result.response?.transformToWebStream()
    .pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal });
  const body = await readBytes(stream ?? null, 32 * 1024);
  const answer: unknown = JSON.parse(body.toString("utf8"));
  const text = extractText(answer);
  return answer && typeof answer === 'object' && 'suggestedActions' in answer
    ? { text, suggestedActions: answer.suggestedActions } : text;
}

export async function getElevenLabsKey(): Promise<string> {
  const arn = process.env.ELEVENLABS_SECRET_ARN;
  if (!arn) throw new SurcoUnavailable();
  if (cachedSecret?.arn === arn && cachedSecret.expiresAt > Date.now()) return cachedSecret.key;

  const result = await secrets.send(new GetSecretValueCommand({ SecretId: arn }), {
    abortSignal: AbortSignal.timeout(2200),
  });
  const secret = result.SecretString?.trim();
  if (!secret) throw new SurcoUnavailable();
  const key: unknown = secret.startsWith("{") ? JSON.parse(secret)?.apiKey : secret;
  if (typeof key !== "string" || !key.trim() || /[\r\n]/.test(key)) throw new SurcoUnavailable();

  cachedSecret = { arn, key: key.trim(), expiresAt: Date.now() + secretTtlMs };
  return cachedSecret.key;
}

function extractText(response: unknown): string {
  if (typeof response !== "object" || response === null || !("text" in response) || typeof response.text !== "string") {
    throw new Error("El proveedor no devolvió texto");
  }
  return response.text.trim();
}

export async function transcribe(key: string, audio: Buffer, mimeType: string, extension: string): Promise<string> {
  const form = new FormData();
  form.set("model_id", "scribe_v2");
  form.set("language_code", "spa");
  form.set("tag_audio_events", "false");
  form.set("timestamps_granularity", "none");
  form.set("file", new Blob([Uint8Array.from(audio)], { type: mimeType }), `surco.${extension}`);

  const response = await fetch(`${elevenLabsUrl}/speech-to-text`, {
    method: "POST",
    headers: { "xi-api-key": key },
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("ElevenLabs no pudo transcribir el audio");
  const body = await readBytes(response.body, 2 * 1024 * 1024);
  return extractText(JSON.parse(body.toString("utf8")));
}

export async function synthesize(key: string, speechText: string): Promise<Buffer> {
  const voiceId = process.env.ELEVENLABS_VOICE_ID;
  if (!voiceId) throw new SurcoUnavailable();
  const response = await fetch(`${elevenLabsUrl}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text: speechText, model_id: "eleven_flash_v2_5", language_code: "es", voice_settings: { stability: 0.43, similarity_boost: 0.78, speed: 1.02 } }),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/mpeg")) {
    throw new Error("ElevenLabs no devolvió audio MP3");
  }
  const audio = await readBytes(response.body, 1024 * 1024);
  if (!audio.length) throw new Error("ElevenLabs devolvió audio vacío");
  return audio;
}

// Solo se reutilizan saludos sin datos de la conversación ni referencias a la sesión.
const greetings = new Map<string, string>();
let direct: BedrockRuntimeClient | undefined;
export async function greeting(message: string) {
  const modelId = process.env.SURCO_GREETING_MODEL;
  const key = message.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[¿?¡!,.]/g,"").replace(/\s+/g," ").trim();
  if (!modelId || !/^(hola( surco)?( como estas)?|como estas|buenos dias|buenas tardes|buenas noches)$/.test(key)) return;
  if (greetings.has(key)) return greetings.get(key);
  direct ??= new BedrockRuntimeClient({ maxAttempts: 1 });
  const result = await direct.send(new ConverseCommand({
    modelId, system: [{ text: "Eres Surco, el asistente de campo. Saluda con calidez en español peruano y pregunta en qué puedes ayudar. Máximo doce palabras. Sin emojis ni formato." }],
    messages: [{role:"user",content:[{text:key}]}], inferenceConfig: {maxTokens:48,temperature:0.4}
  }), {abortSignal: AbortSignal.timeout(3500)});
  const text=result.output?.message?.content?.[0]?.text?.trim();
  if (text && result.stopReason==="end_turn") {
    greetings.set(key,text);
    return text;
  }
}

type PlanBalance =
  | { status: 'ok'; used: number; limit: number; remaining: number; checkedAt: number; resetAt?: number }
  | { status: 'denied' | 'unavailable' };

// Solo se conserva el saldo del plan de esta Lambda, nunca la respuesta de facturación.
export function planBalanceReader(getKey: () => Promise<string>, now = Date.now, request = fetch) {
  let cache: { until: number; balance: PlanBalance } | undefined;

  async function read(): Promise<PlanBalance> {
    const key = await getKey();
    const response = await request(elevenLabsUrl + '/user/subscription', {
      headers: { 'xi-api-key': key }, redirect: 'error', signal: AbortSignal.timeout(2200),
    });
    if (response.status === 401 || response.status === 403) return { status: 'denied' };
    if (!response.ok) return { status: 'unavailable' };
    const { character_count: used, character_limit: limit, next_character_count_reset_unix: reset } = await response.json();
    if (![used, limit].every(n => Number.isSafeInteger(n) && n >= 0)) return { status: 'unavailable' };
    const resetAt = Number.isSafeInteger(reset) && reset > 0 && reset <= 8640000000000 ? reset * 1000 : undefined;
    return { status: 'ok', used, limit, remaining: Math.max(0, limit - used), checkedAt: now(), resetAt };
  }

  return async () => {
    if (cache && now() < cache.until) return cache.balance;
    const balance = await read().catch((): PlanBalance => ({ status: 'unavailable' }));
    cache = { until: now() + (balance.status === 'ok' ? 30000 : 10000), balance };
    return balance;
  };
}
