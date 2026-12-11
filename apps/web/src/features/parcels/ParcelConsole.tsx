import { useEffect, useRef, useState } from 'react';
import { asApiError, createFixtureApi, createLiveApi, getSessionId, type ParcelApi } from '../../lib/parcel-api';
import { type ApiError, type Inspection, type Priority, type Reason, type Scenario } from '../../lib/types';
import './ParcelConsole.css';

export type DataMode = 'fixture' | 'live';
export interface ParcelConsoleProps { mode: DataMode; apiBaseUrl: string }

const priorities: Record<Priority, string> = { ALTA: 'Prioridad alta', MEDIA: 'Prioridad media', BAJA: 'Prioridad baja' };
const reasons: Record<Reason, string> = {
  STANDING_WATER: 'Agua acumulada en la parcela',
  RECENT_HEAVY_RAIN: 'Lluvia fuerte reciente',
  DRAINAGE_LIMITED: 'Drenaje limitado',
  NO_SIGNALS: 'Sin señales de riesgo',
};
type Failure = { error: ApiError; parcelId?: string; parcelName?: string };
type Loaded = { scenario: Scenario; inspections: Inspection[]; api: ParcelApi; sessionId: string };

function ErrorNotice({ failure, retry }: { failure: Failure; retry: () => void }) {
  const [copyStatus, setCopyStatus] = useState('');
  const requestId = failure.error.requestId;
  async function copy() {
    try { await navigator.clipboard.writeText(requestId!); setCopyStatus('Identificador copiado.'); }
    catch { setCopyStatus('No se pudo copiar. Selecciona el identificador y cópialo manualmente.'); }
  }
  return <div className="parcel-console__error" role="alert">
    <p>{failure.parcelName ? `No se confirmó la inspección de ${failure.parcelName}. ` : ''}{failure.error.message}</p>
    {requestId ? <p>Identificador de solicitud: <code>{requestId}</code></p> : null}
    <div className="parcel-console__actions">
      <button className="parcel-console__button" type="button" onClick={retry}>Reintentar</button>
      {requestId ? <button className="parcel-console__secondary" type="button" onClick={copy}>Copiar identificador de solicitud</button> : null}
    </div>
    {copyStatus ? <p role="status">{copyStatus}</p> : null}
  </div>;
}

