// Voz en el panel de Surco sobre los módulos de Álvaro: Modo voz (simulado y por turnos), confirmación
// obligatoria, transcripción en el historial, micrófono liberado, errores del contrato con Retry-After y
// requestId copiable, citas y suggestedAction (D3). Más la sesión en tiempo real (desactivada, D2).
import { Blob as NodeBlob } from 'node:buffer';
import scenario from '@contracts/scenario.example.json';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantDock from '../src/features/assistant/AssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../src/features/assistant/types';
import { TOUR_KEY } from '../src/features/assistant/WelcomeTour';
import { createRealtimeVoiceSession, type RealtimeCallbacks, type RealtimeStarter } from '../src/features/assistant/voice-realtime';
import { createVoiceTools, type ProposalOutcome } from '../src/features/assistant/voice-tools';
import type { Parcel } from '../src/lib/types';

const LONG = { timeout: 5000 };
const API = 'https://api.rastragua.example';
const parcels = scenario.parcels as Parcel[];
const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function Harness({ schedule, apiBaseUrl, mode = 'fixture' }: { schedule: ConsoleActions['scheduleInspection']; apiBaseUrl?: string; mode?: 'fixture' | 'live' }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scheduledIds, setScheduled] = useState<string[]>([]);
  const [layers, setLayers] = useState<Record<SignalLayer, boolean>>({ water: true, rain: true, drainage: true });
  const snapshot: ConsoleSnapshot = { mode, scenarioName: scenario.name, parcels, selectedId, scheduledIds, layers, pending: false };
  const actions: ConsoleActions = {
    selectParcel: setSelectedId,
    setLayer: (l, v) => setLayers(x => ({ ...x, [l]: v })),
    reveal: () => { },
    scheduleInspection: async id => { const r = await schedule(id); if (r.ok) setScheduled(s => [...s, id]); return r; },
  };
  return <section className="parcel-console">
    <header><div data-assistant-slot /></header>
    <section className="pc-queue">Cola</section>
    <section className="pc-map">Plano</section>
    <section className="pc-sheet">Ficha</section>
    <AssistantDock snapshot={snapshot} actions={actions} apiBaseUrl={apiBaseUrl} voice={{ mode: 'fixture', transcribe: vi.fn(), speak: vi.fn(async () => { }) }} />
  </section>;
}

/** Micrófono, grabador y decodificador simulados; registra si se paró la pista. */
function stubMicrophone() {
  const track = { stop: vi.fn() };
  class FakeRecorder {
    static isTypeSupported() { return true; }
    state = 'inactive'; mimeType = 'audio/webm';
    ondataavailable: ((e: { data: NodeBlob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new NodeBlob(['audio'], { type: 'audio/webm' }) }); this.onstop?.(); }
  }
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() { return { length: 4800, numberOfChannels: 1, getChannelData: () => new Float32Array(4800) }; }
  });
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  return { track, getUserMedia };
}

