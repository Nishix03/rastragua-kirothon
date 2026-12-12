import scenario from '@contracts/scenario.example.json';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantDock from '../src/features/assistant/AssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../src/features/assistant/types';
import type { Parcel } from '../src/lib/types';

type Result = Awaited<ReturnType<ConsoleActions['scheduleInspection']>>;

function Harness({ schedule, spies }: { schedule: (id: string) => Promise<Result>; spies: Partial<ConsoleActions> }) {
  const [selectedId, setSelectedId] = useState('p03');
  const [scheduledIds, setScheduled] = useState<string[]>([]);
  const [layers, setLayers] = useState<Record<SignalLayer, boolean>>({ water: true, rain: true, drainage: true });
  const [pending, setPending] = useState(false);
  const [inspections, setInspections] = useState<{ parcelId: string; createdAt: string }[]>([]);
  const snapshot: ConsoleSnapshot = { mode: 'fixture', scenarioName: scenario.name, parcels: scenario.parcels as Parcel[], selectedId, scheduledIds, inspections, layers, pending };
  const actions: ConsoleActions = {
    selectParcel: id => { spies.selectParcel?.(id); setSelectedId(id); },
    setLayer: (l, v) => { spies.setLayer?.(l, v); setLayers(x => ({ ...x, [l]: v })); },
    reveal: t => spies.reveal?.(t),
    scheduleInspection: async id => {
      setPending(true);
      const r = await schedule(id);
      if (r.ok) { setScheduled(x => [...x, id]); setInspections(x => [...x, { parcelId: id, createdAt: '2026-12-11T15:04:00Z' }]); }
      setPending(false);
      return r;
    },
  };
  return <section className="parcel-console">
    <header><div data-assistant-slot /></header>
    <button type="button">Programar inspección</button>
    <AssistantDock snapshot={snapshot} actions={actions} />
  </section>;
}

const LONG = { timeout: 5000 };

function setup(schedule = vi.fn(async (_id: string): Promise<Result> => ({ ok: true }))) {
  const spies = { selectParcel: vi.fn(), setLayer: vi.fn(), reveal: vi.fn() };
  const user = userEvent.setup();
  render(<Harness schedule={schedule} spies={spies} />);
  return { user, schedule, spies };
}

async function openAndAsk(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ }));
  const input = await screen.findByRole('textbox', { name: /Escribe a Surco/ });
  await user.type(input, `${text}{Enter}`);
}

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('AssistantDock · apertura y foco', () => {
  it('abre como diálogo no modal, enfoca la entrada y Escape devuelve el foco al lanzador', async () => {
    const { user } = setup();
    const launcher = await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ });
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    await user.click(launcher);
    const dialog = await screen.findByRole('dialog', { name: 'Surco' });
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    expect(within(dialog).getByText('Asistente simulado')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Escribe a Surco/ })).toHaveFocus();
    expect(within(dialog).getByRole('log')).toHaveAttribute('aria-live', 'polite');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(launcher).toHaveFocus());
  });

  it('se abre con «/» y con Ctrl+K si el foco no está en un campo', async () => {
    const { user } = setup();
    await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ });
    await user.keyboard('/');
    expect(await screen.findByRole('dialog', { name: 'Surco' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cerrar Surco' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('dialog', { name: 'Surco' })).toBeInTheDocument();
  });

  it('el primer contacto son acciones sugeridas, no una caja vacía', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ }));
    expect(await screen.findByRole('button', { name: /Qué parcela reviso primero/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Programa la inspección de la parcela más urgente/ })).toBeInTheDocument();
  });

  it('no añade otro botón llamado exactamente «Programar inspección»', async () => {
    const { user } = setup();
    await openAndAsk(user, 'Programa la inspección de la parcela más urgente');
    await screen.findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(screen.getAllByRole('button', { name: 'Programar inspección' })).toHaveLength(1);
  });
});

