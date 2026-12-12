import { useEffect, useRef, useState, type Ref } from 'react';
import { asApiError, createFixtureApi, createLiveApi, getSessionId, isSessionId, LIVE_DEMO_SESSION, type ParcelApi } from '../../lib/parcel-api';
import type { FieldReport, Parcel, ReportInput } from '../../lib/types';
import { priorityLabel } from './copy';
import {
  AFFECTED_QUESTION, DRAINAGE_QUESTION, EMPTY_ANSWERS, RAIN_QUESTION, WATER_QUESTION, adviceFor, describeDetails,
  flushOutbox, isComplete, queueReport, readOutbox, reportCode, shareText, toReportInput, whatsappUrl,
  type Answers, type Choice, type Question,
} from './field-report';
import type { DataMode } from './ParcelConsole';
import './FieldReport.css';

/** Sesión del coordinador: viene en ?s= desde el QR. Sin ella se usa la de este navegador. */
export function sessionFromLocation(search: string): { sessionId: string; shared: boolean } {
  const fromLink = new URLSearchParams(search).get('s');
  if (isSessionId(fromLink)) return { sessionId: fromLink.toLowerCase(), shared: true };
  return { sessionId: getSessionId(), shared: false };
}

type AnyQuestion = Question<string> & { key: keyof Answers };
const STEPS: AnyQuestion[] = [
  { ...WATER_QUESTION, key: 'water' },
  { ...AFFECTED_QUESTION, key: 'affected' },
  { ...RAIN_QUESTION, key: 'rain' },
  { ...DRAINAGE_QUESTION, key: 'drainage' },
] as AnyQuestion[];
const RETRY_MS = 15000;

type Result = { report: FieldReport; input: ReportInput; parcel: Parcel };
export interface FarmerReportProps { mode: DataMode; apiBaseUrl: string }

