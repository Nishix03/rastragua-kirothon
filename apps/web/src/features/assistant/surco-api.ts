export const MAX_SURCO_MESSAGE = 1200;
const MAX_SPEECH_TEXT = 1800;
const CLIENT_KEY = 'rastragua.surco.client';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let temporaryClientId: string | undefined;

export interface SurcoAnswer { text: string; speechToken?: string }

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
    async chat(message: string, signal: AbortSignal): Promise<SurcoAnswer> {
      const { text, speechToken } = await (await post('chat', { message }, signal)).json();
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_SPEECH_TEXT) throw new Error('Respuesta inválida.');
      return { text, speechToken: typeof speechToken === 'string' && speechToken ? speechToken : undefined };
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

export const RECORD_SECONDS = 15;
const SAMPLE_RATE = 16_000;

export async function encodeWav(recording: Blob): Promise<string> {
  if (!recording.size) throw new Error('No se grabó audio.');
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await decoder.decodeAudioData(await recording.arrayBuffer());
  const length = Math.min(audio.length, RECORD_SECONDS * SAMPLE_RATE);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel));
  const bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset: number, label: string) => bytes.set(new TextEncoder().encode(label), offset);

  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, length * 2, true);

  for (let index = 0; index < length; index++) {
    const mix = channels.reduce((sum, channel) => sum + channel[index], 0) / channels.length;
    const sample = Math.max(-1, Math.min(1, mix));
    view.setInt16(44 + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}
