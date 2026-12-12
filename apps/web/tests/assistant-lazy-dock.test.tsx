import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantDockProps } from '../src/features/assistant/types';
import { TOUR_EVENT } from '../src/features/assistant/WelcomeTour';

// El chunk diferido se sustituye por un doble que expone las opciones con las que se monta.
vi.mock('../src/features/assistant/AssistantDock', () => ({
  default: (props: { startTour?: boolean; openOnMount?: string | null }) =>
    <div data-testid="dock" data-tour={String(!!props.startTour)} data-open={String(props.openOnMount ?? '')} />,
}));

const { default: LazyAssistantDock } = await import('../src/features/assistant/LazyAssistantDock');

const props: AssistantDockProps = {
  snapshot: null,
  actions: { selectParcel: vi.fn(), reveal: vi.fn(), setLayer: vi.fn(), scheduleInspection: vi.fn(async () => ({ ok: true as const })) },
};

afterEach(() => { vi.useRealTimers(); });

describe('LazyAssistantDock', () => {
  it('no pierde la guía pedida antes de que llegue el chunk: monta el dock con la guía pendiente', async () => {
    render(<LazyAssistantDock {...props} />);
    expect(screen.queryByTestId('dock')).toBeNull();
    // «Ver la guía otra vez» de la Configuración, antes del montaje en inactividad.
    act(() => { window.dispatchEvent(new Event(TOUR_EVENT)); });
    const dock = await screen.findByTestId('dock');
    expect(dock).toHaveAttribute('data-tour', 'true');
    expect(dock).toHaveAttribute('data-open', '');
  });

  it('sin el evento, el montaje en inactividad no empieza la guía', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<LazyAssistantDock {...props} />);
    await act(async () => { vi.advanceTimersByTime(2000); });
    vi.useRealTimers();
    expect(await screen.findByTestId('dock')).toHaveAttribute('data-tour', 'false');
  });
});
