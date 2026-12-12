/*
  Contenedor del Modo voz, cargado con React.lazy desde «Hablar con Surco» (voice-dock.tsx). Viaja en su
  propio chunk junto con VoiceModeView y su CSS.

  Elige la sesión (voice-mode.ts): por turnos con Surco v1, simulada sin API o, cuando exista la ruta (D2),
  en tiempo real con ElevenLabs. La vista solo conoce `VoiceSessionHandle`.
*/
import { useEffect, useState, type ReactNode } from 'react';
import { getSessionId } from '../../lib/parcel-api';
import VoiceModeView from './VoiceModeView';
import type { VoiceSessionHandle } from './voice-session';
import { useTurnVoiceSession, type TurnSessionProps } from './voice-turns';
import { voiceModeKind } from './voice-mode';
import type { ConsoleSnapshot } from './types';

export interface VoiceModePanelProps extends TurnSessionProps {
  getSnapshot(): ConsoleSnapshot | null;
  onExit(): void;
  children?: ReactNode;
}

function TurnsPanel({ onExit, children, ...props }: VoiceModePanelProps) {
  const session = useTurnVoiceSession(props);
  // La transcripción ya está en el historial: cada pregunta pasa por el envío del chat.
  return <VoiceModeView session={session} onExit={onExit} onEnd={() => { }}>{children}</VoiceModeView>;
}

/** PROVISIONAL (D2): solo con la ruta de sesión publicada. Hoy no se monta nunca. */
function RealtimePanel({ onExit, children, tools, append, nextId, baseUrl, sessionId }: VoiceModePanelProps & { baseUrl: string; sessionId: string }) {
  const [session, setSession] = useState<VoiceSessionHandle | null>(null);
  useEffect(() => {
    let alive = true;
    let created: VoiceSessionHandle | null = null;
    void import('./voice-realtime').then(({ createRealtimeVoiceSession }) => {
      if (!alive) return;
      created = createRealtimeVoiceSession({ baseUrl, sessionId, tools });
      setSession(created);
    });
    return () => { alive = false; created?.end(); };
  }, [baseUrl, sessionId, tools]);
  if (!session) return <p className="sv-sr" role="status">Conectando con Surco…</p>;
  return <VoiceModeView session={session} onExit={onExit}
    onEnd={lines => append(lines.filter(l => l.final).map(l => l.role === 'user'
      ? { id: nextId('u'), role: 'user' as const, text: l.text }
      : { id: nextId('a'), role: 'assistant' as const, blocks: [{ type: 'text' as const, text: l.text }] }))}>{children}</VoiceModeView>;
}

export default function VoiceModePanel(props: VoiceModePanelProps) {
  const baseUrl = import.meta.env.PUBLIC_VOICE_BASE_URL?.trim() || import.meta.env.PUBLIC_SURCO_API_BASE_URL?.trim() || undefined;
  const sessionId = (() => { try { return props.getSnapshot()?.mode === 'live' ? getSessionId() : undefined; } catch { return undefined; } })();
  const kind = voiceModeKind({ hasSurcoApi: !!props.api, sessionId, agent: import.meta.env.PUBLIC_VOICE_AGENT, baseUrl });
  if (kind === 'realtime' && baseUrl && sessionId) return <RealtimePanel {...props} baseUrl={baseUrl} sessionId={sessionId} />;
  return <TurnsPanel {...props} />;
}
