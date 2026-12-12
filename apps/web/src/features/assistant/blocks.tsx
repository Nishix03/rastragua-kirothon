// Catálogo cerrado de piezas con las que responde Surco (UI generativa controlada).
// Cada pieza lee el snapshot vivo: si una parcela se programa, sus fichas lo reflejan sin regenerar la respuesta.
import { useState } from 'react';
import type { Parcel } from '../../lib/types';
import type { Block, Trace } from './engine';
import { contractOrder, contractRules, formatTime, plotCode, priorityShort, ruleClause, signals } from './knowledge';
import { currentParcel, type Run, type Step } from './run';
import type { ConsoleSnapshot } from './types';

export interface BlockEnv {
  snapshot: ConsoleSnapshot | null;
  onShowParcel: (parcelId: string) => void;
}

const codeOf = (s: ConsoleSnapshot | null, p: Parcel) => plotCode(p, s?.parcels.indexOf(p) ?? 0);
const lower = (p: Parcel) => priorityShort[p.priority].toLowerCase();

function Lamps({ parcel, labelled = false }: { parcel: Parcel; labelled?: boolean }) {
  return <span className="sv-lamps">
    {signals.map(s => {
      const on = parcel.observations[s.key];
      return <span key={s.key} className={`sv-lamp sv-lamp--${s.layer}${on ? ' is-on' : ''}`} title={`${s.label}: ${on ? 'sí' : 'no'}`}>
        <span aria-hidden="true">{s.code}</span>
        <span className="sv-sr">{s.label}: {on ? 'sí' : 'no'}</span>
        {labelled ? <span className="sv-lamp__label" aria-hidden="true">{s.label}</span> : null}
      </span>;
    })}
  </span>;
}