export default function FarmerReport({ mode, apiBaseUrl }: FarmerReportProps) {
  const [api, setApi] = useState<ParcelApi | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [shared, setShared] = useState(true);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [parcelId, setParcelId] = useState('');
  const [step, setStep] = useState(0); // 0 = parcela, 1..4 = preguntas, 5 = revisar
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [queued, setQueued] = useState(0);
  const [name, setName] = useState('');
  const fullName = name.normalize('NFC').trim().replace(/ +/g, ' ');
  const validName = /^\p{L}[\p{L}\p{M}.’'-]*(?: \p{L}[\p{L}\p{M}.’'-]*)+$/u.test(fullName);
  const workers = useRef(new Map<string, string>());
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    let active = true;
    try {
      const client = mode === 'fixture' ? createFixtureApi() : createLiveApi(apiBaseUrl);
      // También los QR impresos antes del evento abren la sala pública en modo live.
      const session = mode === 'live'
        ? { sessionId: LIVE_DEMO_SESSION, shared: true }
        : sessionFromLocation(window.location.search);
      setApi(client);
      setSessionId(session.sessionId);
      setShared(session.shared);
      setError('');
      setQueued(readOutbox(window.localStorage).length);
      client.getScenario(session.sessionId)
        .then(r => { if (active) setParcels([...r.data.parcels].sort((a, b) => a.id.localeCompare(b.id))); })
        .catch(e => { if (active) setError(asApiError(e).message); });
    } catch (e) { setError(asApiError(e).message); }
    return () => { active = false; };
  }, [mode, apiBaseUrl, attempt]);

  // Reportes guardados sin señal: se envían solos al volver la conexión.
  useEffect(() => {
    if (!api) return;
    let busy = false;
    const flush = async () => {
      if (busy || !readOutbox(window.localStorage).length) return;
      busy = true;
      try {
        const { sent, pending } = await flushOutbox(window.localStorage, item => api.submitReport(item.sessionId, item.parcelId, item.input).then(r => r.data));
        setQueued(pending);
        const last = sent.at(-1);
        const parcel = last ? parcels.find(p => p.id === last.item.parcelId) : undefined;
        // Solo se muestra el resultado si el agricultor no está llenando otro reporte.
        if (last && parcel && (stepRef.current === 0 || stepRef.current === STEPS.length + 1)) {
          setResult({ report: last.report, input: last.item.input, parcel });
        }
      } finally { busy = false; }
    };
    void flush();
    window.addEventListener('online', flush);
    const timer = window.setInterval(flush, RETRY_MS);
    return () => { window.removeEventListener('online', flush); window.clearInterval(timer); };
  }, [api, parcels]);

  useEffect(() => { headingRef.current?.focus({ preventScroll: false }); }, [step, result]);

  const parcel = parcels.find(p => p.id === parcelId);
  const question = step >= 1 && step <= STEPS.length ? STEPS[step - 1] : null;

  function choose<K extends keyof Answers>(key: K, value: NonNullable<Answers[K]>) {
    setAnswers(current => ({ ...current, [key]: value }));
    // Si se corrige una respuesta desde la revisión, se vuelve a la revisión.
    if (editing) { setEditing(false); setStep(STEPS.length + 1); return; }
    setStep(s => Math.min(s + 1, STEPS.length + 1));
  }

  async function send() {
    if (!api || !parcel || !isComplete(answers) || sending || !validName) return;
    // En el mismo turno se reutiliza el UUID, incluso al reintentar sin señal.
    const key = fullName.toLocaleLowerCase('es');
    const id = workers.current.get(key) ?? crypto.randomUUID();
    workers.current.set(key, id);
    const input = { ...toReportInput(answers), reporter: { name: fullName, id } };
    setSending(true);
    setError('');
    try {
      const report = (await api.submitReport(sessionId, parcel.id, input)).data;
      setResult({ report, input, parcel });
    } catch (e) {
      const apiError = asApiError(e);
      if (apiError.code === 'NETWORK') {
        queueReport(window.localStorage, { sessionId, parcelId: parcel.id, input, savedAt: new Date().toISOString() });
        setQueued(readOutbox(window.localStorage).length);
      } else {
        setError(apiError.requestId ? `${apiError.message} Identificador: ${apiError.requestId}` : apiError.message);
      }
    } finally { setSending(false); }
  }

  function again() { setName(''); setResult(null); setParcelId(''); setAnswers(EMPTY_ANSWERS); setEditing(false); setStep(0); }

  if (result) return <ReportResult result={result} onAgain={again} headingRef={headingRef} />;

  return <div className="fr-form">
    <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte desde el campo</p>
    {mode === 'live' && <p className="fr-note">Demo pública. Usa datos ficticios. Todas las consolas verán el reporte.</p>}
    {!shared ? <p className="fr-note" role="note">Abriste el formulario sin el código del coordinador. El reporte se guarda en la sesión de este dispositivo.</p> : null}
    {queued ? <p className="fr-offline" role="status">Sin señal: {queued === 1 ? 'tu reporte está guardado' : `${queued} reportes están guardados`} en este celular y se enviará solo cuando vuelva la conexión.</p> : null}
    {error ? <div className="fr-error" role="alert">
      <p>{error}</p>
      {!parcels.length ? <button type="button" className="fr-link fr-link--ghost" onClick={() => setAttempt(v => v + 1)}>Reintentar</button> : null}
    </div> : null}

    {step > 0 ? <div className="fr-progress" aria-hidden="true">
      {STEPS.map((s, i) => <span key={s.id} className={i < step ? 'is-on' : ''} />)}
    </div> : null}

    {step === 0 ? <section>
      <h1 ref={headingRef} tabIndex={-1} className="fr-title">¿Cómo está tu parcela después de la lluvia?</h1>
      <p className="fr-lead">Cuatro toques ayudan al coordinador a decidir qué parcela visitar primero.</p>
      <h2 className="fr-step-title">Elige tu parcela</h2>
      {!parcels.length && !error ? <p className="fr-note" role="status">Cargando parcelas…</p> : null}
      <div className="fr-parcels">
        {parcels.map(p => <button key={p.id} type="button" className="fr-choice" onClick={() => { setParcelId(p.id); setStep(1); }}>
          <span>{p.name}</span><small>{p.crop}</small>
        </button>)}
      </div>
    </section> : null}

    {question && parcel ? <section key={question.id} className="fr-question" aria-labelledby={`fr-q-${question.id}`}>
      <p className="fr-step-count">{parcel.name} · pregunta {step} de {STEPS.length}</p>
      <h1 ref={headingRef} tabIndex={-1} id={`fr-q-${question.id}`} className="fr-title">{question.title}</h1>
      <p className="fr-lead">{question.hint}</p>
      <div className="fr-options" role="group" aria-labelledby={`fr-q-${question.id}`}>
        {question.choices.map((c: Choice<string>, i) => <button key={c.value} type="button" style={{ ['--i' as string]: i }}
          className={`fr-option fr-option--${c.tone}`} aria-pressed={answers[question.key] === c.value}
          onClick={() => choose(question.key, c.value as never)}>
          <span className="fr-option__label">{c.label}</span>
          {c.hint ? <small>{c.hint}</small> : null}
        </button>)}
      </div>
      <button type="button" className="fr-back" onClick={() => { if (editing) { setEditing(false); setStep(STEPS.length + 1); } else setStep(s => s - 1); }}>← Volver</button>
    </section> : null}

    {step === STEPS.length + 1 && parcel && isComplete(answers) ? <section className="fr-review">
      <p className="fr-step-count">Revisa antes de enviar</p>
      <h1 ref={headingRef} tabIndex={-1} className="fr-title">{parcel.name} · {parcel.crop}</h1>
      <ul className="fr-summary">
        {STEPS.map((s, i) => {
          const choice = s.choices.find(c => c.value === answers[s.key]);
          return <li key={s.id}><span>{s.title}</span><button type="button" className={`fr-summary__value fr-option--${choice?.tone}`} onClick={() => { setEditing(true); setStep(i + 1); }}>{choice?.label}<span className="pc-sr">, cambiar</span></button></li>;
        })}
      </ul>
      <label className="fr-worker">Nombre completo del cosechador
        <input required autoComplete="off" maxLength={80} value={name} disabled={sending}
          aria-describedby="worker-help" onChange={event => setName(event.target.value)} />
      </label>
      <p id="worker-help" className="fr-note">Escribe nombre y apellido ficticios. {mode === 'live' ? 'El nombre y el ID serán públicos durante 24 horas.' : 'El reporte se guarda en este navegador.'}</p>
      <button type="button" className="fr-send" disabled={sending || !validName} onClick={() => void send()}>{sending ? 'Enviando…' : 'Enviar reporte'}</button>
      <button type="button" className="fr-back" onClick={() => setStep(STEPS.length)}>← Volver</button>
    </section> : null}

    <p className="fr-note">Prototipo de Kirothon. El reporte se guarda 24 horas.</p>
  </div>;
}

