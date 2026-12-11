import scenario from '@contracts/scenario.example.json';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantDock from '../src/features/assistant/AssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../src/features/assistant/types';
import { TOUR_KEY } from '../src/features/assistant/WelcomeTour';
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

function Harness({ voice }: { voice: VoiceAdapter }) {
  const [selectedId, setSelectedId] = useState<string | null>('p03');
  const [layers] = useState<Record<SignalLayer, boolean>>({ water: true, rain: true, drainage: true });
  const snapshot: ConsoleSnapshot = { mode: 'fixture', scenarioName: scenario.name, parcels: scenario.parcels as Parcel[], selectedId, scheduledIds: [], layers, pending: false };
  const actions: ConsoleActions = {
    selectParcel: setSelectedId, setLayer: () => { }, reveal: () => { },
    scheduleInspection: async () => ({ ok: true }),
  };
  return <section className="parcel-console">
    <header><div data-assistant-slot /></header>
    <section className="pc-queue">Cola</section>
    <section className="pc-map">Plano</section>
    <section className="pc-sheet">Ficha</section>
    <AssistantDock snapshot={snapshot} actions={actions} voice={voice} />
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

describe('Guía de bienvenida', () => {
  it('se abre sola la primera vez; Saltar la recuerda, cierra el panel y devuelve el foco al lanzador', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    const view = render(<Harness voice={fakeVoice()} />);
    expect(await screen.findByText('Guía · paso 1 de 4', undefined, LONG)).toBeInTheDocument();
    expect(document.querySelector('.pc-queue')).toHaveAttribute('data-tour-active');
    // El campo de texto sigue disponible durante la guía.
    expect(screen.getByRole('textbox', { name: /Escribe a Surco/ })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Saltar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
    expect(document.querySelector('[data-tour-active]')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: /Abrir Surco, asistente simulado/ })).toHaveFocus());
    // Tras recargar (nuevo montaje), no vuelve a abrirse sola.
    view.unmount();
    render(<Harness voice={fakeVoice()} />);
    await new Promise(r => setTimeout(r, 1300));
    expect(screen.queryByText(/Guía · paso/)).not.toBeInTheDocument();
  });

  it('recorre cola, plano, ficha y confirmación y termina con Terminar', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await screen.findByText('Guía · paso 1 de 4', undefined, LONG);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Plano y sus capas')).toBeInTheDocument();
    expect(document.querySelector('.pc-map')).toHaveAttribute('data-tour-active');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(document.querySelector('.pc-sheet')).toHaveAttribute('data-tour-active');
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByText('Guía · paso 2 de 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText(/Ejemplo · no programa nada/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saltar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Terminar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
  });

  it('Escape salta la guía', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleObserver);
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await screen.findByText('Guía · paso 1 de 4', undefined, LONG);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem(TOUR_KEY)).toBe('done');
  });

  it('Ayuda repite la guía aunque ya se haya visto', async () => {
    localStorage.setItem(TOUR_KEY, 'done');
    const user = userEvent.setup();
    render(<Harness voice={fakeVoice()} />);
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ }));
    await user.click(await screen.findByRole('button', { name: 'Ayuda' }));
    expect(screen.getByText('Guía · paso 1 de 4')).toBeInTheDocument();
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
