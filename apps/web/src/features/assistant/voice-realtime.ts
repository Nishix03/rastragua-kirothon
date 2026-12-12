/*
  Modo voz en tiempo real con ElevenLabs Agents. DESACTIVADO Y PROVISIONAL (D2): no existe la ruta de sesión.

  Solo se crea si `voiceAgentConfig()` devuelve 'elevenlabs' (PUBLIC_VOICE_AGENT=elevenlabs y
  REALTIME_ROUTE_READY). El SDK (`@elevenlabs/react`, que reexporta `Conversation` de `@elevenlabs/client`)
  se importa de forma diferida dentro de `start`, así que no entra en ningún chunk hasta que se usa.

  Las herramientas de cliente (`selectParcel`, `reveal`, `setLayer`, `getConsoleState`, `proposeSchedule`)
  son las de voice-tools.ts. `proposeSchedule` abre la tarjeta y no programa sin confirmación.
*/
import { requestVoiceSession, VoiceAgentError, type VoiceSession } from './voice-agent';
import type { VoiceTools } from './voice-tools';
import { VoiceSessionStore, type VoiceSessionHandle } from './voice-session';

/** Lo que usamos de una conversación del SDK. */
export interface RealtimeConversation {
  endSession(): Promise<void>;
  setMicMuted(muted: boolean): void;
  getInputVolume(): number;
  getOutputVolume(): number;
  setVolume(options: { volume: number }): void;
}

export interface RealtimeCallbacks {
  onConnect(): void;
  onDisconnect(): void;
  onError(message: string): void;
  onMessage(payload: { message: string; role?: 'user' | 'agent'; source?: 'user' | 'ai'; event_id?: number }): void;
  onModeChange(payload: { mode: 'speaking' | 'listening' }): void;
}

export type RealtimeStarter = (session: VoiceSession, clientTools: Record<string, (params: Record<string, unknown>) => Promise<string> | string>, callbacks: RealtimeCallbacks) => Promise<RealtimeConversation>;

/** Arranque real con el SDK, cargado bajo demanda. */
const sdkStarter: RealtimeStarter = async (session, clientTools, callbacks) => {
  const { Conversation } = await import('@elevenlabs/react');
  const auth = session.kind === 'token'
    ? { conversationToken: session.conversationToken, connectionType: 'webrtc' as const }
    : { signedUrl: session.signedUrl, connectionType: 'websocket' as const };
  return Conversation.startSession({ ...auth, clientTools, ...callbacks, textOnly: false });
};

export function createRealtimeVoiceSession(options: {
  baseUrl: string;
  sessionId: string;
  tools: VoiceTools;
  start?: RealtimeStarter;
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}): VoiceSessionHandle {
  const store = new VoiceSessionStore({ status: 'connecting' });
  const start = options.start ?? sdkStarter;
  const target = options.target ?? (typeof window !== 'undefined' ? window : undefined);
  const controller = new AbortController();
  let conversation: RealtimeConversation | null = null;
  let closed = false;
  let seq = 0;
  const finish = (patch: Parameters<typeof store.set>[0]) => {
    if (closed) return;
    closed = true;
    controller.abort();
    target?.removeEventListener('pagehide', onPageHide);
    const c = conversation;
    conversation = null;
    void c?.endSession().catch(() => { /* ya cerrada */ });
    store.set(patch);
  };
  const onPageHide = () => finish({ status: 'ended' });
  target?.addEventListener('pagehide', onPageHide);

  const { tools } = options;
  const clientTools = {
    selectParcel: (p: Record<string, unknown>) => tools.selectParcel(p),
    reveal: (p: Record<string, unknown>) => tools.reveal(p),
    setLayer: (p: Record<string, unknown>) => tools.setLayer(p),
    getConsoleState: () => tools.getConsoleState(),
    proposeSchedule: (p: Record<string, unknown>) => tools.proposeSchedule(p),
  };

  void (async () => {
    try {
      const session = await requestVoiceSession(options.sessionId, { baseUrl: options.baseUrl, signal: controller.signal });
      if (closed) return;
      const c = await start(session, clientTools, {
        onConnect: () => { if (!closed) store.set({ status: 'listening' }); },
        onDisconnect: () => finish({ status: 'ended' }),
        onError: () => finish({ status: 'error', error: { code: 'disconnected', message: 'Se cortó la conversación de voz. Vuelve al chat o inténtalo de nuevo.' } }),
        onMessage: ({ message, role, source }) => {
          if (closed || !message) return;
          const who = role ?? (source === 'ai' ? 'agent' : 'user');
          store.upsertLine({ id: `rt-${++seq}`, role: who, text: message, final: true });
        },
        onModeChange: ({ mode }) => { if (!closed) store.set({ status: mode === 'speaking' ? 'speaking' : 'listening' }); },
      });
      if (closed) { void c.endSession().catch(() => { }); return; }
      conversation = c;
      c.setMicMuted(store.get().muted);
    } catch (error) {
      if (closed) return;
      const name = (error as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        finish({ status: 'error', error: { code: 'microphone', message: 'No tengo permiso para usar el micrófono. Sigue por escrito en el chat.' } });
      } else if (error instanceof VoiceAgentError) {
        if (error.code !== 'aborted') finish({ status: 'error', error: { code: error.code, message: error.message, requestId: error.requestId } });
      } else {
        finish({ status: 'error', error: { code: 'disconnected', message: 'No se pudo iniciar la conversación de voz. Vuelve al chat.' } });
      }
    }
  })();

  return {
    kind: 'realtime',
    simulated: false,
    get status() { return store.get().status; },
    get muted() { return store.get().muted; },
    get transcript() { return store.get().transcript; },
    get error() { return store.get().error; },
    getSnapshot: store.get,
    subscribe: store.subscribe,
    getInputVolume: () => (store.get().muted ? 0 : conversation?.getInputVolume() ?? 0),
    getOutputVolume: () => conversation?.getOutputVolume() ?? 0,
    setMuted(muted) {
      if (closed) return;
      conversation?.setMicMuted(muted);
      store.set({ muted });
    },
    interrupt() {
      // El SDK no expone un corte manual: se baja el volumen de salida y se recupera al volver a escuchar.
      if (store.get().status !== 'speaking' || !conversation) return;
      conversation.setVolume({ volume: 0 });
      const c = conversation;
      setTimeout(() => c.setVolume({ volume: 1 }), 600);
      store.set({ status: 'listening' });
    },
    end: () => finish({ status: 'ended' }),
  };
}