async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  localStorage.setItem(TOUR_KEY, 'done');
  await user.click(await screen.findByRole('button', { name: /Abrir Surco/ }));
  return screen.findByRole('dialog', { name: 'Surco' });
}
async function openVoiceMode(user: ReturnType<typeof userEvent.setup>, name = 'Hablar con Surco') {
  const dialog = await openPanel(user);
  await user.click(within(dialog).getByRole('button', { name }));
  const view = await within(dialog).findByRole('region', { name: 'Modo voz con Surco' }, LONG);
  return { dialog, view };
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => {
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Modo voz simulado (sin API de Surco)', () => {
  it('graba, revisa y EDITA el texto, y programa solo tras confirmar; todo queda en el historial', async () => {
    const mic = stubMicrophone();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} />);
    const { dialog, view } = await openVoiceMode(user);
    expect(within(view).getByText('Modo voz simulado')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: /Escribe a Surco/ })).toBeNull();

    await user.click(within(view).getByRole('button', { name: 'Hablar' }));
    await user.click(await within(view).findByRole('button', { name: 'Detener y transcribir' }));
    const draft = await within(view).findByRole('textbox', {}, LONG);
    expect(mic.track.stop).toHaveBeenCalled();
    expect(within(view).getByText(/Transcripción simulada/)).toBeInTheDocument();
    await waitFor(() => expect(draft).toHaveFocus());
    await user.clear(draft);
    await user.type(draft, 'Programa la inspección de la parcela más urgente');
    await user.click(within(view).getByRole('button', { name: 'Enviar pregunta' }));

    const confirm = await within(view).findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(schedule).not.toHaveBeenCalled();
    await user.click(confirm);
    await waitFor(() => expect(schedule).toHaveBeenCalledWith('p01'));

    await user.click(within(view).getByRole('button', { name: 'Volver al chat' }));
    await waitFor(() => expect(within(dialog).queryByRole('region', { name: 'Modo voz con Surco' })).toBeNull());
    const log = within(dialog).getByRole('log');
    expect(within(log).getByText('Programa la inspección de la parcela más urgente')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Escribe a Surco/ })).toHaveFocus());
  }, 15000);

  it('un sí en modo voz solo autoriza la parcela visible', async () => {
    stubMicrophone();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} />);
    const { view } = await openVoiceMode(user);
    const turn = async (text: string) => {
      await user.click(within(view).getByRole('button', { name: 'Prefiero escribir' }));
      await user.type(within(view).getByRole('textbox'), text + '{Enter}');
    };
    await turn('Manda a revisar tres parcelas');
    await within(view).findByRole('button', { name: 'Confirmar y programar P01' }, LONG);
    await turn('Sí');
    await within(view).findByRole('button', { name: 'Confirmar y programar P02' }, LONG);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith('p01');
    await turn('No');
    await within(view).findByText(/Cancelo la propuesta/, {}, LONG);
    expect(schedule).toHaveBeenCalledTimes(1);
  }, 20000);

  it('un «no» explícito cancela la propuesta sin programar', async () => {
    stubMicrophone();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} />);
    const { view } = await openVoiceMode(user);
    await user.click(within(view).getByRole('button', { name: 'Prefiero escribir' }));
    await user.type(within(view).getByRole('textbox'), 'Programa la inspección de la parcela más urgente{Enter}');
    await within(view).findByRole('button', { name: 'Confirmar y programar' }, LONG);
    await user.click(within(view).getByRole('button', { name: 'Prefiero escribir' }));
    await user.type(within(view).getByRole('textbox'), 'No{Enter}');
    await within(view).findByText(/Cancelo la propuesta/, {}, LONG);
    await waitFor(() => expect(within(view).queryByRole('button', { name: 'Confirmar y programar' })).toBeNull());
    expect(schedule).not.toHaveBeenCalled();
  }, 15000);

  it('cerrar el panel mientras graba suelta el micrófono y conserva el historial', async () => {
    const mic = stubMicrophone();
    const user = userEvent.setup();
    render(<Harness schedule={async () => ({ ok: true })} />);
    const { dialog, view } = await openVoiceMode(user);
    await user.click(within(view).getByRole('button', { name: 'Prefiero escribir' }));
    await user.type(within(view).getByRole('textbox'), '¿Qué es un escenario simulado?{Enter}');
    await waitFor(() => expect(view.querySelector('.sv-vm__line--agent')).not.toBeNull(), LONG);
    await user.click(within(view).getByRole('button', { name: 'Hablar' }));
    await within(view).findByRole('button', { name: 'Detener y transcribir' });
    await user.click(within(dialog).getByRole('button', { name: 'Cerrar Surco' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Surco' })).toBeNull());
    expect(mic.track.stop).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Abrir Surco/ }));
    const again = await screen.findByRole('dialog', { name: 'Surco' });
    expect(within(again).getByText('¿Qué es un escenario simulado?')).toBeInTheDocument();
    expect(within(again).queryByRole('region', { name: 'Modo voz con Surco' })).toBeNull();
  }, 15000);

  it('micrófono denegado: explica la causa y vuelve al chat', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }) } });
    vi.stubGlobal('MediaRecorder', class { });
    const user = userEvent.setup();
    render(<Harness schedule={async () => ({ ok: true })} />);
    const { dialog, view } = await openVoiceMode(user);
    await user.click(within(view).getByRole('button', { name: 'Hablar' }));
    expect(await within(view).findByText(/permiso para usar el micrófono/)).toBeInTheDocument();
    await user.click(within(view).getByRole('button', { name: 'Volver al chat' }));
    expect(within(dialog).getByRole('textbox', { name: /Escribe a Surco/ })).toBeVisible();
  });
});

