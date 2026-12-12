import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { enablePush, NoticeError, pushCapable } from '../../lib/web-push';
import { calendar, day, epoch, formatVisit, hasAgenda, nextSlot, slot, visits, type Slot, type Visit } from '../../lib/visits';
import './VisitAgenda.css';

type Props = {
  request: {parcel:string} | null;
  selected: string;
  scheduled: string[];
  schedule: (id: string) => Promise<{ok:boolean}>;
};
const parcelName = (id:string) => 'Parcela ' + id.slice(1);
function CalendarIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/>
  </svg>;
}

export default function VisitAgenda({ request, selected, scheduled, schedule }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [list,setList] = useState<Visit[]>([]);
  const [editing,setEditing] = useState('');
  const [slots,setSlots] = useState<Slot[]>([]);
  const [notify,setNotify] = useState(false);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [ready,setReady] = useState(false);
  const [now,setNow] = useState(() => Date.now()/1000);
  const revision = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const canPush = pushCapable() && Notification.permission !== 'denied';
  const current = list.find(item => item.parcel === editing);
  const dates = list.flatMap(v => v.times.map(at => ({at, parcel:v.parcel}))).sort((a,b)=>a.at-b.at);
  const due = dates.filter(d => d.at<=now && now-d.at<3600).at(-1);
  const next = due ?? dates.find(d=>d.at>now);

  const read = useCallback(async () => {
    const id = ++revision.current;
    try {
      const data = hasAgenda() ? await visits({action:'list'}) : {visits:[]};
      if (id !== revision.current) return;
      setList(data.visits);
      setReady(true);
      setError('');
    } catch {
      if (id === revision.current) {
        setReady(false);
        setError('No se pudo leer tu agenda. Comprueba la conexión y vuelve a intentarlo.');
      }
    }
  }, []);
  useEffect(() => {
    void read();
    const refresh = () => {
      setNow(Date.now()/1000);
      if (!document.hidden && !dialog.current?.open) void read();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online',refresh);
    return () => {
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('online',refresh);
    };
  }, [read]);
  useEffect(()=>{
    if (!dates.length) return;
    const tick = () => setNow(Date.now()/1000);
    timer.current = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer.current);
  },[dates.length]);

  function edit(id:string, source=list) {
    const old = source.find(v=>v.parcel===id);
    const future = old?.times.filter(t=>t>Date.now()/1000+60).map(t=>slot(new Date(t*1000)));
    setSlots(future?.length ? future : [nextSlot()]);
    setNotify(canPush && (old?.push ?? true));
    setNotice('');
    setEditing(id);
    dialog.current?.showModal();
    dialog.current?.querySelector('.ag-body')?.scrollTo(0,0);
  }
  useEffect(()=>{
    if (request) edit(request.parcel);
  },[request]);
  useEffect(()=>{
    const visit = () => {
      const id = /^#agenda-(p0[1-3])$/.exec(location.hash)?.[1];
      if (id || location.hash === '#agenda') {
        void read();
        setEditing('');
        if (id) setNotice('Es hora de revisar '+parcelName(id)+'.');
        dialog.current?.showModal();
      }
    };
    visit();
    window.addEventListener('hashchange',visit);
    return () => window.removeEventListener('hashchange',visit);
  },[]);

  const close = () => { if (!busy) dialog.current?.close(); };
  const update = (index:number,patch:Partial<Slot>) => setSlots(days=>days.map((d,i)=>i===index?{...d,...patch}:d));
  async function save(e:SyntheticEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    const times = slots.map(epoch);
    const timestamp = Date.now()/1000;
    if (times.some(t=>!Number.isFinite(t)||t<timestamp+65||t>timestamp+90*86400)) {
      setError('Elige una hora al menos dos minutos más adelante y dentro de los próximos 90 días.'); return;
    }
    if (new Set(times).size !== times.length) { setError('Hay dos visitas a la misma hora. Cambia o quita una.'); return; }
    setBusy(true);
    setError('');
    revision.current++;
    try {
      const subscription = notify && canPush ? await enablePush().catch(()=>null) : null;
      const {visit}:{visit:Visit} = await visits({ action:'save', parcel:editing, times, previous:current?.version,
        ...(subscription ? {subscription} : {}) });
      setList(old=>[...old.filter(v=>v.parcel!==editing),visit]);
      const ok = scheduled.includes(editing) || (await schedule(editing)).ok;
      setNotice('Guardada en Mi agenda · '+parcelName(editing)+' · '+formatVisit(visit.times[0])+
        (visit.times.length>1 ? ' y '+(visit.times.length-1)+' más.' : '.')+
        (visit.push ? ' Avisos activados.' : ' Sin aviso del sistema. Usa el calendario del móvil para recibir un recordatorio.')+
        (ok ? '' : ' Falta actualizar la cola. Pulsa Reintentar en la ficha.'));
      setEditing('');
      dialog.current?.querySelector('.ag-body')?.scrollTo(0,0);
    } catch (err) { await failed(err); }
    finally { setBusy(false); }
  }
  async function failed(err:unknown) {
    const conflict = err instanceof NoticeError && err.status===409;
    if (conflict) { await read(); setEditing(''); }
    setError(conflict ? 'La agenda cambió. Revisa las fechas actuales antes de editar.' :
      'No pudimos confirmar el cambio. Revisa Mi agenda antes de volver a guardar.');
  }
  async function cancel() {
    if (!current || busy) return;
    setBusy(true);
    try {
      await visits({action:'cancel',parcel:editing,previous:current.version});
      setList(old=>old.filter(v=>v.parcel!==editing));
      setNotice('Se quitaron las fechas y los avisos de '+parcelName(editing)+'. El registro de la cola se conserva.');
      setError('');
      setEditing('');
      dialog.current?.querySelector('.ag-body')?.scrollTo(0,0);
    } catch (err) { await failed(err); }
    finally { setBusy(false); }
  }

  return <>
    <button data-has-visit={!!next} className={'ag-bar'+(due?' is-due':'')} type="button" onClick={()=>{
      setEditing(''); setNotice(''); dialog.current?.showModal(); void read();
    }}>
      <CalendarIcon/><span><strong>Mi agenda</strong><span aria-live="polite">
        {next ? (due?'Ahora · ':'')+parcelName(next.parcel)+' · '+formatVisit(next.at) : 'Fechas y avisos de visitas'}
      </span></span><span aria-hidden="true">›</span>
    </button>
    {typeof document !== 'undefined' && createPortal(<dialog ref={dialog} className="ag-dialog" aria-labelledby="ag-title"
      onCancel={e=>{if(busy)e.preventDefault();}} onClose={()=>{
        if (location.hash.startsWith('#agenda')) history.replaceState(null,'','#consola');
        setNotice(''); setError('');
      }}>
      <div className="ag-top">
        <CalendarIcon/><h2 id="ag-title">{editing?'Revisar '+parcelName(editing):'Mi agenda'}</h2>
        <button type="button" aria-label="Cerrar agenda" disabled={busy} onClick={close}>×</button>
      </div>
      <div className="ag-body">
        {notice && <p role="status" className="ag-note">{notice}</p>}
        {error && <p role="alert" className="ag-error">{error}</p>}
        {!ready ? <button className="ag-btn" onClick={read} type="button">Volver a consultar</button>
          : editing ? <form onSubmit={save}>
          <p>Hora local · {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_',' ')}</p>
          {slots.map((d,i)=><div className="ag-slot" key={i}>
            <label>Día {i+1}<input type="date" required min={day(new Date())} max={day(new Date(Date.now()+90*86400000))}
              value={d.date} onChange={e=>update(i,{date:e.target.value})}/></label>
            <label>Hora<input type="time" required value={d.time} onChange={e=>update(i,{time:e.target.value})}/></label>
            {slots.length>1 && <button type="button" aria-label={'Quitar día '+(i+1)} onClick={()=>setSlots(slots.filter((_,j)=>j!==i))}>−</button>}
          </div>)}
          {slots.length<5 && <button className="ag-link" type="button" onClick={()=>setSlots([...slots,nextSlot(slots.at(-1))])}>+ Añadir otro día</button>}
          {canPush ? <label className="ag-choice"><input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)}/>Avisarme a la hora de la visita</label>
            : <p>Para recibir avisos, instala la app y permite las notificaciones o añade la visita a tu calendario.</p>}
          <button className="ag-btn" disabled={busy} type="submit">{busy?'Guardando…':'Guardar en agenda'}</button>
          {current && <button type="button" disabled={busy} className="ag-link ag-remove" onClick={()=>{
            if (window.confirm('¿Quitar todas las fechas y recordatorios de '+parcelName(editing)+'?')) void cancel();
          }}>Quitar fechas y avisos</button>}
        </form> : <>
          {!list.length && <p>Elige cuándo revisar tu parcela. Tus visitas se guardan para este navegador.</p>}
          {list.slice().sort((a,b)=>a.times[0]-b.times[0]).map(v=><article className="ag-entry" key={v.version}>
            <h3>{parcelName(v.parcel)}</h3>
            {v.times.map(t=><p key={t}>{formatVisit(t)}{t<=now?' · '+(now-t<3600?'Ahora':'Pasada'):''}</p>)}
            <small>{v.push?'Aviso a la hora de la visita':'Sin aviso del sistema'}</small>
            <div><button type="button" className="ag-link" onClick={()=>edit(v.parcel)}>Editar</button>
            <a className="ag-link" download={'visita-'+v.parcel+'.ics'} href={'data:text/calendar;charset=utf-8,'+encodeURIComponent(calendar(v))}>Añadir al calendario</a></div>
          </article>)}
          {!list.some(v=>v.parcel===selected) && <button className="ag-btn" type="button" onClick={()=>edit(selected)}>Revisar {parcelName(selected)}</button>}
          <p className="ag-foot">Agenda de este navegador. Se conserva hasta 24 h después de la última visita. Las copias del calendario se actualizan por separado.</p>
        </>}
      </div>
    </dialog>,document.body)}
  </>;
}
