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
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
