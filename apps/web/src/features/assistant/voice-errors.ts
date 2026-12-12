/*
  Errores de Surco v1 (contracts/surco-v1.md) traducidos a mensajes accionables para la voz y el chat.

  Cada fallo dice qué hacer: «Reintentar» (transitorio: corte de 25 s, 429 o 504 del gateway, 503 con
  Retry-After), «Escribir la pregunta» (audio rechazado o transcripción fallida) o seguir por escrito
  (cuota agotada, micrófono denegado). Siempre conserva el `requestId` para copiarlo.
  PROVISIONAL: D4 (TRANSCRIPTION_FAILED) y D6 (corte de 25 s).
*/
import { SURCO_TIMEOUT_MS, SurcoNetworkError, SurcoRequestError } from './surco-api';

export type SurcoStage = 'transcribe' | 'chat' | 'speech' | 'microphone';

export interface SurcoFailure {
  code: string;
  message: string;
  requestId?: string;
  /** Ofrece «Reintentar». */
  retry: boolean;
  /** Ofrece «Escribir la pregunta». */
  write: boolean;
  /** No tiene arreglo inmediato en la voz: el Modo voz termina y se sigue por escrito. */
  fatal: boolean;
}

export const RECORD_LIMIT_S = 15;
const TEXT_ONLY = 'Puedes seguir por escrito.';
const timeFormat = (d: Date) => new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit' }).format(d);

/** «hoy a las 19:00 (en unas 9 h)», a partir de los segundos de `Retry-After`. */
export function whenBack(seconds: number, now = new Date()): string {
  const at = new Date(now.getTime() + seconds * 1000);
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const day = at.toDateString() === now.toDateString() ? 'hoy' : at.toDateString() === tomorrow.toDateString() ? 'mañana' : at.toLocaleDateString('es-PE');
  const span = seconds < 90 ? `en ${Math.max(1, Math.round(seconds))} s` : seconds < 5400 ? `en unos ${Math.round(seconds / 60)} min` : `en unas ${Math.round(seconds / 3600)} h`;
  return `${day} a las ${timeFormat(at)} (${span})`;
}

const failure = (f: Partial<SurcoFailure> & Pick<SurcoFailure, 'code' | 'message'>): SurcoFailure => ({ retry: false, write: false, fatal: false, ...f });

