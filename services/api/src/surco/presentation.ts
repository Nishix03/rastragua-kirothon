import { createHmac, timingSafeEqual } from 'node:crypto';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { activeWindow, type PresentationWindow, type quotaReader } from './demo-quota';

export interface Presentation {
  window?: PresentationWindow;
  read: ReturnType<typeof quotaReader>;
  key: () => Promise<string>;
}

export function presentationKey(arn: string | undefined) {
  const client = new SecretsManagerClient({ maxAttempts: 2 });
  let cached: { value: string; until: number } | undefined;
  return async () => {
    if (!arn) throw new Error('Falta configurar la clave de presentación');
    if (cached && cached.until > Date.now()) return cached.value;
    const { SecretString: value } = await client.send(new GetSecretValueCommand({ SecretId: arn }),
      { abortSignal: AbortSignal.timeout(2500) });
    if (!value || value.length < 32) throw new Error('Clave no disponible');
    cached = { value, until: Date.now() + 60_000 };
    return value;
  };
}

function matches(input: string, expected: string) {
  const bytes = Buffer.from(input);
  const other = Buffer.from(expected);
  return bytes.length === other.length && timingSafeEqual(bytes, other);
}

// Credencial de sesión ligada al navegador, IP y ventana. El secreto nunca se devuelve.
export async function presentationAuth(config: Presentation, now: number, caller: string,
  authorization?: string, password?: unknown) {
  const window = config.window;
  if (!activeWindow(now, window)) return { presenter: false };
  if (password === undefined && !authorization) return { presenter: false };
  const key = await config.key();
  const token = createHmac('sha256', key).update(JSON.stringify(['surco-presenter-v1', caller, window.start, window.end])).digest('hex');
  if (password !== undefined) {
    if (typeof password !== 'string' || !matches(password, key)) return { presenter: false };
    return { presenter: true, token };
  }
  return { presenter: matches(authorization ?? '', 'Bearer ' + token) };
}
