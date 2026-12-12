import { readFileSync } from 'node:fs';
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

// Agua en los dos temas (Requirement 14.4): se lee el CSS del disco (Vitest vacía los .css importados y jsdom no resuelve variables).
const css = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tokensCss = css('../src/styles/tokens.css');
const waterCss = css('../src/features/parcels/FieldWater.css');
const consoleCss = css('../src/features/parcels/ParcelConsole.css');

/** Declaraciones del primer bloque cuyo selector empieza por `selector`. */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
}
const light = block(tokensCss, ':root,');
const dark = block(tokensCss, "[data-theme='dark'] {");

function lum(hex: string): number {
  const n = hex.replace('#', '');
  return 0.2126 * ch(n.slice(0, 2)) + 0.7152 * ch(n.slice(2, 4)) + 0.0722 * ch(n.slice(4, 6));
}
function ch(h: string): number {
  const c = parseInt(h, 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const WATER_TOKENS = ['--water-deep', '--water-mid', '--water-base', '--water-shallow', '--water-mud', '--water-rim', '--water-glint', '--water-blend', '--water-tex-opacity', '--water-pool-tex-opacity'];

it('el agua tiene tokens propios en claro y en oscuro, y en oscuro la textura se mezcla con screen', () => {
  for (const t of WATER_TOKENS) {
    expect(light[t], `${t} en claro`).toBeDefined();
    expect(dark[t], `${t} en oscuro`).toBeDefined();
  }
  expect(light['--water-blend']).toBe('normal');
  expect(dark['--water-blend']).toBe('screen');
  expect(waterCss).toMatch(/\.pc-water__tex\s*\{\s*mix-blend-mode:\s*var\(--water-blend\)/);
  // FieldWater.css solo usa variables: ningún color fijo.
  const code = waterCss.replace(/\/\*[\s\S]*?\*\//g, '');
  expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/i);
  for (const t of WATER_TOKENS.slice(0, 7)) expect(code).toContain(`var(${t})`);
});

it('el agua se distingue del suelo del plano en los dos temas', () => {
  for (const theme of [light, dark]) {
    // Lámina del canal y reservorio frente al suelo: contraste de objeto no textual razonable.
    expect(ratio(theme['--water-base'], theme['--map-ground'])).toBeGreaterThanOrEqual(2);
    expect(ratio(theme['--map-reservoir-water'], theme['--map-ground'])).toBeGreaterThanOrEqual(1.5);
    // El fondo hondo es más oscuro que la lámina: hay profundidad.
    expect(lum(theme['--water-deep'])).toBeLessThan(lum(theme['--water-base']));
  }
  // En oscuro, la lámina es más oscura que en claro (no deslumbra) y el brillo sigue siendo claro.
  expect(lum(dark['--water-base'])).toBeLessThan(lum(light['--water-base']));
  expect(lum(dark['--water-glint'])).toBeGreaterThan(0.7);
});

it('con la capa de agua apagada, el agua acumulada se atenúa como las demás señales en los dos temas', () => {
  const off = consoleCss.match(/\.pc-field\.is-off-standingWater \.pc-sig-water,[^{]*\{([^}]*)\}/);
  expect(off, 'regla de capa apagada').not.toBeNull();
  expect(off![0]).toContain('.pc-field.is-off-recentHeavyRain .pc-sig-rain');
  expect(off![1]).toMatch(/opacity:\s*var\(--signal-off-opacity\)/);
  expect(off![1]).toMatch(/filter:\s*grayscale\(1\)/);
  for (const theme of [light, dark]) {
    const v = Number(theme['--signal-off-opacity']);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(0.2);
  }
});
