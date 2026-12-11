/*
  Tema de la interfaz (Requirement 12).

  La preferencia vive en localStorage['rastragua.theme'] ('light' | 'dark' | 'system', por defecto 'system').
  El tema efectivo se escribe en html[data-theme='light'|'dark'] y la preferencia en html[data-theme-pref].
  También se ajustan <meta name="color-scheme"> y el único <meta name="theme-color">.

  IMPORTANTE: BaseLayout.astro lleva en el <head> una copia minificada de applyTheme() y del escuchador del sistema,
  para aplicar el tema antes del primer pintado. Las dos versiones deben ir a la par: misma clave, mismos valores,
  mismos colores de theme-color, mismos atributos y el mismo evento 'rastragua:theme'. Si cambias una, cambia la otra.
*/

export type ThemePref = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';
export interface ThemeDetail {
  pref: ThemePref;
  theme: Theme;
}

export const THEME_KEY = 'rastragua.theme';
export const THEME_EVENT = 'rastragua:theme';
export const THEME_COLORS: Record<Theme, string> = { light: '#f6f1e7', dark: '#141c17' };
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isPref(v: unknown): v is ThemePref {
  return v === 'light' || v === 'dark' || v === 'system';
}

/** Preferencia guardada; 'system' si no hay ninguna, no es válida o el almacenamiento no está disponible. */
export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return isPref(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

function systemIsDark(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

/** Tema efectivo para una preferencia: 'system' sigue a prefers-color-scheme. */
export function resolveTheme(pref: ThemePref = getThemePref()): Theme {
  if (pref === 'system') return systemIsDark() ? 'dark' : 'light';
  return pref;
}

/** Escribe atributos y metas en el documento. Equivale a la función a() del script inline. */
export function applyTheme(pref: ThemePref = getThemePref()): ThemeDetail {
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePref = pref;
  const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = theme;
  const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (color) color.content = THEME_COLORS[theme];
  return { pref, theme };
}

function emit(detail: ThemeDetail): void {
  window.dispatchEvent(new CustomEvent<ThemeDetail>(THEME_EVENT, { detail }));
}

/** Guarda la preferencia, la aplica y emite 'rastragua:theme' en window con { pref, theme }. */
export function setThemePref(pref: ThemePref): ThemeDetail {
  const safe: ThemePref = isPref(pref) ? pref : 'system';
  try {
    localStorage.setItem(THEME_KEY, safe);
  } catch {
    // Sin almacenamiento (modo privado estricto): se aplica igualmente para esta página.
  }
  const detail = applyTheme(safe);
  emit(detail);
  return detail;
}

/**
  Reaplica el tema cuando cambia el del sistema y la preferencia es 'system'. Devuelve la función para dejar de escuchar.
  En la página no hace falta llamarla: el script inline del <head> ya registra este mismo escuchador.
  Sirve para pruebas o para contextos sin BaseLayout.
*/
export function watchSystemTheme(): () => void {
  if (typeof matchMedia !== 'function') return () => {};
  const mq = matchMedia(DARK_QUERY);
  const onChange = () => {
    if (getThemePref() === 'system') emit(applyTheme('system'));
  };
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
