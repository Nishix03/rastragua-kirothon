import { expect, it } from 'vitest';
import scenario from '@contracts/scenario.example.json';
import { textureFor } from '../src/features/parcels/FieldMap';
import type { Parcel } from '../src/lib/types';

const [p01, p02, p03] = scenario.parcels as Parcel[];

it('elige la textura por cultivo y la variante anegada solo con la capa de agua activa', () => {
  expect(textureFor(p01, true)).toBe('parcela-maiz-anegada');
  expect(textureFor(p01, false)).toBe('parcela-maiz');
  expect(textureFor(p02, true)).toBe('parcela-hortalizas');
  expect(textureFor(p03, true)).toBe('parcela-camote');
  expect(textureFor({ ...p01, crop: 'MAIZ ' }, true)).toBe('parcela-maiz-anegada');
  expect(textureFor({ ...p01, crop: 'Frijol' }, true)).toBeNull();
});