export default function ParcelConsole({ mode, apiBaseUrl }: ParcelConsoleProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const submitting = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    let active = true;
    generation.current += 1;
    setLoaded(null);
    setFailure(null);
    setPendingId(null);
    setConfirmedId(null);
    submitting.current = false;
    async function load() {
      try {
        const api = mode === 'fixture' ? createFixtureApi() : createLiveApi(apiBaseUrl);
        const sessionId = getSessionId();
        const [scenario, inspections] = await Promise.all([api.getScenario(), api.getInspections(sessionId)]);
        if (active) {
          setLoaded({ scenario: scenario.data, inspections: inspections.data, api, sessionId });
          setSelectedId(previous => scenario.data.parcels.some(p => p.id === previous) ? previous : scenario.data.parcels[0]?.id ?? '');
        }
      } catch (error) { if (active) setFailure({ error: asApiError(error) }); }
    }
    void load();
    return () => { active = false; generation.current += 1; };
  }, [mode, apiBaseUrl, attempt]);

  async function schedule(parcelId: string) {
    if (!loaded || submitting.current) return;
    submitting.current = true;
    const currentGeneration = generation.current;
    setPendingId(parcelId);
    setConfirmedId(null);
    setFailure(null);
    try {
      const result = await loaded.api.scheduleInspection(loaded.sessionId, parcelId);
      if (currentGeneration === generation.current) {
        setLoaded(current => current ? {
          ...current, inspections: [...current.inspections.filter(i => i.parcelId !== parcelId), result.data],
        } : current);
        setConfirmedId(parcelId);
      }
    } catch (error) {
      if (currentGeneration === generation.current) setFailure({ error: asApiError(error), parcelId, parcelName: loaded.scenario.parcels.find(p => p.id === parcelId)?.name });
    } finally {
      if (currentGeneration === generation.current) { submitting.current = false; setPendingId(null); }
    }
  }

  const selected = loaded?.scenario.parcels.find(p => p.id === selectedId);
  const scheduled = (id: string) => loaded?.inspections.some(i => i.parcelId === id) ?? false;
  const confirmedParcel = scheduled(selectedId) ? selected : loaded?.scenario.parcels.find(p => p.id === confirmedId);
  const retry = () => failure?.parcelId ? void schedule(failure.parcelId) : setAttempt(value => value + 1);

  return <section className="parcel-console" aria-labelledby="consola-titulo">
    <header className="parcel-console__header">
      <p className="parcel-console__eyebrow">Escenario simulado · {mode === 'fixture' ? 'datos locales' : 'conectado a la API'}</p>
      <h2 id="consola-titulo">{loaded?.scenario.name ?? 'Consola de parcelas'}</h2>
      <p>Revisa las señales de cada parcela y programa la siguiente inspección.</p>
    </header>
    {failure ? <ErrorNotice key={`${failure.error.requestId}-${failure.parcelId}-${attempt}`} failure={failure} retry={retry} /> : null}
    {!loaded && !failure ? <p role="status">Cargando escenario e inspecciones…</p> : null}
    {loaded && loaded.scenario.parcels.length === 0 ? <>
      <p role="status">No hay parcelas en este escenario. Vuelve a cargar para consultar los datos.</p>
      <button className="parcel-console__secondary" type="button" onClick={() => setAttempt(v => v + 1)}>Reintentar</button>
    </> : null}
    {loaded && selected ? <div className="parcel-console__workspace">
      <section className="parcel-console__queue" aria-labelledby="cola-titulo">
        <h3 id="cola-titulo">Cola de parcelas</h3>
        <p>{loaded.inspections.length} inspecciones programadas en esta sesión</p>
        <ol className="parcel-console__list">
          {loaded.scenario.parcels.map((parcel, index) => <li key={parcel.id}>
            <button type="button" className={`parcel-console__parcel${selectedId === parcel.id ? ' parcel-console__parcel--selected' : ''}`} aria-pressed={selectedId === parcel.id} onClick={() => setSelectedId(parcel.id)}>
              <span className="parcel-console__parcel-name">{parcel.name}<span className="parcel-console__order" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span></span>
              <span>{parcel.crop}</span>
              <span className={`parcel-console__priority parcel-console__priority--${parcel.priority.toLowerCase()}`}>{priorities[parcel.priority]}</span>
              {scheduled(parcel.id) ? <span className="parcel-console__scheduled">✓ Programada</span> : null}
            </button>
          </li>)}
        </ol>
      </section>
      <section className="parcel-console__terrain" aria-labelledby="plano-titulo">
        <h3 id="plano-titulo">Plano de parcelas</h3>
        <p id="plano-ayuda">Esquema ilustrativo, sin escala geográfica. Selecciona con Tab y pulsa Intro o Espacio.</p>
        <svg className="parcel-console__map" viewBox={`0 0 480 ${Math.ceil(loaded.scenario.parcels.length / 2) * 150 + 24}`} role="group" aria-labelledby="plano-titulo" aria-describedby="plano-ayuda">
          {loaded.scenario.parcels.map((parcel, index) => {
            const x = 18 + index % 2 * 232;
            const y = 16 + Math.floor(index / 2) * 150;
            return <g key={parcel.id} role="button" tabIndex={0} aria-pressed={selectedId === parcel.id} className={`parcel-console__plot parcel-console__plot--${parcel.priority.toLowerCase()}${selectedId === parcel.id ? ' parcel-console__plot--selected' : ''}`} onClick={() => setSelectedId(parcel.id)} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedId(parcel.id); }
            }}>
              <path d={`M${x + 10} ${y} L${x + 206} ${y + 9} L${x + 214} ${y + 124} L${x} ${y + 132} Z`} />
              <text x={x + 22} y={y + 42}>{parcel.name}{' '}</text>
              <text className="parcel-console__map-priority" x={x + 22} y={y + 72}>{priorities[parcel.priority]}{' '}</text>
              <text className="parcel-console__map-status" x={x + 22} y={y + 102}>{scheduled(parcel.id) ? '✓ Programada' : parcel.crop}</text>
            </g>;
          })}
        </svg>
      </section>
      <section className="parcel-console__detail" aria-labelledby="detalle-titulo">
        <p className="parcel-console__eyebrow">Detalle de la parcela</p>
        <h3 id="detalle-titulo">{selected.name}</h3>
        <p>Cultivo: <strong>{selected.crop}</strong></p>
        <p className={`parcel-console__priority parcel-console__priority--${selected.priority.toLowerCase()}`}>{priorities[selected.priority]}</p>
        <h4>Observaciones</h4>
        <dl className="parcel-console__observations">
          <div><dt>Agua acumulada</dt><dd>{selected.observations.standingWater ? 'Sí' : 'No'}</dd></div>
          <div><dt>Lluvia fuerte reciente</dt><dd>{selected.observations.recentHeavyRain ? 'Sí' : 'No'}</dd></div>
          <div><dt>Drenaje limitado</dt><dd>{selected.observations.drainageLimited ? 'Sí' : 'No'}</dd></div>
        </dl>
        <h4>Razones de la prioridad</h4>
        <ul className="parcel-console__reasons">{selected.reasons.map(reason => <li key={reason}>{reasons[reason]}</li>)}</ul>
        <p className="parcel-console__note">Reglas ilustrativas con datos ficticios. Las inspecciones se conservan durante 24 horas.</p>
        <button className="parcel-console__button" type="button" disabled={pendingId !== null || scheduled(selected.id)} onClick={() => void schedule(selected.id)}>
          {pendingId !== null ? 'Programando…' : scheduled(selected.id) ? 'Programada' : 'Programar inspección'}
        </button>
        <p className="parcel-console__confirmation" role="status">{pendingId ? 'Esperando confirmación de la inspección…' : confirmedParcel ? `Programada · ${confirmedParcel.name}. La inspección quedó registrada.` : ''}</p>
      </section>
    </div> : null}
  </section>;
}