function ReportResult({ result, onAgain, headingRef }: { result: Result; onAgain: () => void; headingRef: Ref<HTMLHeadingElement> }) {
  const { report, input, parcel } = result;
  const advice = adviceFor(parcel.crop, input);
  const text = shareText(parcel, report);
  return <div className="fr-done">
    <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte recibido</p>
    <h1 ref={headingRef} tabIndex={-1} className="fr-title">Ya llegó al coordinador</h1>
    {report.reporter && <p className="fr-worker">{report.reporter.name}<small>ID {report.reporter.id}</small></p>}
    {input.details && !report.details && <p className="fr-note">El coordinador recibió las señales de agua, lluvia y drenaje. Esta versión no guarda la duración, la superficie afectada ni el estado exacto del canal.</p>}
    {input.reporter && !report.reporter && <p className="fr-note">El servidor recibió las señales, pero aún no admite el nombre ni el ID del cosechador.</p>}
    <p className="fr-lead">{parcel.name} quedó con</p>
    <p className={`fr-done__badge fr-done__badge--${report.priority.toLowerCase()}`}>{priorityLabel[report.priority]}</p>

    <a className="fr-link" href="/#consola">Ver la consola de parcelas</a>
    <section className="fr-advice" aria-labelledby="fr-advice-title">
      <h2 id="fr-advice-title" className="fr-step-title">Qué hacer ahora</h2>
      <ol className="fr-advice__list">
        {advice.map(a => <li key={a.id} className="fr-advice__item">
          <p className="fr-advice__title">{a.title}</p>
          <p className="fr-advice__text">{a.text}</p>
          <a className="fr-advice__source" href={a.source.url} target="_blank" rel="noopener">Fuente: {a.source.label}<span className="pc-sr"> (se abre en otra pestaña)</span></a>
        </li>)}
      </ol>
      <p className="fr-note">Consejos generales. No reemplazan la visita del técnico de tu agencia agraria.</p>
    </section>

    <section className="fr-receipt" aria-labelledby="fr-receipt-title">
      <h2 id="fr-receipt-title" className="fr-step-title">Tu constancia</h2>
      <p className="fr-receipt__code">{reportCode(parcel.name, report.reportedAt)}</p>
      {report.details ? <p className="fr-receipt__detail">{describeDetails(report.details)}</p> : null}
      <p className="fr-note">Guárdala o compártela con tu técnico o tu junta de usuarios. No es un documento oficial: para el seguro, el aviso se hace en la Agencia u Oficina Agraria.</p>
      <a className="fr-send fr-send--whatsapp" href={whatsappUrl(text)} target="_blank" rel="noopener">Compartir por WhatsApp<span className="pc-sr"> (se abre en otra pestaña)</span></a>
    </section>

    <button type="button" className="fr-send fr-send--ghost" onClick={onAgain}>Reportar otra parcela</button>
  </div>;
}