function PinGlyph({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <path d="M8 15c-.8-1.1-4.6-4-4.6-7.4a4.6 4.6 0 0 1 9.2 0C12.6 11 8.8 13.9 8 15Z" fill="currentColor" />
    <circle cx="8" cy="7.4" r="1.7" fill="var(--sv-paper-light, #fbf8f1)" />
  </svg>;
}

export function ParcelMini({ parcel, env }: { parcel: Parcel; env: BlockEnv }) {
  const s = env.snapshot;
  const code = codeOf(s, parcel);
  const done = s?.scheduledIds.includes(parcel.id) ?? false;
  const active = signals.filter(sg => parcel.observations[sg.key]).length;
  return <div className={`sv-card sv-mini sv-mini--${parcel.priority.toLowerCase()}`}>
    <div className="sv-mini__head">
      <span className="sv-mini__code">{code}</span>
      <span className="sv-mini__name">{parcel.name}</span>
      <span className={`sv-prio sv-prio--${parcel.priority.toLowerCase()}`}>{priorityShort[parcel.priority]}</span>
    </div>
    <p className="sv-mini__crop">Cultivo <em>{parcel.crop}</em>{done ? <span className="sv-done"><PinGlyph />Programada</span> : null}</p>
    <Lamps parcel={parcel} labelled />
    <p className="sv-mini__rule">
      <span className="sv-pips" aria-hidden="true">{signals.map((sg, i) => <span key={sg.key} className={i < active ? 'is-on' : ''} />)}</span>
      {active === 0 ? 'Sin señales activas' : `${active} de 3 señales`} <span aria-hidden="true">→</span><span className="sv-sr">, por eso</span> prioridad {lower(parcel)}
    </p>
    <button type="button" className="sv-link" onClick={() => env.onShowParcel(parcel.id)}>Ver {code} en la consola</button>
  </div>;
}

function Compare({ a, b, verdict, env }: { a: Parcel; b: Parcel; verdict: string; env: BlockEnv }) {
  const s = env.snapshot;
  return <figure className="sv-card sv-compare">
    <table className="sv-compare__table">
      <caption className="sv-sr">Comparación de {a.name} y {b.name}</caption>
      <thead><tr>
        <td />
        {[a, b].map(p => <th key={p.id} scope="col">
          <span className="sv-compare__code">{codeOf(s, p)}</span>
          <span className={`sv-prio sv-prio--${p.priority.toLowerCase()}`}>{priorityShort[p.priority]}</span>
        </th>)}
      </tr></thead>
      <tbody>
        {signals.map(sg => {
          const va = a.observations[sg.key]; const vb = b.observations[sg.key];
          return <tr key={sg.key} className={va !== vb ? 'is-diff' : ''}>
            <th scope="row"><span className={`sv-chipcode sv-chipcode--${sg.layer}`} aria-hidden="true">{sg.code}</span>{sg.label}</th>
            {[va, vb].map((v, i) => <td key={i}><span className={`sv-yn${v ? ' is-on' : ''}`}>{v ? 'Sí' : 'No'}</span></td>)}
          </tr>;
        })}
      </tbody>
    </table>
    <figcaption className="sv-compare__verdict">{verdict}</figcaption>
  </figure>;
}

function Ranking({ ids, caption, env }: { ids: string[]; caption: string; env: BlockEnv }) {
  const s = env.snapshot;
  const parcels = ids.map(id => s?.parcels.find(p => p.id === id)).filter((p): p is Parcel => !!p);
  return <div className="sv-card sv-rank">
    <p className="sv-eyebrow">{caption}</p>
    <ol className="sv-rank__list">
      {parcels.map((p, i) => {
        const done = s?.scheduledIds.includes(p.id);
        const sel = s?.selectedId === p.id;
        return <li key={p.id}>
          <button type="button" className={`sv-rank__row sv-rank__row--${p.priority.toLowerCase()}${sel ? ' is-selected' : ''}`} onClick={() => env.onShowParcel(p.id)}
            aria-label={`${i + 1}. ${p.name}, prioridad ${lower(p)}${done ? ', programada' : ''}. Ver en la consola`}>
            <span className="sv-rank__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
            <span className="sv-rank__name" aria-hidden="true">{codeOf(s, p)}<span className="sv-rank__crop"> · {p.crop}</span></span>
            <Lamps parcel={p} />
            <span className="sv-rank__state" aria-hidden="true">{done ? <><PinGlyph />Programada</> : priorityShort[p.priority]}</span>
          </button>
        </li>;
      })}
    </ol>
  </div>;
}

function Rules() {
  return <div className="sv-card sv-rules">
    <p className="sv-eyebrow">Contrato api-v1 · reglas ilustrativas</p>
    <ul className="sv-rules__list">
      {contractRules.map(r => <li key={r.priority} className={`sv-rules__row sv-rules__row--${r.priority.toLowerCase()}`}>
        <span className={`sv-prio sv-prio--${r.priority.toLowerCase()}`}>{priorityShort[r.priority]}</span>
        <span>{r.text}</span>
      </li>)}
    </ul>
    <p className="sv-rules__order">{contractOrder}</p>
  </div>;
}

export function TraceLine({ trace }: { trace: Trace }) {
  return <div className="sv-trace">
    <span className="sv-trace__label">Rastro</span>
    <p className="sv-trace__body">
      Según {trace.from}: {trace.items.map((it, i) => <span key={it + i}>{i > 0 ? <span className="sv-trace__sep" aria-hidden="true"> · </span> : null}<span className="sv-trace__item">{it}</span>{i < trace.items.length - 1 ? <span className="sv-sr">,</span> : null}</span>)}
      {' '}<span className="sv-trace__arrow" aria-hidden="true">→</span><span className="sv-sr">, de ahí:</span> <strong>{trace.to}</strong>
    </p>
    {trace.quote ? <p className="sv-trace__quote">«{trace.quote}»</p> : null}
  </div>;
}

function Limit({ title, text }: { title: string; text: string }) {
  return <div className="sv-card sv-limit">
    <svg className="sv-limit__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.4 2.2" />
      <path d="M12 7v6.2M12 16.6v.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
    <div><p className="sv-limit__title">{title}</p><p className="sv-limit__text">{text}</p></div>
  </div>;
}

export function BlockView({ block, env }: { block: Block; env: BlockEnv }) {
  const find = (id: string) => env.snapshot?.parcels.find(p => p.id === id);
  switch (block.type) {
    case 'text': return <p className="sv-text">{block.text}</p>;
    case 'trace': return <TraceLine trace={block.trace} />;
    case 'parcel': { const p = find(block.parcelId); return p ? <ParcelMini parcel={p} env={env} /> : null; }
    case 'compare': { const a = find(block.a); const b = find(block.b); return a && b ? <Compare a={a} b={b} verdict={block.verdict} env={env} /> : null; }
    case 'ranking': return <Ranking ids={block.parcelIds} caption={block.caption} env={env} />;
    case 'rules': return <Rules />;
    case 'definition': return <div className="sv-card sv-def">
      <span className={`sv-def__code sv-chipcode sv-chipcode--${signals.find(s => s.code === block.code)?.layer}`} aria-hidden="true">{block.code}</span>
      <div><p className="sv-eyebrow">Señal {block.code}</p><p className="sv-def__term">{block.term}</p><p className="sv-def__text">{block.text}</p></div>
    </div>;
    case 'limit': return <Limit title={block.title} text={block.text} />;
  }
}

/* ── Procedimientos ─────────────────────────────────────────────── */

const stepWord: Record<Step['state'], string> = { pending: 'Pendiente', active: 'En curso', done: 'Hecho', error: 'Con error', skipped: 'Omitido' };

export function PlanCard({ run }: { run: Run }) {
  const total = run.steps.length;
  const done = run.steps.filter(s => s.state === 'done').length;
  const title = run.procedure.kind === 'schedule' ? 'Procedimiento' : 'Pasos en la consola';
  return <details className={`sv-card sv-plan sv-plan--${run.phase}`}>
    <summary className="sv-plan__head"><span>{title}</span><span className="sv-plan__count">{done}/{total} pasos</span></summary>
    <ol className="sv-plan__list">
      {run.steps.map((step, i) => <li key={step.id} className={`sv-step sv-step--${step.state}`}>
        <span className="sv-step__dot" aria-hidden="true">{step.state === 'done' ? '✓' : step.state === 'error' ? '!' : step.state === 'skipped' ? '–' : i + 1}</span>
        <span className="sv-step__body">
          <span className="sv-step__label">{step.label}</span>
          {step.detail ? <span className="sv-step__detail">{step.detail}</span> : null}
        </span>
        <span className="sv-step__state">{stepWord[step.state]}</span>
      </li>)}
    </ol>
  </details>;
}

export function ConfirmCard({ run, env, busy, onConfirm, onSkip, onCancel }: {
  run: Run; env: BlockEnv; busy: boolean; onConfirm: (id: string) => void; onSkip: (id: string) => void; onCancel: () => void;
}) {
  const s = env.snapshot;
  if (run.procedure.kind !== 'schedule') return null;
  const ids = run.procedure.parcelIds;
  const many = ids.length > 1;
  const active = currentParcel(run);
  const id = active ?? ids[0];
  const parcel = s?.parcels.find(p => p.id === id);
  const awaiting = run.phase === 'awaiting' && !!active;
  const progress = many && active ? `${ids.indexOf(id) + 1} de ${ids.length}` : '';
  const code = parcel ? codeOf(s, parcel) : id;
  const summary = ids.flatMap(key => {
    const result = run.results[key];
    if (!result) return [];
    const p = s?.parcels.find(item => item.id === key);
    return [`${p ? codeOf(s, p) : key} ${result === 'skipped' ? 'omitida' : result.ok ? 'programada' : 'sin confirmar'}`];
  }).join(' · ');
  if (!active && (many || run.results[id] === 'skipped')) return <p role="status">{summary}</p>;
  const heading = `¿Programar la inspección de ${parcel?.name ?? 'la parcela'}?`;
  const parcels = parcel ? [parcel] : [];
  return <div className={`sv-card sv-confirm${awaiting ? ' is-awaiting' : ''}`} role="group" aria-label="Propuesta de Surco">
    <p className="sv-eyebrow">{progress || 'Propuesta'} · necesita tu aprobación</p>
    <p className="sv-confirm__title">{heading}</p>
    {many && summary ? <p role="status">{summary}</p> : null}
    <ul className="sv-confirm__list">
      {parcels.map(p => <li key={p.id}>
        <span className="sv-confirm__code">{codeOf(s, p)}</span>
        <span className="sv-confirm__name">{p.name} · {p.crop}</span>
        <span className={`sv-prio sv-prio--${p.priority.toLowerCase()}`}>{priorityShort[p.priority]}</span>
        <span className="sv-confirm__why">{ruleClause(p)}</span>
      </li>)}
    </ul>
    <p className="sv-confirm__note">Se registra en esta sesión de demo con la misma acción que el botón de la consola. No fija fecha: guarda la hora de registro durante 24 horas.</p>
    {awaiting ? <div className="sv-confirm__actions">
      <button type="button" className="sv-btn sv-btn--primary" key={id} onClick={() => onConfirm(id)} disabled={busy}>
        {many ? `Confirmar y programar ${code}` : 'Confirmar y programar'}
      </button>
       {many ? <button type="button" className="sv-btn sv-btn--ghost" onClick={() => onSkip(id)}>Omitir {code}</button> : null}
      <button type="button" className="sv-btn sv-btn--ghost" onClick={onCancel}>{many ? 'Cancelar restantes' : 'Cancelar'}</button>
      {busy ? <p className="sv-confirm__busy" role="status">La consola está enviando otra inspección. Espera a que termine.</p> : null}
    </div> : <p className={`sv-confirm__verdict sv-confirm__verdict--${run.phase}`}>
      {run.phase === 'cancelled' ? 'Cancelada por ti. No se envió nada.' : 'Aprobada por ti.'}
    </p>}
  </div>;
}

export function RunOutcome({ run, env, onRetry }: { run: Run; env: BlockEnv; onRetry: (id: string) => void }) {
  const [copied, setCopied] = useState('');
  if (run.procedure.kind !== 'schedule' || (run.phase !== 'done' && run.phase !== 'executing')) return null;
  const s = env.snapshot;
  const entries = run.parcelIds.map(id => ({ id, parcel: s?.parcels.find(p => p.id === id), result: run.results[id] })).filter(e => e.result);
  const failed = entries.filter(e => e.result !== 'skipped' && !e.result!.ok);
  const ok = entries.filter(e => e.result !== 'skipped' && e.result!.ok);
  if (!entries.length) return null;
  const timeOf = (id: string) => formatTime(s?.inspections?.find(i => i.parcelId === id)?.createdAt);
  const okTimes = ok.map(e => timeOf(e.id)).filter(Boolean);
  async function copy(id: string) {
    try { await navigator.clipboard.writeText(id); setCopied('Identificador copiado.'); }
    catch { setCopied('No se pudo copiar. Selecciona el identificador y cópialo manualmente.'); }
  }
  return <div className="sv-outcome">
    {ok.length ? <div className="sv-card sv-success">
      <span className="sv-success__seal" aria-hidden="true"><PinGlyph /></span>
      <div>
        <p className="sv-success__title">{ok.length === 1 ? `Programada · ${ok[0].parcel?.name ?? ok[0].id}` : `${ok.length} inspecciones programadas`}</p>
        <p className="sv-success__meta">
          {ok.length === 1 && okTimes[0] ? `Registrada a las ${okTimes[0]}. ` : ''}
          {ok.length > 1 ? `${ok.map(e => `${e.parcel ? codeOf(s, e.parcel) : e.id}${timeOf(e.id) ? ` (${timeOf(e.id)})` : ''}`).join(' · ')}. ` : ''}
          La consola ya lo muestra en la cola y en la ficha.
        </p>
      </div>
    </div> : null}
    {failed.map(e => {
      const r = e.result as { ok: false; message: string; requestId?: string };
      return <div key={e.id} className="sv-card sv-error" role="alert">
        <p className="sv-error__title">No se confirmó la inspección de {e.parcel?.name ?? e.id}.</p>
        <p className="sv-error__message">{r.message}</p>
        {r.requestId ? <p className="sv-error__id">Identificador de solicitud: <code>{r.requestId}</code></p> : null}
        <div className="sv-error__actions">
          {run.phase === 'done' ? <button type="button" className="sv-btn sv-btn--primary sv-btn--small" onClick={() => onRetry(e.id)}>Reintentar</button> : null}
          {r.requestId ? <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => void copy(r.requestId!)}>Copiar identificador</button> : null}
        </div>
      </div>;
    })}
    {copied ? <p className="sv-copied" role="status">{copied}</p> : null}
  </div>;
}
