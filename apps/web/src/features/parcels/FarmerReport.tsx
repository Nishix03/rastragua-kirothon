import { useEffect, useState } from 'react';
import { asApiError, createFixtureApi, createLiveApi, getSessionId, isSessionId, type ParcelApi } from '../../lib/parcel-api';
import type { FieldReport, Observations, Parcel } from '../../lib/types';
import { priorityLabel } from './copy';
import type { DataMode } from './ParcelConsole';
import './FieldReport.css';

type Answers = { [K in keyof Observations]: boolean | null };
const EMPTY: Answers = { standingWater: null, recentHeavyRain: null, drainageLimited: null };

/** Las tres preguntas usan las mismas señales A, B y C de la consola. */
export const QUESTIONS: Array<{ key: keyof Observations; text: string; hint: string }> = [
  { key: 'standingWater', text: '¿Hay agua acumulada que no se retira?', hint: 'Charcos o suelo anegado entre los surcos.' },
  { key: 'recentHeavyRain', text: '¿Llovió fuerte en los últimos días?', hint: 'Sobre tu parcela o muy cerca.' },
  { key: 'drainageLimited', text: '¿El canal o el dren está tapado, roto o desbordado?', hint: 'El agua no logra salir de la parcela.' },
];

/** Sesión del coordinador: viene en ?s= desde el QR. Sin ella se usa la de este navegador. */
export function sessionFromLocation(search: string): { sessionId: string; shared: boolean } {
  const fromLink = new URLSearchParams(search).get('s');
  if (isSessionId(fromLink)) return { sessionId: fromLink.toLowerCase(), shared: true };
  return { sessionId: getSessionId(), shared: false };
}

export interface FarmerReportProps { mode: DataMode; apiBaseUrl: string }

export default function FarmerReport({ mode, apiBaseUrl }: FarmerReportProps) {
  const [api, setApi] = useState<ParcelApi | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [shared, setShared] = useState(true);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [parcelId, setParcelId] = useState('');
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<FieldReport | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    try {
      const client = mode === 'fixture' ? createFixtureApi() : createLiveApi(apiBaseUrl);
      const session = sessionFromLocation(window.location.search);
      setApi(client);
      setSessionId(session.sessionId);
      setShared(session.shared);
      setError('');
      client.getScenario(session.sessionId)
        .then(result => { if (active) setParcels([...result.data.parcels].sort((a, b) => a.id.localeCompare(b.id))); })
        .catch(e => { if (active) setError(asApiError(e).message); });
    } catch (e) { setError(asApiError(e).message); }
    return () => { active = false; };
  }, [mode, apiBaseUrl, attempt]);

  const complete = Boolean(parcelId) && QUESTIONS.every(q => answers[q.key] !== null);
  const parcel = parcels.find(p => p.id === parcelId);

  async function send() {
    if (!api || !complete || sending) return;
    setSending(true);
    setError('');
    try {
      const observations = Object.fromEntries(QUESTIONS.map(q => [q.key, answers[q.key] === true])) as unknown as Observations;
      setDone((await api.submitReport(sessionId, parcelId, observations)).data);
    } catch (e) {
      const apiError = asApiError(e);
      setError(apiError.requestId ? `${apiError.message} Identificador: ${apiError.requestId}` : apiError.message);
    } finally { setSending(false); }
  }

  function again() { setDone(null); setParcelId(''); setAnswers(EMPTY); }

  if (done) {
    return <div className="fr-done" role="status">
      <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte recibido</p>
      <h2 className="fr-title">Gracias, ya llegó al coordinador</h2>
      <p className="fr-lead">{parcel?.name ?? done.parcelId} quedó con</p>
      <p className={`fr-done__badge fr-done__badge--${done.priority.toLowerCase()}`}>{priorityLabel[done.priority]}</p>
      <p className="fr-note">La cola de inspecciones se reordena con tu respuesta. Puedes volver a reportar si la situación cambia.</p>
      <button type="button" className="fr-send" onClick={again}>Reportar otra parcela</button>
    </div>;
  }

  return <form className="fr-form" onSubmit={event => { event.preventDefault(); void send(); }} noValidate>
    <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte desde el campo</p>
    <h1 className="fr-title">¿Cómo está tu parcela después de la lluvia?</h1>
    <p className="fr-lead">Tres respuestas ayudan al coordinador a decidir qué parcela visitar primero.</p>
    {!shared ? <p className="fr-note" role="note">Abriste el formulario sin el código del coordinador. El reporte se guarda en la sesión de este dispositivo.</p> : null}
    {error ? <div className="fr-error" role="alert">
      <p>{error}</p>
      {!parcels.length ? <button type="button" className="fr-link fr-link--ghost" onClick={() => setAttempt(v => v + 1)}>Reintentar</button> : null}
    </div> : null}

    <fieldset className="fr-step">
      <legend>1. Elige tu parcela</legend>
      {!parcels.length && !error ? <p className="fr-note" role="status">Cargando parcelas…</p> : null}
      <div className="fr-parcels">
        {parcels.map(p => <button key={p.id} type="button" className="fr-choice" aria-pressed={parcelId === p.id} onClick={() => setParcelId(p.id)}>
          <span>{p.name}</span><small>{p.crop}</small>
        </button>)}
      </div>
    </fieldset>

    {parcelId ? <fieldset className="fr-step">
      <legend>2. Responde lo que ves hoy</legend>
      {QUESTIONS.map((q, i) => <div key={q.key} className="fr-question" style={{ ['--i' as string]: i }} role="group" aria-labelledby={`fr-q-${q.key}`}>
        <p id={`fr-q-${q.key}`}>{q.text}</p>
        <small>{q.hint}</small>
        <div className="fr-yn">
          <button type="button" data-value="si" aria-pressed={answers[q.key] === true} onClick={() => setAnswers(a => ({ ...a, [q.key]: true }))}>Sí</button>
          <button type="button" data-value="no" aria-pressed={answers[q.key] === false} onClick={() => setAnswers(a => ({ ...a, [q.key]: false }))}>No</button>
        </div>
      </div>)}
    </fieldset> : null}

    <button type="submit" className="fr-send" disabled={!complete || sending}>{sending ? 'Enviando…' : 'Enviar reporte'}</button>
    <p className="fr-note">Prototipo de Kirothon. El reporte se guarda 24 horas y no pide datos personales.</p>
  </form>;
}
