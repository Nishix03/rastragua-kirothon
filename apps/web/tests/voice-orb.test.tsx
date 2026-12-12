// Sala de voz de Surco (VoiceOrb): estados de turno, subtítulo y controles Interrumpir y Terminar.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import VoiceOrb, { turnOf } from '../src/features/assistant/VoiceOrb';

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null,
    addEventListener: () => { }, removeEventListener: () => { }, addListener: () => { }, removeListener: () => { },
    dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

function setup(phase: string, line = '') {
  const stop = vi.fn();
  const interrupt = vi.fn();
  const orb = createRef<HTMLDivElement>();
  const utils = render(<VoiceOrb phase={phase} line={line} orb={orb} stop={stop} interrupt={interrupt} />);
  return { ...utils, stop, interrupt, orb };
}

describe('VoiceOrb', () => {
  it('integra la voz sin modal y devuelve el control al chat con Escape', () => {
    const { stop } = setup('Abriendo…');
    const room = screen.getByRole('region', { name: /Conversación por voz/ });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(room).toHaveFocus();
    fireEvent.keyDown(room, { key: 'Escape' });
    expect(stop).toHaveBeenCalledOnce();
  });

  it('traduce las fases de live-voice al turno visible', () => {
    expect(turnOf('Abriendo el micrófono…')).toBe('open');
    expect(turnOf('Te escucho · Haz una pausa para enviar')).toBe('listen');
    expect(turnOf('Transcribiendo…')).toBe('think');
    expect(turnOf('Consultando a Surco…')).toBe('think');
    expect(turnOf('Preparando la voz…')).toBe('think');
    expect(turnOf('Surco está hablando…')).toBe('talk');
  });

  it('escuchando: dice quién tiene el turno, ata el nivel al charco y solo permite Terminar', () => {
    const { container, orb } = setup('Te escucho · Haz una pausa para enviar');
    expect(screen.getByRole('status')).toHaveTextContent('Te escucho');
    expect(screen.getByText('Tú hablas · Surco escucha')).toBeInTheDocument();
    expect(container.querySelector('.vr')).toHaveAttribute('data-state', 'listen');
    expect(orb.current).toHaveClass('vr-pond');
    expect(screen.getByRole('button', { name: 'Interrumpir' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Volver al chat' })).toBeEnabled();
    // Surco v3 en lugar de la esfera.
    expect(container.querySelector('.sv-avatar')).not.toBeNull();
  });

  it('pensando: el subtítulo es tu frase transcrita', () => {
    setup('Consultando a Surco…', '¿Qué parcela reviso primero?');
    expect(screen.getByRole('status')).toHaveTextContent('Consultando a Surco');
    expect(screen.getByText('Tú dijiste')).toBeInTheDocument();
    expect(screen.getByText('¿Qué parcela reviso primero?')).toBeInTheDocument();
  });

  it('hablando: el subtítulo es de Surco e Interrumpir y Terminar responden', () => {
    const { stop, interrupt } = setup('Surco está hablando…', 'Revisa primero P01.');
    expect(screen.getByRole('status')).toHaveTextContent('Surco te responde');
    expect(screen.getByText('Surco', { selector: '.vr-caption__who' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Interrumpir' }));
    expect(interrupt).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Volver al chat' }));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