export function describeSurcoError(error: unknown, stage: SurcoStage, now = new Date()): SurcoFailure {
  const writeToo = stage === 'transcribe' || stage === 'microphone';
  if (error instanceof DOMException || (error && typeof error === 'object' && 'name' in error && stage === 'microphone')) {
    const name = (error as { name?: string }).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return failure({ code: 'microphone', fatal: true, write: true, message: `No tengo permiso para usar el micrófono. Actívalo desde el candado de la barra de direcciones. ${TEXT_ONLY}` });
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') {
      return failure({ code: 'no-microphone', fatal: true, write: true, message: `No encuentro un micrófono disponible. Conecta uno y vuelve a intentarlo. ${TEXT_ONLY}` });
    }
    if (name === 'NotSupportedError') {
      return failure({ code: 'unsupported', fatal: true, write: true, message: `Este navegador no permite grabar audio. ${TEXT_ONLY}` });
    }
  }
  if (error instanceof SurcoNetworkError) {
    if (error.reason === 'timeout') {
      return failure({ code: 'timeout', retry: true, write: writeToo, message: `Surco tardó más de ${Math.round(SURCO_TIMEOUT_MS / 1000)} segundos en responder. Pulsa Reintentar o escribe la pregunta.` });
    }
    return failure({ code: error.reason, retry: true, write: writeToo, message: 'No pude conectar con Surco. Revisa la conexión y pulsa Reintentar, o escribe la pregunta.' });
  }
  if (!(error instanceof SurcoRequestError)) {
    if (stage === 'speech') return failure({ code: 'speech', message: 'El audio no está disponible ahora. Puedes leer la respuesta.' });
    if (stage === 'chat') return failure({ code: 'invalid', retry: true, message: 'Surco devolvió una respuesta que no se puede mostrar. Pulsa Reintentar.' });
    const empty = error instanceof Error && /habla|grab/i.test(error.message);
    return failure({ code: empty ? 'empty' : 'audio', retry: !empty, write: true,
      message: empty ? 'No entendí nada en la grabación. Vuelve a grabar más cerca del micrófono o escribe la pregunta.' : 'No pude preparar la grabación. Vuelve a grabar o escribe la pregunta.' });
  }

  const { status, code, requestId, retryAfter } = error;
  const f = (x: Partial<SurcoFailure> & Pick<SurcoFailure, 'code' | 'message'>) => failure({ requestId, ...x });
  if (code === 'DEMO_QUOTA_EXCEEDED') {
    return f({ code, fatal: true, write: true, message: `La demo de Surco alcanzó su límite diario. ${retryAfter !== undefined ? `Vuelve a estar disponible ${whenBack(retryAfter, now)}.` : 'Vuelve a estar disponible mañana.'} ${TEXT_ONLY}` });
  }
  if (stage === 'speech') {
    return f({ code: code ?? `HTTP_${status}`, message: status === 403 ? 'El permiso para escuchar caducó. Vuelve a preguntar a Surco.' : 'El audio no está disponible ahora. Puedes leer la respuesta.' });
  }
  if (status === 429) {
    return f({ code: code ?? 'THROTTLED', retry: true, write: writeToo, message: `Hay muchas solicitudes a la vez. Espera ${retryAfter ? `${retryAfter} s` : 'unos segundos'} y pulsa Reintentar.` });
  }
  if (status === 504) {
    return f({ code: code ?? 'GATEWAY_TIMEOUT', retry: true, write: writeToo, message: 'El servicio tardó demasiado en responder. Es un fallo pasajero: pulsa Reintentar o escribe la pregunta.' });
  }
  if (status === 503) {
    return f({ code: code ?? 'SURCO_UNAVAILABLE', retry: true, write: writeToo, message: `Surco no está disponible ahora mismo. Vuelve a intentarlo ${retryAfter ? `en ${retryAfter} s` : 'en unos segundos'} con Reintentar.` });
  }
  if (code === 'INVALID_AUDIO_FORMAT' || code === 'INVALID_AUDIO_TYPE' || status === 415) {
    return f({ code: code ?? 'INVALID_AUDIO_FORMAT', write: true, message: 'El servicio no aceptó el formato del audio (WAV PCM de 16 bits, mono y 16 kHz). Vuelve a grabar o escribe la pregunta.' });
  }
  if (code === 'PAYLOAD_TOO_LARGE' || status === 413) {
    return f({ code: 'PAYLOAD_TOO_LARGE', write: true, message: `La grabación supera los ${RECORD_LIMIT_S} segundos. Graba una pregunta más corta o escríbela.` });
  }
  if (code === 'INVALID_AUDIO') {
    return f({ code, write: true, message: 'La grabación llegó vacía. Habla más cerca del micrófono y vuelve a grabar, o escribe la pregunta.' });
  }
  if (code === 'INVALID_MESSAGE') {
    return f({ code, write: true, message: 'La pregunta debe tener entre 1 y 1200 caracteres. Revísala y vuelve a enviarla.' });
  }
  if (status === 401 || status === 403 || code === 'INVALID_DEMO_CLIENT') {
    return f({ code: code ?? `HTTP_${status}`, fatal: true, write: true, message: `El servicio de Surco no acepta solicitudes desde esta página. ${TEXT_ONLY}` });
  }
  if (status === 502 || code === 'SURCO_PROVIDER_ERROR' || code === 'TRANSCRIPTION_FAILED') {
    return stage === 'chat'
      ? f({ code: code ?? 'SURCO_PROVIDER_ERROR', retry: true, message: 'El agente de Surco no respondió. Te muestro la guía local; pulsa Reintentar para preguntarle otra vez.' })
      : f({ code: code ?? 'SURCO_PROVIDER_ERROR', retry: true, write: true, message: 'No pude transcribir la grabación. Pulsa Reintentar, vuelve a grabar o escribe la pregunta.' });
  }
  return f({ code: code ?? `HTTP_${status}`, retry: true, write: writeToo, message: 'Surco no pudo completar la solicitud. Pulsa Reintentar o escribe la pregunta.' });
}
