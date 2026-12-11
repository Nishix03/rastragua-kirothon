// Consola falsa mínima para desarrollar y probar Surco mientras el montaje real llega en paralelo.
// Implementa ConsoleActions sobre contracts/scenario.example.json. Parámetros de URL:
//   ?fallo=N  las N primeras inspecciones fallan con un requestId (para probar «Reintentar»).
//   ?lento=MS latencia de la API simulada (700 ms por defecto).
import scenario from '@contracts/scenario.example.json';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Parcel } from '../../../lib/types';
import AssistantDock from '../AssistantDock';
import type { ConsoleActions, ConsoleSnapshot, SignalLayer } from '../types';
import './harness.css';

const parcels = scenario.parcels as Parcel[];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function param(name: string): number {
  if (typeof window === 'undefined') return 0;
  return Number(new URLSearchParams(window.location.search).get(name) ?? 0) || 0;
}

export default function AssistantHarness() {
  const [selectedId, setSelectedId] = useState<string>(parcels[0].id);
  const [scheduledIds, setScheduledIds] = useState<string[]>([]);
  const [layers, setLayers] = useState<Record<SignalLayer, boolean>>({ water: true, rain: true, drainage: true });
  const [pending, setPending] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const failed = useRef(0);
  const submitting = useRef(false);
  const refs = { map: useRef<HTMLElement>(null), detail: useRef<HTMLElement>(null), queue: useRef<HTMLElement>(null) };

  const schedule = useCallback(async (parcelId: string) => {
    if (submitting.current) return { ok: false as const, message: 'Ya hay un envío en curso.' };
    submitting.current = true;
    setPending(true);
    await sleep(param('lento') || 700);
    try {
      if (failed.current < param('fallo')) {
        failed.current += 1;
        setFailures(failed.current);
        return { ok: false as const, message: 'La API no está disponible. Espera unos momentos y vuelve a intentar.', requestId: `req-demo-${String(failed.current).padStart(2, '0')}-7f3a2c` };
      }
      setScheduledIds(ids => ids.includes(parcelId) ? ids : [...ids, parcelId]);
      return { ok: true as const };
    } finally { submitting.current = false; setPending(false); }
  }, []);

  const actions: ConsoleActions = useMemo(() => ({
    selectParcel: id => setSelectedId(id),
    scheduleInspection: schedule,
    setLayer: (layer, visible) => setLayers(l => ({ ...l, [layer]: visible })),
    reveal: target => {
      refs[target].current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setFlash(target);
      window.setTimeout(() => setFlash(null), 1200);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [schedule]);

  const snapshot: ConsoleSnapshot = { mode: 'fixture', scenarioName: scenario.name, parcels, selectedId, scheduledIds, layers, pending };
  const selected = parcels.find(p => p.id === selectedId)!;
  const done = scheduledIds.includes(selected.id);

  return <section className="parcel-console hx" id="consola" aria-labelledby="hx-titulo" data-failures={failures}>
    <header className="hx-head">
      <p className="hx-eyebrow">Escenario simulado · datos locales · consola de prueba</p>
      <h2 id="hx-titulo" className="hx-title">{scenario.name}</h2>
    </header>
    <div className="hx-grid">
      <section ref={refs.queue} className={`hx-box${flash === 'queue' ? ' is-flash' : ''}`} aria-label="Cola de parcelas" tabIndex={-1}>
        <h3>01 · Cola de parcelas</h3>
        <p className="hx-count" data-testid="hx-count">{scheduledIds.length} programadas</p>
        <ol>{parcels.map(p => <li key={p.id}>
          <button type="button" aria-pressed={p.id === selectedId} className={`hx-item hx-item--${p.priority.toLowerCase()}`} onClick={() => setSelectedId(p.id)}>
            <strong>{p.name}</strong> <span>{p.crop}</span> <em>{p.priority}</em>{scheduledIds.includes(p.id) ? <b> · Programada</b> : null}
          </button>
        </li>)}</ol>
      </section>
      <section ref={refs.map} className={`hx-box hx-map${flash === 'map' ? ' is-flash' : ''}`} aria-label="Plano de parcelas" tabIndex={-1}>
        <h3>02 · Plano</h3>
        <div className="hx-plots">
          {parcels.map(p => <div key={p.id} className={`hx-plot hx-plot--${p.priority.toLowerCase()}${p.id === selectedId ? ' is-sel' : ''}`}>
            <span>{p.id.toUpperCase()}</span>
            {layers.water && p.observations.standingWater ? <i className="hx-l hx-l--water" /> : null}
            {layers.rain && p.observations.recentHeavyRain ? <i className="hx-l hx-l--rain" /> : null}
            {layers.drainage && p.observations.drainageLimited ? <i className="hx-l hx-l--drainage" /> : null}
          </div>)}
        </div>
        <p className="hx-layers" data-testid="hx-layers">Capas: {(Object.keys(layers) as SignalLayer[]).filter(l => layers[l]).join(', ') || 'ninguna'}</p>
      </section>
      <section ref={refs.detail} className={`hx-box${flash === 'detail' ? ' is-flash' : ''}`} aria-label="Ficha de campo" tabIndex={-1}>
        <h3>03 · Ficha</h3>
        <p className="hx-sel" data-testid="hx-selected">{selected.name}</p>
        <p>{selected.crop} · {selected.priority}</p>
        {done ? <p className="hx-done">Inspección programada</p> : null}
      </section>
    </div>
    <div className="hx-action">
      <span>{selected.name}</span>
      <button type="button" disabled={pending || done} onClick={() => void schedule(selected.id)}>{pending ? 'Programando…' : 'Programar inspección'}</button>
    </div>
    <AssistantDock snapshot={snapshot} actions={actions} />
  </section>;
}