describe('AssistantDock · saludo y montaje diferido', () => {
  it('saluda (greeting) solo en la primera apertura de la sesión', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente simulado/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Surco' });
    expect(dialog.querySelector('.sv-head .sv-avatar')).toHaveClass('sv-avatar--greeting');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Abrir Surco, asistente simulado/ }));
    const again = await screen.findByRole('dialog', { name: 'Surco' });
    expect(again.querySelector('.sv-head .sv-avatar')).not.toHaveClass('sv-avatar--greeting');
  });

  it('el lanzador real lleva data-ready y el panel se abre al montarse si se pidió antes', async () => {
    const onReady = vi.fn();
    const actions: ConsoleActions = { selectParcel: vi.fn(), setLayer: vi.fn(), reveal: vi.fn(), scheduleInspection: vi.fn(async () => ({ ok: true as const })) };
    render(<section className="parcel-console">
      <AssistantDock snapshot={null} actions={actions} openOnMount="launcher" startInView onReady={onReady} />
    </section>);
    expect(await screen.findByRole('dialog', { name: 'Surco' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Abrir Surco, asistente simulado/, hidden: true })).toHaveAttribute('data-ready', 'true');
    expect(onReady).toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: /Escribe a Surco/ })).toHaveFocus();
  });
});

describe('AssistantDock · cabecera y panel lateral', () => {
  it('mantiene la conversación y el borrador al separar, minimizar y volver a fijar el chat', async () => {
    const { user } = setup();
    await openAndAsk(user, 'Hola');
    const input = screen.getByRole('textbox', { name: /Escribe a Surco/ });
    await user.type(input, 'Siguiente pregunta');
    expect(document.documentElement.dataset.surco).toBe('floating');
    await user.click(screen.getByRole('button', { name: 'Fijar a la derecha' }));
    await user.click(screen.getByRole('button', { name: 'Usar chat flotante' }));
    expect(document.documentElement.dataset.surco).toBe('floating');
    await user.click(screen.getByRole('button', { name: 'Minimizar chat de Surco' }));
    expect(document.documentElement.dataset.surco).toBe('minimized');
    await user.click(screen.getByRole('button', { name: 'Restaurar chat de Surco' }));
    await user.click(screen.getByRole('button', { name: 'Fijar a la derecha' }));
    expect(document.documentElement.dataset.surco).toBe('docked');
    expect(screen.getByRole('log')).toHaveTextContent('Hola');
    expect(input).toHaveValue('Siguiente pregunta');
  });

  it('la pastilla de la cabecera abre el panel y Escape le devuelve el foco', async () => {
    const { user } = setup();
    const pill = await screen.findByRole('button', { name: /Pregúntale a Surco\s*, abrir desde la cabecera/ });
    expect(pill.closest('[data-assistant-slot]')).not.toBeNull();
    expect(document.documentElement.dataset.surco).toBe('closed');
    expect(document.documentElement.style.getPropertyValue('--surco-width')).toBe('');
    await user.click(pill);
    await screen.findByRole('dialog', { name: 'Surco' });
    expect(document.documentElement.dataset.surco).toBe('floating');
    expect(document.documentElement.style.getPropertyValue('--surco-width')).toBe('');
    await user.click(screen.getByRole('button', { name: 'Ampliar el asistente' }));
    expect(document.documentElement.dataset.surco).toBe('immersive');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(pill).toHaveFocus());
    expect(document.documentElement.dataset.surco).toBe('closed');
    expect(document.documentElement.style.getPropertyValue('--surco-width')).toBe('');
  });
});

