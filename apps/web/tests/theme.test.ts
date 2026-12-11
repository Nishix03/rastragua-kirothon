// Fuente del layout tal cual (Vite ?raw), para comparar el script inline con theme.ts.
import layoutSource from '../src/layouts/BaseLayout.astro?raw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_EVENT,
  THEME_KEY,
  getThemePref,
  resolveTheme,
  setThemePref,
  watchSystemTheme,
  type ThemeDetail,
} from '../src/lib/theme';

// matchMedia simulado y controlable: jsdom no lo implementa.
function mockSystem(initialDark: boolean) {
  let dark = initialDark;
  const listeners = new Set<() => void>();
  const mq = {
    get matches() {
      return dark;
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => mq));
  return {
    set(next: boolean) {
      dark = next;
      listeners.forEach((fn) => fn());
    },
  };
}

const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)!.content;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.themePref;
  document.head.innerHTML = '<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#f6f1e7">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('theme.ts', () => {
  it('la preferencia por defecto es system, también con un valor inválido', () => {
    mockSystem(false);
    expect(getThemePref()).toBe('system');
    localStorage.setItem(THEME_KEY, 'sepia');
    expect(getThemePref()).toBe('system');
  });

  it('setThemePref("dark") aplica data-theme, metas y persiste', () => {
    mockSystem(false);
    setThemePref('dark');
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.themePref).toBe('dark');
    expect(meta('theme-color')).toBe('#141c17');
    expect(meta('color-scheme')).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(getThemePref()).toBe('dark');
  });

  it('emite rastragua:theme con la preferencia y el tema efectivo', () => {
    mockSystem(true);
    const seen: ThemeDetail[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<ThemeDetail>).detail);
    window.addEventListener(THEME_EVENT, on);
    setThemePref('light');
    setThemePref('system');
    window.removeEventListener(THEME_EVENT, on);
    expect(seen).toEqual([
      { pref: 'light', theme: 'light' },
      { pref: 'system', theme: 'dark' },
    ]);
  });

  it('system sigue a matchMedia y a sus cambios; una preferencia fija no', () => {
    const sys = mockSystem(false);
    expect(resolveTheme('system')).toBe('light');
    setThemePref('system');
    const stop = watchSystemTheme();
    sys.set(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(meta('theme-color')).toBe('#141c17');
    setThemePref('light');
    sys.set(false);
    sys.set(true);
    expect(document.documentElement.dataset.theme).toBe('light');
    stop();
  });
});

describe('script inline de BaseLayout', () => {
  // Extrae el script de tema del layout para comprobar que va a la par con theme.ts.
  const layout = layoutSource;
  const inline = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('rastragua.theme'))!;

  it('existe y va antes del script de la intro', () => {
    expect(inline).toBeTruthy();
    expect(layout.indexOf(inline)).toBeLessThan(layout.indexOf("'rastragua.intro'"));
  });

  it.each([
    ['dark', false],
    ['light', true],
    [null, true],
    [null, false],
  ] as const)('con preferencia %s y sistema oscuro=%s da el mismo resultado que theme.ts', (pref, dark) => {
    mockSystem(dark);
    if (pref) localStorage.setItem(THEME_KEY, pref);
    new Function(inline)();
    const root = document.documentElement;
    const got = { theme: root.dataset.theme, pref: root.dataset.themePref, color: meta('theme-color'), scheme: meta('color-scheme') };
    setThemePref(getThemePref());
    expect(got).toEqual({ theme: root.dataset.theme, pref: root.dataset.themePref, color: meta('theme-color'), scheme: meta('color-scheme') });
  });

  it('reacciona a los cambios del sistema solo con preferencia system y emite el evento', () => {
    const sys = mockSystem(false);
    new Function(inline)();
    const on = vi.fn();
    window.addEventListener(THEME_EVENT, on);
    sys.set(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(on).toHaveBeenCalledTimes(1);
    localStorage.setItem(THEME_KEY, 'light');
    sys.set(false);
    expect(on).toHaveBeenCalledTimes(1);
    window.removeEventListener(THEME_EVENT, on);
  });
});
