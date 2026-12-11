import { describe, expect, it } from 'vitest';
import { awsLogos, devLogos, logos } from '../src/assets/logos';

describe('catálogo de logos de Créditos', () => {
  it('tiene 7 servicios de AWS y 7 tecnologías con id único', () => {
    expect(awsLogos).toHaveLength(7);
    expect(devLogos).toHaveLength(7);
    expect(new Set(logos.map((logo) => logo.id)).size).toBe(14);
  });

  it.each(logos.map((logo) => [logo.id, logo] as const))('%s es monocromo, escalable y está documentado', (_id, logo) => {
    const svgTag = logo.svg.match(/<svg\b[^>]*>/)?.[0] ?? '';
    expect(logo.svg).toContain('currentColor');
    expect(svgTag).toMatch(/viewBox="[\d.\s-]+"/);
    const [, , w, h] = svgTag.match(/viewBox="([^"]+)"/)![1].trim().split(/\s+/).map(Number);
    expect(w).toBe(h);
    expect(svgTag).not.toMatch(/\s(width|height)="/);
    expect(logo.svg).not.toContain('<title');
    expect(logo.svg.trimStart().startsWith('<!--')).toBe(true);
    expect(logo.name.trim()).not.toBe('');
    expect(logo.use.trim()).not.toBe('');
    expect(logo.source.trim()).not.toBe('');
    expect(logo.license.trim()).not.toBe('');
  });
});