describe('AssistantDock · propone y la persona aprueba', () => {
  it('muestra plan y confirmación; solo programa tras «Confirmar y programar»', async () => {
    const { user, schedule, spies } = setup();
    await openAndAsk(user, 'Programa la inspección de la parcela más urgente');
    const confirm = await screen.findByRole('button', { name: 'Confirmar y programar' }, LONG);
    expect(spies.selectParcel).toHaveBeenCalledWith('p01');
    expect(spies.reveal).toHaveBeenCalledWith('detail');
    expect(screen.getByText('Procedimiento')).toBeInTheDocument();
    expect(screen.getByText(/Según las observaciones de P01/)).toBeInTheDocument();
    expect(schedule).not.toHaveBeenCalled();
    await user.click(confirm);
    expect(await screen.findByText('Programada · Parcela 01', {}, LONG)).toBeInTheDocument();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith('p01');
    const hhmm = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date('2026-12-11T15:04:00Z'));
    expect(await screen.findByText(new RegExp(`Registrada a las ${hhmm}`))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar y programar' })).not.toBeInTheDocument();
  });

  it('«Cancelar» no envía nada', async () => {
    const { user, schedule } = setup();
    await openAndAsk(user, 'Programa P02');
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }, LONG));
    expect(await screen.findByText('Cancelada por ti. No se envió nada.')).toBeInTheDocument();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('sin doble envío aunque se pulse dos veces', async () => {
    let release!: (r: Result) => void;
    const schedule = vi.fn(() => new Promise<Result>(r => { release = r; }));
    const { user } = setup(schedule);
    await openAndAsk(user, 'Programa la inspección de la parcela más urgente');
    const confirm = await screen.findByRole('button', { name: 'Confirmar y programar' }, LONG);
    await user.dblClick(confirm);
    await act(async () => { release({ ok: true }); });
    expect(await screen.findByText('Programada · Parcela 01', {}, LONG)).toBeInTheDocument();
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('error con identificador copiable y «Reintentar» que reenvía solo lo fallido', async () => {
    const schedule = vi.fn<(id: string) => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, message: 'La API no está disponible.', requestId: 'req-123' })
      .mockResolvedValueOnce({ ok: true });
    const { user } = setup(schedule);
    await openAndAsk(user, 'Programa la inspección de la parcela más urgente');
    await user.click(await screen.findByRole('button', { name: 'Confirmar y programar' }, LONG));
    const alert = await screen.findByRole('alert', {}, LONG);
    expect(alert).toHaveTextContent('No se confirmó la inspección de Parcela 01.');
    expect(alert).toHaveTextContent('req-123');
    expect(within(alert).getByRole('button', { name: 'Copiar identificador' })).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Programada · Parcela 01', {}, LONG)).toBeInTheDocument();
    expect(schedule).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('espera un permiso por inspección en el orden solicitado', async () => {
    const { user, schedule } = setup();
    await openAndAsk(user, 'Programa P03, P01 y P02');
    for (const [i, code] of ['P03', 'P01', 'P02'].entries()) {
      const approve = await screen.findByRole('button', { name: 'Confirmar y programar ' + code }, LONG);
      expect(schedule).toHaveBeenCalledTimes(i);
      await user.click(approve);
    }
    expect(await screen.findByText('3 inspecciones programadas', {}, LONG)).toBeInTheDocument();
    expect(schedule.mock.calls.map(c => c[0])).toEqual(['p03', 'p01', 'p02']);
  });

  it('reintenta solo el fallo elegido aunque haya dos errores', async () => {
    const { user, schedule } = setup(vi.fn(async (_id: string): Promise<Result> => ({ ok: false, message: 'Sin conexión' })));
    await openAndAsk(user, 'Programa dos parcelas');
    for (const code of ['P01', 'P02']) {
      await user.click(await screen.findByRole('button', { name: 'Confirmar y programar ' + code }, LONG));
    }
    const buttons = await screen.findAllByRole('button', { name: 'Reintentar' }, LONG);
    await user.click(buttons[1]);
    expect(schedule.mock.calls.map(c => c[0])).toEqual(['p01', 'p02', 'p02']);
  });

  it('omite y cancela sin reenviar ni perder lo aprobado', async () => {
    const { user, schedule } = setup();
    await openAndAsk(user, 'Manda a revisar tres parcelas seguidas');
    for (const name of ['Confirmar y programar P01', 'Omitir P02', 'Cancelar restantes']) {
      await user.click(await screen.findByRole('button', { name }, LONG));
    }
    expect(await screen.findByText('Programada · Parcela 01', {}, LONG)).toBeInTheDocument();
    expect(schedule.mock.calls.map(c => c[0])).toEqual(['p01']);
    expect(screen.queryByRole('button', { name: /Confirmar y programar/ })).toBeNull();
  });
});

describe('AssistantDock · acciones directas y límites', () => {
  it('«Muestra solo el agua» cambia capas y lleva al plano', async () => {
    const { user, spies } = setup();
    await openAndAsk(user, 'Muestra solo el agua');
    await waitFor(() => expect(spies.reveal).toHaveBeenCalledWith('map'), LONG);
    expect(spies.setLayer).toHaveBeenCalledWith('rain', false);
    expect(spies.setLayer).toHaveBeenCalledWith('drainage', false);
  });

  it('fuera de alcance responde con honestidad', async () => {
    const { user, schedule } = setup();
    await openAndAsk(user, '¿Qué temperatura hace?');
    expect(await screen.findByText('Fuera de mi alcance', {}, LONG)).toBeInTheDocument();
    expect(schedule).not.toHaveBeenCalled();
  });
});

it('explica el proyecto sin modificar la consola', async () => {
  const { user, spies, schedule } = setup();
  await openAndAsk(user, '¿Quién te creó y qué servicios de AWS usas?');
  expect(await screen.findByText(/KiroLab USAT.*AWS Amplify/)).toBeInTheDocument();
  expect(spies.selectParcel).not.toHaveBeenCalled();
  expect(schedule).not.toHaveBeenCalled();
});
