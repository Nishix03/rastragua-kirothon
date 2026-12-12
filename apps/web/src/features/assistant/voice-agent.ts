/*
  Modo voz en tiempo real con un agente de ElevenLabs: configuración y pedido de la Sesión de voz.

  ESTADO: DESACTIVADO Y PROVISIONAL (D2). El contrato Surco v1 (PR #4) describe voz por turnos y NO tiene
  ruta de sesión en tiempo real. El Modo voz usa hoy `TurnsVoiceSession` (voice-turns.ts). Este archivo
  queda listo para cuando Álvaro publique la ruta y Piero la añada al contrato.

  Este archivo NO importa el SDK. `@elevenlabs/react` solo se carga en voice-realtime.ts, de forma diferida.
  Aquí no se maneja ninguna clave: la API firma la sesión en el servidor y devuelve un token o una URL firmada.

  CONTRATO PROVISIONAL (D1 y D2), sin ruta en el backend:
    POST {base}/v1/surco/voice-session          (antes /v1/assistant/voice-session; D1 adopta /v1/surco/*)
      cuerpo (application/json): {"sessionId": "<uuid>"}
      200 → {"conversationToken": "...", "expiresAt": "ISO-8601"}   (WebRTC)
         o {"signedUrl": "wss://...", "expiresAt": "ISO-8601"}      (WebSocket)
    Errores con la forma {"code","message","requestId"} y cabecera X-Request-Id.
      401/403 → la sesión de voz caducó · 429 → límite · 5xx → fallo del servicio.

  Activación: PUBLIC_VOICE_AGENT=elevenlabs Y `REALTIME_ROUTE_READY` en true (cuando exista la ruta). Con
  cualquier otra combinación, el Modo voz es por turnos (con API) o simulado (sin API).

  API del SDK anotada para la 21.2 (@elevenlabs/react 1.26.3, que reexporta @elevenlabs/client 1.42.0;
  https://elevenlabs.io/docs/eleven-agents/libraries/react):
  - `ConversationProvider` envuelve el árbol y acepta las mismas opciones que `useConversation`
    (callbacks, `clientTools`, `overrides`, `textOnly`, `serverLocation`) y `isMuted`/`onMutedChange`
    para silenciar el micrófono de forma controlada. Todos los hooks exigen ese proveedor.
  - `useConversation()` combina los hooks granulares (`useConversationControls`, `useConversationStatus`,
    `useConversationInput`, `useConversationMode`, `useConversationClientTool`). Devuelve:
      estado: `status` ('disconnected' | 'connecting' | 'connected'), `mode` ('speaking' | 'listening'),
              `isSpeaking`, `isListening`, `isMuted`, `setMuted(bool)`, `message`.
      métodos: `startSession(config) → Promise<conversationId>`, `endSession()`,
               `setVolume({ volume: 0..1 })`, `getInputVolume()` y `getOutputVolume()` (0..1),
               `sendUserMessage(text)`, `sendContextualUpdate(text)`, `sendUserActivity()`, `getId()`.
  - `startSession` exige exactamente uno de `agentId`, `signedUrl` (connectionType 'websocket') o
    `conversationToken` (connectionType 'webrtc'). Acepta `dynamicVariables: Record<string, string |
    number | boolean>`, `userId` y `overrides`.
  - `clientTools: { nombre: (params) => valor | Promise<valor> }`. El valor vuelve al agente; para que el
    agente lo espere, la herramienta debe estar marcada como bloqueante en la consola de ElevenLabs.
    `useConversationClientTool(nombre, handler)` las registra desde un componente con el cierre actual.
  - Callbacks: `onConnect({conversationId})`, `onDisconnect(details)`, `onMessage(payload)` (transcripciones
    del usuario y respuestas del agente), `onModeChange({mode})`, `onStatusChange({status})`,
    `onError(message, context?)`, `onUnhandledClientToolCall(params)`.
  - El micrófono: el SDK pide permiso al iniciar; conviene explicarlo antes en la interfaz.
*/

export type VoiceAgentKind = 'elevenlabs' | 'local';

export type VoiceSession =
  | { kind: 'token'; conversationToken: string; expiresAt?: string }
  | { kind: 'signed-url'; signedUrl: string; expiresAt?: string };

export type VoiceAgentErrorCode = 'expired' | 'rate' | 'server' | 'network' | 'timeout' | 'aborted';

export class VoiceAgentError extends Error {
  constructor(readonly code: VoiceAgentErrorCode, message: string, readonly requestId?: string) {
    super(message);
    this.name = 'VoiceAgentError';
  }
}

const TIMEOUT_MS = 10000;