describe('Modo voz por turnos con Surco v1', () => {
  it('transcribe, deja editar, cita la parcela, escucha con el speechToken y exige confirmación', async () => {
    const mic = stubMicrophone();
    const play = vi.fn(async function (this: { onended?: () => void }) { setTimeout(() => this.onended?.(), 10); });
    vi.stubGlobal('Audio', class { paused = true; onended?: () => void; play = play; pause = vi.fn(); });
    vi.stubGlobal('URL', class extends URL { static createObjectURL = () => 'blob:voz'; static revokeObjectURL = vi.fn(); });
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (url.endsWith('/transcribe')) return Response.json({ text: '¿Qué parcela reviso primero?' });
      if (url.endsWith('/chat')) return Response.json({ text: 'La Parcela 01 va primero.', speechToken: 'firma', citations: ['p01'], suggestedAction: { type: 'SCHEDULE_INSPECTION', parcelId: 'p01', requiresConfirmation: true } });
      return new Response('ID3', { headers: { 'Content-Type': 'audio/mpeg' } });
    }));
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const { view } = await openVoiceMode(user, 'Voz por turnos');
    expect(within(view).getByText('Voz por turnos · Surco')).toBeInTheDocument();
    await user.click(within(view).getByRole('button', { name: 'Hablar' }));
    await user.click(await within(view).findByRole('button', { name: 'Detener y transcribir' }));
    const draft = await within(view).findByRole('textbox', {}, LONG);
    expect(draft).toHaveValue('¿Qué parcela reviso primero?');
    expect(mic.track.stop).toHaveBeenCalled();
    // Nada se envía al chat hasta que la persona lo revisa.
    expect(bodies.some(b => 'message' in b)).toBe(false);
    await user.clear(draft);
    await user.type(draft, '¿Qué parcela reviso primero hoy?');
    await user.click(within(view).getByRole('button', { name: 'Enviar pregunta' }));
    await within(view).findByText('La Parcela 01 va primero.', {}, LONG);
    expect(bodies.find(b => 'message' in b)).toMatchObject({ message: '¿Qué parcela reviso primero hoy?' });
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(bodies.at(-1)).toEqual({ text: 'La Parcela 01 va primero.', speechToken: 'firma' });
    const confirm = await within(view).findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(schedule).not.toHaveBeenCalled();
    await user.click(confirm);
    await waitFor(() => expect(schedule).toHaveBeenCalledWith('p01'));
  }, 15000);
});

