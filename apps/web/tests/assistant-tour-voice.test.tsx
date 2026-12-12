import scenario from '@contracts/scenario.example.json';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantDock from '../src/features/assistant/AssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../src/features/assistant/types';
import { TOUR_EVENT, TOUR_KEY, TOUR_STEPS } from '../src/features/assistant/WelcomeTour';
import { VoiceError, createApiVoice, type VoiceAdapter } from '../src/features/assistant/voice';
import type { Parcel } from '../src/lib/types';

const LONG = { timeout: 4000 };

/** Voz de prueba: transcribe un texto fijo y «habla» hasta que se aborta. */
function fakeVoice() {
  const speak = vi.fn((_text: string, opts?: { signal?: AbortSignal; onStart?: () => void }) => new Promise<void>(resolve => {
    opts?.onStart?.();
    opts?.signal?.addEventListener('abort', () => resolve());
  }));
  const transcribe = vi.fn(async () => ({ text: '¿Por qué P01 va primero?', simulated: false }));
  return { mode: 'fixture' as const, speak, transcribe };
}

function Harness({ voice, onSelect, apiBaseUrl }: { voice: VoiceAdapter; onSelect?: (id: string) => void; apiBaseUrl?: string }) {
  const [selectedId, setSelectedId] = useState<string | null>('p03');
  const [layers] = useState<Record<SignalLayer, boolean>>({ water: true, rain: true, drainage: true });
  const snapshot: ConsoleSnapshot = { mode: 'fixture', scenarioName: scenario.name, parcels: scenario.parcels as Parcel[], selectedId, scheduledIds: [], layers, pending: false };
  const actions: ConsoleActions = {
    selectParcel: id => { onSelect?.(id); setSelectedId(id); }, setLayer: () => { }, reveal: () => { },
    scheduleInspection: async () => ({ ok: true }),
  };
  // Las regiones de los seis pasos de la guía; el lanzador lo pone el propio dock en un portal.
  return <section className="parcel-console">
    <header className="pc-head"><div data-assistant-slot /></header>
    <section className="pc-queue"><button type="button">P01 en la cola</button></section>
    <section className="pc-map">Plano</section>
    <section className="pc-sheet">Ficha</section>
    <div className="pc-action"><button type="button">Programar inspección</button></div>
    <AssistantDock snapshot={snapshot} actions={actions} voice={voice} apiBaseUrl={apiBaseUrl} />
  </section>;
}

