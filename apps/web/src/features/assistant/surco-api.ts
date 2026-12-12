import { validateActions, type Action } from '../../../../../services/api/src/surco/actions';
/*
  Cliente de Surco v1 (contracts/surco-v1.md, borrador del PR #4) sobre /v1/surco/demo/*.
  Añadidos de la voz (aditivos): errores con `code`, `requestId` y `Retry-After`; fallos de red o de tiempo
  (SurcoNetworkError); corte del navegador a 25 s (PROVISIONAL, D6) y los campos propuestos del chat
  `grounded`, `reason`, `citations` y `suggestedAction` (PROVISIONAL, D3), que se ignoran si no llegan.
*/
import { selectedZone } from '../../lib/rain-location';

export const MAX_SURCO_MESSAGE = 1200;
const MAX_SPEECH_TEXT = 1800;
const CLIENT_KEY = 'rastragua.surco.client';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let temporaryClientId: string | undefined;

export interface SurcoAnswer { text: string; speechToken?: string }
export type SurcoSpeech = Required<SurcoAnswer> | { text: string; forecast: true };

// La firma pertenece a la respuesta exacta del servidor. Solo permitimos diferencias
// de formato al contrastarla con el parte local que está leyendo el usuario.
const spokenWords = (text: string) => text.normalize('NFC').toLowerCase()
  .replace(/por ciento/g, '%')
  .replace(/[.,](?!\d)|[;·¿?¡!"“”]/g, ' ').replace(/\s*%/g, '%').replace(/\s+/g, ' ').trim();

/** PROVISIONAL (D3): acción sugerida por el agente. Nunca se ejecuta sin la tarjeta de confirmación. */
export interface SurcoSuggestedAction { type: 'SCHEDULE_INSPECTION'; parcelId: string; requiresConfirmation: true }
/** Respuesta del chat con los campos propuestos (D3), todos opcionales. */
export interface SurcoChatAnswer extends SurcoAnswer {
  grounded?: boolean;
  reason?: string;
  citations?: string[];
  suggestedAction?: SurcoSuggestedAction;
  suggestedActions?: Action[];
  forecast?: boolean;
  /** Memoria de la conversación (AgentCore Memory) y clima de Open-Meteo, de Álvaro. */
  memory?: boolean;
  weatherAt?: string;
  weatherPlace?: string;
}
/** Alias del nombre que usa el código de Álvaro. */
export type SurcoReply = SurcoChatAnswer;

/** PROVISIONAL (D6): corte del navegador por debajo de los 28 s de la integración de API Gateway. */
export const SURCO_TIMEOUT_MS = 25_000;
/** Turno previo de la conversación. El servidor arma el contexto de parcelas; esto es solo el hilo. */
export interface SurcoTurn { role: 'user' | 'assistant'; text: string }
export const MAX_HISTORY_TURNS = 6;
export const MAX_HISTORY_TEXT = 600;
/** Últimos turnos válidos para el backend, recortados a su límite. */
export function historyFor(turns: SurcoTurn[]): SurcoTurn[] {
  return turns
    .map(turn => ({ role: turn.role, text: turn.text.replace(/\s+/g, ' ').trim().slice(0, MAX_HISTORY_TEXT) }))
    .filter(turn => turn.text)
    .slice(-MAX_HISTORY_TURNS);
}

export class SurcoRequestError extends Error {
  constructor(
    public readonly status: number,
    /** `code` del cuerpo de error del contrato. Falta en las respuestas del gateway (429 throttling, 504). */
    public readonly code?: string,
    public readonly requestId?: string,
    /** Segundos de `Retry-After`. */
    public readonly retryAfter?: number,
  ) { super('Surco no pudo completar la solicitud.'); }
}

/** La petición no tuvo respuesta: sin red, corte del navegador (25 s) o cancelada por quien llama. */
export class SurcoNetworkError extends Error {
  constructor(public readonly reason: 'network' | 'timeout' | 'aborted') { super('Surco no respondió.'); }
}

/** `Retry-After` en segundos (número o fecha HTTP). */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v);
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.round((at - now) / 1000));
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

function clientId() {
  try {
    const saved = localStorage.getItem(CLIENT_KEY);
    if (saved && uuidV4.test(saved)) return saved;
  } catch { /* El navegador puede bloquear localStorage. */ }
  const id = temporaryClientId ??= crypto.randomUUID();
  try { localStorage.setItem(CLIENT_KEY, id); } catch { /* Reutiliza el identificador en esta página. */ }
  return id;
}

