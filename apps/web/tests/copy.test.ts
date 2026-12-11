import { expect, it } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import { formatTime, inspectionsLabel, plotCode, ruleFor } from '../src/features/parcels/copy';
import type { Parcel } from '../src/lib/types';

const parcels = scenario.parcels as Parcel[];

it('concuerda el número de inspecciones', () => {
  expect(inspectionsLabel(0)).toBe('0 inspecciones programadas');
  expect(inspectionsLabel(1)).toBe('1 inspección programada');
  expect(inspectionsLabel(2)).toBe('2 inspecciones programadas');
});

it('resume las razones recibidas sin recalcular la prioridad', () => {
  expect(ruleFor(parcels[0])).toMatchObject({ active: 3, total: 3, lead: '3 de 3 señales activas', outcome: 'prioridad alta' });
  expect(ruleFor(parcels[1])).toMatchObject({ active: 1, lead: '1 señal activa de 3', outcome: 'prioridad media' });
  expect(ruleFor(parcels[2])).toMatchObject({ active: 0, lead: 'Sin señales activas', outcome: 'prioridad baja' });
  // La prioridad que llega de la API manda aunque no coincida con las señales.
  expect(ruleFor({ ...parcels[2], priority: 'ALTA' }).outcome).toBe('prioridad alta');
});

it('deriva el código de plano y formatea la hora', () => {
  expect(plotCode(parcels[0], 0)).toBe('P01');
  expect(plotCode({ ...parcels[0], name: 'Lote norte' }, 4)).toBe('P05');
  expect(formatTime('no-es-fecha')).toBe('');
  expect(formatTime('2026-12-11T15:04:00Z')).toMatch(/^\d{2}:\d{2}$/);
});