/** IntersectionObserver que ve la consola en cuanto se observa: condición para que la guía se abra sola. */
class VisibleObserver {
  constructor(private cb: IntersectionObserverCallback) { }
  observe(target: Element) { this.cb([{ isIntersecting: true, intersectionRatio: .5, target } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
  unobserve() { }
  disconnect() { }
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const launcherName = /Abrir Surco, asistente simulado/;
const veil = () => document.querySelector('.tour-overlay');

describe('Guía de bienvenida con velo', () => {
  it('se abre sola la primera vez sobre el velo; Saltar la recuerda, retira el velo y devuelve el foco al lanzador', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    const view = render(<Harness voice={fakeVoice()} />);
    const dialog = await screen.findByRole('dialog', { name: TOUR_STEPS[0].title }, LONG);
    expect(within(dialog).getByText('Paso 1 de 6')).toBeInTheDocument();
    // Velo con hueco, el panel de Surco cerrado y ningún resaltado antiguo.
    expect(veil()).not.toBeNull();
    expect(screen.getByTestId('tour-hole')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Surco' })).toBeNull();
    expect(document.querySelector('[data-tour-active], .sv-tour')).toBeNull();
    // El foco entra en la guía (su título).
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: TOUR_STEPS[0].title })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Saltar' }));
    await waitFor(() => expect(veil()).toBeNull());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
    await waitFor(() => expect(screen.getByRole('button', { name: launcherName })).toHaveFocus());
    // Tras recargar (nuevo montaje), no vuelve a abrirse sola.
    view.unmount();
    render(<Harness voice={fakeVoice()} />);
    await new Promise(r => setTimeout(r, 1300));
    expect(veil()).toBeNull();
  });

  it('recorre los seis pasos, elige la primera parcela en la ficha, anuncia cada paso y termina con Terminar', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} onSelect={onSelect} />);
    await screen.findByRole('dialog', { name: TOUR_STEPS[0].title }, LONG);
    const live = () => document.querySelector('.tour-overlay [aria-live="polite"]');
    await waitFor(() => expect(live()).toHaveTextContent(`Paso 1 de 6. ${TOUR_STEPS[0].label}`));
    for (let i = 1; i < TOUR_STEPS.length; i++) {
      await user.click(screen.getByRole('button', { name: 'Siguiente' }));
      const dialog = screen.getByRole('dialog', { name: TOUR_STEPS[i].title });
      expect(within(dialog).getByText(`Paso ${i + 1} de 6`)).toBeInTheDocument();
      await waitFor(() => expect(live()).toHaveTextContent(`Paso ${i + 1} de 6. ${TOUR_STEPS[i].label}. ${TOUR_STEPS[i].title}`));
      // «Siguiente» conserva el foco: el paso nuevo lo anuncia la región aria-live.
      expect(within(dialog).getByRole('button', { name: i === TOUR_STEPS.length - 1 ? 'Terminar' : 'Siguiente' })).toHaveFocus();
      if (TOUR_STEPS[i].id === 'detail') expect(onSelect).toHaveBeenCalledWith(scenario.parcels[0].id);
    }
    expect(screen.getByText(/Ejemplo · no programa nada/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saltar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByRole('dialog', { name: TOUR_STEPS[4].title })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Terminar' }));
    await waitFor(() => expect(veil()).toBeNull());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
    await waitFor(() => expect(screen.getByRole('button', { name: launcherName })).toHaveFocus());
  });

  it('atrapa el foco entre los controles del bocadillo y la región resaltada', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await screen.findByRole('dialog', { name: TOUR_STEPS[0].title }, LONG);
    // Paso de la cola: su botón entra en el ciclo de Tab; el resto de la página no.
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    const dialog = screen.getByRole('dialog', { name: TOUR_STEPS[1].title });
    const skip = within(dialog).getByRole('button', { name: 'Saltar' });
    const back = within(dialog).getByRole('button', { name: 'Atrás' });
    const next = within(dialog).getByRole('button', { name: 'Siguiente' });
    const region = screen.getByRole('button', { name: 'P01 en la cola' });
    skip.focus();
    await user.tab(); expect(back).toHaveFocus();
    await user.tab(); expect(next).toHaveFocus();
    await user.tab(); expect(region).toHaveFocus();
    await user.tab(); expect(skip).toHaveFocus();
    await user.tab({ shift: true }); expect(region).toHaveFocus();
    // Un foco que escapa por otra vía vuelve al bocadillo.
    screen.getByRole('button', { name: 'Programar inspección' }).focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('Escape salta la guía, la recuerda y devuelve el foco al lanzador', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await screen.findByRole('dialog', { name: TOUR_STEPS[0].title }, LONG);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(veil()).toBeNull());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
    await waitFor(() => expect(screen.getByRole('button', { name: launcherName })).toHaveFocus());
  });

  it('Ayuda cierra el panel y repite la guía aunque ya se haya visto', async () => {
    localStorage.setItem(TOUR_KEY, 'done');
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await user.click(await screen.findByRole('button', { name: launcherName }));
    await user.click(await screen.findByRole('button', { name: 'Ayuda' }));
    expect(screen.queryByRole('dialog', { name: 'Surco' })).toBeNull();
    const dialog = await screen.findByRole('dialog', { name: TOUR_STEPS[0].title });
    expect(within(dialog).getByText('Paso 1 de 6')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: TOUR_STEPS[0].title })).toHaveFocus());
  });

  // La guía es la misma con el chat de la consola (Bedrock, apiBaseUrl) y con el asistente simulado.
  it.each([
    ['con el asistente de la consola', 'https://api.example', /Abrir Surco, asistente de la consola/],
    ['con el asistente simulado', undefined, launcherName],
  ])('%s: se abre sola, recorre los pasos y devuelve el foco al lanzador', async (_mode, apiBaseUrl, launcher) => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchSpy);
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} apiBaseUrl={apiBaseUrl} />);
    await screen.findByRole('dialog', { name: TOUR_STEPS[0].title }, LONG);
    for (let i = 1; i < TOUR_STEPS.length; i++) await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByRole('dialog', { name: TOUR_STEPS[5].title })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Terminar' }));
    await waitFor(() => expect(veil()).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: launcher })).toHaveFocus());
    // La guía no llama a la API: solo enseña la consola.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('la Configuración la repite con el evento rastragua:tour', async () => {
    localStorage.setItem(TOUR_KEY, 'done');
    render(<Harness voice={fakeVoice()} />);
    await screen.findByRole('button', { name: launcherName });
    act(() => { window.dispatchEvent(new CustomEvent(TOUR_EVENT)); });
    expect(await screen.findByRole('dialog', { name: TOUR_STEPS[0].title })).toBeInTheDocument();
    expect(veil()).not.toBeNull();
  });
});

