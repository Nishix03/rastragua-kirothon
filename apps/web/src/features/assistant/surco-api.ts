import { selectedZone } from '../../lib/rain-location';

export const MAX_SURCO_MESSAGE = 1200;
const MAX_SPEECH_TEXT = 1800;
const CLIENT_KEY = 'rastragua.surco.client';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let temporaryClientId: string | undefined;

export interface SurcoAnswer { text: string; speechToken?: string }
export interface SurcoReply extends SurcoAnswer { memory?: boolean; weatherAt?: string; weatherPlace?: string }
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
  constructor(public readonly status: number) { super('Surco no pudo completar la solicitud.'); }
}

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
    const request = await fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Surco-Client': clientId() },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(31_000)]),
    });
    if (!request.ok) throw new SurcoRequestError(request.status);
    return request;
  }

  return {
    async chat(message: string, signal: AbortSignal, options: { sessionId?: string; selectedId?: string; history?: SurcoTurn[] } = {}): Promise<SurcoReply> {
      const history = historyFor(options.history ?? []);
      const body = { message, point: selectedZone(), ...(options.selectedId ? { selectedId: options.selectedId } : {}), ...(options.sessionId ? { sessionId: options.sessionId } : {}), ...(history.length ? { history } : {}) };
      const { text, speechToken, memory, weatherAt, weatherPlace } = await (await post('chat', body, signal)).json();
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_SPEECH_TEXT) throw new Error('Respuesta inválida.');
      // La firma de voz corresponde exactamente al texto normalizado por el servidor.
      const token = typeof speechToken === 'string' && speechToken ? speechToken : undefined;
      return { text: token ? text : plainText(text), speechToken: token, memory: memory === true, weatherPlace, weatherAt };
    },
    async transcribe(audioBase64: string, signal: AbortSignal): Promise<string> {
      const { text } = await (await post('transcribe', { audioBase64, mimeType: 'audio/wav' }, signal)).json();
      if (typeof text !== 'string' || !text.trim()) throw new Error('No se detectó habla en la grabación.');
      return text.trim().slice(0, MAX_SURCO_MESSAGE);
    },
    async speech(voice: Required<SurcoAnswer>, signal: AbortSignal): Promise<Blob> {
      const audio = await (await post('speech', voice, signal)).blob();
      if (!audio.size || !audio.type.startsWith('audio/mpeg')) throw new Error('Surco no devolvió un audio válido.');
      return audio;
    },
  };
}

export type SurcoApi = ReturnType<typeof createSurcoApi>;