/** Quita marcas de Markdown que se verían o se leerían literales (**negrita**, # títulos, listas). */
export function plainText(value: string): string {
  return value
    .replace(/\*\*(.+?)\*\*/gs, '$1')
    .replace(/__(.+?)__/gs, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}
export function createSurcoApi(baseUrl: string) {
  const base = `${baseUrl.replace(/\/+$/, '')}/v1/surco/demo`;
  async function post(path: 'chat' | 'transcribe' | 'speech', body: object, signal: AbortSignal) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), SURCO_TIMEOUT_MS);
    let request: Response;
    try {
      request = await fetch(`${base}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Surco-Client': clientId() },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, timeout.signal]),
      });
    } catch {
      throw new SurcoNetworkError(signal.aborted ? 'aborted' : timeout.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
    if (!request.ok) {
      let code: string | undefined;
      let requestId = request.headers.get('X-Request-Id') ?? undefined;
      try {
        const data = await request.clone().json() as { code?: unknown; requestId?: unknown };
        if (nonEmpty(data.code)) code = data.code;
        if (nonEmpty(data.requestId)) requestId = data.requestId;
      } catch { /* El gateway puede responder sin cuerpo JSON. */ }
      throw new SurcoRequestError(request.status, code, requestId, parseRetryAfter(request.headers.get('Retry-After')));
    }
    return request;
  }

  return {
    async chat(message: string, signal: AbortSignal, options: { forecast?: true; sessionId?: string; selectedId?: string; history?: SurcoTurn[] } = {}): Promise<SurcoChatAnswer> {
      const history = historyFor(options.history ?? []);
      const body = { message, point: selectedZone(), ...(options.forecast ? { forecast: true } : {}), ...(options.selectedId ? { selectedId: options.selectedId } : {}), ...(options.sessionId ? { sessionId: options.sessionId } : {}), ...(history.length ? { history } : {}) };
      const data = await (await post('chat', body, signal)).json() as Record<string, unknown>;
      const { text, speechToken } = data;
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_SPEECH_TEXT) throw new Error('Respuesta inválida.');
      // La firma de voz corresponde exactamente al texto normalizado por el servidor.
      const token = typeof speechToken === 'string' && speechToken ? speechToken : undefined;
      const answer: SurcoChatAnswer = { text: token ? text : plainText(text), speechToken: token };
      // Campos propuestos (D3): solo se aceptan con la forma del contrato.
      if (typeof data.grounded === 'boolean') answer.grounded = data.grounded;
      if (nonEmpty(data.reason)) answer.reason = data.reason;
      if (Array.isArray(data.citations)) {
        const citations = [...new Set(data.citations.filter(nonEmpty))].slice(0, 6);
        if (citations.length) answer.citations = citations;
      }
      const action = data.suggestedAction as Record<string, unknown> | null | undefined;
      if (data.forecast === true) answer.forecast = true;
      if ('suggestedActions' in data) {
        answer.suggestedActions = validateActions(data.suggestedActions);
      } else if (action && action.type === 'SCHEDULE_INSPECTION' && nonEmpty(action.parcelId) && action.requiresConfirmation === true) {
        answer.suggestedAction = { type: 'SCHEDULE_INSPECTION', parcelId: action.parcelId, requiresConfirmation: true };
      }
      if (data.memory === true) answer.memory = true;
      if (nonEmpty(data.weatherPlace)) answer.weatherPlace = data.weatherPlace;
      if (nonEmpty(data.weatherAt)) answer.weatherAt = data.weatherAt;
      return answer;
    },
    async transcribe(audioBase64: string, signal: AbortSignal): Promise<string> {
      const { text } = await (await post('transcribe', { audioBase64, mimeType: 'audio/wav' }, signal)).json();
      if (typeof text !== 'string' || !text.trim()) throw new Error('No se detectó habla en la grabación.');
      return text.trim().slice(0, MAX_SURCO_MESSAGE);
    },
    async speech(voice: SurcoSpeech, signal: AbortSignal): Promise<Blob> {
      if ('forecast' in voice) {
        // Se solicita la lectura solo al escuchar o durante la conversación por voz.
        const prompt = '¿Me lees este pronóstico de lluvia de Open-Meteo tal como está escrito? Conserva el lugar, el periodo, el porcentaje y las horas. Responde solo con el texto del parte, sin encabezado ni comentarios.';
        const answer = await this.chat(prompt + '\n' + voice.text, signal);
        signal.throwIfAborted();
        if (!answer.speechToken || spokenWords(answer.text) !== spokenWords(voice.text)) {
          throw new Error('No hay una lectura verificada del pronóstico.');
        }
        voice = { text: answer.text, speechToken: answer.speechToken };
      }
      const audio = await (await post('speech', voice, signal)).blob();
      if (!audio.size || !audio.type.startsWith('audio/mpeg')) throw new Error('Surco no devolvió un audio válido.');
      return audio;
    },
  };
}

export type SurcoApi = ReturnType<typeof createSurcoApi>;
