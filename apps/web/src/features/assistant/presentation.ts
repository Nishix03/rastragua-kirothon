const CLIENT_KEY = 'rastragua.surco.client';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let temporaryClientId: string | undefined;

function clientId() {
  try {
    const saved = localStorage.getItem(CLIENT_KEY);
    if (saved && uuidV4.test(saved)) return saved;
  } catch { /* El navegador puede bloquear localStorage. */ }
  const id = temporaryClientId ??= crypto.randomUUID();
  try { localStorage.setItem(CLIENT_KEY, id); } catch { /* Reutiliza el identificador en esta página. */ }
  return id;
}

export interface Counter {
  route: 'chat' | 'transcribe' | 'speech';
  globalLimit: number; globalLeft: number; ipLimit: number; ipLeft: number;
  left: number; alert: 0 | 80 | 95; resetAt: number;
}
export interface Quotas {
  elevenLabs?:
    | { status: 'ok'; remaining: number; limit: number; used: number; checkedAt: number; resetAt?: number }
    | { status: 'denied' | 'unavailable' };
  now: number; start?: number; end?: number; active: boolean; presenter: boolean; quotas: Counter[];
}

let grant: { base: string; token: string; until: number } | undefined;
export function signOut() { grant = undefined; }

export function demoHeaders(base: string): Record<string, string> {
  if (grant && performance.now() >= grant.until) signOut();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Surco-Client': clientId() };
  if (grant?.base === base) headers.Authorization = 'Bearer ' + grant.token;
  return headers;
}

export function quotaChanged(base: string, status: number) {
  if (status === 401 && grant?.base === base) signOut();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('surco-quota', { detail: base }));
}

export async function readQuota(base: string, signal: AbortSignal, password?: string): Promise<Quotas> {
  const response = await fetch(base + '/quota', {
    method: 'POST', headers: demoHeaders(base), redirect: 'error', cache: 'no-store',
    body: JSON.stringify({ password }), signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (response.status === 401) {
    signOut();
    throw new Error('Comprueba la clave y el horario. Si cambiaste de red, vuelve a entrar.');
  }
  if (response.status === 429) throw new Error('Hay varias consultas en curso. Espera unos segundos.');
  if (!response.ok) throw new Error('Los contadores de Surco aún no están disponibles.');
  const { token, ...data } = await response.json() as Quotas & { token?: string };
  signal.throwIfAborted();
  if (!data.presenter) signOut();
  if (data.presenter && token && data.end && data.end > data.now) {
    grant = { base, token, until: performance.now() + data.end - data.now };
  }
  return data;
}
