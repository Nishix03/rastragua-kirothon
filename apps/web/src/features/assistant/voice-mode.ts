/*
  Qué Sesión de voz usa el Modo voz. PROVISIONAL (D2 y D8).

    1. 'realtime' (ElevenLabs Agents): PUBLIC_VOICE_AGENT=elevenlabs, base de API y ruta de sesión publicada
       (REALTIME_ROUTE_READY). Hoy nunca se cumple: el contrato Surco v1 no tiene esa ruta (D2).
    2. 'turns' (Surco v1 por turnos): hay `surcoApi` (PUBLIC_SURCO_API_BASE_URL en modo live, como decide
       ParcelConsole). Usa useSurcoMicrophone y useSurcoPlayback de Álvaro.
    3. 'local' (simulado): sin `surcoApi`, por ejemplo con PUBLIC_DATA_MODE=fixture.
*/
import { voiceAgentConfig } from './voice-agent';

export type VoiceModeKind = 'realtime' | 'turns' | 'local';

export function voiceModeKind(options: { hasSurcoApi: boolean; sessionId?: string; agent?: string; baseUrl?: string; routeReady?: boolean }): VoiceModeKind {
  const agent = voiceAgentConfig({ agent: options.agent, voiceBaseUrl: options.baseUrl, routeReady: options.routeReady });
  if (agent.agent === 'elevenlabs' && options.sessionId) return 'realtime';
  return options.hasSurcoApi ? 'turns' : 'local';
}