describe('Voz', () => {
  function stubMedia(getUserMedia: () => Promise<unknown>) {
    class FakeRecorder {
      state = 'inactive'; mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) }); this.onstop?.(); }
    }
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(getUserMedia) } });
  }

  async function openPanel(user: ReturnType<typeof userEvent.setup>) {
    localStorage.setItem(TOUR_KEY, 'done');
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ }));
    return screen.findByRole('dialog', { name: 'Surco' });
  }

  it('graba, transcribe y deja el texto editable en el campo sin enviarlo', async () => {
    stubMedia(async () => ({ getTracks: () => [{ stop() { } }] }));
    const voice = fakeVoice();
    const user = userEvent.setup();
    render(<Harness voice={voice} />);
    const dialog = await openPanel(user);
    await user.click(within(dialog).getByRole('button', { name: /grabar una pregunta/ }));
    expect(await within(dialog).findByText(/Grabando/, { selector: '.sv-voice__text' })).toBeInTheDocument();
    // El estado también se anuncia a los lectores de pantalla.
    expect(within(dialog).getByRole('status')).toHaveTextContent(/Grabando/);
    await user.click(within(dialog).getByRole('button', { name: 'Detener la grabación' }));
    const input = screen.getByRole('textbox', { name: /Escribe a Surco/ });
    await waitFor(() => expect(input).toHaveValue('¿Por qué P01 va primero?'));
    expect(voice.transcribe).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByText(/Revisa el texto y pulsa enviar/)).toBeInTheDocument();
    // No se envió: la conversación sigue vacía.
    expect(within(dialog).queryByText('¿Por qué P01 va primero?', { selector: '.sv-tag' })).not.toBeInTheDocument();
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('explica qué hacer cuando se deniega el permiso del micrófono', async () => {
    stubMedia(async () => { throw Object.assign(new Error('denegado'), { name: 'NotAllowedError' }); });
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    const dialog = await openPanel(user);
    await user.click(within(dialog).getByRole('button', { name: /grabar una pregunta/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/permiso para usar el micrófono/);
    expect(within(dialog).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('avisa si el navegador no puede grabar', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    const dialog = await openPanel(user);
    await user.click(within(dialog).getByRole('button', { name: /grabar una pregunta/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/no permite grabar audio/);
  });

  it('Escuchar lee la respuesta y Detener la para', async () => {
    const voice = fakeVoice();
    const user = userEvent.setup();
    render(<Harness voice={voice} />);
    const dialog = await openPanel(user);
    await user.type(screen.getByRole('textbox', { name: /Escribe a Surco/ }), '¿Qué es un escenario simulado?{Enter}');
    const listen = await within(dialog).findByRole('button', { name: 'Escuchar' }, LONG);
    await user.click(listen);
    expect(voice.speak).toHaveBeenCalledTimes(1);
    expect(voice.speak.mock.calls[0][0].length).toBeGreaterThan(10);
    const stop = await within(dialog).findByRole('button', { name: 'Detener' });
    await user.click(stop);
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Escuchar' })).toBeInTheDocument());
    expect((voice.speak.mock.calls[0][1] as { signal: AbortSignal }).signal.aborted).toBe(true);
  });
});

describe('Adaptador de voz api', () => {
  const audio = new Blob(['a'], { type: 'audio/webm' });

  it('envía el audio y devuelve el texto', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ text: 'hola' }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(createApiVoice('https://api.example/').transcribe(audio)).resolves.toEqual({ text: 'hola', simulated: false });
    expect(fetcher).toHaveBeenCalledWith('https://api.example/v1/assistant/transcribe', expect.objectContaining({ method: 'POST', body: audio }));
  });

  it.each([
    [429, 'rate'],
    [500, 'server'],
  ])('traduce %i a un error accionable (%s) con requestId', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'X', message: 'x', requestId: 'req-1' }), { status })));
    const error = await createApiVoice('https://api.example').transcribe(audio).catch(e => e);
    expect(error).toBeInstanceOf(VoiceError);
    expect(error.code).toBe(code);
    expect(error.requestId).toBe('req-1');
  });

  it('sin red devuelve un error de conexión', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const error = await createApiVoice('https://api.example').speak('hola').catch(e => e);
    expect(error).toBeInstanceOf(VoiceError);
    expect(error.code).toBe('network');
  });
});
