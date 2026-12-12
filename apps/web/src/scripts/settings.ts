/*
  Configuración (Requirement 11 y 12.1).

  El <dialog id="ajustes"> vive en BaseLayout, fuera de la isla React. Cualquier elemento con [data-open-settings]
  lo abre (delegación en document), así la consola solo tiene que pintar el botón con ese atributo.

  - Tema: radios Claro, Oscuro y Según el sistema; el valor inicial sale de getThemePref() y cada cambio llama a setThemePref().
  - «Ver la guía otra vez»: cierra y emite window CustomEvent('rastragua:tour').
  - «Créditos»: cierra y emite window CustomEvent('rastragua:credits'). Si nadie escucha, no pasa nada.
  - Se cierra con Escape (cancel nativo), con el botón de cerrar o al pulsar el fondo. El foco vuelve al botón que lo abrió.
*/
import { getThemePref, setThemePref, THEME_EVENT, type ThemePref } from '../lib/theme';

export const TOUR_EVENT = 'rastragua:tour';
export const CREDITS_EVENT = 'rastragua:credits';

const dialog = document.getElementById('ajustes') as HTMLDialogElement | null;

if (dialog && !dialog.dataset.ready) {
  dialog.dataset.ready = '1';
  dialog.querySelector('[data-reset-demo]')?.addEventListener('click', () => {
    if (!window.confirm('¿Reiniciar la demo? Se abrirá una sesión vacía. Los QR anteriores seguirán vinculados a la sesión previa hasta que caduquen sus datos.')) return;
    try {
      localStorage.setItem('rastragua.sessionId', crypto.randomUUID());
      location.reload();
    } catch {
      window.alert('No se pudo crear la sesión. Comprueba el almacenamiento del navegador.');
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === 'rastragua.sessionId' && event.oldValue && event.newValue) location.reload();
  });
  let opener: HTMLElement | null = null;
  const radios = () => Array.from(dialog.querySelectorAll<HTMLInputElement>('input[name="tema"]'));

  // Marca el radio de la preferencia guardada.
  const syncRadios = () => {
    const pref = getThemePref();
    for (const r of radios()) r.checked = r.value === pref;
  };

  const open = (trigger: HTMLElement | null) => {
    if (dialog.open) return;
    opener = trigger;
    syncRadios();
    dialog.showModal();
    trigger?.setAttribute('aria-expanded', 'true');
  };

  // Cierra y, después, emite el evento (con el foco ya devuelto, quien escuche puede moverlo).
  const closeThen = (eventName?: string) => {
    dialog.close();
    if (eventName) window.dispatchEvent(new CustomEvent(eventName));
  };

  // Apertura delegada: vale para botones de Astro y para los que pinta React más tarde.
  document.addEventListener('click', (e) => {
    const trigger = (e.target as Element | null)?.closest<HTMLElement>('[data-open-settings]');
    if (!trigger) return;
    e.preventDefault();
    open(trigger);
  });

  dialog.addEventListener('close', () => {
    opener?.setAttribute('aria-expanded', 'false');
    // Si el botón que lo abrió ya no está (p. ej. la barra de marca se ocultó), el foco va al primer engranaje visible.
    const target =
      opener && opener.isConnected && opener.offsetParent !== null && !opener.closest('[inert]')
        ? opener
        : Array.from(document.querySelectorAll<HTMLElement>('[data-open-settings]')).find(
            (b) => b.offsetParent !== null && !b.closest('[inert]'),
          );
    opener = null;
    target?.focus({ preventScroll: true });
  });

  // Clic en el fondo: el ::backdrop cuenta como clic sobre el propio <dialog>, fuera de su caja.
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    // Las activaciones por teclado llegan con coordenadas 0,0: no deben cerrar.
    if (!inside && (e.clientX !== 0 || e.clientY !== 0)) dialog.close();
  });

  dialog.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (input.name === 'tema') setThemePref(input.value as ThemePref);
  });

  dialog.querySelector('[data-settings-close]')?.addEventListener('click', () => closeThen());
  dialog.querySelector('[data-settings-tour]')?.addEventListener('click', () => closeThen(TOUR_EVENT));
  dialog.querySelector('[data-settings-credits]')?.addEventListener('click', () => closeThen(CREDITS_EVENT));

  // Si el tema cambia desde otro sitio (otra pestaña no; otro control de la página sí), los radios lo reflejan.
  window.addEventListener(THEME_EVENT, syncRadios);
  syncRadios();
}
