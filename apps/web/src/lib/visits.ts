import { postNotice } from './web-push';

export type Visit = { parcel: string; times: number[]; version: string; push: boolean; delivered: number[] };
export type Slot = { date: string; time: string };
const deviceKey = 'rastragua.agenda.device';
export const hasAgenda = () => {
  try { return !!localStorage.getItem(deviceKey); } catch { return false; }
};
export async function visits(body: object) {
  let device = localStorage.getItem(deviceKey);
  if (!device) {
    device = crypto.randomUUID();
    localStorage.setItem(deviceKey, device);
  }
  return postNotice('agenda', { ...body, device });
}

const two = (n: number) => String(n).padStart(2, '0');
export const day = (d: Date) => [d.getFullYear(), two(d.getMonth()+1), two(d.getDate())].join('-');
export function slot(date = new Date()) {
  return { date: day(date), time: two(date.getHours()) + ':' + two(date.getMinutes()) };
}
export function nextSlot(last?: Slot) {
  const d = last?.date ? new Date(last.date+'T08:00') : new Date();
  d.setDate(d.getDate()+1);
  return { date: day(d), time: last?.time || '08:00' };
}
export function epoch(value: Slot) {
  const date = new Date(value.date + 'T' + value.time);
  const local = slot(date);
  if (local.date !== value.date || local.time !== value.time) return NaN;
  return date.getTime()/1000;
}
export function formatVisit(at: number) {
  return new Date(at*1000).toLocaleString('es-PE', {
    weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  });
}

const stamp = (sec: number) => new Date(sec*1000).toISOString().slice(0,19).replace(/[-:]/g,'')+'Z';
export function calendar(visit: Visit) {
  const events = visit.times.flatMap(at => [
    'BEGIN:VEVENT', 'UID:'+visit.version+'-'+at+'@rastragua', 'DTSTAMP:'+stamp(Date.now()/1000),
    'DTSTART:'+stamp(at), 'DTEND:'+stamp(at+3600), 'SUMMARY:Revisar Parcela '+visit.parcel.slice(1),
    'DESCRIPTION:Visita de campo de Rastragua', 'BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY',
    'DESCRIPTION:Revisar Parcela '+visit.parcel.slice(1), 'END:VALARM', 'END:VEVENT',
  ]);
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rastragua//Agenda//ES','CALSCALE:GREGORIAN',
    ...events, 'END:VCALENDAR',''].join('\r\n');
}
