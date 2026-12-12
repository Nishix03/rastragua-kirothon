// Vista del Modo voz con una sesión simulada controlable (createFakeVoiceSession).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceModeView from '../src/features/assistant/VoiceModeView';
import { createFakeVoiceSession, type FakeVoiceSession } from '../src/features/assistant/voice-session';

// jsdom no trae matchMedia: se simula con las consultas que deben coincidir.
let matching: string[] = [];
function installMatchMedia() {
  window.matchMedia = ((query: string) => ({
    matches: matching.includes(query), media: query, onchange: null,
    addEventListener: () => { }, removeEventListener: () => { }, addListener: () => { }, removeListener: () => { },
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => { matching = []; installMatchMedia(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

function setup(session: FakeVoiceSession = createFakeVoiceSession()) {
  const onExit = vi.fn();
  const onEnd = vi.fn();
  const utils = render(<VoiceModeView session={session} onExit={onExit} onEnd={onEnd} />);
  return { ...utils, session, onExit, onEnd };
}

describe('VoiceModeView', () => {
  it('muestra el estado en texto grande dentro de una región aria-live polite', () => {
    const { session, container } = setup();
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toHaveTextContent('Conectando…');

    const cases = [
      ['listening', 'Te escucho', 'idle'],
      ['thinking', 'Pensando…', 'thinking'],
      ['speaking', 'Surco habla', 'explaining'],
    ] as const;
    for (const [status, text, mood] of cases) {
      act(() => session.setStatus(status));
      expect(live).toHaveTextContent(text);
      expect(container.querySelector(`.sv-avatar--${mood}`)).not.toBeNull();
    }
  });

  it('rotula el Modo voz simulado solo si la sesión lo es', () => {
    setup(createFakeVoiceSession({ kind: 'local' }));
    expect(screen.getByText('Modo voz simulado')).toBeInTheDocument();
    cleanup();
    setup(createFakeVoiceSession({ kind: 'realtime' }));
    expect(screen.queryByText('Modo voz simulado')).toBeNull();
  });

  it('muestra las dos últimas líneas de la transcripción y sustituye la parcial por la final', () => {
    const { session } = setup(createFakeVoiceSession({ status: 'listening' }));
    act(() => { session.say('user', 'Hola Surco'); session.say('agent', 'Hola, te escucho.'); });
    let id = '';
    act(() => { id = session.say('user', '¿Qué parcela', { final: false }); session.setStatus('thinking'); });
    expect(screen.queryByText('Hola Surco')).toBeNull();
    expect(screen.getByText('Hola, te escucho.')).toBeInTheDocument();
    expect(screen.getByText('¿Qué parcela').closest('li')).toHaveClass('is-partial');

    act(() => { session.say('user', '¿Qué parcela va primero?', { id }); });
    expect(screen.getByText('¿Qué parcela va primero?').closest('li')).not.toHaveClass('is-partial');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('Silenciar micrófono alterna aria-pressed y avisa en la sesión', () => {
    const { session } = setup(createFakeVoiceSession({ status: 'listening' }));
    const mute = screen.getByRole('button', { name: 'Silenciar micrófono' });
    expect(mute).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(mute);
    expect(session.calls.setMuted).toEqual([true]);
    expect(mute).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Micrófono silenciado')).toBeInTheDocument();
    fireEvent.click(mute);
    expect(mute).toHaveAttribute('aria-pressed', 'false');
  });

  it('Interrumpir solo está activo mientras Surco habla', () => {
    const { session } = setup(createFakeVoiceSession({ status: 'listening' }));
    const stop = screen.getByRole('button', { name: 'Interrumpir' });
    expect(stop).toBeDisabled();
    act(() => session.setStatus('speaking'));
    expect(stop).toBeEnabled();
    fireEvent.click(stop);
    expect(session.calls.interrupt).toBe(1);
    expect(session.status).toBe('listening');
    expect(stop).toBeDisabled();
  });

  it('los controles principales existen y Terminar llama a end y a onEnd', () => {
    const { session, onEnd } = setup(createFakeVoiceSession({ status: 'listening' }));
    act(() => { session.say('user', 'Termina'); });
    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
    expect(session.calls.end).toBe(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd.mock.calls[0][0]).toEqual([expect.objectContaining({ role: 'user', text: 'Termina' })]);
  });

  it('Escape termina, llama a onEnd una vez con la transcripción y no se propaga', () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const { session, onEnd } = setup(createFakeVoiceSession({ status: 'speaking' }));
    act(() => { session.say('user', '¿Qué hago hoy?'); session.say('agent', 'Revisa la P02.'); });

    const view = screen.getByRole('region', { name: 'Modo voz con Surco' });
    expect(view).toHaveFocus();
    fireEvent.keyDown(view, { key: 'Escape' });

    expect(session.status).toBe('ended');
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd.mock.calls[0][0].map((l: { text: string }) => l.text)).toEqual(['¿Qué hago hoy?', 'Revisa la P02.']);
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outer);
  });

  it('Volver al chat termina la sesión y llama a onEnd y onExit', () => {
    const { session, onEnd, onExit } = setup(createFakeVoiceSession({ status: 'listening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Volver al chat' }));
    expect(session.status).toBe('ended');
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('en error anuncia el mensaje como alerta, deja copiar el requestId y ofrece volver al chat', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { session, onEnd, onExit } = setup(createFakeVoiceSession({ status: 'listening' }));

    act(() => session.fail({ code: 'rate', message: 'Hay muchas conversaciones de voz ahora mismo.', requestId: 'req-123' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Hay muchas conversaciones de voz ahora mismo.');
    expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
    expect(screen.getByText('req-123')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terminar' })).toBeNull();
    expect(onEnd).toHaveBeenCalledTimes(1);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copiar' })); });
    expect(writeText).toHaveBeenCalledWith('req-123');
    expect(screen.getByRole('button', { name: 'Copiada' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Volver al chat' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('con movimiento reducido cambia la onda por un indicador estático de 5 segmentos', () => {
    vi.useFakeTimers();
    matching = ['(prefers-reduced-motion: reduce)'];
    const session = createFakeVoiceSession({ status: 'listening' });
    session.setVolumes(0.6, 0);
    const { container } = setup(session);

    expect(container.querySelector('.sv-voice__ring')).toBeNull();
    const meter = screen.getByRole('meter', { name: 'Volumen del micrófono' });
    expect(meter.querySelectorAll('.sv-voice__seg')).toHaveLength(5);
    expect(meter).toHaveAttribute('aria-valuenow', '3');

    act(() => { session.setStatus('speaking'); session.setVolumes(0, 1); });
    act(() => { vi.advanceTimersByTime(260); });
    const out = screen.getByRole('meter', { name: 'Volumen de Surco' });
    expect(out).toHaveAttribute('aria-valuenow', '5');
    expect(out.querySelectorAll('.sv-voice__seg.is-on')).toHaveLength(5);
  });

  it('sin movimiento reducido pinta la onda y usa el avatar de 160 px (84 px en pantalla pequeña)', () => {
    const { container } = setup(createFakeVoiceSession({ status: 'listening' }));
    expect(container.querySelector('.sv-voice__ring')).not.toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
    expect((container.querySelector('.sv-avatar') as HTMLElement).style.getPropertyValue('--sv-size')).toBe('160px');
    cleanup();
    matching = ['(max-width: 47.99rem)'];
    const small = setup(createFakeVoiceSession({ status: 'listening' }));
    expect((small.container.querySelector('.sv-avatar') as HTMLElement).style.getPropertyValue('--sv-size')).toBe('84px');
  });
});