describe('Chat con Surco v1: errores, citas y acción sugerida', () => {
  it('cuota agotada: dice cuándo vuelve y deja copiar la referencia', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'DEMO_QUOTA_EXCEEDED', message: 'x', requestId: 'SrCo4' }), { status: 429, headers: { 'Retry-After': '3600', 'X-Request-Id': 'SrCo4' } })));
    const user = userEvent.setup();
    render(<Harness schedule={async () => ({ ok: true })} apiBaseUrl={API} mode="live" />);
    const dialog = await openPanel(user);
    await user.type(within(dialog).getByRole('textbox', { name: /Escribe a Surco/ }), '¿Qué parcela reviso primero?{Enter}');
    const alert = await within(dialog).findByText(/Vuelve a estar disponible hoy a las|Vuelve a estar disponible mañana a las/, {}, LONG);
    expect(alert).toHaveTextContent(/en unos 60 min|en unas 1 h/);
    expect(within(dialog).getByText('SrCo4')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copiar referencia' })).toBeInTheDocument();
    // La guía local responde igualmente.
    expect(within(dialog).getAllByText(/Guía local/).length).toBeGreaterThan(0);
  });

  it('504 del gateway: Reintentar vuelve a preguntar a Surco', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 504 }))
      .mockResolvedValueOnce(Response.json({ text: 'Ahora sí: la Parcela 01.' }));
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<Harness schedule={async () => ({ ok: true })} apiBaseUrl={API} mode="live" />);
    const dialog = await openPanel(user);
    await user.type(within(dialog).getByRole('textbox', { name: /Escribe a Surco/ }), '¿Qué parcela reviso primero?{Enter}');
    await within(dialog).findByText(/fallo pasajero/, {}, LONG);
    await user.click(within(dialog).getByRole('button', { name: 'Reintentar' }));
    expect(await within(dialog).findByText('Ahora sí: la Parcela 01.', {}, LONG)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(within(dialog).queryByText(/fallo pasajero/)).toBeNull();
  });

  it('la lista del agente prevalece sobre la sugerencia individual y cada permiso cubre una sola parcela', async () => {
    const propose = (parcelId: string) => ({ type: 'SCHEDULE_INSPECTION', parcelId, requiresConfirmation: true });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      text: 'Revisemos juntas las parcelas.', suggestedActions: [propose('p03'), propose('p01')], suggestedAction: propose('p02'),
    })));
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const panel = within(await openPanel(user));
    await user.type(panel.getByRole('textbox', { name: /Escribe a Surco/ }), 'Organiza las visitas{Enter}');
    const approve = await panel.findByRole('button', { name: 'Confirmar y programar P03' }, LONG);
    expect(schedule).not.toHaveBeenCalled();
    await user.click(approve);
    await panel.findByRole('button', { name: 'Confirmar y programar P01' }, LONG);
    expect(schedule.mock.calls).toEqual([['p03']]);
  }, 15000);

  it.each([
    [{ type: 'SHOW_PARCEL', parcelId: 'p03' }, 'Abrir ficha de P03'],
    [{ type: 'SET_LAYER', layer: 'rain', visible: false }, 'Aplicar capas al plano'],
  ] as const)('ofrece ejecutar la sugerencia de interfaz %j', async (action, name) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: 'Revisa la opción', suggestedActions: [action] })));
    const user = userEvent.setup();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const panel = within(await openPanel(user));
    await user.type(panel.getByRole('textbox', { name: /Escribe a Surco/ }), 'Ayúdame con esto{Enter}');
    await user.click(await panel.findByRole('button', { name }, LONG));
    expect(panel.queryByRole('button', { name })).toBeNull();
    expect(schedule).not.toHaveBeenCalled();
  }, 15000);

  it('una propuesta en conflicto no altera la parcela solicitada ni se lee en voz alta', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      text: 'Programa P03', speechToken: 'firma', suggestedActions: [
        { type: 'SCHEDULE_INSPECTION', parcelId: 'p03', requiresConfirmation: true },
      ],
    })));
    const user = userEvent.setup();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const panel = within(await openPanel(user));
    await user.type(panel.getByRole('textbox', { name: /Escribe a Surco/ }), 'Programa P01{Enter}');
    const confirm = await panel.findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(panel.queryByText('Programa P03')).toBeNull();
    await user.click(confirm);
    expect(schedule.mock.calls).toEqual([['p01']]);
  }, 15000);

  it('ofrece la ficha del modelo también dentro del modo voz por turnos', async () => {
    stubMicrophone();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      text: 'Te propongo ver la ficha.', suggestedActions: [{ type: 'SHOW_PARCEL', parcelId: 'p02' }],
    })));
    const user = userEvent.setup();
    const schedule = vi.fn(async () => ({ ok: true as const }));
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const { view } = await openVoiceMode(user, 'Voz por turnos');
    await user.click(within(view).getByRole('button', { name: 'Prefiero escribir' }));
    await user.type(within(view).getByRole('textbox'), 'Ayúdame con esto{Enter}');
    const button = await within(view).findByRole('button', { name: 'Abrir ficha de P02' }, LONG);
    await user.click(button);
    expect(schedule).not.toHaveBeenCalled();
  }, 15000);

  it('citations enlaza la parcela y suggestedAction abre la tarjeta sin programar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: 'Revisa la Parcela 03.', citations: ['p03', 'zz'], suggestedAction: { type: 'SCHEDULE_INSPECTION', parcelId: 'p03', requiresConfirmation: true } })));
    const schedule = vi.fn(async () => ({ ok: true as const }));
    const user = userEvent.setup();
    render(<Harness schedule={schedule} apiBaseUrl={API} mode="live" />);
    const dialog = await openPanel(user);
    await user.type(within(dialog).getByRole('textbox', { name: /Escribe a Surco/ }), '¿Qué parcela tiene agua?{Enter}');
    const cite = await within(dialog).findByRole('button', { name: 'Abrir la ficha de P03 en la consola' }, LONG);
    expect(within(dialog).queryByRole('button', { name: /ficha de zz/ })).toBeNull();
    const confirm = await within(dialog).findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(schedule).not.toHaveBeenCalled();
    await user.click(cite);
    await user.click(confirm);
    await waitFor(() => expect(schedule).toHaveBeenCalledWith('p03'));
  });

  it('transcripción con formato rechazado (415): ofrece escribir la pregunta', async () => {
    stubMicrophone();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'INVALID_AUDIO_FORMAT', message: 'x', requestId: 'SrCo6' }), { status: 415 })));
    const user = userEvent.setup();
    render(<Harness schedule={async () => ({ ok: true })} apiBaseUrl={API} mode="live" />);
    const dialog = await openPanel(user);
    await user.click(within(dialog).getByRole('button', { name: 'Grabar pregunta por voz' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Detener grabación' }));
    expect(await within(dialog).findByText(/no aceptó el formato del audio/, {}, LONG)).toBeInTheDocument();
    expect(within(dialog).getByText('SrCo6')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Escribir la pregunta' }));
    expect(within(dialog).getByRole('textbox', { name: /Escribe a Surco/ })).toHaveFocus();
  });
});

