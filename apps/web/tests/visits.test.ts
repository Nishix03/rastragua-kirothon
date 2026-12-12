import { expect, it } from 'vitest';
import { calendar, epoch, nextSlot, slot } from '../src/lib/visits';

it('mantiene el día local al convertir a UTC y al añadir otro día', () => {
  const entry = {date:'2028-02-29',time:'23:45'};
  expect(slot(new Date(epoch(entry)*1000))).toEqual(entry);
  expect(nextSlot(entry)).toEqual({date:'2028-03-01',time:'23:45'});
  expect(epoch({date:'2028-02-30', time:'15:00'})).toBeNaN();
});
it('exporta cada cita con hora absoluta e identificador propio para el calendario', () => {
  const data=calendar({parcel:'p01', version:'one', times:[1893456000,1893542400],push:true,delivered:[]});
  expect(data).toContain('DTSTART:20300101T000000Z\r\n');
  expect(data).toContain('DTSTART:20300102T000000Z\r\n');
  expect(data).toMatch(/UID:one-1893542400@rastragua/);
  expect(data.match(/BEGIN:VALARM/g)).toHaveLength(2);
  expect(data.endsWith('END:VCALENDAR\r\n')).toBe(true);
});
