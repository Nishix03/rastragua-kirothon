/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** `fixture` solo cuando se pide de forma explícita. Cualquier otro valor se trata como `live`. */
  readonly PUBLIC_DATA_MODE?: 'fixture' | 'live';
  /** Base de la API sin sufijo `/v1`. Obligatoria en modo `live`. */
  readonly PUBLIC_API_BASE_URL?: string;
  /** API de voz cuando Surco se despliega aparte de la API de parcelas. */
  readonly PUBLIC_SURCO_API_BASE_URL?: string;
  /** URL pública del sitio (Amplify) para la URL canónica y las vistas previas del enlace. */
  readonly PUBLIC_SITE_URL?: string;
  /** Voz de Surco: `api` usa las rutas de voz de AWS; cualquier otro valor, el modo simulado del navegador. */
  readonly PUBLIC_VOICE_MODE?: 'fixture' | 'api';
  /** Base de las rutas de voz sin `/v1`. Por defecto, PUBLIC_API_BASE_URL. */
  readonly PUBLIC_VOICE_BASE_URL?: string;
  /** Modo voz de Surco: `elevenlabs` usa el agente real vía /v1/assistant/voice-session; cualquier otro valor, el modo simulado local. */
  readonly PUBLIC_VOICE_AGENT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