const messages: Record<VoiceAgentErrorCode, string> = {
  expired: 'La sesión de voz caducó. Vuelve a pulsar «Hablar con Surco» o escribe la pregunta.',
  rate: 'Hay muchas conversaciones de voz ahora mismo. Espera unos segundos e inténtalo de nuevo.',
  server: 'El servicio de voz falló. Inténtalo de nuevo; si sigue fallando, escribe la pregunta.',
  network: 'No se pudo conectar con el servicio de voz. Revisa la conexión o escribe la pregunta.',
  timeout: 'El servicio de voz tardó demasiado en responder. Inténtalo de nuevo o escribe la pregunta.',
  aborted: 'Se canceló la conversación de voz.',
};
export const voiceAgentMessage = (code: VoiceAgentErrorCode) => messages[code];

/** PROVISIONAL (D2): ruta de la Sesión de voz en tiempo real. No existe en el backend. */
export const REALTIME_SESSION_PATH = '/v1/surco/voice-session';
/** Pasa a true cuando Álvaro publique la ruta y Piero la añada al contrato (D2). */
export const REALTIME_ROUTE_READY = false;

export interface VoiceAgentConfig { agent: VoiceAgentKind; baseUrl?: string }

/** Configuración de compilación. Sin base o sin ruta publicada, el tiempo real queda desactivado. */
export function voiceAgentConfig(env: { agent?: string; voiceBaseUrl?: string; apiBaseUrl?: string; routeReady?: boolean } = {
  agent: import.meta.env.PUBLIC_VOICE_AGENT,
  voiceBaseUrl: import.meta.env.PUBLIC_VOICE_BASE_URL,
  apiBaseUrl: import.meta.env.PUBLIC_API_BASE_URL,
}): VoiceAgentConfig {
  const baseUrl = (env.voiceBaseUrl || env.apiBaseUrl || '').trim() || undefined;
  const ready = env.routeReady ?? REALTIME_ROUTE_READY;
  const agent: VoiceAgentKind = env.agent === 'elevenlabs' && baseUrl && ready ? 'elevenlabs' : 'local';
  return { agent, baseUrl };
}

function errorFromStatus(status: number, requestId?: string): VoiceAgentError {
  if (status === 401 || status === 403) return new VoiceAgentError('expired', messages.expired, requestId);
  if (status === 429) return new VoiceAgentError('rate', messages.rate, requestId);
  return new VoiceAgentError('server', messages.server, requestId);
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Valida el cuerpo 200. Devuelve null si no tiene la forma del contrato. */
export function parseVoiceSession(body: unknown): VoiceSession | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const expiresAt = nonEmpty(b.expiresAt) ? b.expiresAt : undefined;
  if (nonEmpty(b.conversationToken)) return { kind: 'token', conversationToken: b.conversationToken, expiresAt };
  if (nonEmpty(b.signedUrl) && /^wss?:\/\//i.test(b.signedUrl)) return { kind: 'signed-url', signedUrl: b.signedUrl, expiresAt };
  return null;
}

/** Pide a la API una Sesión de voz de un solo uso. Lanza VoiceAgentError. */
export async function requestVoiceSession(
  sessionId: string,
  options: { baseUrl: string; signal?: AbortSignal },
): Promise<VoiceSession> {
  const base = options.baseUrl.replace(/\/+$/, '');
  const { signal } = options;
  if (signal?.aborted) throw new VoiceAgentError('aborted', messages.aborted);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    let res: Response;
    try {
      res = await fetch(`${base}${REALTIME_SESSION_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId }),
        signal: controller.signal,
      });
    } catch {
      if (signal?.aborted) throw new VoiceAgentError('aborted', messages.aborted);
      if (timedOut) throw new VoiceAgentError('timeout', messages.timeout);
      throw new VoiceAgentError('network', messages.network);
    }

    const headerId = res.headers.get('X-Request-Id') ?? undefined;
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (signal?.aborted) throw new VoiceAgentError('aborted', messages.aborted);
    const bodyId = body && typeof body === 'object' && nonEmpty((body as { requestId?: unknown }).requestId)
      ? (body as { requestId: string }).requestId : undefined;
    const requestId = bodyId ?? headerId;

    if (!res.ok) throw errorFromStatus(res.status, requestId);
    const session = parseVoiceSession(body);
    if (!session) throw new VoiceAgentError('server', messages.server, requestId);
    return session;
  } catch (err) {
    if (err instanceof VoiceAgentError) throw err;
    if (signal?.aborted) throw new VoiceAgentError('aborted', messages.aborted);
    if (timedOut) throw new VoiceAgentError('timeout', messages.timeout);
    throw new VoiceAgentError('network', messages.network);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