describe('RealtimeVoiceSession (desactivada hasta D2) con una conversación simulada', () => {
  function fakeConversation() {
    return { endSession: vi.fn(async () => { }), setMicMuted: vi.fn(), getInputVolume: () => 0.4, getOutputVolume: () => 0.7, setVolume: vi.fn() };
  }
  function consoleTools() {
    const actions = { selectParcel: vi.fn(), setLayer: vi.fn(), reveal: vi.fn(), scheduleInspection: vi.fn(async () => ({ ok: true as const })) };
    let decide: (o: ProposalOutcome) => void = () => { };
    const tools = createVoiceTools({
      getSnapshot: () => ({ mode: 'live', scenarioName: scenario.name, parcels, selectedId: null, scheduledIds: [], layers: { water: true, rain: true, drainage: true }, pending: false }),
      actions: () => actions,
      propose: vi.fn(() => new Promise<ProposalOutcome>(r => { decide = r; })),
      awaiting: () => false,
      answer: () => false,
    });
    return { tools, actions, decide: (o: ProposalOutcome) => decide(o) };
  }
  const tokenFetch = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ conversationToken: 'tok' }), { status: 200 })));

  it('conecta, pasa las herramientas al SDK y proposeSchedule espera la confirmación', async () => {
    tokenFetch();
    const conv = fakeConversation();
    let cb!: RealtimeCallbacks;
    let clientTools!: Parameters<RealtimeStarter>[1];
    const start: RealtimeStarter = async (_s, t, c) => { cb = c; clientTools = t; return conv; };
    const { tools, actions, decide } = consoleTools();
    const session = createRealtimeVoiceSession({ baseUrl: 'https://api', sessionId: 's1', tools, start, target: new EventTarget() as unknown as Window });
    expect(session.status).toBe('connecting');
    await waitFor(() => expect(clientTools).toBeDefined());
    act(() => cb.onConnect());
    expect(session.status).toBe('listening');
    expect(Object.keys(clientTools).sort()).toEqual(['getConsoleState', 'proposeSchedule', 'reveal', 'selectParcel', 'setLayer']);
    expect(await clientTools.selectParcel({ parcelId: 'p02' })).toMatch(/P02/);
    expect(actions.selectParcel).toHaveBeenCalledWith('p02');
    const pending = clientTools.proposeSchedule({ parcelIds: ['p01'] });
    expect(actions.scheduleInspection).not.toHaveBeenCalled();
    decide({ outcome: 'cancelled' });
    expect(await pending).toMatch(/canceló/);
    act(() => { cb.onMessage({ message: 'Hola', role: 'user' }); cb.onMessage({ message: 'Te escucho', source: 'ai' }); cb.onModeChange({ mode: 'speaking' }); });
    expect(session.transcript.map(l => l.role)).toEqual(['user', 'agent']);
    expect(session.status).toBe('speaking');
    session.end();
    expect(conv.endSession).toHaveBeenCalled();
    expect(session.status).toBe('ended');
  });

  it.each([
    [401, 'expired'],
    [429, 'rate'],
    [503, 'server'],
  ])('%i al pedir la sesión termina con un error accionable (%s)', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'X', message: 'x', requestId: 'r1' }), { status })));
    const session = createRealtimeVoiceSession({ baseUrl: 'https://api', sessionId: 's1', tools: consoleTools().tools, start: vi.fn(), target: new EventTarget() as unknown as Window });
    await waitFor(() => expect(session.status).toBe('error'));
    expect(session.error).toMatchObject({ code, requestId: 'r1' });
  });

  it('sin red o en pagehide termina y libera el micrófono', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const offline = createRealtimeVoiceSession({ baseUrl: 'https://api', sessionId: 's1', tools: consoleTools().tools, start: vi.fn(), target: new EventTarget() as unknown as Window });
    await waitFor(() => expect(offline.error?.code).toBe('network'));

    tokenFetch();
    const conv = fakeConversation();
    const target = new EventTarget();
    let started = false;
    const session = createRealtimeVoiceSession({ baseUrl: 'https://api', sessionId: 's1', tools: consoleTools().tools, start: async () => { started = true; return conv; }, target: target as unknown as Window });
    await waitFor(() => expect(started).toBe(true));
    await waitFor(() => expect(session.getInputVolume()).toBe(0.4));
    target.dispatchEvent(new Event('pagehide'));
    expect(conv.endSession).toHaveBeenCalled();
    expect(session.status).toBe('ended');
  });
});
